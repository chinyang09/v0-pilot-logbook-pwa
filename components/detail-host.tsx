"use client"

/**
 * One detail, two places. Beside its list on a wide screen the open record
 * sits in the detail PANEL; on a phone, in the overlay over the list. Those
 * were two copies in the tree, so turning a phone sideways — or back — built
 * the record again and lost whatever was in the middle of happening on it: a
 * photo being read, the times waiting to be checked, a signature half drawn
 * (Dec 2026). The MCDU is photographed and a captain signs with the phone
 * turned, which is exactly when it was lost.
 *
 * So the record is rendered ONCE, into a box of its own (`useDetailHost`,
 * a portal), and the place that shows it (`DetailSlot`) puts that box inside
 * itself. A turn moves the box; React never hears of it.
 *
 * The slot must come BEFORE the portal in the tree: layout effects run in tree
 * order, so the record's own find themselves in the page.
 */

import { useLayoutEffect, useRef, useState } from "react"

/**
 * How far down each scroller in the record is, written as it scrolls: taken
 * out of the page a box forgets, and by the time a turn is heard of the
 * phone's overlay is already hidden and reads 0.
 */
const depths = new WeakMap<Element, number>()
const SCROLLERS = ".overflow-y-auto, .overflow-auto"

/** The box the record is rendered into; null on the server. */
export function useDetailHost(): HTMLDivElement | null {
  const [host] = useState(() => {
    if (typeof document === "undefined") return null
    const el = document.createElement("div")
    el.className = "h-full"
    // Scroll events do not bubble; they are captured.
    el.addEventListener(
      "scroll",
      (e) => {
        const s = e.target as Element
        if (s.matches?.(SCROLLERS)) depths.set(s, s.scrollTop)
      },
      { capture: true, passive: true },
    )
    return el
  })
  return host
}

export function DetailSlot({ host }: { host: HTMLElement | null }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!host || !el) return
    el.appendChild(host)
    for (const s of host.querySelectorAll(SCROLLERS)) {
      const top = depths.get(s)
      if (top) s.scrollTop = top
    }
    return () => host.remove()
  }, [host])
  return <div ref={ref} className="h-full" />
}
