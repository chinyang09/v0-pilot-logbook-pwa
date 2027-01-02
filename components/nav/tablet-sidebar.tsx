"use client"

/** From 720px: the sidebar beside the page. */

import { useEffect, useRef, useLayoutEffect } from "react"
import { PUSH_MS, PUSH_EASE } from "@/hooks/use-push-shift"
import { slide } from "@/lib/layout/slide"
import { Surface } from "@/components/ui/surface"
import { useSidebar } from "@/hooks/use-sidebar-context"
import { onOpenOverlaySidebar } from "@/lib/layout/header-chrome"
import { SIDEBAR_INNER_WIDTH, SIDEBAR_MARGIN, EXPANDED_HEIGHT } from "./geometry"
import { SidebarNav, SIDEBAR_HEADER_HEIGHT, SidebarTopStrip } from "./sidebar-nav"

/**
 * The nav from 720px (the owner, Dec 2026, on an iPad: "it should have its
 * own proper drawer instead of an overlay. on the ipad there is no need for
 * any nav pill", and a video of the Claude app at each width): the sidebar
 * alone — no tab bar at the foot, no pill to morph out of. It sits BESIDE
 * the page: open, it pushes the panels across (`usePushedBy` → the shell's
 * spacer and `usePushShift`, on the same clock as this slide), and it stays
 * open while the pilot moves between pages, remembered across launches
 * (`useSidebar`). Too narrow for both panels beside it (below 920) the main
 * panel takes what is left (the shell's `oneBesideSidebar`). The header's
 * drawer button toggles it (`openOverlaySidebar`), and so does the toggle at
 * its own top. It slides in from the left on a transform; closed it is
 * hidden and inert.
 */
export function TabletSidebar({ pathname, prefersReducedMotion }: { pathname: string; prefersReducedMotion: boolean }) {
  const { isOpen: open, toggle } = useSidebar()
  useEffect(() => onOpenOverlaySidebar(toggle), [toggle])
  // It moves with the content it pushes, on the same clock (`slide`): as a CSS
  // transition beside the content's animation it set off frames later, and the
  // content ran ahead of it — over the closing sidebar, away from the opening
  // one (the owner's iPad, 28 Dec 2026).
  const panelRef = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(open)
  const sliding = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    if (wasOpen.current === open) return
    wasOpen.current = open
    const el = panelRef.current
    if (!el || prefersReducedMotion || typeof el.animate !== "function") return
    const away = -(SIDEBAR_INNER_WIDTH + SIDEBAR_MARGIN * 2)
    // From where it is DRAWN, one already on its way included.
    let from = open ? away : 0
    if (sliding.current?.playState === "running" || sliding.current?.playState === "paused") {
      from = new DOMMatrixReadOnly(getComputedStyle(el).transform).m41
    }
    sliding.current?.cancel()
    sliding.current = slide(
      el,
      [
        { transform: `translateX(${from}px)`, visibility: "visible" },
        { transform: `translateX(${open ? 0 : away}px)`, visibility: open ? "visible" : "hidden" },
      ],
      { duration: PUSH_MS, easing: PUSH_EASE },
    )
  }, [open, prefersReducedMotion])
  return (
    <div
      ref={panelRef}
      className="fixed z-[100]"
      inert={!open}
      aria-hidden={!open || undefined}
      style={{
        top: `calc(${SIDEBAR_MARGIN}px + var(--top-inset, env(safe-area-inset-top, 0px)) + var(--install-banner-height, 0px))`,
        left: SIDEBAR_MARGIN,
        width: SIDEBAR_INNER_WIDTH,
        height: EXPANDED_HEIGHT,
        transform: open ? "none" : `translateX(calc(-100% - ${SIDEBAR_MARGIN * 2}px))`,
        visibility: open ? "visible" : "hidden",
      }}
    >
      <Surface cornerRadius={20} className="h-full" contentClassName="h-full !overflow-hidden !flex !flex-col">
        {/* The nav fills the panel and the top strip floats over it, as in
            the phone's sidebar: the list scrolls under the sync state and the
            toggle. */}
        <div className="relative flex-1 min-h-0">
          <SidebarNav pathname={pathname} className="h-full" topInset={SIDEBAR_HEADER_HEIGHT} />
          <SidebarTopStrip onToggle={toggle} />
        </div>
      </Surface>
    </div>
  )
}
