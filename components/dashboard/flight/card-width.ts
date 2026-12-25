"use client"

/**
 * The open card's content width, px — measured by the card itself
 * (`CardShell`), so its body and the dots at its foot lay out alike. The
 * card is as wide as the deck's grid, which is not the screen: a flight open
 * beside it, the sidebar and the iPad's split all narrow it (it was the
 * screen's width, and two legs were drawn over each other in room for one —
 * the owner's recording, 22 Dec 2026).
 */

import * as React from "react"

let width: number | null = null
const listeners = new Set<() => void>()
const set = (w: number | null) => {
  if (w === width) return
  width = w
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** Null until the card has been measured. */
export const useCardWidth = (): number | null => React.useSyncExternalStore(subscribe, () => width, () => null)

/** The card reports its width while it is on screen, before its first paint. */
export function useMeasuredCard(): React.RefObject<HTMLDivElement | null> {
  const ref = React.useRef<HTMLDivElement | null>(null)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const s = getComputedStyle(el)
      set(Math.round(el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => {
      ro.disconnect()
      set(null)
    }
  }, [])
  return ref
}
