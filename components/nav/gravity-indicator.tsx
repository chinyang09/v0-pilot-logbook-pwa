"use client"

/** The sidebar's highlight, and the boxes of the items it stands on. */

import type React from "react"
import { useState, useEffect, useRef, useLayoutEffect } from "react"
import { useReducedMotion } from "framer-motion"
import { cn } from "@/lib/utils"
import { TAP_MS, tapEase, headerEase } from "@/lib/motion"

/**
 * A "gravity" active-item highlight: a single blob that moves to the active item
 * with a bouncy overshoot, and — because position and size settle at slightly
 * different rates — stretches a touch in the direction of travel for a liquid
 * feel.
 *
 * Crucially the motion never ticks on the MAIN thread. A JS/Framer spring
 * hitches the moment a heavy page (dashboard/FDP) mounts and blocks it; the
 * spring here is solved analytically ONCE per move and handed to WAAPI as
 * transform keyframes, which composite. Works for both the horizontal pill bar
 * and the vertical sidebar (position is always `translate(left, top)`; the
 * changing axis is just whichever of width/height varies). Metrics are
 * measured with a ResizeObserver (setState only in the RO callback) in content
 * coordinates so it's correct inside a scroll area.
 */

/**
 * The highlight SLIDES to its tab — one eased move, no spring and no shape.
 *
 * It was a soft body: two damped oscillators, one for the travel and one for
 * a stretch-and-squash that rang down after it landed. On device the owner
 * read it as springy rather than as the light, quick highlight a tab bar
 * wants (Nov 2026), so the shape is gone and the travel is a plain ease-out:
 * fast off the tab it leaves, settling into the one it lands on.
 *
 * Still sampled to keyframes and handed to WAAPI with linear easing — not a
 * CSS transition — so an interrupted move can be resumed from where the
 * highlight actually IS, computed from these samples and the animation's
 * clock rather than read back from the DOM (see the effect below).
 */
// A tap moving the highlight: the tap rule (lib/motion.ts). It was 300ms.
const SLIDE_MS = TAP_MS
const SLIDE_SAMPLES = 24

function slideTrack(): number[] {
  const xs: number[] = []
  for (let i = 0; i <= SLIDE_SAMPLES; i++) {
    const t = i / SLIDE_SAMPLES
    // The tap curve: quick away, a soft landing.
    xs.push(tapEase(t))
  }
  return xs
}

/** A held highlight landing on its tab on release (`LAND_MS`): the panel curve. */
export function settleTrack(): number[] {
  const xs: number[] = []
  for (let i = 0; i <= SLIDE_SAMPLES; i++) xs.push(headerEase(i / SLIDE_SAMPLES))
  return xs
}
type GravRect = { left: number; top: number; width: number; height: number }

/** Sub-pixel-tolerant equality, so a reflow that moves nothing is not news. */
function sameRects(a: GravRect[], b: GravRect[]): boolean {
  if (a.length !== b.length) return false
  return a.every((r, i) => {
    const o = b[i]
    return (
      Math.abs(r.left - o.left) < 0.5 &&
      Math.abs(r.top - o.top) < 0.5 &&
      Math.abs(r.width - o.width) < 0.5 &&
      Math.abs(r.height - o.height) < 0.5
    )
  })
}

/** Every `[data-grav-item]`'s box inside `containerRef`, in its content
 *  coordinates, re-measured by a ResizeObserver (published only on a change). */
export function useItemRects(containerRef: React.RefObject<HTMLElement | null>, revision: string): GravRect[] {
  const [rects, setRects] = useState<GravRect[]>([])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const measure = () => {
      const base = el.getBoundingClientRect()
      const items = Array.from(el.querySelectorAll<HTMLElement>("[data-grav-item]"))
      const next = items.map((it) => {
        const r = it.getBoundingClientRect()
        return {
          left: r.left - base.left + el.scrollLeft,
          top: r.top - base.top + el.scrollTop,
          width: r.width,
          height: r.height,
        }
      })
      // Only publish a CHANGE. A ResizeObserver fires for plenty of things
      // that move nothing — a route settling, a font landing, a sub-pixel
      // reflow — and each `setRects` with an equal-but-new array re-ran the
      // animation effect. That is the mid-flight flash: the guard below
      // catches a re-fire to the same destination, but only after the
      // measurement has already been taken as news.
      setRects((prev) => (sameRects(prev, next) ? prev : next))
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    // Items themselves can change size/position (e.g. a collapsing sidebar
    // section) without the container resizing — observe them too.
    el.querySelectorAll<HTMLElement>("[data-grav-item]").forEach((it) => ro.observe(it))
    return () => ro.disconnect()
  }, [containerRef, revision])
  return rects
}

export function GravityIndicator({
  containerRef,
  activeIndex,
  className,
  revision = "",
  hidden = false,
  instant = false,
}: {
  containerRef: React.RefObject<HTMLElement | null>
  activeIndex: number
  className?: string
  /** Change this when the set/order of items changes so metrics re-measure. */
  revision?: string
  /** Fade the blob out (drag-lens active) while its transform keeps tracking. */
  hidden?: boolean
  /**
   * Place the blob with NO animation. For the frames where animating would be
   * wrong rather than pretty: while the sidebar is still opening (the spring
   * would only get going as the panel lands, so the blob visibly arrived a
   * beat late), and under the drag lens (it must already be where the lens
   * lands, or it springs across the bar the moment the route catches up).
   */
  instant?: boolean
}) {
  const reduce = useReducedMotion()
  const rects = useItemRects(containerRef, revision)

  // The highlight's move is sampled (`slideTrack`) and handed to WAAPI with
  // linear easing, so it composites off the main thread — a JS-ticked move
  // hitches when a heavy page mounts — and an interrupted move can be
  // resumed from the samples.
  const target = rects[activeIndex]
  const blobRef = useRef<HTMLDivElement>(null)
  const prevTargetRef = useRef<{ left: number; top: number } | null>(null)
  const travelRef = useRef<Animation | null>(null)
  const animatedToRef = useRef<{ left: number; top: number } | null>(null)
  /** The running move's own terms, so where the blob IS can be computed. */
  const flightRef = useRef<{ fromLeft: number; fromTop: number; dx: number; dy: number; xs: number[]; ms: number } | null>(null)

  // A LAYOUT effect: the move starts in the frame the tab changes. As a
  // passive effect it waited behind the arriving page's own effects — on a
  // phone the highlight set off ~370ms after the page was already there (the
  // owner's video, Dec 2026). It only WRITES (an animation from numbers it
  // holds), so starting it before paint forces no layout.
  useLayoutEffect(() => {
    const shape = blobRef.current
    const box = shape?.parentElement
    const t = rects[activeIndex]
    const prev = prevTargetRef.current
    prevTargetRef.current = t ? { left: t.left, top: t.top } : null
    // No animation on the first placement, when the blob is parked instantly,
    // or for a re-measure that didn't actually move it.
    if (!shape || !box || !t || !prev || reduce || instant) return
    if (Math.abs(t.left - prev.left) < 1 && Math.abs(t.top - prev.top) < 1) return

    // Already on the way there. This effect re-runs whenever `rects` is
    // re-measured — the sidebar's ResizeObserver fires as the route settles —
    // and firing a SECOND move to the same destination mid-flight is what
    // made the blob look like it flashed twice on its way across.
    const going = animatedToRef.current
    if (going && Math.abs(going.left - t.left) < 1 && Math.abs(going.top - t.top) < 1) return

    // An interrupted move continues from where the blob actually IS, not from
    // where the last one started — otherwise a tap mid-flight snaps it back to
    // the previous tab before setting off again. Read BEFORE cancelling: once
    // cancelled the computed value reverts to the inline style, which is
    // already the new target.
    //
    // Computed from the move's own samples and the animation's clock, NOT
    // read back with `getComputedStyle(box).transform`. This effect runs on
    // the commit a navigation lands in, with the arriving page's DOM still
    // dirty, so that read forced a style recalculation of the whole page —
    // measured at 312ms (4× throttle) on a sidebar tap to the FDP page.
    let fromLeft = prev.left
    let fromTop = prev.top
    const flight = flightRef.current
    const running = travelRef.current
    if (flight && running?.playState === "running") {
      const p = Math.min(1, Math.max(0, Number(running.currentTime ?? 0) / flight.ms))
      const at = p * (flight.xs.length - 1)
      const i = Math.floor(at)
      const x = flight.xs[i] + (flight.xs[Math.min(i + 1, flight.xs.length - 1)] - flight.xs[i]) * (at - i)
      fromLeft = flight.fromLeft + flight.dx * x
      fromTop = flight.fromTop + flight.dy * x
    }
    travelRef.current?.cancel()

    const dx = t.left - fromLeft
    const dy = t.top - fromTop
    animatedToRef.current = { left: t.left, top: t.top }

    const xs = slideTrack()
    flightRef.current = { fromLeft, fromTop, dx, dy, xs, ms: SLIDE_MS }

    travelRef.current = box.animate(
      xs.map((x) => ({
        transform: `translate(${fromLeft + dx * x}px, ${fromTop + dy * x}px)`,
      })),
      { duration: SLIDE_MS, easing: "linear" },
    )
  }, [activeIndex, rects, reduce, instant])

  return (
    <div
      aria-hidden
      data-grav-blob
      hidden={!target || activeIndex < 0}
      className="absolute left-0 top-0 z-0"
      // `pointer-events:none` inline (belt-and-suspenders) — the blob sits over
      // the active item, and on iOS a *composited* layer (it transforms) can
      // occasionally swallow a touch despite the class. No `will-change` so the
      // layer isn't promoted persistently (the transform transition still
      // composites while animating, so nav stays smooth).
      style={{
        pointerEvents: "none",
        opacity: hidden ? 0 : 1,
        transform: target ? `translate(${target.left}px, ${target.top}px)` : undefined,
        width: target?.width,
        height: target?.height,
        // Only OPACITY transitions: the slide above owns `transform`, and the
        // size is set at once — the tabs are equal columns, so a move never
        // changes it (an eased `width`/`height` was a layout per frame for
        // nothing). Opacity eases even when `instant` is set, because
        // `instant` is about PLACEMENT.
        transition: reduce ? "none" : "opacity 0.34s ease",
      }}
    >
      <div
        ref={blobRef}
        // `--on-surface-active` — the SAME fill an action button gets when it is
        // the active option. The blob and that chip say the same thing ("this
        // is the one you are on"), so a grey blob here and a tinted chip in
        // the header read as two different systems.
        //
        // Opaque, like everything painted on a surface: it sits on the bar's
        // slab, so a translucent fill lets the page through twice and the
        // highlight changes tone as the list scrolls underneath it.
        className={cn("h-full w-full rounded-full bg-[var(--on-surface-active)]", className)}
      />
    </div>
  )
}
