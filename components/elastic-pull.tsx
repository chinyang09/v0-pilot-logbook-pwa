"use client"

/**
 * The PULL at either end of a page (the owner, 30 Dec 2026, on the Claude app:
 * "I like the pull elastic feel"). Pulled past its end, a page stretches a
 * little under the finger and eases back; thrown at its end, it does the same
 * once. Measured off their recording: about 4%, held at the header's foot (at
 * the nav's top for the lower end), back in a quarter of a second.
 *
 * An installed app on Android has nothing of the kind on a scroller of its own;
 * iOS bounces by itself, which shows as a `scrollTop` past the ends — so where
 * one is seen this stands down for good, with no question asked of the browser's
 * name.
 *
 * What it costs: one `scaleY` on the scroller, already a layer the size of the
 * screen, while a finger pulls (one style write a frame, no layout, no React),
 * and nothing at all otherwise. One set of passive listeners for the whole app.
 */

import { useEffect } from "react"
import { PANEL_EASE_CSS } from "@/lib/motion"
import { elasticStretch, impactStretch } from "@/lib/utils/elastic"

const RELEASE_MS = 260
/** How far a finger moves before the pull is up-and-down, and ours. */
const SLOP_PX = 8

type End = "top" | "bottom"

/** The scroller a touch is in: the nearest one of the app's own that scrolls up and down. */
function scrollerOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element) || target.closest("[data-no-elastic], input:focus, textarea:focus")) return null
  return target.closest<HTMLElement>("[data-elastic]")
}

export function ElasticPull() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

    let bounces = false
    let el: HTMLElement | null = null
    let range = 0
    let height = 0
    let x0 = 0
    let y0 = 0
    let axis: "" | "y" | "x" = ""
    // Where the finger was as the page came to its end, and at which one.
    let from = 0
    let end: End | null = null
    let raf = 0
    let scale = 1
    let release: Animation | null = null
    // The throw: how fast the page was moving, read off its own scrolling.
    let lastTop = 0
    let lastAt = 0
    let speed = 0
    let thrown = false

    const place = (s: HTMLElement, at: End) => {
      s.style.transformOrigin = at === "top" ? "50% var(--chrome-top)" : "50% calc(100% - var(--nav-bottom-offset, 4px))"
      s.style.willChange = "transform"
    }
    const clear = (s: HTMLElement) => {
      s.style.transform = ""
      s.style.transformOrigin = ""
      s.style.willChange = ""
    }
    const draw = () => {
      raf = 0
      if (el && end) el.style.transform = `scaleY(${scale})`
    }
    const letGo = () => {
      cancelAnimationFrame(raf)
      raf = 0
      const s = el
      if (!s || !end) return
      end = null
      if (scale <= 1.0005) return clear(s)
      const a = s.animate([{ transform: `scaleY(${scale})` }, { transform: "scaleY(1)" }], { duration: RELEASE_MS, easing: PANEL_EASE_CSS })
      s.style.transform = ""
      release = a
      a.onfinish = a.oncancel = () => {
        if (release === a) release = null
        if (el !== s || !end) clear(s)
      }
      scale = 1
    }

    const onStart = (e: TouchEvent) => {
      if (bounces) return
      thrown = false
      if (e.touches.length > 1) return letGo()
      const s = scrollerOf(e.target)
      if (end) letGo()
      el = s
      axis = ""
      if (!s) return
      // The one layout read of a gesture, before anything has moved.
      height = s.clientHeight
      range = s.scrollHeight - height
      x0 = e.touches[0].clientX
      y0 = e.touches[0].clientY
      lastTop = s.scrollTop
      lastAt = e.timeStamp
      speed = 0
    }

    const onMove = (e: TouchEvent) => {
      if (!el || bounces || e.touches.length > 1 || e.defaultPrevented) return
      const x = e.touches[0].clientX
      const y = e.touches[0].clientY
      if (!axis) {
        if (Math.abs(x - x0) < SLOP_PX && Math.abs(y - y0) < SLOP_PX) return
        axis = Math.abs(y - y0) > Math.abs(x - x0) ? "y" : "x"
      }
      if (axis === "x") return
      const top = el.scrollTop
      if (top < -0.5 || top > range + 1.5) {
        bounces = true
        return letGo()
      }
      if (!end) {
        // At the end already, or just brought to it: the pull is counted from here.
        const at: End | null = top <= 0 && y > y0 ? "top" : range > 1 && top >= range - 1 && y < y0 ? "bottom" : null
        if (!at) {
          y0 = y
          return
        }
        end = at
        from = y
        release?.cancel()
        place(el, at)
      }
      const pulled = end === "top" ? y - from : from - y
      if (pulled < 0) {
        scale = 1
        clear(el)
        end = null
        y0 = y
        return
      }
      scale = 1 + elasticStretch(pulled, height)
      if (!raf) raf = requestAnimationFrame(draw)
    }

    const onEnd = () => {
      if (end) letGo()
      else thrown = axis === "y" && !bounces
      axis = ""
    }

    // A page thrown at its end. Only what a finger threw: a jump, a title
    // settling and a restored place move the scroller too.
    const onScroll = (e: Event) => {
      const s = e.target
      if (!el || s !== el || bounces) return
      const top = el.scrollTop
      if (top < -0.5 || top > range + 1.5) {
        bounces = true
        return
      }
      const dt = e.timeStamp - lastAt
      if (dt > 120) speed = 0
      else if (dt > 0) speed = (top - lastTop) / dt
      lastTop = top
      lastAt = e.timeStamp
      if (!thrown || end) return
      const at: End | null = top <= 0 && speed < 0 ? "top" : range > 1 && top >= range - 1 && speed > 0 ? "bottom" : null
      if (!at) return
      thrown = false
      const peak = impactStretch(Math.abs(speed))
      if (peak < 0.004) return
      place(el, at)
      release?.cancel()
      const a = el.animate(
        [
          { transform: "scaleY(1)", easing: "cubic-bezier(0, 0, 0.3, 1)" },
          { transform: `scaleY(${1 + peak})`, offset: 0.28, easing: PANEL_EASE_CSS },
          { transform: "scaleY(1)" },
        ],
        { duration: RELEASE_MS + 100 }
      )
      release = a
      const hit = el
      a.onfinish = a.oncancel = () => {
        if (release === a) release = null
        if (el !== hit || !end) clear(hit)
      }
    }

    const quiet = { passive: true, capture: true } as const
    document.addEventListener("touchstart", onStart, quiet)
    document.addEventListener("touchmove", onMove, quiet)
    document.addEventListener("touchend", onEnd, quiet)
    document.addEventListener("touchcancel", onEnd, quiet)
    document.addEventListener("scroll", onScroll, quiet)
    return () => {
      cancelAnimationFrame(raf)
      release?.cancel()
      if (el) clear(el)
      document.removeEventListener("touchstart", onStart, quiet)
      document.removeEventListener("touchmove", onMove, quiet)
      document.removeEventListener("touchend", onEnd, quiet)
      document.removeEventListener("touchcancel", onEnd, quiet)
      document.removeEventListener("scroll", onScroll, quiet)
    }
  }, [])
  return null
}
