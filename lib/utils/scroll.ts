/**
 * Smoothly scroll an element's content back to the top (ease-out cubic).
 */
export function smoothScrollElementToTop(el: HTMLElement, duration = 300): void {
  const start = el.scrollTop
  if (start <= 0) return
  const startTime = performance.now()
  const tick = (now: number) => {
    // A frame's time is its start: before `startTime` when asked for mid-frame.
    const progress = Math.max(0, Math.min((now - startTime) / duration, 1))
    const ease = 1 - Math.pow(1 - progress, 3)
    el.scrollTop = start * (1 - ease)
    if (progress < 1) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/**
 * Find the scroll container the user is actually looking at within `root`.
 *
 * `root` can hold several stacked scroll containers (the keep-alive page stack):
 * inactive pages stay mounted as `visibility:hidden` and keep their `scrollTop`,
 * so a naive "first with scrollTop > 0" could lock onto a hidden page. We skip
 * anything that is not currently visible and prefer the first scrolled one,
 * falling back to the first visible candidate.
 */
export function findVisibleScrollTarget(root: ParentNode): HTMLElement | null {
  const candidates = root.querySelectorAll<HTMLElement>(
    "[data-scroll-container], .overflow-y-auto, .overflow-auto",
  )
  let fallback: HTMLElement | null = null
  for (const el of candidates) {
    if (el.getClientRects().length === 0) continue
    if (getComputedStyle(el).visibility === "hidden") continue
    if (el.scrollTop > 0) return el
    if (!fallback) fallback = el
  }
  return fallback
}

/**
 * Where "the top" is for a scroller: sent before the header tap or a repeat
 * tap on the current tab scrolls it home. A list whose top is not where the
 * pilot wants to go — the logbook, with the furthest PLANNED flight above
 * today — takes the event (`preventDefault`) and goes to today instead, as
 * iOS Calendar and Google Calendar do (design audit, Dec 2026).
 */
export const SCROLL_HOME_EVENT = "scroll-home"

export function scrollHome(el: HTMLElement): void {
  const event = new CustomEvent(SCROLL_HOME_EVENT, { bubbles: true, cancelable: true })
  if (!el.dispatchEvent(event)) return
  smoothScrollElementToTop(el)
}

/**
 * A tap on the tab already chosen (the nav's own `window` event). On iOS and
 * in Material that goes back to the tab's first screen, then scrolls it home;
 * it used to do nothing (design audit, Dec 2026). The shell answers it
 * (`desktop-layout.tsx`).
 */
export const TAB_RESELECT_EVENT = "nav-tab-reselect"
