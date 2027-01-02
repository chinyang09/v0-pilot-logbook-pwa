"use client"

/** A phone's tab bar, and the sidebar it grows into over the page. */

import type React from "react"
import { useRef, useState, useCallback, useEffect } from "react"
import { useRouter } from "next/navigation"
import { cn } from "@/lib/utils"
import { MODAL_SCRIM } from "@/components/ui/chrome-overlays"
import { PANEL_MS, PANEL_EASE_CSS, MORPH_EASE } from "@/lib/motion"
import { Surface } from "@/components/ui/surface"
import { setOverlaySidebarOpen } from "@/lib/layout/panel-mode"
import { useBackDismiss } from "@/hooks/use-back-dismiss"
import { onOpenOverlaySidebar } from "@/lib/layout/header-chrome"
import type { NavTab } from "@/types/db/stores.types"
import {
  MORPH_DUR,
  MORPH_LEAD,
  NAV_BOTTOM_OFFSET,
  SIDEBAR_MARGIN,
  SIDEBAR_INNER_WIDTH,
  MOBILE_PILL_WIDTH,
  EXPANDED_HEIGHT,
  MOBILE_PILL_HEIGHT,
  MOBILE_PILL_RADIUS,
} from "./geometry"
import { useMorphPhase, morphTransition } from "./morph"
import { PillBarContent } from "./pill-bar"
import { SidebarNav, SIDEBAR_HEADER_HEIGHT, SidebarTopStrip } from "./sidebar-nav"

/**
 * The mobile sidebar's backdrop is a PROGRESSIVE DARKEN — no blur.
 *
 * It used to be three stacked `backdrop-filter` layers (4 / 10 / 20px, each
 * narrower than the last) making a real ramp of radii, and the reasoning for
 * that construction still holds optically. What it does not survive is the
 * cost: a `backdrop-filter` is a readback of everything behind the element
 * plus a separable blur, re-rasterised whenever the backdrop OR the geometry
 * changes — and this fires during the one 300ms window where the panel beside
 * it is animating `left`, `width` and `height`, on the surface a phone user
 * touches most. Three of them, full screen height.
 *
 * A gradient costs one paint and nothing else, and fading it is a composited
 * opacity. The depth cue moves from "how blurred" to "how dark", which is what
 * the bottom edge treatment has always used and what most native apps use
 * during an active transition.
 *
 * It is ONE element, not two: the flat scrim is the gradient's own
 * `background-color` (from `MODAL_SCRIM`) and the ramp is its
 * `background-image`, so the whole backdrop is a single composited layer that
 * also takes the dismissing tap.
 */
const SIDEBAR_BACKDROP_RAMP =
  "linear-gradient(to right, var(--sidebar-scrim) 0%, transparent 58%)"

export function MobilePillMorph({
  tabs,
  pathname,
  prefersReducedMotion,
}: {
  tabs: readonly NavTab[]
  pathname: string
  prefersReducedMotion: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const router = useRouter()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const openSidebar = useCallback(() => setSidebarOpen(true), [])
  // The header's drawer button asks for it (`openOverlaySidebar`).
  useEffect(() => onOpenOverlaySidebar(openSidebar), [openSidebar])
  const DUR = prefersReducedMotion ? 0 : MORPH_DUR
  const LEAD = prefersReducedMotion ? 0 : MORPH_LEAD
  const TOTAL = DUR + LEAD

  const { phase, advancePhase, isSidebarShape } = useMorphPhase(sidebarOpen, TOTAL)

  /**
   * The system BACK gesture closes the sidebar instead of navigating out from
   * under it. On Android that swipe is a history back, and with nothing of ours
   * on the stack it took the router to the previous page while the sidebar
   * stayed open over the top of it.
   *
   * Every other close goes through `dismissSidebar` too, so there is one path.
   */
  const dismissSidebar = useBackDismiss(sidebarOpen, () => setSidebarOpen(false))

  // The shell's header steps out of the way while this is up (see
  // `setOverlaySidebarOpen`); cleared on unmount, when the desktop pill
  // takes over at 1120px.
  useEffect(() => {
    setOverlaySidebarOpen(sidebarOpen)
    return () => setOverlaySidebarOpen(false)
  }, [sidebarOpen])

  /**
   * A tap on a nav item has to release the marker BEFORE it navigates.
   *
   * This is the hazard `useBackDismiss` is built around, and the sidebar is the
   * worst case for it: the items are `<Link>`s, so left alone they push the new
   * route on top of our marker and the marker is then a duplicate entry for the
   * page you just left — one back press that visibly does nothing. Popping it
   * afterwards is no better, because `back()` is queued and would undo the
   * navigation instead.
   *
   * So the click is intercepted once, here, rather than in each item: cancel
   * the Link's own navigation and hand the push to `dismiss` as its follow-up,
   * which runs it after the marker is provably gone.
   */
  const onSidebarNavCapture = useCallback(
    (e: React.MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("[data-nav-link]")
      const href = link?.getAttribute("href")
      if (!href) return
      // Let the browser handle anything that isn't a plain left-click open.
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      dismissSidebar(() => router.push(href, { scroll: false }))
    },
    [dismissSidebar, router],
  )

  // Close on route change — a navigation from anywhere else (a deep link, the
  // bottom pill) should not leave the panel up.
  useEffect(() => {
    setSidebarOpen(false)
  }, [pathname])

  // Escape is the keyboard half of the back gesture (an iPad or a Chromebook
  // with a keyboard). Without it the overlay could only be closed by pointer.
  useEffect(() => {
    if (!sidebarOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) dismissSidebar()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [sidebarOpen, dismissSidebar])

  // Settle the phase the instant the morph visually finishes (see desktop), so
  // the sidebar content becomes interactive immediately instead of ~80ms later.
  const handleTransitionEnd = useCallback(
    (e: React.TransitionEvent) => {
      if (e.target !== ref.current) return
      const last = phase === "opening" ? "height" : phase === "closing" ? "transform" : null
      if (last && e.propertyName === last) advancePhase()
    },
    [phase, advancePhase],
  )

  // Mobile morph — always bottom-anchored. pill: bottom-centre, measured pill
  // width, pill height. opening/closing: height and position+width morph in a sequenced
  // overlap (bottom-anchored, so it grows upward). On CLOSE the height collapses
  // almost fully (LEAD) before position+width move into the pill. sidebar:
  // full height, bottom-left. In the pill state only `transform` animates.
  const transition =
    phase === "pill"
      ? `transform ${prefersReducedMotion ? 0 : PANEL_MS}ms ${PANEL_EASE_CSS}`
      : morphTransition(phase, DUR, LEAD, "left, transform, width")
  // Sidebar content reveal timed to the height (drawer), so growth + reveal are
  // one motion instead of the list fading while the panel is still expanding.
  const heightDelay = phase === "opening" ? LEAD : 0
  const contentTransition =
    phase === "opening" || phase === "closing"
      ? `opacity ${DUR}ms ease ${heightDelay}ms`
      : "opacity 200ms ease"

  const style: React.CSSProperties = {
    position: "fixed" as const,
    bottom: NAV_BOTTOM_OFFSET,
    left: isSidebarShape ? SIDEBAR_MARGIN : "50%",
    transform: isSidebarShape
      ? "translateX(0)"
      // NEVER hidden. It used to slide away on scroll, which meant the primary
      // navigation of the app was missing exactly when you had been reading for
      // a while and wanted to go somewhere else — and it came back on a scroll
      // UP, so getting it required a gesture that also moved the content.
      : "translateX(-50%)",
    // The bottom bar spans the screen the way a flight card does — the
    // viewport less the panel gutter either side — so it is the same SHARE of
    // the screen on every phone, its tabs spread evenly across it, up to 25rem
    // (an iPad in portrait keeps a bar, not a slab). It used to shrink to its
    // content (330px everywhere), which is a different proportion of every
    // screen: most of a 375px window, less of a 412px one.
    // A `calc()` is a length CSS can interpolate against the sidebar's px
    // width, so the morph still moves width with position — only `auto` could
    // not (see usePillWidth, which the desktop pill still needs).
    width: isSidebarShape ? SIDEBAR_INNER_WIDTH : MOBILE_PILL_WIDTH,
    height: isSidebarShape ? EXPANDED_HEIGHT : MOBILE_PILL_HEIGHT,
    transition,
  }

  return (
    <>
      {/* Backdrop — a flat scrim with a darker ramp against the sidebar's edge,
          in ONE element (see SIDEBAR_BACKDROP_RAMP). It rides the MORPH's own
          clock, so the veil arrives with the panel: it is a gradient, so
          fading it is a composited opacity and there is no reason to settle it
          early the way the old blur stack had to. */}
      <div
        className={cn("fixed inset-0 z-[58]", MODAL_SCRIM)}
        style={{
          backgroundImage: SIDEBAR_BACKDROP_RAMP,
          opacity: sidebarOpen ? 1 : 0,
          pointerEvents: sidebarOpen ? "auto" : "none",
          transition: `opacity ${TOTAL}ms ${MORPH_EASE}`,
        }}
        onClick={() => dismissSidebar()}
      />

      <div
        ref={ref}
        className="z-[100]"
        style={style}
        onTransitionEnd={handleTransitionEnd}
      >
        <Surface
          cornerRadius={isSidebarShape ? 20 : MOBILE_PILL_RADIUS}
          className="h-full"
          contentClassName="h-full !overflow-hidden !flex !flex-col"
        >
          {/* Pill bar — visible when collapsed */}
          <div
            className={cn("flex-shrink-0", phase !== "pill" && "nav-stowed")}
            style={{
              // Only show the (horizontal) pill content once fully settled as a
              // pill — mid-morph the container is the wrong shape so the tabs look
              // squished. Collapsed to 0 height + non-interactive otherwise.
              opacity: phase === "pill" ? 1 : 0,
              height: phase === "pill" ? MOBILE_PILL_HEIGHT : 0,
              transition: "opacity 0.2s ease",
            }}
          >
            <PillBarContent
              tabs={tabs}
              pathname={pathname}
              mode="mobile"
              onToggleSidebar={openSidebar}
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
            {/* Same arrangement as the desktop sidebar: the nav fills the
                panel and the toggle + sync strip FLOATS over it, so the list
                scrolls under the icons rather than starting below them. This
                branch used to lay the strip out as an ordinary row, which is
                why the scroll-under only ever worked on desktop — on a phone
                the list simply stopped at the icons. */}
            <div className="relative flex-1 min-h-0" onClickCapture={onSidebarNavCapture}>
              <SidebarNav
                pathname={pathname}
                className="h-full"
                topInset={SIDEBAR_HEADER_HEIGHT}
              />
              <SidebarTopStrip onToggle={() => dismissSidebar()} />
            </div>
          </div>
        </Surface>
      </div>
    </>
  )
}
