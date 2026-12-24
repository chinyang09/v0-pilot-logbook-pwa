"use client"

import { useEffect } from "react"
import { mutate } from "swr"

import { PageLoading } from "@/components/ui/page-loading"
import { useAuth } from "@/components/providers/auth-provider"
import { CACHE_KEYS, refreshAllData } from "@/hooks/data"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { useDesktopDetailClose, useMainPanelFullWidth } from "@/lib/layout/panel-mode"
import { FlightDetail } from "@/components/flight-detail"
import { syncService } from "@/lib/sync"

import { usePageActive, useRouteShown } from "@/hooks/use-page-active"
import { whenIdle } from "@/lib/utils/idle"
import { PageContainer } from "@/components/page-container"
import { FlightDashboard } from "@/components/dashboard/flight-dashboard"

const refreshAllDataWhenIdle = () => whenIdle(() => void refreshAllData())

/**
 * The FLIGHT DECK — the app's home: am I fine, where am I in my duty, what is
 * this or the next duty like (the owner, Nov 2026: the flight dashboard and
 * the summary are two pages, "summary will be one by itself"). The Summary is
 * `/summary`.
 *
 * Laid out to the available height and read like an instrument, in a couple
 * of seconds: a pilot should never have to scroll to find out whether they
 * are legal.
 */
export default function Dashboard() {
  const { isLoading: authLoading, isAuthenticated } = useAuth()

  // No `onDataChanged` subscription here: `SyncProvider` owns the one global
  // one. This page is keep-alive, so a second permanent subscriber just ran
  // the whole refresh twice per sync cycle.

  // Keep-alive: only the active tab owns the header actions, and re-activation
  // refreshes data so the retained page never shows stale numbers — at idle,
  // not in the tab switch (see whenIdle).
  const isActive = usePageActive("/", refreshAllDataWhenIdle)

  // The WHOLE WIDTH on a desktop, like the FDP chart (the owner, Nov 2026):
  // the tiles are the page, and a card grows out of its tile over it. The
  // detail panel comes back only for a flight opened from a card (Open
  // TR438), and goes again when it is closed.
  const { selectedId, setSelectedId, setDetailContent, backFromDetail } = useDetailPanel()
  const isDesktop = useIsDesktop()
  // `w:<id>` was a widget's card in the panel, before the page took the
  // whole width — a selection remembered from then is no flight.
  const flightId = selectedId && !selectedId.startsWith("w:") ? selectedId : null
  useMainPanelFullWidth(isActive && !flightId)
  // The pathname moves in the same render as the selection; the active-route
  // store a commit later. Gating on both stops a navigation away from writing
  // the ARRIVING page's selection into this page's panel for a frame.
  const onDashboard = useRouteShown()
  // Beside the deck the flight has no list to be swapped for: the detail's
  // header carries a Close (the owner's iPad, Dec 2026: "no way to exit from
  // the detail panel"). Back, so the entry the open pushed goes with it.
  useDesktopDetailClose(isActive && onDashboard && isDesktop && flightId ? backFromDetail : null)
  useEffect(() => {
    // Keep-alive: a hidden dashboard must not write the panel another page owns.
    if (!isActive || !onDashboard) return
    if (selectedId?.startsWith("w:")) {
      setSelectedId(null, { explicit: false })
      return
    }
    setDetailContent(
      selectedId ? (
        <div className="h-full overflow-hidden bg-background">
          <FlightDetail
            key={selectedId}
            selection={selectedId}
            isDesktop={isDesktop}
            onSelect={setSelectedId}
            onFlightAdded={() => {
              mutate(CACHE_KEYS.flights)
              if (navigator.onLine) syncService.fullSync()
            }}
            onClose={() => setSelectedId(null)}
          />
        </div>
      ) : null
    )
  }, [isActive, onDashboard, selectedId, isDesktop, setDetailContent, setSelectedId])

  if (authLoading) {
    return <PageLoading />
  }

  if (!isAuthenticated) {
    return null
  }

  // NO large title (the owner, Dec 2026, on an iPad: "remove the header for
  // flight deck - it is causing too much scroll problems"): the title that
  // slid into the bar made the page scroll to dock it, a card dock it first,
  // and the sticky timeline wait for it. The bar keeps its drawer; the deck
  // is the page from under it — a column the panel tall at least (`fill`),
  // taller when the tiles reach the second screen, the timeline sticky at
  // the top with the tiles going under it. The gap under the bar is every
  // page's (`pt-4`), and the foot ends one grid gap over the nav
  // (`--deck-bottom`). Add Widget and Done are in the timeline's place while
  // arranging (`ArrangeBar`).
  return (
    <PageContainer fill>
      <div className="flex flex-1 flex-col px-panel pt-4 pb-[var(--deck-bottom)]">
        <FlightDashboard />
      </div>
    </PageContainer>
  )
}
