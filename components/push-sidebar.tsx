"use client"

import { useSidebar } from "@/hooks/use-sidebar-context"
import { useDesktopPill } from "@/hooks/use-is-desktop"
import { SIDEBAR_WIDTH_PX as SIDEBAR_WIDTH } from "@/lib/layout/panel-widths"

/** How far the open sidebar pushes the content: its width, or nothing. */
export function usePushedBy(): number {
  const { isOpen } = useSidebar()
  const canPush = useDesktopPill()
  return isOpen && canPush ? SIDEBAR_WIDTH : 0
}

/**
 * Push sidebar spacer — an invisible flex child as wide as the content is
 * pushed. It does NOT animate its width (a layout of the whole app per
 * frame): the shell lays it out at `width` (from `usePushShift`, which holds
 * the old width through an opening slide) and the content area beside it
 * slides on a transform.
 *
 * Gated on the DESKTOP-PILL breakpoint (>= 1120px), because that's the only
 * tier where the sidebar UI (the pill↔sidebar morph) exists. Gating on the
 * narrower >=920 tier reserved a 199px phantom column on iPad-sized windows:
 * the persisted sidebar-open state pushed content right while the nav was the
 * bottom mobile pill and nothing rendered in the gap.
 */
export function PushSidebar({ width }: { width: number }) {
  return <div className="h-full flex-shrink-0" style={{ width }} />
}
