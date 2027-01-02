"use client"

import type React from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { NOTHING_TO_SELECT, FreezeDetailPanel, onRecordOpened, useDetailContent, useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop, useDesktopPill, useHydrated, useSplitBesideSidebar } from "@/hooks/use-is-desktop"
import { useSidebar } from "@/hooks/use-sidebar-context"
import { DUAL_MONTH_PX, SIDE_CALENDAR_PX } from "@/lib/layout/panel-widths"
import { consumeUAVisualTransition, isPageTransitionRunning, peekUAVisualTransition, snapshotLeavingHeader } from "@/lib/layout/page-transition"
import { useFlatGround } from "@/lib/layout/flat-ground"
import { setDetailOverlayCovers, setDetailWide, setPanelDualMonth, setPanelSideCalendar, useIsMainPanelFullWidth, useIsOverlaySidebarOpen } from "@/lib/layout/panel-mode"
import { HeaderLeading } from "@/components/header-leading"
import { SplitPanels, readSavedSplit, saveSplit } from "@/components/split-panels"
import { DetailSlot, useDetailHost } from "@/components/detail-host"
import { DetailLeading, useExpandSlide } from "@/components/detail-expand"
import type { FlightDetail } from "@/components/flight-detail"
import { PanelLoading } from "@/components/ui/page-loading"
import { DutyPanel, FlightFormPanel, FlightPanel, warmPanels } from "@/components/lazy-panels"
import { DUTY_KEY_PREFIX } from "@/lib/utils/logbook-rows"
import { Suspense, useRef, useCallback, useEffect, useLayoutEffect, useState } from "react"
import { createPortal } from "react-dom"
import { ChevronLeft } from "lucide-react"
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
import { CACHE_KEYS, useFlights } from "@/hooks/data"
import { syncService } from "@/lib/sync"
import { findVisibleScrollTarget, scrollHome, TAB_RESELECT_EVENT } from "@/lib/utils/scroll"
import { EdgeSwipeBack } from "@/components/edge-swipe-back"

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
  "/discrepancies": "Select a flight or a note",
  "/fdp": "Open the Legality Check",
  "/recently-deleted": "Select a deleted item",
  "/settings": "Select a section",
  "/account": "Select a section",
  "/briefing": "Select a section",
  "/feedback": "Select a report",
  "/notes": "Select a place",
}
function detailPlaceholder(pathname: string | null): string {
  return (pathname && DETAIL_PLACEHOLDER[pathname]) || "Select an item to view details"
}

/** The phone's detail overlay's pop — `.detail-pop` in globals.css, and a little over. */
const DETAIL_POP_MS = 210
/** A little over `.detail-push` (240ms): the record covers the page from here. */
const DETAIL_PUSH_MS = 260

/** The route a detail was showing, held while the phone's overlay leaves:
 *  read live, a flight leaving with a tab tap re-read the NEW route and
 *  faded out as that page's empty detail (the owner's "flashes", Dec 2026). */
interface HeldRoute {
  pathname: string
  flightId: string | null
}

/**
 * The logbook's selection is a flight or its Divert form (`FlightDetail`). A
 * picker page shows the flight it was opened FROM, and its selection is the
 * picker's own — so there the form opens nothing else.
 */
function FlightDetailOrForm({ own, ...props }: React.ComponentProps<typeof FlightDetail> & { own: boolean }) {
  if (own) return <FlightPanel {...props} />
  return <FlightFormPanel flightId={props.selection} isDesktop={props.isDesktop} onFlightAdded={props.onFlightAdded} onClose={props.onClose} />
}

function DetailPanelContent({ held }: { held?: HeldRoute | null }) {
  return (
    <Suspense fallback={<PanelLoading />}>
      <DetailPanelRecord held={held} />
    </Suspense>
  )
}

function DetailPanelRecord({ held }: { held?: HeldRoute | null }) {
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
        <DutyPanel selection={dutySelection} />
      </div>
    )
  }

  // Show FlightForm when we have a flight to edit (either on logbook or during picker navigation)
  if (flightId) {
    return (
      <div className="h-full overflow-hidden bg-background">
        <FlightDetailOrForm
          selection={flightId}
          own={!!isLogbook}
          isDesktop={isDesktop}
          onSelect={setSelectedId}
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
      {!isLogbook && detailContent && detailContent !== NOTHING_TO_SELECT ? (
        <div className="h-full overflow-auto overscroll-contain">
          {detailContent}
        </div>
      ) : (
        <NothingOpen says={isLogbook ? <LogbookNothingOpen /> : detailContent ? null : detailPlaceholder(pathname)} />
      )}
    </div>
  )
}

/** Beside an empty logbook there is nothing to select, and it was asked for. */
function LogbookNothingOpen() {
  const { flights } = useFlights()
  return flights.length > 0 ? detailPlaceholder("/logbook") : null
}

/** The panel with nothing in it: on the band's colour, as what opens there stands on. */
function NothingOpen({ says }: { says: React.ReactNode }) {
  useFlatGround("detail")
  return (
    <div className="page-flat flex h-full flex-col items-center justify-center text-muted-foreground">
      <p>{says}</p>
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
  // Sidebar UI (pill↔sidebar morph) exists only at the desktop-pill tier.
  const canPushSidebar = useDesktopPill()
  // Too narrow for two panels beside it (below 920), the open sidebar leaves
  // the MAIN panel alone, as the Claude app does (the owner's video, Dec
  // 2026): the detail steps aside (`data-main-full`) until it closes.
  const splitBesideSidebar = useSplitBesideSidebar()
  const { isOpen: sidebarOpen, close: closeSidebar } = useSidebar()
  const overlaySidebarOpen = useIsOverlaySidebarOpen()
  const mainFullWidth = useIsMainPanelFullWidth()
  const searchParams = useSearchParams()
  const { mainActions, detailActions } = usePageActions()

  // The panels are FREE to resize (the owner, Dec 2026: "have a more
  // flexible one … instead of restricting it for the user"), each at least a
  // phone wide, and the detail panel can be STOWED — dragged shut, or by the
  // divider's button — and comes back when a record is opened. The calendar
  // follows the main panel's width (one month or two, `setPanelDualMonth`
  // below) and its rows are a fixed height, so a resize never changes its
  // height.
  const [detailStowed, setDetailStowed] = useState(false)
  // EXPANDED: the detail given the whole width (`DetailLeading`), on the page
  // it was asked for and while a record is open there. The main panel keeps
  // its layout under it, so the list comes back exactly as it was. A picker
  // opened from an expanded flight has both panels, and Back finds the flight
  // expanded still.
  const [wideAt, setWideAt] = useState<string | null>(null)
  const [detailFilled, setDetailFilled] = useState(false)
  const detailWide = isDesktop && wideAt === shellPathname && detailFilled && !detailStowed && !mainFullWidth
  useLayoutEffect(() => setDetailWide(detailWide), [detailWide])
  // The record it was expanded for has closed: the next one opens beside its
  // list again. (A record gone because the PAGE changed says nothing.)
  const filledAtRef = useRef<string | null>(null)
  const onDetailFilled = useCallback(
    (filled: boolean) => {
      if (!filled && filledAtRef.current === shellPathname) setWideAt(null)
      filledAtRef.current = filled ? shellPathname : null
      setDetailFilled(filled)
    },
    [shellPathname],
  )
  const oneBesideSidebar = isDesktop && !canPushSidebar && sidebarOpen && !splitBesideSidebar && !detailWide

  // A record opened while the open sidebar leaves room for one panel: the
  // sidebar closes, so the detail has its panel back (its page asked for it).
  // On the TAP: a row the page had already lit (`useOpenBeside`), or one lit
  // under a sidebar opened since, changes no selection, and an effect on the
  // selection left an iPad held upright showing a lit row and no record.
  // A stowed panel comes back the same way.
  useEffect(
    () =>
      onRecordOpened(() => {
        if (oneBesideSidebar) closeSidebar()
        if (isDesktop) setDetailStowed(false)
      }),
    [oneBesideSidebar, closeSidebar, isDesktop],
  )
  // Arrived at by a link that names the record (the Summary's bell).
  const linkedTo = searchParams.get("selected")
  useEffect(() => {
    if (oneBesideSidebar && linkedTo) closeSidebar()
    // Only as it is opened, not as the sidebar opens over it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedTo])

  // Refs for scroll-to-top tap zones
  const mainPanelRef = useRef<HTMLDivElement>(null)
  const detailPanelRef = useRef<HTMLDivElement>(null)
  const overlayPanelRef = useRef<HTMLDivElement>(null)

  // The panels are ONE grid (`SplitPanels`): the main panel's width is
  // pixels, so the sidebar opening beside them leaves it as it is and the
  // detail takes the difference in the same layout. (With the library's
  // percentages the shell held the main panel still with a min/max-width
  // lock and handed the library its new share on a 300 ms timer — two more
  // layouts after the slide.)
  const panelGroupContainerRef = useRef<HTMLDivElement>(null)

  // Stowed as it was left — read once the split exists (a phone has none,
  // and the server snapshot is a phone).
  const [stowedRestored, setStowedRestored] = useState(false)
  if (isDesktop && !stowedRestored) {
    setStowedRestored(true)
    setDetailStowed(readSavedSplit(window.innerWidth).stowed)
  }
  // A record opened while the detail is stowed brings it back (the owner:
  // "for the detail panel to pop out again when we select a card") — only as
  // a record is opened.
  const [openSeen, setOpenSeen] = useState({ selectedId, selectionExplicit })
  if (openSeen.selectedId !== selectedId || openSeen.selectionExplicit !== selectionExplicit) {
    setOpenSeen({ selectedId, selectionExplicit })
    if (isDesktop && detailStowed && selectedId && selectionExplicit) setDetailStowed(false)
  }
  // Kept for the next visit, however it changed.
  useEffect(() => {
    if (stowedRestored) saveSplit(null, detailStowed)
  }, [detailStowed, stowedRestored])

  // The header's main region spans the main PANEL, so it needs the panel's
  // width. Written as a CSS variable from the observer's own callback — after
  // layout, and without a React render for a value only CSS reads.
  const contentAreaRef = useRef<HTMLDivElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  // The open sidebar pushes the content area across on a transform; the
  // spacer beside it takes its width once (`usePushShift`).
  const pushedBy = usePushedBy()
  const pushLayout = usePushShift(contentAreaRef, isDesktop ? pushedBy : 0, { reveal: true })
  const expandByTapRef = useExpandSlide(contentAreaRef, detailWide)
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
  const detailHost = useDetailHost()
  // The layout it was last drawn in: an overlay that comes because the phone
  // was turned upright was on screen already, and is not pushed in.
  const [overlayTier, setOverlayTier] = useState(isDesktop)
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
    if (showMobileOverlay) setOverlayArrived(!uaDrawn && overlayTier === isDesktop)
    setOverlayLeaving(!showMobileOverlay && !isDesktop && !uaDrawn)
    setOverlayFade(overlayPath !== shellPathname || isPageTransitionRunning())
    setOverlayWithRoute(overlayPath !== shellPathname)
    setOverlayPath(shellPathname)
  } else if (!showMobileOverlay && !overlayLeaving && overlayPath !== shellPathname) {
    setOverlayPath(shellPathname)
  }
  if (overlayTier !== isDesktop) setOverlayTier(isDesktop)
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
  // The page under it is out of reach of a keyboard and a screen reader while
  // a record covers it: Tab went on into the list, and Enter on a card's
  // hidden Delete binned a flight nobody could see (audit, Jan 2027). Once the
  // push has landed, and off again as the pop begins: each is a style pass
  // over the page, never one in the middle of a move.
  useLayoutEffect(() => {
    if (!showMobileOverlay) return
    const panel = mainPanelRef.current
    if (!panel) return
    const opener = document.activeElement instanceof HTMLElement && panel.contains(document.activeElement) ? document.activeElement : null
    // Put back only for a keyboard: a tap leaves no ring to return to.
    const keyed = !!opener?.matches(":focus-visible")
    const id = window.setTimeout(() => {
      panel.inert = true
    }, DETAIL_PUSH_MS)
    return () => {
      window.clearTimeout(id)
      panel.inert = false
      if (keyed && opener?.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus({ preventScroll: true })
    }
  }, [showMobileOverlay])
  // Back before its last leave had ended: a slide along the tab bar hides the
  // one that goes with it (`KeepAlivePages`).
  useLayoutEffect(() => {
    if (showMobileOverlay && overlayPanelRef.current) overlayPanelRef.current.style.visibility = ""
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
        // The panel that ends the row, whose right corner a push's opening
        // slide carries to the screen's edge (`data-push-reveal`).
        data-push-edge={isDesktop ? (detailStowed || mainFullWidth || oneBesideSidebar ? "main" : "detail") : undefined}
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
              // Under an expanded detail it keeps its place, covered, as the
              // panel below it is.
              className="header-bar-grid header-bar-grid-main h-full min-w-0 cursor-pointer"
              inert={detailWide}
              // No drawer in this slot (the open sidebar has its own), so the
              // title starts where the search's ‹ comes: it steps aside while a
              // search is open (globals.css).
              data-no-drawer={isDesktop && sidebarOpen ? "" : undefined}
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
                // The main region ends 12px short of the divider
                // (`--header-main-w`), so 28px is 16px past it: where the
                // panel's own large title stands, which then goes straight up.
                // At 12 it began ON the divider, and the title landed flush
                // against it (the owner's iPad, 27 Dec 2026).
                // Expanded, it is the whole bar. With no panel under it (one
                // panel beside the sidebar, a full-width page) its buttons
                // stand past the screen's edge: hidden, or a keyboard's Tab
                // reaches them and scrolls the whole shell across.
                // `relative` ALWAYS: it is what its title is placed against
                // (`offsetParent`, header-title.tsx). Without it that was the
                // whole row, except while the slide back gave this a transform
                // — measured then, the title landed on the list's own title
                // once it ended (the owner's iPad, 28 Dec 2026).
                className={cn("header-bar-grid header-bar-grid-detail h-full min-w-0 cursor-pointer", detailWide ? "absolute inset-0 z-[3] bg-[var(--chrome)] px-4" : "relative flex-1 pl-7", !detailWide && (oneBesideSidebar || mainFullWidth) && "invisible")}
                data-detail-region
                onClick={(e) => { if (e.target === e.currentTarget) scrollDetailToTop() }}
              >
                {/* Its Close, where the page has no list to choose another
                    from, and Expand (`DetailLeading`). */}
                <div className="flex h-full items-center" onClick={(e) => { if (e.target === e.currentTarget) scrollDetailToTop() }}>
                  <DetailLeading
                    wide={detailWide}
                    onToggle={() => {
                      expandByTapRef.current = true
                      setWideAt(detailWide ? null : shellPathname)
                    }}
                    onFilledChange={onDetailFilled}
                  />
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
          <SplitPanels
            stowed={detailStowed}
            onStowedChange={setDetailStowed}
            // 720 = SPLIT_MIN_PX (two phone-width panels); see lib/layout/panel-widths.
            // Not while the open sidebar leaves room for one panel only.
            className={cn(!oneBesideSidebar && !detailWide && "md:min-w-[720px]")}
            wide={detailWide}
            pushedBy={pushLayout}
            main={
              <div ref={mainPanelRef} className="h-full flex flex-col overflow-hidden relative">
                {children}
                <TabSlideSheet />
                {isDesktop && <SheetCorners slot="main" />}
              </div>
            }
            // Detail panel — desktop only. Pre-hydration, `isDesktop` is
            // forced false (server snapshot) while the CSS `md:` panel is
            // already visible — without the placeholder the panel painted as
            // a bare void until hydration. The placeholder is display:none'd
            // by the same md: rule on phones, so it costs nothing there.
            detail={
              <div ref={detailPanelRef} role="region" aria-label="Detail panel" className="relative h-full">
                <SheetCorners slot="detail" />
                {isDesktop ? (
                  <DetailSlot host={detailHost} />
                ) : !hydrated ? (
                  <div className="flex flex-col items-center justify-center h-full text-muted-foreground bg-background">
                    <p>Select an item to view details</p>
                  </div>
                ) : null}
              </div>
            }
          />
        </div>
      </div>

      {/* Mobile detail overlay — sits above main content but behind the nav pill.
          z-[55] beats page headers (z-50), nav pill z-[60] wins. */}
      {(showMobileOverlay || overlayLeaving) && (
        <FreezeDetailPanel frozen={!showMobileOverlay}>
        <div
          ref={overlayPanelRef}
          data-detail-overlay
          role="region"
          aria-label="Detail panel"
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
          {/* The item a slide along the tab bar moves (`TabSlideSheet`). */}
          <div data-detail-item className="h-full">
            <DetailSlot host={detailHost} />
          </div>
          <SheetCorners slot="detail" />
          {showMobileOverlay && <EdgeSwipeBack target={overlayPanelRef} onBack={backFromDetail} />}
        </div>
        </FreezeDetailPanel>
      )}

      {/* The open record, rendered once and shown by whichever place above is
          up, so turning the phone moves it instead of building it again
          (`DetailSlot`). After both: their effects run first. */}
      {detailHost && (isDesktop || showMobileOverlay || overlayLeaving) && (
        <FreezeDetailPanel frozen={!isDesktop && !showMobileOverlay}>
          {createPortal(<DetailPanelContent held={isDesktop || showMobileOverlay ? null : overlayRoute} />, detailHost)}
        </FreezeDetailPanel>
      )}

      {/* Floating nav pill — always mounted, animates opacity based on sidebar state */}
      <NavPill />
      </div>
    </div>
  )
}

export function AppShell({ children }: AppShellProps) {
  useEffect(warmPanels, [])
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
