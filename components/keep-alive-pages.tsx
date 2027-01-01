"use client"

import { useState, useEffect, useLayoutEffect, useRef, useMemo, memo, Suspense, lazy, Component, type ReactNode, type ErrorInfo } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { ActiveRouteProvider, KeepAlivePageScope } from "@/hooks/use-page-active"
import { KeepAliveDetailPanel } from "@/hooks/use-detail-panel"
import { PageLoading } from "@/components/ui/page-loading"
import { ErrorScreen } from "@/components/ui/error-screen"
import { type KeepAliveRouteKey } from "@/components/keep-alive-routes"
import {
  decidePageTransition,
  setPageTransitionRunning,
  snapshotLeavingPage,
  takeLeavingSnapshot,
  takeLeavingHeader,
  consumeUAVisualTransition,
  discardLeavingSnapshot,
  tabDirection,
  type PageTransitionKind,
} from "@/lib/layout/page-transition"

/**
 * Error boundary for lazy-loaded persistent pages.
 * Catches chunk load failures and render errors so they
 * don't crash the entire app.
 */
class PageErrorBoundary extends Component<
  { children: ReactNode },
  { error: unknown }
> {
  constructor(props: { children: ReactNode }) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error: unknown): { error: unknown } {
    return { error: error ?? new Error("Unknown error") }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("[App] Page error boundary caught:", error, errorInfo)
  }

  render() {
    if (this.state.error) {
      return (
        <ErrorScreen
          error={this.state.error}
          title="Page Failed to Load"
          message="This page encountered an error. Please reload the app."
        />
      )
    }
    return this.props.children
  }
}

/**
 * Lazy-imported page components — we manage their lifecycle directly,
 * bypassing Next.js's internal LayoutRouter which would unmount them
 * on navigation even if we cached the `children` prop.
 *
 * Keyed by the shared registry in `keep-alive-routes.ts` — the
 * `Record<KeepAliveRouteKey, …>` type makes adding/removing a route in one
 * file without the other a compile error (the two lists had drifted before).
 * Dashboard and roster are in the keep-alive set so every primary tab
 * switches instantly: the dashboard is the most-visited page (Recharts
 * remount was the dominant cost; its FDP data was already module-cached)
 * and the roster list is virtualized, so the retained DOM is bounded.
 */
type PageModule = { default: React.ComponentType }

const PAGE_IMPORTERS: Record<KeepAliveRouteKey, () => Promise<PageModule>> = {
  "/": () => import("@/app/(app)/page"),
  "/logbook": () => import("@/app/(app)/logbook/page"),
  "/aircraft": () => import("@/app/(app)/aircraft/page"),
  "/airports": () => import("@/app/(app)/airports/page"),
  "/crew": () => import("@/app/(app)/crew/page"),
}

/**
 * Chunks already fetched, by route — filled by `preloadKeepAlivePages`.
 *
 * The FIRST visit to each tab used to show the Suspense spinner for ~300ms
 * while its chunk downloaded (measured on a production build: 11–18 frames of
 * spinner, the toolbar lagging behind). Fetching the chunks while the app is
 * idle fixes the download — but not on its own: `lazy` still suspends for a
 * frame on a promise that has ALREADY resolved, because a promise only ever
 * settles asynchronously. So once a chunk is here, the lazy factory hands
 * React a thenable that settles synchronously inside `then`, which React
 * resolves on the spot (`lazy` checks its status right after calling `then`)
 * and the page renders in the same commit as the navigation.
 */
const loadedPages = new Map<KeepAliveRouteKey, PageModule>()

function loadPage(key: KeepAliveRouteKey): Promise<PageModule> {
  return PAGE_IMPORTERS[key]().then((m) => {
    loadedPages.set(key, m)
    return m
  })
}

const PERSISTENT_PAGES = Object.fromEntries(
  (Object.keys(PAGE_IMPORTERS) as KeepAliveRouteKey[]).map((key) => [
    key,
    lazy(() => {
      const ready = loadedPages.get(key)
      if (!ready) return loadPage(key)
      const settled = { then: (resolve: (m: PageModule) => void) => resolve(ready) }
      return settled as unknown as Promise<PageModule>
    }),
  ]),
) as Record<KeepAliveRouteKey, React.LazyExoticComponent<React.ComponentType>>

/** Fetch every tab's chunk once the app has gone idle. Idempotent. */
let preloadScheduled = false
function preloadKeepAlivePages() {
  if (preloadScheduled || typeof window === "undefined") return
  preloadScheduled = true
  const run = () => {
    for (const key of Object.keys(PAGE_IMPORTERS) as KeepAliveRouteKey[]) {
      if (!loadedPages.has(key)) loadPage(key).catch(() => {})
    }
  }
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 4000 })
  else setTimeout(run, 2000)
}

/**
 * One kept-alive page, memoized on its route key — which never changes for a
 * given mount, so this subtree is only ever rendered by the page itself.
 *
 * Without the `memo` the surrounding stack recreated `<PageComponent />` on
 * every navigation, and a new element is a re-render however unchanged the
 * props are. All six retained pages therefore re-rendered on every tab switch,
 * for a route change that concerns two of them. (The wrapper `div` still
 * re-renders — its visibility/z-index DO change — but a div is not a page.)
 */
const KeepAlivePage = memo(function KeepAlivePage({
  routeKey,
  shown,
  search,
}: {
  routeKey: KeepAliveRouteKey
  /** This page's route is the pathname (same commit as the route change). */
  shown: boolean
  /** The current query string; the scope holds this page's own while hidden. */
  search: string
}) {
  const PageComponent = PERSISTENT_PAGES[routeKey]
  // The page ELEMENT is made once: `shown` and `search` reach the page through
  // the scope's contexts, so a re-render here (two pages per navigation) does
  // not re-render the page itself.
  const page = useMemo(
    () => (
      <KeepAliveDetailPanel routeKey={routeKey}>
        {/* Shared spinner instead of a blank pane while the lazy chunk loads on
            the first visit to this tab. */}
        <Suspense fallback={<PageLoading />}>
          <PageComponent />
        </Suspense>
      </KeepAliveDetailPanel>
    ),
    [PageComponent, routeKey],
  )
  return (
    <PageErrorBoundary>
      {/* Lets the data hooks hold their last value while this page is hidden
          behind another tab (`useHeldWhileHidden`), and gives the page its own
          route answers (`useRouteShown`, `usePageSearchParams`). */}
      <KeepAlivePageScope routeKey={routeKey} shown={shown} search={search}>
        {page}
      </KeepAlivePageScope>
    </PageErrorBoundary>
  )
})

/**
 * Normalise pathname → route key.
 *
 * Only EXACT top-level matches map to a persistent page. Sub-routes
 * (/aircraft/new, /crew/[id], /airports/[icao], …) must keep their own key —
 * collapsing them to the first segment made `isPersistent` true, so
 * KeepAlivePages rendered the kept-alive LIST page and never rendered
 * `children`: the URL changed but the screen didn't. That silently swallowed
 * every mobile [+] navigation (router.push("/aircraft/new") etc.) and all
 * entity-detail deep links.
 */
function routeKeyFromPathname(pathname: string | null): string {
  if (!pathname) return "/"
  const path = pathname.split("?")[0]
  const segments = path.split("/").filter(Boolean)
  if (segments.length === 0) return "/"
  if (segments.length === 1) return `/${segments[0]}`
  return path
}

/**
 * KeepAlivePages — renders heavy pages via lazy imports and keeps them
 * mounted across navigations using visibility:hidden + absolute positioning.
 *
 * Why not cache Next.js `children`?
 * Next.js wraps pages in internal LayoutRouter components that detect
 * navigation and unmount their contents — so caching the element tree
 * from `children` doesn't prevent remounting.
 *
 * Why visibility:hidden instead of display:none?
 * display:none removes elements from layout, resetting scrollTop to 0
 * and breaking virtualizer measurements. visibility:hidden keeps elements
 * in the layout tree, preserving scroll positions and container dimensions.
 */
/**
 * Copies the page Next is about to take away, for it to slide out
 * (`snapshotLeavingPage`). A layout-effect cleanup: it runs in the commit
 * that changes the route, BEFORE React removes the old page's nodes — on a
 * route change this component's cleanup comes before its sibling's subtree
 * is mutated, and on the wrapper's removal children are visited first.
 */
function LeavingSnapshot({ routeKey }: { routeKey: string }) {
  // Its own (hidden) node finds the page: the wrapper's ref is not attached
  // yet when a child's layout effect first runs, and is detached first on
  // the wrapper's removal.
  const markerRef = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const host = markerRef.current?.parentElement ?? null
    return () => snapshotLeavingPage(host)
  }, [routeKey])
  return <span ref={markerRef} hidden />
}

/** How long each kind runs, its exit included (globals.css `.page-*`). */
/** A little over each kind's CSS (globals.css, "NAVIGATION MOTION"): the
 *  slide's 240ms in (180 out), the tab crossfade's 70ms. */
const TRANSITION_MS: Record<PageTransitionKind, number> = { push: 270, pop: 270, fade: 90 }
/** A switch between two tabs of the bar: the sheet's content slide (globals.css `--nav-tab-slide-ms`). */
const TAB_SLIDE_MS = 220

/** What decides the colours on screen: the mode on <html> and the applied palette. */
function themeSignature(): string {
  return `${document.documentElement.className}|${document.getElementById("oooi-palette")?.textContent ?? ""}`
}

export function KeepAlivePages({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const search = useSearchParams()?.toString() ?? ""
  const routeKey = routeKeyFromPathname(pathname)
  const isPersistent = routeKey in PERSISTENT_PAGES

  // Track which persistent routes have been visited (mount on first visit)
  const [visited, setVisited] = useState<Set<string>>(() =>
    isPersistent ? new Set([routeKey]) : new Set()
  )

  useEffect(() => {
    if (routeKey in PERSISTENT_PAGES && !visited.has(routeKey)) {
      setVisited(prev => new Set(prev).add(routeKey))
    }
  }, [routeKey, visited])

  // Render list derived per-render: the first commit of a first visit already
  // includes the new route. Waiting for the `visited` effect produced one
  // commit where the route was persistent but not yet visited — neither the
  // page nor `children` rendered, flashing a blank frame on every first visit
  // to a tab.
  const renderKeys =
    isPersistent && !visited.has(routeKey) ? [...visited, routeKey] : [...visited]

  // Freeze hidden pages' box to the size they had when deactivated. Hidden
  // pages keep layout on purpose (visibility:hidden preserves scroll +
  // virtualizer measurements) — but with `inset-0` they also TRACKED the
  // container, so every split-panel drag frame fired ResizeObservers and
  // re-rendered up to six retained pages (drag jank). Pinning width/height
  // while hidden keeps their dimensions constant (no observer work); on
  // activation the box is released back to inset-0 and the page re-measures
  // once through its normal resize path.
  const stackRef = useRef<HTMLDivElement>(null)
  const pageElsRef = useRef(new Map<string, HTMLDivElement>())
  // The stack's size, kept by an observer. Reading the box in the effect below
  // forced a layout of the whole app on every tab switch (~160ms of it at a 4×
  // CPU throttle) right before the browser laid it out again for the frame —
  // an observer is told the size after a layout it was doing anyway.
  const stackSizeRef = useRef<{ width: number; height: number } | null>(null)
  useEffect(() => {
    const stack = stackRef.current
    if (!stack) return
    const ro = new ResizeObserver(([entry]) => {
      const box = entry.borderBoxSize?.[0]
      stackSizeRef.current = box
        ? { width: box.inlineSize, height: box.blockSize }
        : { width: entry.contentRect.width, height: entry.contentRect.height }
    })
    ro.observe(stack)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const stack = stackRef.current
    if (!stack) return
    // Only a HIDDEN page needs the size, and on the first mount there is none —
    // so the box is not read at all then, rather than forcing a layout at boot.
    let size = stackSizeRef.current
    pageElsRef.current.forEach((el, key) => {
      if (key === routeKey) {
        el.style.width = ""
        el.style.height = ""
        el.style.right = "0"
        el.style.bottom = "0"
      } else {
        size ??= stack.getBoundingClientRect()
        el.style.right = "auto"
        el.style.bottom = "auto"
        el.style.width = `${size.width}px`
        el.style.height = `${size.height}px`
      }
    })
  }, [routeKey])

  // A page hidden while the THEME changed comes back with no transitions for
  // its first frames. Its subtree was skipped while hidden (content-visibility),
  // so its styles are only brought up to date as it is shown — and every
  // element with a colour transition then animated from the old theme to the
  // new one: the Flight Deck's tiles and dots faded across after a theme change
  // in Settings (the owner's "flash", Dec 2026). A layout effect, so the
  // attribute is in the same style pass as the reveal; only after a theme
  // change, so an ordinary tab switch pays nothing.
  const themeSeenRef = useRef(new Map<string, string>())
  useLayoutEffect(() => {
    const sig = themeSignature()
    pageElsRef.current.forEach((el, key) => {
      if (key !== routeKey) {
        if (!themeSeenRef.current.has(key)) themeSeenRef.current.set(key, sig)
        return
      }
      const seen = themeSeenRef.current.get(key)
      themeSeenRef.current.delete(key)
      if (seen === undefined || seen === sig) return
      el.setAttribute("data-theme-settle", "")
      requestAnimationFrame(() => requestAnimationFrame(() => el.removeAttribute("data-theme-settle")))
    })
  }, [routeKey])

  useEffect(() => {
    preloadKeepAlivePages()
  }, [])

  // PAGE TRANSITIONS (the owner, Dec 2026: like the Claude app on Android).
  // Run before paint in the commit that changed the route: the arriving page
  // slides or fades in, the leaving one out — a kept-alive page held visible
  // for the length of it, any other page as the copy taken as it left
  // (`LeavingSnapshot`). Transform and opacity only, on the compositor; the
  // previous one is settled at once if another navigation comes first.
  const childrenWrapRef = useRef<HTMLDivElement>(null)
  const lastKeyRef = useRef(routeKey)
  const settleRef = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    const prev = lastKeyRef.current
    if (prev === routeKey) return
    lastKeyRef.current = routeKey
    settleRef.current?.()
    const stack = stackRef.current
    if (!stack) return
    const decided = decidePageTransition(prev, routeKey)
    // A back the browser has already animated (Android's predictive back):
    // the page is simply there, as the gesture showed it.
    // The phone's detail overlay coming back WITH this change (a tab back to
    // a flight left open, Back from a picker or from a page the flight led
    // to, a link to a record — desktop-layout marks it): it IS the screen
    // arriving, so it takes the route's move below. The mark is used once.
    const overlayEnter = document.querySelector<HTMLElement>("[data-overlay-route-enter]")
    overlayEnter?.removeAttribute("data-overlay-route-enter")
    if (consumeUAVisualTransition()) {
      takeLeavingHeader()
      discardLeavingSnapshot()
      return
    }
    const kind: PageTransitionKind = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "fade" : decided
    // A slide along the tab bar has its own sheet over the pages
    // (`TabSlideSheet`), which fades off the page once it is there: nothing
    // under it is drawn arriving or leaving.
    if (document.querySelector("[data-tab-slide-sheet]")) {
      // Nor the phone's detail leaving: the slide has already taken it away, and
      // it came back for a moment, fading over the page that had arrived.
      const gone = document.querySelector<HTMLElement>("[data-overlay-route-leave]")
      if (gone) gone.style.visibility = "hidden"
      takeLeavingHeader()
      discardLeavingSnapshot()
      return
    }
    // The phone's detail overlay was on screen and leaves with this change:
    // on a tab it fades off the arriving page itself (desktop-layout), solid
    // at once — anything fading under it showed through it. On a push or a
    // pop it IS the leaving screen and moves as one (below); the list it
    // covered is never drawn leaving — drawn, it showed through the overlay
    // as that faded (Dec 2026, the owner's "flashes").
    const overlayLeave = document.querySelector<HTMLElement>("[data-overlay-route-leave]")
    if (overlayLeave) {
      takeLeavingHeader()
      discardLeavingSnapshot()
      if (kind === "fade") return
    }
    const pageIn = routeKey in PERSISTENT_PAGES ? pageElsRef.current.get(routeKey) : childrenWrapRef.current
    const incoming = overlayEnter ?? pageIn
    // The page under an arriving overlay is not drawn arriving: hidden for
    // the length of it, or it showed through the overlay as that came in.
    const covered = overlayEnter ? pageIn ?? null : null
    const leavingKept = prev in PERSISTENT_PAGES
    const outgoing = overlayLeave ?? (leavingKept ? (pageElsRef.current.get(prev) ?? null) : takeLeavingSnapshot(stack))
    // On a phone the header goes WITH its page (the Claude app moves the whole
    // screen): a copy of the leaving header rides in the leaving page, and the
    // shell's header takes the arriving page's animation. Beside a detail
    // panel the header spans both panels and stays put. The overlay carries
    // its own header, so one leaving needs no copy, and one arriving takes
    // the place of the shell's (hidden under it) — the leaving page's copy
    // still leaves with it.
    // A TAB's fade moves nothing in the header (the owner's video of the
    // Claude app, Dec 2026): the band, the drawer and the buttons' surfaces
    // stay, a changed icon or title simply swaps, and only the page under it
    // crossfades. A push and a pop take the header with the page.
    const leavingHeader = takeLeavingHeader()
    const header =
      !window.matchMedia("(min-width: 720px)").matches && outgoing && (leavingHeader || overlayLeave)
        ? document.querySelector<HTMLElement>("[data-shell-header]")
        : null
    const headerShown = !!header && !header.classList.contains("hidden")
    const headerTravels = headerShown || (!!header && !!overlayEnter)
    if (!incoming) {
      if (!leavingKept) outgoing?.remove()
      return
    }
    if (covered) covered.style.visibility = "hidden"
    if (outgoing && overlayLeave) {
      // Its fade-off is desktop-layout's fallback; the route's move replaces
      // it. Under the arriving page on a push, as any page leaving is; over
      // it (its own z-100) on a pop.
      overlayLeave.classList.remove("detail-route-leave")
      if (kind === "push") overlayLeave.style.zIndex = "0"
    } else if (outgoing) {
      if (leavingKept) {
        outgoing.style.visibility = "visible"
        outgoing.style.contentVisibility = "visible"
      } else {
        outgoing.removeAttribute("style")
        outgoing.className = "absolute inset-0 flex flex-col bg-background"
        outgoing.setAttribute("aria-hidden", "true")
      }
      // Under the arriving page on a push, over it on a pop and a fade — and,
      // with the header travelling, over the arriving header too (the
      // shell's header is z-99, earlier in the tree). Over an arriving
      // overlay (z-55) too, on a pop and a fade.
      outgoing.style.zIndex = kind === "push" ? "0" : overlayEnter ? "100" : headerTravels ? "99" : "2"
      if (headerTravels && leavingHeader && kind !== "fade") outgoing.appendChild(leavingHeader)
      outgoing.style.pointerEvents = "none"
      outgoing.setAttribute("inert", "")
    }
    if (overlayEnter) {
      // Its own fade is the fallback; the route's move replaces it.
      overlayEnter.classList.remove("detail-fade-enter")
    }
    // Between two TABS of the bar the sheet's content slides in from the side
    // of the tab chosen (the owner's recording of the Claude app): the page
    // with a large title slides its sheet's content and crossfades its title
    // (the sheet stays); a page that is all sheet slides whole. The arriving
    // page is solid under the leaving one, so the sheets never dip.
    const dir = kind === "fade" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? tabDirection(prev, routeKey) : 0
    const classesOf = (el: HTMLElement, side: "in" | "out") =>
      dir === 0
        ? [`page-${kind}-${side}`]
        : [`page-tab-${side}`, el.querySelector("[data-tab-slide]") ? "page-tab-sheet" : "page-tab-box", ...(dir < 0 ? ["page-tab-l"] : [])]
    const outClasses = outgoing ? classesOf(outgoing, "out") : []
    const inClasses = classesOf(incoming, "in")
    outgoing?.classList.add(...outClasses)
    incoming.classList.add(...inClasses)
    // Only a push and a pop animate the header. On a tab the old header is
    // held, whole, over the new one for the first half of the crossfade and
    // then dropped: the band and the button surfaces never move, a changed
    // icon or title swaps at the middle of the fade, as the recording does.
    const headerAnim = headerShown && header && kind !== "fade" ? `page-${kind}-in` : null
    if (headerAnim && header) header.classList.add(headerAnim)
    if (kind === "fade" && headerTravels && header && leavingHeader) {
      leavingHeader.style.zIndex = "100"
      leavingHeader.classList.add("header-swap-out")
      header.parentElement?.appendChild(leavingHeader)
    }
    setPageTransitionRunning(true)
    let done = false
    const settle = () => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      incoming.classList.remove(...inClasses)
      if (headerAnim && header) header.classList.remove(headerAnim)
      leavingHeader?.remove()
      if (covered) {
        // As React left it: a kept page shown only while its route is.
        covered.style.visibility = covered === childrenWrapRef.current || lastKeyRef.current === routeKey ? "visible" : "hidden"
      }
      if (outgoing === overlayLeave && overlayLeave) {
        // React's own node, gone once its leave is over: only our marks off.
        overlayLeave.classList.remove(...outClasses)
        overlayLeave.style.zIndex = ""
      } else if (outgoing) {
        outgoing.classList.remove(...outClasses)
        if (!leavingKept) outgoing.remove()
        else {
          // As React last left it — unless the pilot is already back on it.
          const shown = lastKeyRef.current === prev
          outgoing.style.visibility = shown ? "visible" : "hidden"
          outgoing.style.contentVisibility = shown ? "visible" : "hidden"
          outgoing.style.zIndex = shown ? "1" : "0"
          outgoing.style.pointerEvents = shown ? "auto" : "none"
          outgoing.removeAttribute("inert")
        }
      }
      if (settleRef.current === settle) settleRef.current = null
      setPageTransitionRunning(false)
    }
    const timer = window.setTimeout(settle, dir === 0 ? TRANSITION_MS[kind] : TAB_SLIDE_MS)
    settleRef.current = settle
  }, [routeKey])
  useEffect(() => () => settleRef.current?.(), [])

  // Focus management: blur elements inside hidden pages on route change
  const prevRouteRef = useRef(routeKey)
  useEffect(() => {
    if (routeKey !== prevRouteRef.current) {
      const active = document.activeElement as HTMLElement | null
      if (active && active !== document.body) {
        const hidden = active.closest('[data-keepalive-hidden="true"]')
        if (hidden) active.blur()
      }
      prevRouteRef.current = routeKey
    }
  }, [routeKey])

  return (
    <ActiveRouteProvider activeRoute={routeKey}>
      {/* Stacking container — persistent pages are absolutely positioned inside */}
      <div ref={stackRef} className="flex-1 relative overflow-hidden">
        {/* Persistent pages: lazy-mounted on first visit, never unmounted */}
        {renderKeys.map(key => {
          const isActive = key === routeKey
          return (
            <div
              key={key}
              ref={(el) => {
                if (el) pageElsRef.current.set(key, el)
                else pageElsRef.current.delete(key)
              }}
              data-keepalive-hidden={!isActive ? "true" : undefined}
              data-page-box
              className="absolute inset-0 flex flex-col bg-background"
              style={{
                visibility: isActive ? "visible" : "hidden",
                // The hidden page's subtree is SKIPPED — no style, layout or
                // paint — and its rendering state (scroll offsets included) is
                // kept for when it is shown. `visibility` alone is inherited, so
                // flipping it restyled BOTH pages' whole subtrees on every tab
                // switch: ~1,400 elements, 155–171ms at a 4× throttle, the
                // biggest single task of a switch. `visibility` stays as well,
                // for an engine without `content-visibility` — the page is
                // hidden either way, only the cost differs.
                contentVisibility: isActive ? "visible" : "hidden",
                pointerEvents: isActive ? "auto" : "none",
                zIndex: isActive ? 1 : 0,
              }}
            >
              <KeepAlivePage routeKey={key as KeepAliveRouteKey} shown={key === routeKey} search={search} />
            </div>
          )
        })}

        {/* Non-persistent routes: render Next.js children normally */}
        {!isPersistent && (
          <div ref={childrenWrapRef} data-page-box className="absolute inset-0 flex flex-col bg-background" style={{ zIndex: 1 }}>
            <LeavingSnapshot routeKey={routeKey} />
            {children}
          </div>
        )}
      </div>
    </ActiveRouteProvider>
  )
}
