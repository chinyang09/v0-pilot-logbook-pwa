"use client"

import { warmFlightsCache } from "@/hooks/data/use-flights"
import { warmScheduleCache } from "@/hooks/data/use-schedule"
import { warmCurrenciesCache } from "@/hooks/data/use-currencies"
import { warmDiscrepanciesCache } from "@/hooks/data/use-discrepancies"
import { useEffect, memo, useMemo } from "react"
import { useRouter, usePathname } from "next/navigation"
import { useReducedMotion } from "framer-motion"
import { useDesktopPill, useIsDesktop, useHydrated, TOP_NAV } from "@/hooks/use-is-desktop"
import { useSidebar } from "@/hooks/use-sidebar-context"
import { usePreferences } from "@/components/providers/preferences-provider"
import { navHrefs } from "@/components/nav-sections"
import { haptic } from "@/lib/utils/haptics"
import { isShortcut } from "@/lib/utils/shortcuts"
import type { NavTab } from "@/types/db/stores.types"
import { normaliseNavTabs } from "@/lib/utils/nav-tabs"
import { DesktopPillMorph } from "@/components/nav/desktop-pill"
import { tabHref } from "@/components/nav/geometry"
import { MobilePillMorph } from "@/components/nav/mobile-pill"
import { TabletSidebar } from "@/components/nav/tablet-sidebar"

/**
 * Which tab a route lights. A tab's OWN page wins over a family match: the
 * Logbook tab also stands for Currencies, so with a
 * Currencies tab in the bar as well `/currencies` matched both — the blob went
 * to whichever came first and BOTH labels read as selected.
 */
/**
 * The nav, from the hardware: `1`–`4` are the tabs in the pilot's own order
 * (a keyboard on a tablet, a desktop window), and a tap on any nav link ticks
 * where the device can (`haptic`) — the tab bar is the one control touched on
 * every visit, and a physical one would click. Both are window listeners, so
 * neither re-renders the nav; the tick is read at the capture phase, before
 * the route change, inside the tap itself.
 */
function useHardwareNav(tabs: readonly NavTab[]) {
  const router = useRouter()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key < "1" || e.key > "9" || e.key.length !== 1 || !isShortcut(e)) return
      const key = tabs[Number(e.key) - 1]
      const href = key ? tabHref(key) : undefined
      if (!href) return
      e.preventDefault()
      router.push(href, { scroll: false })
    }
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.("[data-nav-link]")) haptic("tick")
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("click", onClick, true)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("click", onClick, true)
    }
  }, [tabs, router])
}

/**
 * Warm every nav route ONCE, at idle, one route per idle period.
 *
 * Next prefetches a `<Link>` when it scrolls into view, and that includes
 * downloading and EVALUATING the route's client chunks. The sidebar's links
 * only come into view when it opens — so the first open of every session
 * fetched ~40 requests (RSC + page chunks for every section) and evaluated
 * them during the 300ms morph, at the one moment the main thread was needed
 * (~650ms of long tasks per toggle at a 4× CPU throttle). The sidebar's links
 * therefore pass `prefetch={false}` and the same routes are warmed here, when
 * nothing is animating. Online only: offline there is nothing to fetch, and the
 * service worker already holds what it holds.
 */
let navPrefetchScheduled = false
function prefetchNavRoutesWhenIdle(prefetch: (href: string) => void) {
  if (navPrefetchScheduled || typeof window === "undefined") return
  navPrefetchScheduled = true
  const hrefs = [...navHrefs]
  const idle = (fn: () => void) =>
    typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(fn, { timeout: 8000 }) : setTimeout(fn, 1500)
  const next = () => {
    const href = hrefs.shift()
    if (!href) return
    if (navigator.onLine) prefetch(href)
    idle(next)
  }
  // After the first screen has settled, not during it. The lists the pages
  // outside the kept-alive set read (the logbook, roster, currencies, notes) are read
  // then too, so FDP, Currencies and Discrepancies draw whole on their first
  // frame rather than empty and then filled (the owner, Dec 2026).
  window.setTimeout(() => {
    idle(() => {
      void warmFlightsCache().then(warmScheduleCache).then(warmCurrenciesCache).then(warmDiscrepanciesCache).catch(() => {})
    })
    idle(next)
  }, 4000)
}

/**
 * Memoised: it takes no props, and the shell around it re-renders on every
 * selection change (its detail panel and `?selected=` live there) — four times
 * on the tap that adds a flight, each one re-rendering every tab and sidebar
 * item for nothing. It still follows its own route, sidebar and preferences.
 */
export const NavPill = memo(function NavPill() {
  const router = useRouter()
  useEffect(() => {
    prefetchNavRoutesWhenIdle((href) => router.prefetch(href))
  }, [router])
  const canPush = useDesktopPill()
  // From 720px (a tablet) the nav is a sidebar and nothing else.
  const tablet = useIsDesktop()
  const hydrated = useHydrated()
  const { isOpen: sidebarOpen, toggle: toggleSidebar } = useSidebar()
  const pathname = usePathname()
  const { preferences } = usePreferences()
  const prefersReducedMotion = useReducedMotion()

  // Roster is the Logbook tab's second view now: a stored "roster" tab is
  // folded into Logbook and its slot given to the next tab.
  const storedTabs = preferences.navigation.bottomNavTabs
  const tabs = useMemo(() => normaliseNavTabs(storedTabs), [storedTabs])
  useHardwareNav(tabs)

  const desktopPill = (
    <DesktopPillMorph
      tabs={tabs}
      pathname={pathname}
      sidebarOpen={sidebarOpen}
      onToggleSidebar={toggleSidebar}
      prefersReducedMotion={!!prefersReducedMotion}
    />
  )
  const mobilePill = (
    <MobilePillMorph
      tabs={tabs}
      pathname={pathname}
      prefersReducedMotion={!!prefersReducedMotion}
    />
  )

  // Pre-hydration (SSR HTML + the hydration render), useDesktopPill() must
  // report false — JS-picking a variant painted the BOTTOM pill at desktop
  // widths until hydration finished, then jumped to the top pill. Render both
  // variants gated by the same 1120px breakpoint in CSS so the correct one
  // paints immediately; once hydrated, JS picks one and the other unmounts.
  // With the top nav retired (`TOP_NAV`) the bottom bar is a phone's only:
  // before hydration it is drawn below 720px by CSS, as the tablet's
  // sidebar starts closed or comes in once the stores have their values.
  if (!hydrated && !TOP_NAV) return <div className="min-[720px]:hidden">{mobilePill}</div>
  if (!hydrated) {
    return (
      <>
        <div className="hidden min-[1120px]:block">{desktopPill}</div>
        <div className="min-[1120px]:hidden">{mobilePill}</div>
      </>
    )
  }

  if (canPush) return desktopPill
  return tablet ? <TabletSidebar pathname={pathname} prefersReducedMotion={!!prefersReducedMotion} /> : mobilePill
})
