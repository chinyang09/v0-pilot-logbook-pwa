"use client"

/**
 * A panel whose page is a MENU or a FORM: tiles straight on the header band's
 * colour, no sheet under it (the owner, 30 Dec 2026, on the Claude app's own
 * settings: "reconstruct the looks like for like"). The shell draws the sheet's
 * rounded mouth over every panel, so it is told not to over this one —
 * `html[data-flat-*]`, read by `.sheet-corners` in globals.css.
 *
 * Only while the page is ON SCREEN: Aircraft, Airports and Crew stay mounted
 * behind every other page, and held for as long as they were mounted, one visit
 * to any of them gave the Flight Deck, the Logbook and the brief a flat page's
 * mouth for the rest of the session (the owner, 30 Dec 2026).
 */

import { useCallback, useLayoutEffect, useRef } from "react"
import { usePageHiddenRef } from "@/hooks/use-page-active"

const held = { main: 0, detail: 0 }

export function useFlatGround(slot: "main" | "detail", flat = true) {
  const holding = useRef(false)
  const hold = useCallback(
    (on: boolean) => {
      if (on === holding.current) return
      holding.current = on
      held[slot] += on ? 1 : -1
      document.documentElement.toggleAttribute(`data-flat-${slot}`, held[slot] > 0)
    },
    [slot]
  )
  const hiddenRef = usePageHiddenRef((hidden) => hold(flat && !hidden))
  useLayoutEffect(() => {
    hold(flat && !hiddenRef.current)
    return () => hold(false)
  }, [flat, hold, hiddenRef])
}
