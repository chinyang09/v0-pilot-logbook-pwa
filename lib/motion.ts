/**
 * The app's shared motion vocabulary. Every curve and duration used for
 * interactive motion lives here so the whole UI moves the same way — don't
 * scatter new literals across components.
 *
 * THE RULES (the owner, Dec 2026):
 *
 * | | curve | length |
 * |---|---|---|
 * | a drawer or panel arriving (a sheet, a pushed page, a menu growing) | `PANEL_EASE` — cubic-bezier(0.22, 1, 0.36, 1) | `PANEL_MS` 240 (220–280) |
 * | a tap, a small shift, a button popping in | `TAP_EASE` — cubic-bezier(0.2, 0, 0, 1) | `TAP_MS` 140 (120–160) |
 * | anything LEAVING | the same curve | `EXIT_MS` 180 (150–200) — shorter, so what goes clears at once |
 *
 * No JS spring loops: a time-based animation is one of these tweens (framer
 * runs a tween on `transform` / `opacity` as a WAAPI animation where it can).
 * Animate `transform` and `opacity` only. Respect reduced motion.
 */
export const PANEL_EASE_CSS = "cubic-bezier(0.22, 1, 0.36, 1)"
export const PANEL_EASE = [0.22, 1, 0.36, 1] as const
export const PANEL_MS = 240
export const TAP_EASE_CSS = "cubic-bezier(0.2, 0, 0, 1)"
export const TAP_EASE = [0.2, 0, 0, 1] as const
export const TAP_MS = 140
export const EXIT_MS = 180

/** A panel's settle — swipe rows coming to rest, sheets, cards. (Was a spring.) */
export const SPRING = { type: "tween" as const, duration: PANEL_MS / 1000, ease: PANEL_EASE }

/** A panel or element leaving. */
export const EXIT = { type: "tween" as const, duration: EXIT_MS / 1000, ease: PANEL_EASE }

/** Small elements popping into view (swipe action buttons, menu tiles). (Was a spring.) */
export const POP_SPRING = { type: "tween" as const, duration: TAP_MS / 1000, ease: TAP_EASE }

/** Ease-out for a highlight or a size following its place. */
export const SETTLE_BEZIER = PANEL_EASE_CSS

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
export const LIST_ITEM_TRANSITION = { duration: EXIT_MS / 1000, ease: PANEL_EASE }

/**
 * The HEADER's motion — the large title settling into the bar or back, the
 * search field growing out of its button and back into it, and the panel
 * scrolling with them. One curve and one duration, so the field, the title
 * and the sheet under them move as one: the panel rule (it was the Claude
 * app's measured ~300ms on cubic-bezier(0.2, 0, 0, 1)).
 */
export const HEADER_MOTION_MS = 260
export const HEADER_EASE = PANEL_EASE_CSS

/** `HEADER_EASE` as a function of time (0–1), for motion driven in JS. */
export function headerEase(t: number): number {
  return cubicBezier(0.22, 1, 0.36, 1, t)
}

/** `TAP_EASE` as a function of time (0–1), for keyframes sampled in JS. */
export function tapEase(t: number): number {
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
