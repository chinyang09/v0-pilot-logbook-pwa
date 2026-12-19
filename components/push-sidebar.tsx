"use client"

import { useSidebar } from "@/hooks/use-sidebar-context"
import { useDesktopPill, useIsDesktop } from "@/hooks/use-is-desktop"
import { SIDEBAR_WIDTH_PX as SIDEBAR_WIDTH } from "@/lib/layout/panel-widths"

/** How far the open sidebar pushes the content: its width, or nothing. */
export function usePushedBy(): number {
  const { isOpen } = useSidebar()
  const topNav = useDesktopPill()
  // The tablet's sidebar pushes from 720px (`TabletSidebar`); the retired
  // top nav's did from 1120.
  const pushes = useIsDesktop()
  return isOpen && (topNav || pushes) ? SIDEBAR_WIDTH : 0
}

/**
 * Push sidebar spacer — an invisible flex child as wide as the content is
 * pushed. It does NOT animate its width (a layout of the whole app per
 * frame): the shell lays it out at `width` (from `usePushShift`, which holds
 * the old width through an opening slide) and the content area beside it
 * slides on a transform.
 *
 * Gated on where a sidebar that pushes is drawn: the tablet's from 720px
 * (`TabletSidebar`), the retired top nav's from 1120. (Gated on 920 while
 * only the bottom pill was drawn there, it once reserved a 199px phantom
 * column with nothing in it.)
 */
export function PushSidebar({ width }: { width: number }) {
  return <div className="h-full flex-shrink-0" style={{ width }} />
}
