/**
 * The app's shared motion vocabulary. Every spring/bezier used for interactive
 * motion lives here so the whole UI moves with the same physics — don't scatter
 * new literals across components.
 *
 * NOTE: the gravity nav indicator and the pill↔sidebar morph must stay on CSS
 * transitions (compositor-driven — a JS spring hitches when a heavy page
 * mounts), so the beziers below are exported as CSS strings for them.
 */

/** Primary snap/settle spring — swipe rows, sheet settles. */
export const SPRING = { type: "spring" as const, stiffness: 520, damping: 42, mass: 0.9 }

/** Snappier pop-in spring — small elements scaling into view (swipe action buttons). */
export const POP_SPRING = { stiffness: 700, damping: 24, mass: 0.6 }

/** Light tap-feedback spring . */

/** Bouncy overshoot bezier — gravity blob position, pill scroll re-show. */
export const OVERSHOOT_BEZIER = "cubic-bezier(0.34, 1.5, 0.64, 1)"

/** Ease-out that settles slightly faster than the overshoot (size trailing position → stretch). */
export const SETTLE_BEZIER = "cubic-bezier(0.22, 1, 0.36, 1)"


/**
 * Ease for the nav pill ↔ sidebar morph geometry — an even accelerate/
 * decelerate, deliberately NOT front-loaded.
 *
 * It used to be `cubic-bezier(0.3, 0.9, 0.35, 1.02)`: a fast launch with a ~2%
 * liquid overshoot, which suited the old ~190ms groups. Over the ~1s morph the
 * app runs now that curve puts the collapse 94% of the way home in the first
 * HALF of its duration — it reads as a snap followed by a long crawl, and the
 * 2% overshoot at that length is a visible wobble at the end rather than
 * surface tension. This curve spends its time evenly, so the collapse and the
 * slide into place feel like one continuous motion.
 */
export const MORPH_EASE = "cubic-bezier(0.4, 0.02, 0.2, 1)"

/** Enter/exit transition for list items (filter changes, add/remove). */
export const LIST_ITEM_TRANSITION = { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const }

/**
 * The HEADER's motion — the large title into the bar and back, the search
 * field growing out of the actions and back into them, and the panel
 * scrolling with them (measured off the Claude app, Dec 2026: ~300ms, quick
 * to start and long to settle). One curve and one duration, so the field,
 * the title and the sheet under them move as one.
 */
export const HEADER_MOTION_MS = 300
export const HEADER_EASE = "cubic-bezier(0.2, 0, 0, 1)"

/** `HEADER_EASE` as a function of time (0–1), for motion driven in JS. */
export function headerEase(t: number): number {
  return cubicBezier(0.2, 0, 0, 1, t)
}

/** A CSS cubic-bezier evaluated at time `t` (Newton, then bisection). */
function cubicBezier(x1: number, y1: number, x2: number, y2: number, t: number): number {
  if (t <= 0) return 0
  if (t >= 1) return 1
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const x = (u: number) => ((ax * u + bx) * u + cx) * u
  const dx = (u: number) => (3 * ax * u + 2 * bx) * u + cx
  let u = t
  for (let i = 0; i < 8; i++) {
    const e = x(u) - t
    if (Math.abs(e) < 1e-5) break
    const d = dx(u)
    if (Math.abs(d) < 1e-6) break
    u -= e / d
  }
  if (u < 0 || u > 1 || Math.abs(x(u) - t) > 1e-4) {
    let lo = 0
    let hi = 1
    u = t
    for (let i = 0; i < 30; i++) {
      if (x(u) < t) lo = u
      else hi = u
      u = (lo + hi) / 2
    }
  }
  return ((ay * u + by) * u + cy) * u
}

/**
 * Scroll `el` to `top` over `ms` on `HEADER_EASE`, writing `scrollTop` per
 * frame. The browser's smooth scroll has its own length and curve, so the
 * panel did not move with the title and the search field it was meant to
 * move with. A touch or a wheel on the panel stops it (the pilot's hand
 * wins). Returns a cancel.
 */
export function animateScrollTop(el: HTMLElement, top: number, ms = HEADER_MOTION_MS): () => void {
  const from = el.scrollTop
  const to = Math.max(0, Math.min(top, el.scrollHeight - el.clientHeight))
  if (Math.abs(to - from) < 1 || ms <= 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    el.scrollTop = to
    return () => {}
  }
  let raf = 0
  let start = -1
  const stop = () => {
    cancelAnimationFrame(raf)
    el.removeEventListener("touchstart", stop)
    el.removeEventListener("wheel", stop)
  }
  const step = (now: number) => {
    if (start < 0) start = now
    const t = Math.min(1, (now - start) / ms)
    el.scrollTop = from + (to - from) * headerEase(t)
    if (t < 1) raf = requestAnimationFrame(step)
    else stop()
  }
  el.addEventListener("touchstart", stop, { passive: true })
  el.addEventListener("wheel", stop, { passive: true })
  raf = requestAnimationFrame(step)
  return stop
}
