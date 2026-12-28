"use client"

import { useEffect, useRef } from "react"
import { onSlide } from "@/lib/layout/slide"

/** The thumb's fade out. */
const FADE_MS = 250

/**
 * Native-style overlay scroll indicator, inset below the floating header.
 *
 * iOS draws its own indicator across the scroller's full box — which in an
 * edge-to-edge app means it starts at the screen edge, riding over the status
 * bar. A native scroll view insets its indicator to the safe area
 * (`scrollIndicatorInsets`); CSS has no equivalent, so the native indicator is
 * hidden (`scrollbar-hide` on the scroller) and this draws the same affordance
 * inset to the chrome: the track runs from `--chrome-top` (below the action
 * buttons) down to the nav clearance, exactly like the reference native apps.
 *
 * Render it as the FIRST CHILD of the scroller. The mounted element is only a
 * zero-height marker used to find the scroller and to read the rubber-band
 * distance; the THUMB itself is a `position: fixed` element appended to
 * `document.body`, i.e. outside the scrolling content entirely.
 *
 * That last part is the load-bearing bit. The thumb used to live inside the
 * scroller on a sticky anchor, with its drift measured and cancelled every
 * frame. It pinned correctly while a finger was dragging, but the RELEASE of a
 * rubber-band is animated by the compositor: the correction is computed on the
 * main thread from scroll events that arrive coalesced and a frame late, so
 * the track visibly snapped back with the bounce. Nothing that lives inside
 * the scroller and corrects in JS can win that race — the thumb has to not be
 * in the scrolling content in the first place. A scroller's own box does not
 * move when its contents rubber-band, so a fixed thumb placed against that box
 * is simply always right.
 */
export function ScrollIndicator() {
  const anchorRef = useRef<HTMLDivElement>(null)
  const topProbeRef = useRef<HTMLDivElement>(null)
  const bottomProbeRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const anchor = anchorRef.current
    const topProbe = topProbeRef.current
    const bottomProbe = bottomProbeRef.current
    const scroller = anchor?.parentElement
    if (!anchor || !topProbe || !bottomProbe || !scroller) return

    const thumb = document.createElement("div")
    thumb.setAttribute("aria-hidden", "true")
    thumb.style.cssText = [
      "position:fixed",
      "width:3px",
      "border-radius:2px",
      "background:color-mix(in srgb, var(--foreground) 35%, transparent)",
      "opacity:0",
      `transition:opacity ${FADE_MS}ms ease`,
      "pointer-events:none",
      // Under the floating chrome (header z-99, nav pill z-100) and every
      // dialog, so it can never sit on top of a modal.
      "z-index:30",
    ].join(";")
    document.body.appendChild(thumb)

    // The scroller's own box. Unaffected by its contents scrolling — but NOT
    // by the layout around it, and a cached copy was wrong in the one case
    // that matters: opening the sidebar SLIDES the main panel across without
    // changing its width, so a ResizeObserver never fires and the thumb stayed
    // at the closed layout's right edge, drawing a grey line down the middle of
    // the flight cards. It still tracked the scroll, which is what made it look
    // like a stray rule rather than a misplaced scrollbar.
    //
    // So it is re-read at the top of every update instead. That is one rect
    // read per scroll frame, in a rAF that is already reading `scrollTop` —
    // and it is only ever needed while the thumb is visible, which is only
    // while scrolling. The observers below keep it right for a resize that
    // happens with the thumb already on screen.
    let box = { top: 0, right: 0, height: 0 }
    const measureBox = () => {
      const r = scroller.getBoundingClientRect()
      box = { top: r.top, right: r.right, height: r.height }
      thumb.style.left = `${box.right - 6}px`
      thumb.style.top = `${box.top}px`
    }
    // NOT measured here. This effect runs as the page mounts, and a rect read
    // at that point forced a layout of the whole new page (~290ms of the first
    // visit to Roster at a 4× CPU throttle) that the frame then did again. The
    // observer below reports the first box after the browser's own layout.

    let hideTimer = 0
    let raf = 0
    // Where the zero-height marker sits when nothing is rubber-banding. Used
    // ONLY to read the bounce distance on engines that clamp `scrollTop` to
    // the range — it never places anything. Taken with the first box.
    let restDrift = 0
    let restDriftTaken = false


    // While the thumb is VISIBLE the layout can move under it without any
    // scroll happening at all: the sidebar morph slides the panel across over
    // ~300ms, and re-measuring only on scroll frames leaves the thumb sitting
    // at the old edge for that whole span — a grey line briefly crossing the
    // cards, which is the flash the owner saw. A ResizeObserver does not help;
    // the panel's SIZE never changes.
    //
    // The box is followed frame by frame only while that can happen: while a
    // TRANSITION runs outside the scroller (the slide is one), and the thumb
    // is up. It used to follow for the whole ~800ms the thumb shows
    // — a rect read on every frame of every fling, each a layout forced in a
    // rAF while the list was mounting rows (measured 24–36ms a frame at 4×).
    let visible = false
    let moving = 0
    let following = false
    let last = ""
    const follow = () => {
      if (!visible || moving === 0) {
        following = false
        return
      }
      const r = scroller.getBoundingClientRect()
      const key = `${r.right}|${r.top}|${r.height}`
      if (key !== last) {
        last = key
        box = { top: r.top, right: r.right, height: r.height }
        thumb.style.left = `${box.right - 6}px`
        thumb.style.top = `${box.top}px`
      }
      requestAnimationFrame(follow)
    }
    const startFollowing = () => {
      if (following || !visible || moving === 0) return
      following = true
      requestAnimationFrame(follow)
    }
    // Any transition OUTSIDE the scroller can move it: the sidebar push is a
    // transition on the sidebar BESIDE the panel, which slides the panel by
    // layout, not on any of the scroller's ancestors. Transitions inside it
    // (a card's hover, a row's colour) cannot.
    const isOutside = (t: EventTarget | null) => t instanceof Node && !scroller.contains(t)
    const onTransitionRun = (e: TransitionEvent) => {
      if (!isOutside(e.target)) return
      moving++
      startFollowing()
    }
    const onTransitionEnd = (e: TransitionEvent) => {
      if (!isOutside(e.target)) return
      moving = Math.max(0, moving - 1)
      // The slide has landed: one last read puts the thumb on the final edge.
      if (moving === 0 && visible) measureBox()
    }
    // The shell's own slides (the sidebar's push, the detail expanding) are
    // animations, which fire no transition event. The panel changes SIZE in
    // the commit that starts one, so the observer below read it mid-slide and
    // the thumb stayed there, down the middle of the figures, until it faded
    // (the owner's iPad, 28 Dec 2026: Show Both Panels).
    const offSlide = onSlide((running) => {
      moving = Math.max(0, moving + (running ? 1 : -1))
      if (running) startFollowing()
      else if (moving === 0 && visible) measureBox()
    })

    const update = () => {
      raf = 0
      // A keep-alive page that isn't the active route is `visibility: hidden`;
      // the thumb is in the body, so it would otherwise still be painted.
      //
      // Read off the attribute KeepAlivePages already sets, not
      // `getComputedStyle().visibility`. The computed style is the same answer
      // but it flushes pending style recalculation to give it — once per scroll
      // frame, on the main thread, in the middle of a fling. A `closest()` walk
      // touches no style at all.
      if (scroller.closest('[data-keepalive-hidden="true"]')) {
        thumb.style.opacity = "0"
        return
      }
      const { scrollTop, scrollHeight, clientHeight } = scroller
      const range = scrollHeight - clientHeight
      if (range <= 1) {
        thumb.style.opacity = "0"
        return
      }
      // Measured as the thumb appears; while it is up the box only moves under
      // a transition, which `follow` tracks, or a resize, which the observer
      // reports — so a scroll frame reads no rect.
      if (!visible) measureBox()
      const topInset = topProbe.offsetHeight
      const bottomInset = bottomProbe.offsetHeight + 6
      const track = box.height - topInset - bottomInset
      if (track <= 0) return

      const restH = Math.max(36, (track * clientHeight) / scrollHeight)

      // Native overscroll behaviour: at either end the indicator stays parked
      // at its end of the track and COMPRESSES against it, expanding back as
      // the bounce returns. iOS reports scrollTop past the ends during a
      // bounce; where an engine clamps it instead, the marker's own drift
      // inside the scroller gives the same distance.
      const overTop = Math.max(0, -scrollTop)
      const overBottom = Math.max(0, scrollTop - range)
      let over = overTop + overBottom
      // TOP only. The marker is sticky, so while the scroller is anywhere in
      // range it sits at the scrollport top and its drift is 0; it can only
      // move when a top rubber-band pushes its flow position below the
      // scrollport (sticky never pulls an element ABOVE its flow position).
      // At the bottom it stays pinned, so there is no signal to read there —
      // measuring anyway returns the whole scrolled distance and collapses
      // the thumb.
      if (over === 0 && scrollTop <= 0) {
        const drift = anchor.getBoundingClientRect().top - (box.top + restDrift)
        if (drift > 0) over = drift
      }
      // Asymptotic so a hard fling compresses a lot but never to nothing.
      const squash = 1 - (over / (over + 90)) * 0.62
      const thumbH = Math.max(12, restH * squash)

      // Progress is CLAMPED, so during a bounce the thumb is already parked at
      // its end; the compression then grows from that end rather than sliding.
      const progress = Math.min(1, Math.max(0, scrollTop / range))
      const y =
        overBottom > 0 || (over > 0 && progress > 0.5)
          ? topInset + track - thumbH
          : topInset + (track - thumbH) * progress

      thumb.style.transform = `translateY(${y}px)`
      thumb.style.height = `${thumbH}px`
      thumb.style.opacity = "1"
      // A layer of its own only while it shows (the rules: will-change only
      // while it moves).
      thumb.style.willChange = "transform"
      window.clearTimeout(hideTimer)
      hideTimer = window.setTimeout(() => {
        thumb.style.opacity = "0"
        // Followed until it has faded: let go of here, one still fading as a
        // slide began stood where the slide found it.
        hideTimer = window.setTimeout(() => {
          thumb.style.willChange = ""
          visible = false
          // An end that never arrived (an element removed mid-transition)
          // must not leave every later fling following the box.
          moving = 0
        }, FADE_MS)
      }, 800)
      if (!visible) {
        visible = true
        // A slide already under way when the thumb appears.
        startFollowing()
      }
    }


    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update)
    }

    const ro = new ResizeObserver(() => {
      measureBox()
      if (!restDriftTaken) {
        restDriftTaken = true
        restDrift = anchor.getBoundingClientRect().top - box.top
      }
    })
    ro.observe(scroller)
    scroller.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", measureBox)
    window.addEventListener("orientationchange", measureBox)
    document.addEventListener("transitionrun", onTransitionRun, true)
    document.addEventListener("transitionend", onTransitionEnd, true)
    document.addEventListener("transitioncancel", onTransitionEnd, true)

    return () => {
      visible = false
      offSlide()
      scroller.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", measureBox)
      window.removeEventListener("orientationchange", measureBox)
      document.removeEventListener("transitionrun", onTransitionRun, true)
      document.removeEventListener("transitionend", onTransitionEnd, true)
      document.removeEventListener("transitioncancel", onTransitionEnd, true)
      ro.disconnect()
      window.clearTimeout(hideTimer)
      if (raf) cancelAnimationFrame(raf)
      thumb.remove()
    }
  }, [])

  return (
    // Sticky + zero height: it never affects layout and never scrolls out of
    // view, so a non-zero offset from the scroller's top edge means one thing
    // only — a top rubber-band is in progress.
    <div ref={anchorRef} aria-hidden style={{ position: "sticky", top: 0, height: 0 }}>
      {/* invisible probes resolving the CSS-var insets to px */}
      <div ref={topProbeRef} style={{ position: "absolute", width: 0, height: "var(--chrome-top)", visibility: "hidden" }} />
      <div ref={bottomProbeRef} style={{ position: "absolute", width: 0, height: "var(--nav-bottom-offset, 4px)", visibility: "hidden" }} />
    </div>
  )
}
