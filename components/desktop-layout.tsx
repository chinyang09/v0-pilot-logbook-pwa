"use client"

import type React from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { FreezeDetailPanel, useDetailContent, useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop, useDesktopPill, useHydrated, useSplitBesideSidebar } from "@/hooks/use-is-desktop"
import { useSidebar } from "@/hooks/use-sidebar-context"
import type { ImperativePanelHandle } from "react-resizable-panels"
import { SINGLE_MONTH_PX, DUAL_MONTH_PX, DETAIL_MIN_PX, SIDE_CALENDAR_PX } from "@/lib/layout/panel-widths"
import { consumeUAVisualTransition, isPageTransitionRunning, peekUAVisualTransition, snapshotLeavingHeader } from "@/lib/layout/page-transition"
import { setDetailOverlayCovers, setPanelDualMonth, setPanelSideCalendar, useDesktopDetailCloseHandler, useIsMainPanelFullWidth, useIsOverlaySidebarOpen } from "@/lib/layout/panel-mode"
import { HeaderLeading } from "@/components/header-leading"
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable"
import { FlightForm } from "@/components/flight-form"
import { LogbookDutyPanel } from "@/components/roster/logbook-duty-panel"
import { DUTY_KEY_PREFIX } from "@/lib/utils/logbook-rows"
import { useRef, useCallback, useEffect, useLayoutEffect, useState } from "react"
import { ChevronLeft, X } from "lucide-react"
import { HeaderIconButton } from "@/components/ui/header-controls"
import { cn } from "@/lib/utils"
import { NavPill } from "@/components/nav-pill"
import { BottomEdgeBlur } from "@/components/bottom-edge-blur"
import { ChromeBand, SheetCorners } from "@/components/ui/chrome-overlays"
import { TabSlideSheet } from "@/components/tab-slide-sheet"
import { HeaderTitle } from "@/components/header-title"
import { PushSidebar, usePushedBy } from "@/components/push-sidebar"
import { usePushShift } from "@/hooks/use-push-shift"
import { PWAInstallPrompt } from "@/components/pwa-install-prompt"
import { usePageActions } from "@/hooks/use-page-actions"
import { mutate } from "swr"
import { CACHE_KEYS } from "@/hooks/data"
import { syncService } from "@/lib/sync"
import { findVisibleScrollTarget, scrollHome, TAB_RESELECT_EVENT } from "@/lib/utils/scroll"
import { EdgeSwipeBack } from "@/components/edge-swipe-back"

/** Layout width of ResizableHandle (w-px) — used to convert between pixel widths and panel percentages */
const HANDLE_WIDTH_PX = 1

interface AppShellProps {
  children: React.ReactNode
}

/**
 * Smart Switcher: renders the correct detail component based on
 * the current route and selected ID.
 *
 * The FlightForm is shown in the detail panel when:
 * 1. On /logbook with a selected flight (normal editing)
 * 2. On picker pages (/aircraft, /airports, /crew) with a flightId param
 *    (user navigated to pick a value — form stays visible, picker shows in main panel)
 *
 * Other pages fall back to the legacy detailContent from context.
 */
/**
 * What an empty detail panel says, per page — the thing a row there opens.
 * It said "Select an item to view details" everywhere but the logbook, which
 * on Crew or Currencies left the reader to work out what an "item" was.
 */
const DETAIL_PLACEHOLDER: Record<string, string> = {
  "/": "Select a tile",
  "/summary": "Select a flight",
  "/logbook": "Select a flight or a duty",
  "/aircraft": "Select an aircraft",
  "/airports": "Select an airport",
  "/crew": "Select a crew member",
  "/currencies": "Select a currency",
  "/discrepancies": "Select a comparison or a note",
  "/fdp": "Open the Quick Check",
  "/recently-deleted": "Select a deleted item",
  "/settings": "Select a section",
  "/account": "Select a section",
}
function detailPlaceholder(pathname: string | null): string {
  return (pathname && DETAIL_PLACEHOLDER[pathname]) || "Select an item to view details"
}

/** The phone's detail overlay's pop — `.detail-pop` in globals.css, and a little over. */
const DETAIL_POP_MS = 210

/** The route a detail was showing, held while the phone's overlay leaves:
 *  read live, a flight leaving with a tab tap re-read the NEW route and
 *  faded out as that page's empty detail (the owner's "flashes", Dec 2026). */
interface HeldRoute {
  pathname: string
  flightId: string | null
}

function DetailPanelContent({ held }: { held?: HeldRoute | null }) {
  const { selectedId, setSelectedId } = useDetailPanel()
  const detailContent = useDetailContent()
  const isDesktop = useIsDesktop()
  const livePathname = usePathname()
  const searchParams = useSearchParams()
  const pathname = held?.pathname ?? livePathname

  // Determine flightId: either from detail panel selection (logbook) or URL param (picker pages)
  const pickerFlightId = held ? held.flightId : searchParams.get("flightId")
  const isLogbook = pathname?.includes("/logbook")
  const isPickerPage = pathname?.includes("/aircraft") || pathname?.includes("/airports") || pathname?.includes("/crew")
  // The logbook's duty cards open a duty (`duty:<id>` — its period —,
  // `duty:day:<id>` — one day of it — or `duty:new:<date>`).
  const dutySelection = isLogbook && selectedId?.startsWith(DUTY_KEY_PREFIX) ? selectedId : null
  const flightId = (isLogbook && selectedId && !dutySelection) ? selectedId : (isPickerPage && pickerFlightId) ? pickerFlightId : null

  if (dutySelection) {
    return (
      <div className="h-full overflow-hidden bg-background">
        <LogbookDutyPanel selection={dutySelection} />
      </div>
    )
  }

  // Show FlightForm when we have a flight to edit (either on logbook or during picker navigation)
  if (flightId) {
    return (
      <div className="h-full overflow-hidden bg-background">
        <FlightForm
          flightId={flightId}
          isDesktop={isDesktop}
          onFlightAdded={() => {
            // Background revalidation — no await so the UI isn't blocked
            mutate(CACHE_KEYS.flights)
            mutate(CACHE_KEYS.stats)
            if (navigator.onLine) {
              syncService.fullSync()
            }
          }}
          onClose={() => {
            mutate(CACHE_KEYS.flights) // background revalidation
            setSelectedId(null)
          }}
        />
      </div>
    )
  }

  // Other pages: fall back to context-provided content.
  // Logbook uses the Smart Switcher pattern and never sets detailContent, so skip the
  // fallback for logbook to prevent stale aircraft/airport/crew panels from bleeding in.
  return (
    <div className="h-full overflow-auto overscroll-contain bg-background">
      {!isLogbook && detailContent ? (
        <div className="h-full overflow-auto overscroll-contain">
          {detailContent}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
          <p>{detailPlaceholder(pathname)}</p>
        </div>
      )}
    </div>
  )
}

/**
 * Unified responsive shell.
 *
 * Breakpoints (all min-widths):
 *   ≥ 920px: Split panels beside the tablet's open sidebar
 *   ≥ 720px: Split panels (main + detail); no tab bar — the tablet's sidebar
 *            PUSHES the panels when open, leaving the main panel alone below 920
 *   < 720px: Mobile — single panel + bottom pill + overlay sidebar
 *   (≥1120px top pill morph: retired, `TOP_NAV`)
 */
function AppShellContent({ children }: AppShellProps) {
  const shellPathname = usePathname()
  const { selectedId, backFromDetail, selectionExplicit } = useDetailPanel()
  const isDesktop = useIsDesktop()
  const hydrated = useHydrated()
  // Sidebar UI (pill↔sidebar morph) exists only at the desktop-pill tier —
  // the push spacer and the width-lock must gate on the same breakpoint.
  const canPushSidebar = useDesktopPill()
  // The open sidebar pushes the panels across from 720 (`TabletSidebar`).
  const sidebarPushes = isDesktop
  // Too narrow for two panels beside it (below 920), the open sidebar leaves
  // the MAIN panel alone, as the Claude app does (the owner's video, Dec
  // 2026): the detail steps aside (`data-main-full`) until it closes.
  const splitBesideSidebar = useSplitBesideSidebar()
  const { isOpen: sidebarOpen, close: closeSidebar } = useSidebar()
  const oneBesideSidebar = isDesktop && !canPushSidebar && sidebarOpen && !splitBesideSidebar
  const overlaySidebarOpen = useIsOverlaySidebarOpen()
  const mainFullWidth = useIsMainPanelFullWidth()
  const searchParams = useSearchParams()
  const { mainActions, detailActions } = usePageActions()
  const closeDetail = useDesktopDetailCloseHandler()

  // A record opened while the open sidebar leaves room for one panel: the
  // sidebar closes, so the detail has its panel back (its page asked for it).
  useEffect(() => {
    if (oneBesideSidebar && selectedId && selectionExplicit) closeSidebar()
    // Only as a record is opened, not as the sidebar opens over one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  // The panels are FREE to resize (the owner, Dec 2026: "have a more
  // flexible one … instead of restricting it for the user"), each at least a
  // phone wide, and the detail panel can be STOWED — dragged shut, or by the
  // divider's button — and comes back when a record is opened. The calendar
  // follows the main panel's width (one month or two, `setPanelDualMonth`
  // below) and its rows are a fixed height, so a resize never changes its
  // height.
  const [detailStowed, setDetailStowed] = useState(false)
  const detailPanelHandleRef = useRef<ImperativePanelHandle>(null)
  // The container's width, for the panels' px floors (the library takes
  // percents). Read by a ResizeObserver below.
  const [groupPx, setGroupPx] = useState(0)

  // Refs for scroll-to-top tap zones
  const mainPanelRef = useRef<HTMLDivElement>(null)
  const detailPanelRef = useRef<HTMLDivElement>(null)
  const overlayPanelRef = useRef<HTMLDivElement>(null)

  // Imperative panel handle — used to maintain main panel pixel width on sidebar toggle
  const mainPanelHandleRef = useRef<ImperativePanelHandle>(null)
  const panelGroupContainerRef = useRef<HTMLDivElement>(null)
  const prevSidebarOpenRef = useRef(sidebarOpen)

  // When sidebar opens/closes, CSS-lock the main panel's pixel width so it
  // cannot visually resize during the sidebar animation (200ms).
  // Uses min-width/max-width which are hard flexbox constraints — the panel
  // physically stays at the locked width while the detail panel absorbs the change.
  // Only needed when the sidebar pushes content (wide desktop ≥ 920px).
  useEffect(() => {
    if (!isDesktop || !sidebarPushes) return
    if (prevSidebarOpenRef.current === sidebarOpen) return
    // A page taking the whole width (`useMainPanelFullWidth`) has no main
    // width to hold — it IS the container. Locking it here capped the FDP
    // chart at the split's main width for the length of the morph, so it
    // shrank to the main panel and then sprang back to full width.
    if (mainFullWidth || !splitBesideSidebar) {
      prevSidebarOpenRef.current = sidebarOpen
      return
    }

    const handle = mainPanelHandleRef.current
    const container = panelGroupContainerRef.current
    if (!handle || !container) {
      prevSidebarOpenRef.current = sidebarOpen
      return
    }

    // Get the ResizablePanel DOM element (parent of the inner content div)
    const mainPanelEl = mainPanelRef.current?.parentElement
    if (!mainPanelEl) {
      prevSidebarOpenRef.current = sidebarOpen
      return
    }

    // Capture current pixel width before container starts resizing
    const currentPercent = handle.getSize()
    const currentContainerWidth = container.offsetWidth
    const pixelWidth = (currentContainerWidth - HANDLE_WIDTH_PX) * currentPercent / 100

    // CSS lock — prevents any visual change during sidebar animation
    mainPanelEl.style.minWidth = `${pixelWidth}px`
    mainPanelEl.style.maxWidth = `${pixelWidth}px`

    prevSidebarOpenRef.current = sidebarOpen

    // After sidebar animation settles (200ms + buffer), sync library state and unlock
    const timer = setTimeout(() => {
      const newContainerWidth = container.offsetWidth
      const newAvailable = newContainerWidth - HANDLE_WIDTH_PX
      const newPercent = (pixelWidth / newAvailable) * 100
      // Within both panels' phone-wide floors.
      const floorMain = Math.min(50, (SINGLE_MONTH_PX / newAvailable) * 100)
      const floorDetail = Math.min(50, (DETAIL_MIN_PX / newAvailable) * 100)
      const clampedPercent = Math.min(Math.max(newPercent, floorMain), 100 - floorDetail)

      // Update library's internal percentage to match the locked pixel width
      handle.resize(clampedPercent)

      // Remove CSS locks after library has applied new flex-basis, then snap
      requestAnimationFrame(() => {
        mainPanelEl.style.minWidth = ''
        mainPanelEl.style.maxWidth = ''
      })
    }, 300)

    return () => {
      clearTimeout(timer)
      if (mainPanelEl) {
        mainPanelEl.style.minWidth = ''
        mainPanelEl.style.maxWidth = ''
      }
    }
  }, [sidebarOpen, isDesktop, sidebarPushes, mainFullWidth, splitBesideSidebar])

  // The container's width, for the panels' floors in percent.
  useEffect(() => {
    if (!isDesktop) return
    const container = panelGroupContainerRef.current
    if (!container) return
    const ro = new ResizeObserver(([entry]) => setGroupPx(Math.round(entry.contentRect.width)))
    ro.observe(container)
    return () => ro.disconnect()
  }, [isDesktop])
  // Each panel at least a phone wide (`SINGLE_MONTH_PX`, `DETAIL_MIN_PX`), as
  // a percent of what the two share — never more than half, so both fit.
  const available = Math.max(1, groupPx - HANDLE_WIDTH_PX)
  const mainMinPct = groupPx > 0 ? Math.min(50, (SINGLE_MONTH_PX / available) * 100) : 30
  const detailMinPct = groupPx > 0 ? Math.min(50, (DETAIL_MIN_PX / available) * 100) : 30

  // A record opened while the detail is stowed brings it back (the owner:
  // "for the detail panel to pop out again when we select a card").
  useEffect(() => {
    if (!isDesktop || !detailStowed || !selectedId || !selectionExplicit) return
    detailPanelHandleRef.current?.expand()
    // Only as a record is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selectionExplicit])
  // Stowed as it was left (the library restores the layout it saved).
  useLayoutEffect(() => {
    if (isDesktop) setDetailStowed(detailPanelHandleRef.current?.isCollapsed() ?? false)
  }, [isDesktop])
  const toggleDetail = useCallback(() => {
    const h = detailPanelHandleRef.current
    if (!h) return
    if (h.isCollapsed()) h.expand()
    else h.collapse()
  }, [])

  // The header's main region spans the main PANEL, so it needs the panel's
  // width. Written as a CSS variable from the observer's own callback — after
  // layout, and without a React render for a value only CSS reads.
  const contentAreaRef = useRef<HTMLDivElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  // The open sidebar pushes the content area across on a transform; the
  // spacer beside it takes its width once (`usePushShift`).
  const pushedBy = usePushedBy()
  const pushLayout = usePushShift(contentAreaRef, isDesktop ? pushedBy : 0)
  useEffect(() => {
    const panel = mainPanelRef.current
    const area = contentAreaRef.current
    // A phone has one month (and no split to measure).
    if (!isDesktop) {
      setPanelDualMonth(false)
      setPanelSideCalendar(false)
    }
    if (!isDesktop || !panel || !area) return
    // On the HEADER, the one thing that reads it: set on the content area (the
    // whole app under it) a custom property, which inherits, restyled every
    // page on each resize.
    const header = area.querySelector<HTMLElement>(":scope > [data-shell-header]") ?? area
    // Two months once the panel is `DUAL_MONTH_PX` wide, back to one only
    // 24px under it: a drag resting on the line does not flip the calendar
    // back and forth.
    let dual = false
    let side = false
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width)
      header.style.setProperty("--main-panel-w", `${w}px`)
      // One month or two, from the main panel's own width — in the callback
      // that sees it change, so the calendar switches with the resize, a
      // drag included. Rows are a fixed height: only the width changes, and
      // the calendar still pages up and down, a month or a pair at a time.
      dual = w >= (dual ? DUAL_MONTH_PX - 24 : DUAL_MONTH_PX)
      setPanelDualMonth(dual)
      // Wide enough for the logbook's calendar to sit beside its list.
      side = w >= (side ? SIDE_CALENDAR_PX - 24 : SIDE_CALENDAR_PX)
      setPanelSideCalendar(side)
    })
    ro.observe(panel)
    return () => ro.disconnect()
  }, [isDesktop])

  const smoothScrollToTop = useCallback((container: React.RefObject<HTMLDivElement | null>) => {
    // Scope to the given panel and skip mounted-but-hidden keep-alive pages so we
    // scroll the container the user is actually looking at.
    const target = container.current ? findVisibleScrollTarget(container.current) : null
    if (target) scrollHome(target)
  }, [])

  const scrollMainToTop = useCallback(() => smoothScrollToTop(mainPanelRef), [smoothScrollToTop])
  const scrollDetailToTop = useCallback(() => smoothScrollToTop(detailPanelRef), [smoothScrollToTop])
  const scrollMobileDetailToTop = useCallback(() => smoothScrollToTop(overlayPanelRef), [smoothScrollToTop])


  // Show the mobile overlay when the selection is explicit. Two signals:
  // - `selectionExplicit` (state): the user tapped/created something THIS
  //   session — open immediately, without waiting for the router.replace URL
  //   round-trip (which can be slow/dropped on a phone while desktop renders
  //   from state — that asymmetry made the logbook [+] look dead on mobile).
  // - `?selected=` in the URL: deep links / reloads.
  // SessionStorage-restored selections set neither, so navigating back to a
  // page still doesn't auto-open the overlay.
  const showMobileOverlay =
    !isDesktop && !!selectedId && (selectionExplicit || searchParams.has("selected"))
  // The overlay is PUSHED in from the right and POPPED out to it, as a
  // phone's own detail view is (Dec 2026 — it appeared and vanished in one
  // frame). Leaving, it stays mounted for the slide, holding the record it
  // showed (`FreezeDetailPanel`) — the selection is already gone by then.
  const [overlayShownBefore, setOverlayShownBefore] = useState(showMobileOverlay)
  const [overlayLeaving, setOverlayLeaving] = useState(false)
  // A detail that comes or goes WITH a route change (a picker opened from the
  // form, the Back from it) FADES instead: the page under it is itself
  // sliding (`KeepAlivePages`), and a slide over a slide read as two moves.
  const [overlayPath, setOverlayPath] = useState(shellPathname)
  const [overlayFade, setOverlayFade] = useState(false)
  // It came back WITH the route — a tab back to a flight left open, Back from
  // a picker or from a page the flight led to, a link to a record. Then the
  // overlay IS the screen arriving: `KeepAlivePages` gives it the route's own
  // move (`[data-overlay-route-enter]`) and hides the list under it for the
  // length of it. It used to fade in 60ms late over the list, already
  // sliding in, so the list showed first (the owner's "flash", Dec 2026).
  const [overlayWithRoute, setOverlayWithRoute] = useState(false)
  // Whether it ARRIVED (was opened after the shell mounted): a deep link or
  // a reload that opens on a record shows it in place, with no push.
  const [overlayArrived, setOverlayArrived] = useState(false)
  if (overlayShownBefore !== showMobileOverlay) {
    setOverlayShownBefore(showMobileOverlay)
    // A back the browser animated itself (Android's predictive back) has
    // already shown the screen under it — here, the record: nothing more to
    // draw, coming or going.
    const uaDrawn = peekUAVisualTransition()
    if (showMobileOverlay) setOverlayArrived(!uaDrawn)
    setOverlayLeaving(!showMobileOverlay && !isDesktop && !uaDrawn)
    setOverlayFade(overlayPath !== shellPathname || isPageTransitionRunning())
    setOverlayWithRoute(overlayPath !== shellPathname)
    setOverlayPath(shellPathname)
  } else if (!showMobileOverlay && !overlayLeaving && overlayPath !== shellPathname) {
    setOverlayPath(shellPathname)
  }
  const overlayFlightId = searchParams.get("flightId")
  const [overlayRoute, setOverlayRoute] = useState<HeldRoute>({ pathname: shellPathname, flightId: overlayFlightId })
  if (showMobileOverlay && (overlayRoute.pathname !== shellPathname || overlayRoute.flightId !== overlayFlightId)) {
    setOverlayRoute({ pathname: shellPathname, flightId: overlayFlightId })
  }
  // Covering only once the push has ENDED (`onAnimationEnd` below); not as
  // soon as it leaves.
  useEffect(() => {
    if (!showMobileOverlay) setDetailOverlayCovers(false)
  }, [showMobileOverlay])
  // A repeat tap on the chosen tab: a phone's open detail closes first (the
  // tab's first screen), then the page goes home (design audit, Dec 2026).
  useEffect(() => {
    const onReselect = () => {
      if (showMobileOverlay) backFromDetail()
      else scrollMainToTop()
    }
    window.addEventListener(TAB_RESELECT_EVENT, onReselect)
    return () => window.removeEventListener(TAB_RESELECT_EVENT, onReselect)
  }, [showMobileOverlay, backFromDetail, scrollMainToTop])
  useEffect(() => {
    if (!overlayLeaving) return
    const id = window.setTimeout(() => setOverlayLeaving(false), DETAIL_POP_MS)
    return () => window.clearTimeout(id)
  }, [overlayLeaving])

  // The page UNDER the phone's detail overlay moves with it, as a phone's own
  // navigation does (the Claude app): 10% left and out as the detail comes in
  // from 10% to the right, and back the other way as it goes
  // (`.behind-push` / `.behind-pop`). Not when the overlay comes or goes with
  // a route change — the route's own transition moves the page then — or with
  // a back the browser animated itself.
  const behindShownRef = useRef(showMobileOverlay)
  useLayoutEffect(() => {
    const was = behindShownRef.current
    behindShownRef.current = showMobileOverlay
    if (was === showMobileOverlay || isDesktop || overlayFade) return
    if (!showMobileOverlay && consumeUAVisualTransition()) return
    const area = contentAreaRef.current
    if (!area) return
    const cls = showMobileOverlay ? "behind-push" : "behind-pop"
    area.classList.remove("behind-push", "behind-pop")
    area.classList.add(cls)
    const done = () => area.classList.remove(cls)
    // The slide's own length (globals.css: --panel-ms in, --exit-ms out).
    const id = window.setTimeout(done, 270)
    return () => {
      window.clearTimeout(id)
      done()
    }
  }, [showMobileOverlay, isDesktop, overlayFade])

  return (
    <div ref={shellRef} className="relative h-full w-full flex flex-col bg-background overflow-hidden">
      {/* PWA install banner — in layout flow, pushes content down when visible.
          It owns the status-bar inset while it is up; fixed surfaces read
          `--install-banner-height` / `--top-inset` (see the component). */}
      <PWAInstallPrompt />

      {/* Progressive blur toward the home indicator (iOS standalone only);
          z-40 keeps it under the nav pill, the sidebar and the overlays */}
      <BottomEdgeBlur />

      {/* No safe-area inset here on purpose — the panels run edge to edge and
          content scrolls UNDER the status bar. The inset lives inside each
          scroller (`.pt-chrome`) and on the header's gradient below. */}
      {/* `safe-x`: clear of an iPhone's camera cut-out and rounded corners when
          it is turned sideways. The manifest asks for portrait, which Android
          honours on a phone but an installed iOS web app ignores, so the
          header, the panels and the cards ran under the Dynamic Island
          (design audit, Dec 2026). Zero everywhere else. */}
      <div className="safe-x flex-1 min-h-0 flex">
      {/* Push sidebar — desktop only, pushes the whole panel group right */}
      {isDesktop && <PushSidebar width={pushLayout} />}

      {/* Main content area with resizable panels */}
      <div
        ref={contentAreaRef}
        className="header-regions flex-1 min-w-0 h-full relative"
        // The nav pill sits centred in the header row here, so the header's
        // regions keep clear of it (see `.header-regions` in globals.css).
        data-pill-top={canPushSidebar && !sidebarOpen ? "" : undefined}
      >
        {/* Header bar — the solid band, visible on both mobile and desktop.
            Hidden on mobile when detail overlay is shown (detail overlay has its own header). */}
        <div
          className={cn(
            // `pt-chrome-bar` extends the treatment up over the status bar, so
            // content fades out beneath it instead of stopping at a hard edge.
            "absolute top-0 left-0 right-0 z-[99] flex pt-chrome-bar",
            showMobileOverlay && "hidden md:flex"
          )}
          data-shell-header
          // While the sidebar is up as an OVERLAY (below 1120px), the header is
          // under its backdrop as far as the pilot is concerned: a tap there
          // closes the sidebar. It sits above the backdrop in z-order, so it
          // took the tap instead — scrolling the list to the top, or pressing
          // an action button, behind an open sidebar.
          inert={overlaySidebarOpen}
          // ONE band: the tap-to-top target and the blur end at the same line,
          // `--chrome-top`, 4px under the action buttons as they are 4px under
          // the top of the bar — the buttons sit in the middle of it. The bare
          // strip over the status bar is part of it too.
          onClick={(e) => { if (e.target === e.currentTarget) scrollMainToTop() }}
        >
          {/* The header band: solid, the height of the bar — the page is a
              rounded sheet under it (`SheetCorners` in each panel). */}
          <HeaderSnapshot />
          <ChromeBand />
          {/* On a phone the sheet's corners ride with the header, so a route
              transition moves them with the page under it (`KeepAlivePages`
              animates the header with the page); beside a detail panel each
              panel keeps its own. */}
          {!isDesktop && <SheetCorners slot="main" className="z-0" />}
          <div className="relative z-[1] flex items-center px-4 w-full h-[var(--bar-h)]">
            {/* MAIN region — over the main panel (see `--header-main-w`): the
                leading button (the drawer, or a Back — `HeaderLeading`), the
                page's title once it has risen into the bar, then the page's
                actions flush RIGHT (the owner, Dec 2026, after the Claude app).
                On a phone it is the whole row. Tapping any bare part scrolls
                the main panel to the top. */}
            <div
              className="header-bar-grid header-bar-grid-main h-full min-w-0 cursor-pointer"
              // Beside the detail, the main panel's width; with the detail
              // stowed (or on a phone), the whole row.
              style={isDesktop && !detailStowed ? { width: "var(--header-main-w)", flex: "none" } : { flex: "1 1 0%" }}
              onClick={(e) => { if (e.target === e.currentTarget) scrollMainToTop() }}
            >
              <div
                className="flex items-center gap-2 min-w-0 h-full"
                onClick={(e) => { if (e.target === e.currentTarget) scrollMainToTop() }}
              >
                <HeaderLeading />
              </div>
              <HeaderTitle slot="main" onClick={scrollMainToTop} />
              <div
                data-header-actions
                className="flex items-center justify-end gap-2 min-w-0 h-full"
                onClick={(e) => { if (e.target === e.currentTarget) scrollMainToTop() }}
              >
                {mainActions}
              </div>
            </div>

            {/* DETAIL region — desktop only (mobile shows it in the overlay):
                the open record's title when it has scrolled away, then its
                commits flush right. Its first column keeps clear of the nav
                pill when the pill sits in this row (`--detail-pill-clear`). */}
            {isDesktop && !detailStowed && (
              <div
                // Clear of the divider: the main region ends 12px short of it
                // (`--header-main-w`) and this starts 12px past it.
                className="header-bar-grid header-bar-grid-detail flex-1 h-full min-w-0 cursor-pointer pl-3"
                onClick={(e) => { if (e.target === e.currentTarget) scrollDetailToTop() }}
              >
                {/* The detail's Close, where the page has no list beside it
                    to choose another from (the Flight Deck's flight, the
                    Quick Check) — `useDesktopDetailClose`. */}
                <div className="flex h-full items-center" onClick={(e) => { if (e.target === e.currentTarget) scrollDetailToTop() }}>
                  {closeDetail && (
                    <HeaderIconButton ariaLabel="Close" onClick={closeDetail}>
                      <X className="h-5 w-5" />
                    </HeaderIconButton>
                  )}
                </div>
                <div aria-hidden className="h-full" onClick={scrollDetailToTop} />
                <HeaderTitle slot="detail" onClick={scrollDetailToTop} />
                <div aria-hidden className="h-full" onClick={scrollDetailToTop} />
                <div
                  data-header-actions
                  className="flex items-center justify-end gap-2 h-full"
                  onClick={(e) => { if (e.target === e.currentTarget) scrollDetailToTop() }}
                >
                  {detailActions}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Resizable panels — full height, content scrolls behind absolute header */}
        {/* `data-main-full`: the page on screen wants the main panel to take
            the whole width (`useMainPanelFullWidth`) — the detail panel and
            the divider step aside, and come back with their sizes intact. */}
        <div
          ref={panelGroupContainerRef}
          className="h-full md:overflow-x-auto"
          data-main-full={isDesktop && (mainFullWidth || oneBesideSidebar) ? "" : undefined}
        >
          <ResizablePanelGroup
            direction="horizontal"
            autoSaveId="desktop-panel-layout"
            // 720 = SPLIT_MIN_PX (two phone-width panels); see lib/layout/panel-widths.
            // Not while the open sidebar leaves room for one panel only.
            className={cn("h-full", !oneBesideSidebar && "md:min-w-[720px]")}
          >
            {/* At least a phone wide: `minSize` is a PERCENT, worked out from
                the container's width (`mainMinPct`). */}
            <ResizablePanel ref={mainPanelHandleRef} defaultSize={45} minSize={mainMinPct} className="split-main">
              <div ref={mainPanelRef} className="h-full flex flex-col overflow-hidden relative">
                {children}
                <TabSlideSheet />
                {isDesktop && <SheetCorners slot="main" />}
              </div>
            </ResizablePanel>

            {/* The divider — dragged to resize (past the detail's floor it
                stows it), and its button stows the detail or brings it back. */}
            <ResizableHandle
              className="split-handle hidden md:flex"
              // A finger's reach either side of the line, but not so far that
              // it takes the logbook's year rail beside it.
              hitAreaMargins={{ coarse: 10, fine: 4 }}
              toggle={toggleDetail}
              toggleLabel={detailStowed ? "Show the detail panel" : "Hide the detail panel"}
              toggleActive={detailStowed}
              // Stowed, the divider is at the screen's edge: its button sits
              // inside it, not half off.
              toggleClassName={detailStowed ? "-translate-x-3.5" : undefined}
            />

            {/* Detail panel — desktop only. Pre-hydration, `isDesktop` is
                forced false (server snapshot) while the CSS `md:` panel is
                already visible — without the placeholder the panel painted as
                a bare void until hydration. The placeholder is display:none'd
                by the same md: rule on phones, so it costs nothing there. */}
            {/* At least a phone wide (`detailMinPct`), or stowed to nothing. */}
            <ResizablePanel
              ref={detailPanelHandleRef}
              defaultSize={55}
              minSize={detailMinPct}
              collapsible
              collapsedSize={0}
              onCollapse={() => setDetailStowed(true)}
              onExpand={() => setDetailStowed(false)}
              className="split-detail hidden md:block"
            >
              <div ref={detailPanelRef} className="relative h-full">
                <SheetCorners slot="detail" />
                {isDesktop ? (
                  <DetailPanelContent />
                ) : !hydrated ? (
                  <div className="flex flex-col items-center justify-center h-full text-muted-foreground bg-background">
                    <p>Select an item to view details</p>
                  </div>
                ) : null}
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
      </div>

      {/* Mobile detail overlay — sits above main content but behind the nav pill.
          z-[55] beats page headers (z-50), nav pill z-[60] wins. */}
      {(showMobileOverlay || overlayLeaving) && (
        <FreezeDetailPanel frozen={!showMobileOverlay}>
        <div
          ref={overlayPanelRef}
          // Below the install banner (a browser tab only), like the rest of
          // the shell: `inset-0` slid the overlay's header under it.
          className={cn(
            "fixed inset-x-0 bottom-0 top-[var(--install-banner-height)] z-[55] bg-background md:hidden",
            showMobileOverlay
              ? !overlayArrived ? undefined : overlayFade ? "detail-fade-enter" : "detail-push"
              : cn(overlayFade ? "detail-route-leave z-[100]" : "detail-pop", "pointer-events-none"),
          )}
          // Leaving WITH a route change (a tab tapped over a Settings section,
          // a flight): what was on screen was THIS, so it is what fades — on
          // top of everything, the arriving page and its header solid under
          // it (`KeepAlivePages` draws nothing more). The page that was under
          // it, drawn over it as it faded, then the overlay reappearing over
          // the next page, was three transitions (the owner, Dec 2026).
          data-overlay-route-leave={!showMobileOverlay && overlayFade ? "" : undefined}
          // Arriving WITH a route change: the route's transition is drawn on
          // this, as the arriving screen (`KeepAlivePages`, which takes the
          // mark off once it has used it). The fade above is only the
          // fallback for an overlay that comes while a transition is running.
          data-overlay-route-enter={showMobileOverlay && overlayArrived && overlayWithRoute ? "" : undefined}
          inert={!showMobileOverlay}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget && showMobileOverlay) setDetailOverlayCovers(true)
          }}
        >
          {/* Mobile detail header bar — the solid band, Back and the detail actions */}
          <div className="absolute top-0 left-0 right-0 z-[99] flex pointer-events-none pt-chrome-bar">
            {/* Same header band as the main shell */}
            <ChromeBand />
            <div
              className="header-bar-grid header-bar-grid-balanced relative z-[1] px-4 w-full pointer-events-auto h-[var(--bar-h)]"
              // The bare bar scrolls the record to its top, as the main
              // panel's does — it was the title alone here.
              onClick={(e) => { if (e.target === e.currentTarget) scrollMobileDetailToTop() }}
            >
              {/* Back button — flush left */}
              <HeaderIconButton
                ariaLabel="Back"
                // The provider owns the URL and the history entry it pushed when
                // this opened, and consumes it with router.back(); rewriting
                // the URL here left that entry stranded. A detail opened FROM
                // ANOTHER PAGE goes back to that page, not onto this one's list.
                onClick={backFromDetail}
              >
                  <ChevronLeft className="h-5 w-5" />
              </HeaderIconButton>
              {/* The record's title once it has scrolled away — centred
                  between Back and the commits, and never under either. */}
              <HeaderTitle slot="detail" onClick={scrollMobileDetailToTop} />
              {/* Detail actions — flush right */}
              <div data-header-actions className="flex items-center justify-end gap-2">
                {detailActions}
              </div>
            </div>
          </div>
          <DetailPanelContent held={showMobileOverlay ? null : overlayRoute} />
          <SheetCorners slot="detail" />
          {showMobileOverlay && <EdgeSwipeBack target={overlayPanelRef} onBack={backFromDetail} />}
        </div>
        </FreezeDetailPanel>
      )}

      {/* Floating nav pill — always mounted, animates opacity based on sidebar state */}
      <NavPill />
      </div>
    </div>
  )
}

export function AppShell({ children }: AppShellProps) {
  return <AppShellContent>{children}</AppShellContent>
}

/**
 * Copies the header as the route changes, for it to leave with its page
 * (`snapshotLeavingHeader`, used by `KeepAlivePages` on a phone). A
 * layout-effect cleanup in the FIRST child: it runs in the commit that
 * changes the route, before the header's later children (its title, its
 * leading button) are changed.
 */
function HeaderSnapshot() {
  const pathname = usePathname()
  const markerRef = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const host = markerRef.current?.parentElement ?? null
    return () => snapshotLeavingHeader(host)
  }, [pathname])
  return <span ref={markerRef} hidden />
}
