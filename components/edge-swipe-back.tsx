"use client"

import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react"

/** The strip at the left edge that starts the gesture, as iOS's own. */
const EDGE_PX = 20
/** Past this share of the screen, or this fast (px/ms), the release goes back. */
const BACK_SHARE = 1 / 3
const BACK_VELOCITY = 0.5
/** Sideways movement before the gesture takes the overlay (a tap stays a tap). */
const SLOP = 6

/**
 * An edge swipe for Back on the phone's detail overlay (design audit, Dec
 * 2026). An installed iOS web app has no system swipe to go back, so the only
 * way out of an open flight was the button in the top-left corner, the
 * hardest place to reach one-handed. Android has its own back gesture from
 * the same edge, which takes the touch before the page sees it, so this
 * changes nothing there.
 *
 * The overlay follows the finger on a transform; let go past a third of the
 * screen (or on a flick) and it runs the same Back as the button — its pop
 * then carries on from where the finger left it, off to the right
 * (`--nav-axis-shift` set to the whole width, on the overlay alone).
 * Otherwise it settles back on the tap curve.
 */
export function EdgeSwipeBack({
  target,
  onBack,
}: {
  target: RefObject<HTMLElement | null>
  onBack: () => void
}) {
  const state = useRef<{ id: number; x0: number; y0: number; x: number; t: number; v: number; taken: boolean } | null>(null)

  // A fresh open starts clean: a swipe that went back left its styles on the
  // overlay, which the next open reuses.
  useEffect(() => {
    const el = target.current
    if (!el) return
    el.style.removeProperty("--nav-axis-shift")
    el.style.transform = ""
    el.style.transition = ""
  }, [target])

  const place = (dx: number, settle: boolean) => {
    const el = target.current
    if (!el) return
    el.style.transition = settle ? "transform var(--tap-ms) var(--tap-ease)" : ""
    el.style.transform = dx > 0 ? `translate3d(${dx}px, 0, 0)` : ""
  }

  return (
    <div
      aria-hidden
      // Under the header, so it never takes a tap meant for Back itself.
      className="absolute bottom-0 left-0 z-[100]"
      style={{ top: "var(--chrome-top, 0px)", width: `calc(${EDGE_PX}px + env(safe-area-inset-left, 0px))`, touchAction: "pan-y" }}
      onPointerDown={(e: ReactPointerEvent) => {
        if (e.pointerType === "mouse") return
        state.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, t: e.timeStamp, v: 0, taken: false }
      }}
      onPointerMove={(e: ReactPointerEvent) => {
        const s = state.current
        if (!s || s.id !== e.pointerId) return
        const dx = e.clientX - s.x0
        if (!s.taken) {
          if (Math.abs(e.clientY - s.y0) > SLOP && Math.abs(e.clientY - s.y0) > dx) {
            state.current = null // a scroll, not a swipe
            return
          }
          if (dx < SLOP) return
          s.taken = true
          e.currentTarget.setPointerCapture?.(e.pointerId)
        }
        const dt = e.timeStamp - s.t
        if (dt > 0) s.v = (e.clientX - s.x) / dt
        s.x = e.clientX
        s.t = e.timeStamp
        place(Math.max(0, dx), false)
      }}
      onPointerUp={(e: ReactPointerEvent) => {
        const s = state.current
        state.current = null
        if (!s?.taken) return
        const width = target.current?.offsetWidth ?? window.innerWidth
        const dx = e.clientX - s.x0
        if (dx > width * BACK_SHARE || s.v > BACK_VELOCITY) {
          const el = target.current
          if (el) {
            el.style.transition = ""
            el.style.setProperty("--nav-axis-shift", "100%")
          }
          onBack()
        } else place(0, true)
      }}
      onPointerCancel={() => {
        const s = state.current
        state.current = null
        if (s?.taken) place(0, true)
      }}
    />
  )
}
