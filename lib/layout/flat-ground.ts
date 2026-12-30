"use client"

/**
 * A panel whose page is a MENU or a FORM: tiles straight on the header band's
 * colour, no sheet under it (the owner, 30 Dec 2026, on the Claude app's own
 * settings: "reconstruct the looks like for like"). The shell draws the sheet's
 * rounded mouth over every panel, so it is told not to over this one —
 * `html[data-flat-*]`, read by `.sheet-corners` in globals.css.
 */

import { useLayoutEffect } from "react"

const held = { main: 0, detail: 0 }

export function useFlatGround(slot: "main" | "detail", flat = true) {
  useLayoutEffect(() => {
    if (!flat) return
    const attr = `data-flat-${slot}`
    if (++held[slot] === 1) document.documentElement.setAttribute(attr, "")
    return () => {
      if (--held[slot] === 0) document.documentElement.removeAttribute(attr)
    }
  }, [slot, flat])
}
