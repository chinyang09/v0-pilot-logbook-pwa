"use client"

import { useDesktopPill, useIsDesktop } from "@/hooks/use-is-desktop"
import { useIsHeaderless, useIsMainPanelFullWidth } from "@/lib/layout/panel-mode"

/**
 * Whether the shell is drawing NO header band right now — the Flight Deck
 * where the nav is at the bottom (a phone, and a tablet under 1120px while no
 * detail panel is open). The shell hides its header by it, and the bottom bar
 * keeps the drawer button by it: with no header there is no top-left slot for
 * the drawer to live in.
 */
export function useShellHeaderless(): boolean {
  const isDesktop = useIsDesktop()
  const desktopPill = useDesktopPill()
  const mainFullWidth = useIsMainPanelFullWidth()
  return useIsHeaderless() && (!isDesktop || (!desktopPill && mainFullWidth))
}
