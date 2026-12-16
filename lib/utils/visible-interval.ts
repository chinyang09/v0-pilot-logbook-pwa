/**
 * `setInterval` that runs only while the app is ON SCREEN.
 *
 * A hidden page's timers keep firing: Chrome slows them to about once a
 * minute and an installed Android app keeps running behind the home screen,
 * so every "every few minutes, if visible" check still woke the app — and the
 * Flight Deck's minute clock redrew the whole deck — for as long as it sat in
 * the background. Here the interval is CLEARED when the page is hidden and
 * started again when it comes back, so nothing wakes at all. What should run
 * on return (a check missed while away) is the caller's own
 * `visibilitychange` handler, as before. Returns the stop.
 */
export function everyWhileVisible(fn: () => void, ms: number): () => void {
  if (typeof document === "undefined") return () => {}
  let timer = 0
  const sync = () => {
    const visible = document.visibilityState === "visible"
    if (visible && !timer) timer = window.setInterval(fn, ms)
    else if (!visible && timer) {
      window.clearInterval(timer)
      timer = 0
    }
  }
  sync()
  document.addEventListener("visibilitychange", sync)
  return () => {
    document.removeEventListener("visibilitychange", sync)
    if (timer) window.clearInterval(timer)
    timer = 0
  }
}
