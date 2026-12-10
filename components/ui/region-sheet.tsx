"use client";

/**
 * The bounds of a full-screen surface over the CONTENT region (the signature
 * pad). The form sheet that lived here went once every record opened in the
 * detail panel instead.
 *
 * "Full screen" means the content region, not `inset-0`. On a phone they are
 * the same thing; on a tablet the sidebar and the nav pill draw above the
 * panels, so an `inset-0` surface sat BEHIND them with its top unreachable.
 * It takes the main panel plus the detail panel instead, stepped across by
 * the sidebar only while the sidebar is actually PUSHING (below 1120 it
 * overlays full-width panels, so the region has not moved).
 */

import { useMemo } from "react";

import { useDesktopPill, useIsDesktop } from "@/hooks/use-is-desktop";
import { useSidebar } from "@/hooks/use-sidebar-context";
import { SIDEBAR_WIDTH_PX } from "@/lib/layout/panel-widths";

export function useContentRegionStyle(): {
  style: React.CSSProperties;
  isDesktop: boolean;
} {
  const isDesktop = useIsDesktop();
  const canPushSidebar = useDesktopPill();
  const { isOpen: sidebarOpen } = useSidebar();
  const style = useMemo<React.CSSProperties>(() => {
    const pushedBy = canPushSidebar && sidebarOpen ? SIDEBAR_WIDTH_PX : 0;
    return isDesktop
      ? {
          top: "calc(var(--install-banner-height) + var(--chrome-top))",
          bottom: "var(--chrome-bottom)",
          left: `calc(${pushedBy}px + var(--panel-gutter))`,
          right: "var(--panel-gutter)",
          // Travels with the content as the sidebar pushes it, rather than
          // snapping across after it (PushSidebar's own transition).
          transition: "left 200ms cubic-bezier(0.25, 0.1, 0.25, 1)",
        }
      : { top: "var(--install-banner-height)", left: 0, right: 0, bottom: 0 };
  }, [isDesktop, canPushSidebar, sidebarOpen]);
  return { style, isDesktop };
}
