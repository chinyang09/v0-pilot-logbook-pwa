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

import { usePushedBy } from "@/components/push-sidebar";
import { useIsDesktop } from "@/hooks/use-is-desktop";
import { usePushShift } from "@/hooks/use-push-shift";

export function useContentRegionStyle(ref: React.RefObject<HTMLElement | null>): {
  style: React.CSSProperties;
  isDesktop: boolean;
} {
  const isDesktop = useIsDesktop();
  // Travels with the content as the sidebar pushes it — on a transform, the
  // way the content area does (`usePushShift`), never a transitioned `left`.
  const pushedTo = usePushedBy();
  const pushedBy = usePushShift(ref, isDesktop ? pushedTo : 0);
  const style = useMemo<React.CSSProperties>(() => {
    return isDesktop
      ? {
          top: "calc(var(--install-banner-height) + var(--chrome-top))",
          bottom: "var(--chrome-bottom)",
          left: `calc(${pushedBy}px + var(--panel-gutter))`,
          right: "var(--panel-gutter)",
        }
      : { top: "var(--install-banner-height)", left: 0, right: 0, bottom: 0 };
  }, [isDesktop, pushedBy]);
  return { style, isDesktop };
}
