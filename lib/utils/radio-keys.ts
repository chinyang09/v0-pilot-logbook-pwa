import type { KeyboardEvent } from "react"

/**
 * The arrow keys inside a `role="radiogroup"`, whose chosen one alone is a tab
 * stop. They move the focus and choose nothing: a flight's type takes its hours
 * off as it changes, so that waits for Space or Enter.
 */
export function moveBetweenRadios(e: KeyboardEvent<HTMLElement>): void {
  const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
  if (!by) return
  const radios = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')]
  const at = radios.indexOf(document.activeElement as HTMLElement)
  if (at < 0) return
  e.preventDefault()
  radios[(at + by + radios.length) % radios.length].focus()
}
