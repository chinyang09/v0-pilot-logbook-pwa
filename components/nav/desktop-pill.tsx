"use client"

/** The nav pill in the header row (retired: `TOP_NAV`). */

import type React from "react"
import { useState, useEffect, useRef, useCallback } from "react"
import { cn } from "@/lib/utils"
import { Surface } from "@/components/ui/surface"
import type { NavTab } from "@/types/db/stores.types"
import { MORPH_DUR, MORPH_LEAD, SIDEBAR_MARGIN, PILL_TOP, SIDEBAR_INNER_WIDTH, EXPANDED_HEIGHT, PILL_HEIGHT } from "./geometry"
import { useMorphPhase, morphTransition } from "./morph"
import { PillBarContent } from "./pill-bar"
import { SidebarNav, SIDEBAR_HEADER_HEIGHT, SidebarTopStrip } from "./sidebar-nav"

/**
 * The pill's natural (content) width in px — measured, because `width: auto`
 * CANNOT be transitioned.
 *
 * `width` rides in the same transition group as `left`/`transform` so the pill
 * resizes WHILE it moves. With `auto` as the pill endpoint there is nothing to
 * interpolate from or to, so the width snapped on the morph's first frame: the
 * pill visibly shrank to its final size before it had moved anywhere, which
 * read as "resize, then move" instead of one motion. A px value at BOTH ends is
 * the whole fix.
 *
 * Measured off the element itself while it is still `auto`, in the
 * ResizeObserver's first callback (so no `setState` sits in an effect body).
 * Once a width is stored the observer disconnects — the element is then sized
 * by us, so there is nothing left to measure. It is released back to `auto` for
 * a frame and re-measured whenever `revision` (the tab set) changes.
 *
 * `canMeasure` must be false unless the element is currently in PILL shape,
 * otherwise the sidebar's width gets stored as the pill's.
 */
function usePillWidth(
  ref: React.RefObject<HTMLElement | null>,
  revision: string,
  canMeasure: boolean,
): number | null {
  const [measured, setMeasured] = useState<{ revision: string; width: number } | null>(null)
  const width = measured?.revision === revision ? measured.width : null

  useEffect(() => {
    const el = ref.current
    if (!el || width !== null || !canMeasure) return
    const ro = new ResizeObserver(() => {
      const w = el.getBoundingClientRect().width
      if (w > 0) setMeasured({ revision, width: Math.round(w) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref, revision, width, canMeasure])

  // A viewport change can change the natural width (the pill is shrink-to-fit
  // inside it), so drop the stored value and let the observer above take a
  // fresh one. Only while settled as a pill — dropping it mid-morph would
  // leave `auto` as an endpoint again, which is the very thing this avoids.
  useEffect(() => {
    if (!canMeasure) return
    const onResize = () => setMeasured(null)
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [canMeasure])

  return width
}

export function DesktopPillMorph({
  tabs,
  pathname,
  sidebarOpen,
  onToggleSidebar,
  prefersReducedMotion,
}: {
  tabs: readonly NavTab[]
  pathname: string
  sidebarOpen: boolean
  onToggleSidebar: () => void
  prefersReducedMotion: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const DUR = prefersReducedMotion ? 0 : MORPH_DUR
  const LEAD = prefersReducedMotion ? 0 : MORPH_LEAD
  const TOTAL = DUR + LEAD

  const { phase, advancePhase, isSidebarShape } = useMorphPhase(sidebarOpen, TOTAL)

  // Settle the phase the instant the morph visually finishes — i.e. when the
  // LAST (delayed) property's transition ends — so the content becomes
  // interactive immediately rather than ~80ms later via the fallback timer
  // (that gap dropped sidebar taps). Keyed to the delayed property so the
  // delayed group is never cut short.
  const handleTransitionEnd = useCallback(
    (e: React.TransitionEvent) => {
      if (e.target !== ref.current) return
      const last = phase === "opening" ? "height" : phase === "closing" ? "transform" : null
      if (last && e.propertyName === last) advancePhase()
    },
    [phase, advancePhase],
  )

  // A px endpoint for the pill so `width` actually interpolates alongside
  // `left`/`transform` instead of snapping (see usePillWidth).
  const pillWidth = usePillWidth(ref, tabs.join(","), phase === "pill")

  // The header's title regions keep clear of the pill while it sits in their
  // row, so they need its width (`.header-regions` in globals.css).
  useEffect(() => {
    if (pillWidth != null) document.documentElement.style.setProperty("--nav-pill-w", `${pillWidth}px`)
  }, [pillWidth])

  const transition = morphTransition(phase, DUR, LEAD, "top, left, transform, width")
  // Reveal the sidebar list in lock-step with the growing/shrinking HEIGHT
  // (drawer clip), not on its own opacity timeline — otherwise the list fades
  // while the panel is still resizing and you see two separate motions. Height
  // is delayed by LEAD on open, leads (delay 0) on close.
  const heightDelay = phase === "opening" ? LEAD : 0
  const contentTransition =
    phase === "opening" || phase === "closing"
      ? `opacity ${DUR}ms ease ${heightDelay}ms`
      : "opacity 200ms ease"

  const style: React.CSSProperties = {
    top: isSidebarShape
      ? `calc(${SIDEBAR_MARGIN}px + var(--top-inset, env(safe-area-inset-top, 0px)) + var(--install-banner-height, 0px))`
      : `calc(${PILL_TOP}px + var(--top-inset, env(safe-area-inset-top, 0px)) + var(--install-banner-height, 0px))`,
    left: isSidebarShape ? SIDEBAR_MARGIN : "50%",
    transform: isSidebarShape ? "translateX(0)" : "translateX(-50%)",
    width: isSidebarShape ? SIDEBAR_INNER_WIDTH : (pillWidth ?? "auto"),
    height: isSidebarShape ? EXPANDED_HEIGHT : PILL_HEIGHT,
    transition,
  }

  return (
    <div
      ref={ref}
      className="fixed z-[100]"
      style={style}
      onTransitionEnd={handleTransitionEnd}
    >
        <Surface
          cornerRadius={isSidebarShape ? 20 : 22}
          className="h-full"
          contentClassName="h-full !overflow-hidden !flex !flex-col"
        >
          {/* Pill bar — always visible */}
          <div
            className={cn("flex-shrink-0", phase !== "pill" && "nav-stowed")}
            style={{
              // Only show the (horizontal) pill content once fully settled as a
              // pill — mid-morph the container is the wrong shape so the tabs look
              // squished. Collapsed to 0 height + non-interactive otherwise.
              opacity: phase === "pill" ? 1 : 0,
              height: phase === "pill" ? PILL_HEIGHT : 0,
              transition: "opacity 0.2s ease",
            }}
          >
            <PillBarContent
              tabs={tabs}
              pathname={pathname}
              mode="desktop"
              onToggleSidebar={onToggleSidebar}
            />
          </div>

          {/* Sidebar header + nav — visible when expanded */}
          <div
            className={cn("flex flex-col flex-1 min-h-0", !isSidebarShape && "nav-stowed")}
            style={{
              // The vertical sidebar list isn't "squished" mid-morph (it's just
              // clipped by the growing height, like a drawer), so keep it visible
              // AND interactive for the whole open span. Gating it on the settled
              // phase left a brief dead window that dropped sidebar taps. Its
              // opacity is timed to the height so reveal + growth are one motion.
              opacity: isSidebarShape ? 1 : 0,
              transition: contentTransition,
            }}
          >
            {/* The nav fills the panel and the header floats over it, so the
                list scrolls UNDER the toggle and sync icons rather than
                stopping short of them. The icons stay hit-testable; the strip
                between them does not swallow scrolls (pointer-events-none on
                the bar, re-enabled on the controls). */}
            <div className="relative flex-1 min-h-0">
              <SidebarNav
                pathname={pathname}
                className="h-full"
                topInset={SIDEBAR_HEADER_HEIGHT}
              />
              <SidebarTopStrip onToggle={onToggleSidebar} />
            </div>
          </div>
        </Surface>
    </div>
  )
}
