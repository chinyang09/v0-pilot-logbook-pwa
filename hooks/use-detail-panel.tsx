"use client"

import { createContext, useContext, useState, useCallback, useEffect, useInsertionEffect, useRef, useMemo, startTransition, type ReactNode } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { KEEPALIVE_DETAIL_ROUTES } from "@/components/keep-alive-routes"

interface SetSelectedIdOptions {
  /**
   * Pass `false` for PROGRAMMATIC selections (e.g. "auto-select the first
   * section so the desktop panel isn't empty"). A non-explicit selection is
   * stored in state + sessionStorage only — it does NOT mark the route as
   * explicitly selected and does NOT write `?selected=` to the URL. Both of
   * those signals open the full-screen mobile detail overlay when the
   * viewport crosses below the split breakpoint (iPad Split View, window
   * resize), which must only ever happen for selections the user actually
   * made. Defaults to true (user taps).
   */
  explicit?: boolean
}

interface DetailPanelContextType {
  // Set the detail content to render (read with `useDetailContent`)
  setDetailContent: (content: ReactNode | null) => void
  // The selected item ID (stored in URL as ?selected=... for explicit selections)
  selectedId: string | null
  // Set the selected item (updates URL unless opts.explicit === false)
  setSelectedId: (id: string | null, opts?: SetSelectedIdOptions) => void
  /**
   * The detail's own Back (the phone overlay's button): back to the PREVIOUS
   * PAGE when this detail was opened from another page (the crew card's
   * "Seat and logged role" → Settings › Logging, a comparison → its flight),
   * else close the detail onto this page's list. Not for a programmatic close
   * (a delete, a cancel): those stay on the page.
   */
  backFromDetail: () => void
  /**
   * True when the current route's selection was set explicitly this session
   * (user tapped an item / created one) rather than restored from
   * sessionStorage or auto-selected. The mobile overlay opens for explicit
   * selections immediately from state — it must NOT wait for the
   * router.replace URL round-trip, which can be slow or dropped on a phone
   * (offline PWA, service worker, backgrounding) while desktop renders
   * straight from state.
   */
  selectionExplicit: boolean
}

const DetailPanelContext = createContext<DetailPanelContextType | null>(null)
/**
 * The content itself, in a context of its own: only the shell renders it, and
 * every kept-alive page reads `useDetailPanel` — in one value, each
 * `setDetailContent` (a page re-syncing its panel, a Settings section closing)
 * re-rendered all of them, the hidden logbook and Flight Deck included (150ms
 * at 4× on closing a Settings section, Dec 2026 audit).
 */
const DetailContentContext = createContext<ReactNode | null>(null)

/**
 * The panel beside a list with nothing in it: blank. The list's own empty state
 * says so and offers the way in; "Select a deleted item" beside "Nothing
 * Deleted" asked for what could not be done. No record, so nothing to Expand.
 */
export const NOTHING_TO_SELECT: ReactNode = <div className="h-full" />
/** Every route's selection, for `KeepAliveDetailPanel` to read its own page's. */
type Selections = { selections: Record<string, string | null>; explicitBases: Record<string, boolean> }
const DetailSelectionsContext = createContext<Selections | null>(null)

const recordListeners = new Set<() => void>()
/**
 * Each time the pilot opens a record — a tap on the row already lit too, which
 * changes no state and so says nothing to an effect. The shell makes room for
 * the panel then (`desktop-layout.tsx`).
 */
export function onRecordOpened(listener: () => void): () => void {
  recordListeners.add(listener)
  return () => void recordListeners.delete(listener)
}
/** The same for a panel with no record selected yet: a NEW one's form, beside the list. A phone selects its overlay instead. */
export function showDetailPanel(): void {
  recordListeners.forEach((l) => l())
}

const SELECTION_STORAGE_KEY = "detail-panel-selections"

// Get stored selections from sessionStorage
function getStoredSelections(): Record<string, string> {
  if (typeof window === "undefined") return {}
  try {
    const stored = sessionStorage.getItem(SELECTION_STORAGE_KEY)
    return stored ? JSON.parse(stored) : {}
  } catch {
    return {}
  }
}

// Save selection to sessionStorage
function saveSelection(path: string, id: string | null) {
  if (typeof window === "undefined") return
  try {
    const selections = getStoredSelections()
    if (id) {
      selections[path] = id
    } else {
      delete selections[path]
    }
    sessionStorage.setItem(SELECTION_STORAGE_KEY, JSON.stringify(selections))
  } catch {
    // Ignore storage errors
  }
}

interface DetailPanelProviderProps {
  children: ReactNode
}

/**
 * Write `?selected=` one task AFTER the tap that asked for it.
 *
 * Next applies a native history write as a router transition, but one made
 * INSIDE a click rendered synchronously, in that click — and it took the
 * selection's own transition with it, so opening a flight rendered the whole
 * form before the tap could paint (~550ms at a 4× CPU throttle, measured by
 * commit: four commits inside the click; with the write deferred, none). Out
 * of the event, both render in yielding slices. The selection itself still
 * changes in the tap, so the detail opens from state and `pendingUrlWriteRef`
 * covers the task in between, exactly as it covered the router catching up.
 */
let pendingWrite: { kind: "push" | "replace"; timer: number } | null = null
function writeUrlAfterTap(kind: "push" | "replace", url: string) {
  // One write in flight at a time. A second inside the task SUPERSEDES the
  // first but keeps its push — otherwise the entry the open owed is lost.
  if (pendingWrite) {
    window.clearTimeout(pendingWrite.timer)
    if (pendingWrite.kind === "push") kind = "push"
  }
  // Written for THIS page. If the route changed in the meantime, writing it
  // would put the old page's URL on top of the new one.
  const path = window.location.pathname
  const write = {
    kind,
    timer: window.setTimeout(() => {
      if (pendingWrite === write) pendingWrite = null
      if (window.location.pathname !== path) return
      if (kind === "push") window.history.pushState(null, "", url)
      else window.history.replaceState(null, "", url)
    }, 0),
  }
  pendingWrite = write
}

/** Drop an open's push that has not landed yet. True if there was one. */
function cancelPendingPush(): boolean {
  if (pendingWrite?.kind !== "push") return false
  window.clearTimeout(pendingWrite.timer)
  pendingWrite = null
  return true
}

export function DetailPanelProvider({ children }: DetailPanelProviderProps) {
  const pathname = usePathname()
  const router = useRouter()
  const searchParams = useSearchParams()

  const [detailContent, setDetailContentState] = useState<ReactNode | null>(null)
  // Which base route set the content now held. The route-change reset below is
  // a PARENT effect, so it runs after the arriving page's own mount effect has
  // already set that page's content — and cleared it. Re-entering Settings
  // showed "Select an item to view details" over a remembered section.
  const contentOwnerRef = useRef<string | null>(null)
  const baseRef = useRef<string | null>(null)

  // Derive current base route (e.g. "/aircraft", "/airports") from pathname
  const currentBase = useMemo(
    () => "/" + (pathname?.split("/").filter(Boolean)[0] || ""),
    [pathname]
  )
  // Per-route selection map: each base route remembers its own last selection,
  // so switching keep-alive sections instantly re-derives the right selection
  // with no empty flash and no stale cross-route leak. Seeded synchronously from
  // sessionStorage (cleared on PWA close) plus any ?selected= in the current URL.
  // The lazy initializer runs per-environment: on the server sessionStorage is
  // empty ({}), on the client it reads the persisted selections.
  const [selections, setSelections] = useState<Record<string, string | null>>(() => {
    const stored = getStoredSelections()
    const urlSelected = searchParams.get("selected")
    return urlSelected ? { ...stored, [currentBase]: urlSelected } : stored
  })

  // An INSERTION effect: it runs before every layout effect of the commit, so
  // a page that sets its content from the route store's subscription (a
  // layout effect in a child, which runs before this provider's own layout
  // effects) already sees the base it belongs to — as does a mount effect.
  useInsertionEffect(() => {
    baseRef.current = currentBase
  }, [currentBase])
  const setDetailContent = useCallback((content: ReactNode | null) => {
    contentOwnerRef.current = content == null ? null : baseRef.current
    setDetailContentState(content)
  }, [])

  // Effective selectedId: derived during render from the current route's slot.
  // A page arrived at WITH `?selected=` (a note's Open flight, the crew
  // card's "Seat and logged role") takes it in the render that changes the
  // route, not an effect later: the phone's overlay then arrives with the
  // route as the screen arriving (`KeepAlivePages`). A commit later, it
  // faded in over the list already sliding in — the list showed first.
  const [arrivalBase, setArrivalBase] = useState(currentBase)
  if (arrivalBase !== currentBase) {
    setArrivalBase(currentBase)
    const arrivingWith = searchParams.get("selected")
    if (arrivingWith !== null && selections[currentBase] !== arrivingWith) {
      setSelections(prev => ({ ...prev, [currentBase]: arrivingWith }))
    }
  }

  const selectedId = selections[currentBase] ?? null

  // Which base routes had a selection set explicitly (via setSelectedId) this
  // session — memory-only, so restored selections never count as explicit.
  const [explicitBases, setExplicitBases] = useState<Record<string, boolean>>({})
  const selectionExplicit = !!explicitBases[currentBase] && selectedId !== null

  // Sync the current route's selection with external URL changes (back/forward,
  // deep links). Only acts when ?selected= is present — when it's absent we must
  // NOT clobber a sessionStorage-restored selection to null, otherwise the mobile
  // overlay rule (showMobileOverlay requires searchParams.has("selected")) and the
  // restored desktop detail would both break. The identity bail-out makes this
  // idempotent, so it never reverts our own setSelectedId update.
  useEffect(() => {
    const urlSelected = searchParams.get("selected")
    if (urlSelected === null) return
    setSelections(prev =>
      prev[currentBase] === urlSelected ? prev : { ...prev, [currentBase]: urlSelected }
    )
  }, [searchParams, currentBase])

  // ── System back / Android's edge-swipe should UNDO THE LAST MOVE ──────────
  //
  // Opening a detail used to `router.replace`, which writes no history entry —
  // so a swipe-back from an open flight skipped straight past the logbook to
  // whatever came before it. Opening now PUSHES, and the `?selected=` param
  // going away again is what closes the detail. Together those make one back
  // gesture mean "close this and go back to the list".
  //
  // `pushedBase` remembers that WE own the current entry, so the in-app close
  // button can go back rather than replacing (which would leave a dead entry
  // that swallows the next back press). It is cleared on any route change, so
  // a stale ref can only ever fall back to the old replace behaviour.
  const pushedBaseRef = useRef<string | null>(null)
  const lastUrlSelectedRef = useRef<string | null>(searchParams.get("selected"))
  const lastBaseRef = useRef(currentBase)
  const lastPathnameRef = useRef(pathname)
  /**
   * The base whose detail was opened FROM ANOTHER PAGE — arrived at with
   * `?selected=` already in the URL (a link like `/settings?selected=logging`).
   * Its Back is the history's, not "close onto this page's list": the list is
   * a parent the pilot never visited, and Back landed them there instead of
   * on the page they came from.
   */
  const arrivedBaseRef = useRef<string | null>(null)
  /** A base whose selection `backFromDetail` clears once the page has left it. */
  const clearOnLeaveRef = useRef<string | null>(null)
  const backClearedRef = useRef(false)
  /**
   * True from the moment we route a selection until `searchParams` catches up.
   * The re-sync effect below runs on the state change from the SAME tap, before
   * the router has updated the params — so it saw "explicit selection, no
   * `?selected=` in the URL" and helpfully wrote one with `router.replace`,
   * landing on top of the `push` we had just issued and erasing the history
   * entry. That is why the back gesture still skipped the section.
   */
  const pendingUrlWriteRef = useRef(false)

  /*
   * `?selected=` is written with the NATIVE History API, not `router.push`.
   *
   * A router navigation for a search-param change is a full App Router
   * navigation: it asks the server for the route's payload and only commits
   * the history entry once that comes back. Measured on the dev server, the
   * push landed ~1.5s after the tap while the flight itself was written in
   * 55ms. Three costs followed:
   *   - a back gesture inside that window had nothing to pop and left the
   *     section, which is the exact failure the push exists to prevent;
   *   - every flight opened was a server request for what is purely client
   *     state;
   *   - opening a detail needed the network at all, in an offline-first app.
   * Next keeps `useSearchParams` in step with `history.pushState` and
   * `history.replaceState` (supported since 14.1), so the URL changes in the
   * same tick and the server is never asked. Only the QUERY changes here; a
   * change of pathname still goes through the router.
   */

  useEffect(() => {
    const urlSelected = searchParams.get("selected")
    const prev = lastUrlSelectedRef.current
    const prevBase = lastBaseRef.current
    lastUrlSelectedRef.current = urlSelected
    lastBaseRef.current = currentBase
    // The router has caught up with whatever we last wrote.
    pendingUrlWriteRef.current = false
    // Only a back WITHIN a section closes its detail. Leaving the section drops
    // `?selected=` too, and treating that as a close would wipe the section we
    // just arrived at — including its stored selection.
    const prevPathname = lastPathnameRef.current
    lastPathnameRef.current = pathname
    if (prevBase !== currentBase) {
      pushedBaseRef.current = null
      if (prevBase && clearOnLeaveRef.current === prevBase) {
        clearOnLeaveRef.current = null
        setSelections(p => (p[prevBase] == null ? p : { ...p, [prevBase]: null }))
        setExplicitBases(p => (p[prevBase] ? { ...p, [prevBase]: false } : p))
        saveSelection(prevBase, null)
      }
      // Arrived with a selection, from a top-level PAGE. A redirect route
      // (`/flights/<id>` → `/logbook?selected=<id>`, `/crew/<id>`) is not a
      // page anyone was on, and may be the very first entry of the session —
      // going back over it would leave the app.
      const fromPage = (prevPathname?.split("/").filter(Boolean).length ?? 0) <= 1
      arrivedBaseRef.current = urlSelected !== null && fromPage ? currentBase : null
      return
    }
    if (urlSelected !== null || prev === null) return
    backClearedRef.current = true
    pushedBaseRef.current = null
    setSelections(p => (p[currentBase] == null ? p : { ...p, [currentBase]: null }))
    setExplicitBases(p => (p[currentBase] ? { ...p, [currentBase]: false } : p))
    saveSelection(currentBase, null)
  }, [searchParams, currentBase, pathname])

  // The route, read through a ref so `setSelectedId` and `backFromDetail` keep
  // ONE identity for the life of the app. Closed over directly, they changed
  // on every navigation — and every kept-alive list hands them to its
  // memoised rows (through `onEdit` / `onDelete`), so each tab switch
  // re-rendered every visible flight card twice (~490 components at a time)
  // on the page being left. Written in an INSERTION effect: it runs before
  // every layout effect of the commit, so a child that selects in its own
  // layout effect on arriving already sees the new route.
  const routeRef = useRef({ currentBase, pathname, searchParams, router })
  useInsertionEffect(() => {
    routeRef.current = { currentBase, pathname, searchParams, router }
  }, [currentBase, pathname, searchParams, router])

  const setSelectedId = useCallback((id: string | null, opts?: SetSelectedIdOptions) => {
    const { currentBase, pathname, searchParams, router } = routeRef.current
    const explicit = opts?.explicit !== false
    backClearedRef.current = false
    if (id && explicit) showDetailPanel()

    // A TRANSITION: what this commits is a whole detail form (the flight form
    // is ~50 rows), and as an ordinary update it rendered synchronously inside
    // the tap — ~550ms at a 4× CPU throttle in which the card could not even
    // show it had been pressed. As a transition React renders it in slices and
    // the tap paints first. It also lands in the same lane as the `?selected=`
    // write below (Next applies a history push as a transition), so the URL
    // and the selection commit together.
    const nextExplicit = explicit && !!id
    startTransition(() => {
      setSelections(prev => ({ ...prev, [currentBase]: id }))
      setExplicitBases(prev =>
        prev[currentBase] === nextExplicit ? prev : { ...prev, [currentBase]: nextExplicit }
      )
    })

    // Update URL — explicit selections only. A programmatic default writing
    // ?selected= would re-open the mobile overlay on a desktop→mobile resize.
    if (explicit) {
      const params = new URLSearchParams(searchParams.toString())
      if (id) {
        params.set("selected", id)
      } else {
        params.delete("selected")
      }

      const newUrl = params.toString() ? `${pathname}?${params.toString()}` : pathname
      // "Is a detail OPEN?" is the URL, not the stored selection. A section
      // remembers its last selection in state + sessionStorage even while the
      // detail is closed, so keying off that made the very first tap after a
      // reload look like "switching items" — it replaced, wrote no history
      // entry, and the back gesture sailed straight past the section. The
      // `?selected=` param is written for every explicit open, so its presence
      // is exactly "we already own a pushed entry here".
      //
      // `pushedBaseRef` counts too: the write below lands a task later, so a
      // second tap inside that task must still see the detail as open.
      const detailIsOpen = searchParams.has("selected") || pushedBaseRef.current === currentBase
      pendingUrlWriteRef.current = true
      if (id && !detailIsOpen) {
        // Opening a detail is a move, so it gets a history entry to undo.
        pushedBaseRef.current = currentBase
        writeUrlAfterTap("push", newUrl || "/")
      } else if (!id && pushedBaseRef.current === currentBase) {
        // Closing it in-app: go back rather than replace, so the entry we
        // pushed is consumed instead of lingering as a dead back press.
        pushedBaseRef.current = null
        // Closed inside the task that was going to push it: there is no entry
        // to go back over yet, and a `back()` would pop the page before it.
        if (cancelPendingPush()) writeUrlAfterTap("replace", newUrl || "/")
        else router.back()
      } else {
        // Switching between items isn't a new move — it would pile up an entry
        // per tap and turn back into a tour of everything you looked at.
        writeUrlAfterTap("replace", newUrl || "/")
      }
    }

    // Persist to sessionStorage (keyed by base route, matching the map).
    // Transient sentinel selections ("__new__" — the mobile create overlay)
    // are session-only UI state and must not be restored on reload.
    if (!id?.startsWith("__")) {
      saveSelection(currentBase, id)
    }
  }, [])

  const backFromDetail = useCallback(() => {
    const { currentBase, router } = routeRef.current
    if (arrivedBaseRef.current !== currentBase) {
      setSelectedId(null)
      return
    }
    // Opened from another page: go back to it. This page's selection is
    // cleared too, so a kept-alive page (the logbook) does not reopen the
    // record the next time its tab is tapped — but only once the page has
    // CHANGED. Cleared first, the overlay closed onto this page's own list
    // (Settings) for the frames before the back landed: a flash of a page the
    // pilot never visited.
    arrivedBaseRef.current = null
    pushedBaseRef.current = null
    clearOnLeaveRef.current = currentBase
    router.back()
  }, [setSelectedId])

  // Re-sync ?selected= into the URL when returning to a keep-alive tab whose
  // EXPLICIT selection survived in state (tab navigation links carry no query,
  // so a copied URL used to lose the selection). Explicit-only on the exact
  // base pathname: restored/auto selections must stay out of the URL (see
  // SetSelectedIdOptions), and sub-routes (/aircraft/new) keep their own URL.
  useEffect(() => {
    if (pathname !== currentBase) return
    if (!KEEPALIVE_DETAIL_ROUTES.includes(currentBase)) return
    if (searchParams.has("selected")) return
    // A back gesture just took `?selected=` away. This effect runs in the same
    // commit as the one that clears the selection, so it still sees the old
    // state — without this guard it would put the param straight back and the
    // detail would refuse to close.
    if (backClearedRef.current) return
    // A selection we just routed hasn't reached `searchParams` yet — writing
    // the param again here would replace the entry that write pushed.
    if (pendingUrlWriteRef.current) return
    const sel = selections[currentBase]
    if (!sel || sel.startsWith("__") || !explicitBases[currentBase]) return
    const params = new URLSearchParams(searchParams.toString())
    params.set("selected", sel)
    window.history.replaceState(null, "", `${pathname}?${params.toString()}`)
  }, [pathname, currentBase, searchParams, selections, explicitBases, router])

  // Reset detail content when the base route changes — EXCEPT between two
  // keep-alive routes that own detail content (the activated page re-sets its
  // own panel via its usePageActive callback; clearing would flash). Routes
  // derive from the shared registry in keep-alive-routes.ts, so pages added
  // to the keep-alive set can't silently miss this list again.
  const prevPathnameRef = useRef(pathname)
  useEffect(() => {
    const loading = prevPathnameRef.current === pathname
    const prevBase = "/" + (prevPathnameRef.current?.split("/").filter(Boolean)[0] || "")
    const currBase = "/" + (pathname?.split("/").filter(Boolean)[0] || "")
    prevPathnameRef.current = pathname

    // Leaving a page that is NOT kept alive demotes its selection to a
    // remembered one. It unmounts, so nothing can re-sync `?selected=` for it
    // on return (only keep-alive routes get that), and an overlay reopened
    // from the explicit flag alone had no history entry: on a phone the next
    // back gesture left the page instead of closing the section. A remembered
    // selection still fills the desktop panel; the phone opens on the list.
    if (prevBase !== currBase && !KEEPALIVE_DETAIL_ROUTES.includes(prevBase)) {
      setExplicitBases(p => (p[prevBase] ? { ...p, [prevBase]: false } : p))
    }

    if (KEEPALIVE_DETAIL_ROUTES.includes(prevBase) && KEEPALIVE_DETAIL_ROUTES.includes(currBase)) {
      return
    }
    // The arriving page has already set its own content (its mount effect ran
    // first); only someone else's is stale. The same on a fresh LOAD, where no
    // route changed: Account reloaded with Profile open lit the row and wiped
    // its panel to "Select a section".
    if ((loading || prevBase !== currBase) && contentOwnerRef.current === currBase) return

    setDetailContent(null)
  }, [pathname, setDetailContent])

  // Memoized: this provider wraps the whole shell, so a fresh value object per
  // render re-rendered every keep-alive page on any state change here.
  const value = useMemo(
    () => ({
      setDetailContent,
      selectedId,
      setSelectedId,
      backFromDetail,
      selectionExplicit,
    }),
    [setDetailContent, selectedId, setSelectedId, backFromDetail, selectionExplicit],
  )

  const all = useMemo(() => ({ selections, explicitBases }), [selections, explicitBases])

  return (
    <DetailPanelContext.Provider value={value}>
      <DetailSelectionsContext.Provider value={all}>
        <DetailContentContext.Provider value={detailContent}>{children}</DetailContentContext.Provider>
      </DetailSelectionsContext.Provider>
    </DetailPanelContext.Provider>
  )
}

/**
 * Inside a KEPT-ALIVE page, `useDetailPanel()` answers with THAT page's own
 * selection rather than the current route's. While the page is on screen the
 * two are the same thing (its route IS the current one); while it is hidden,
 * another page's selection is nothing to it. Read off the current route, every
 * navigation changed the value for all six retained pages — the hidden Flight
 * Deck and logbook re-rendered their roots and everything under them on each
 * tab switch the pilot made anywhere else (measured: ~34 and ~13 components a
 * switch). The functions are the provider's own, stable for the life of the app.
 */
export function KeepAliveDetailPanel({ routeKey, children }: { routeKey: string; children: ReactNode }) {
  const base = useContext(DetailPanelContext)
  const all = useContext(DetailSelectionsContext)
  const selectedId = all?.selections[routeKey] ?? null
  const selectionExplicit = !!all?.explicitBases[routeKey] && selectedId !== null
  const setDetailContent = base?.setDetailContent
  const setSelectedId = base?.setSelectedId
  const backFromDetail = base?.backFromDetail
  const value = useMemo(
    () =>
      setDetailContent && setSelectedId && backFromDetail
        ? { setDetailContent, selectedId, setSelectedId, backFromDetail, selectionExplicit }
        : null,
    [setDetailContent, selectedId, setSelectedId, backFromDetail, selectionExplicit],
  )
  if (!value) return <>{children}</>
  return <DetailPanelContext.Provider value={value}>{children}</DetailPanelContext.Provider>
}

// Default no-op values for when used outside provider (e.g., SSR, mobile)
const defaultValue: DetailPanelContextType = {
  setDetailContent: () => {},
  selectedId: null,
  setSelectedId: () => {},
  backFromDetail: () => {},
  selectionExplicit: false,
}

/** The detail content a page has set — for the shell that renders it. */
export function useDetailContent(): ReactNode | null {
  return useContext(DetailContentContext)
}

export function useDetailPanel() {
  const context = useContext(DetailPanelContext)
  // Return default value when used outside provider (e.g., SSR or mobile layout)
  return context ?? defaultValue
}

/**
 * What the panel shows, HELD while `frozen`: the phone's detail overlay slides
 * out after its selection has already been cleared, and it must slide out
 * showing the record it was, not the empty panel. Unfrozen it passes the live
 * values straight through.
 */
export function FreezeDetailPanel({ frozen, children }: { frozen: boolean; children: ReactNode }) {
  const panel = useContext(DetailPanelContext)
  const content = useContext(DetailContentContext)
  const [held, setHeld] = useState({ panel, content })
  // Kept up to date during render (React's "adjust state while rendering"),
  // so the frame the overlay starts leaving already holds the last record.
  if (!frozen && (held.panel !== panel || held.content !== content)) setHeld({ panel, content })
  const shown = frozen ? held : { panel, content }
  return (
    <DetailPanelContext.Provider value={shown.panel}>
      <DetailContentContext.Provider value={shown.content}>{children}</DetailContentContext.Provider>
    </DetailPanelContext.Provider>
  )
}
