"use client"

import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { usePageHiddenRef } from "@/hooks/use-page-active"

/*
 * The header's LEADING slot — the top-left button (the owner, Dec 2026, after
 * the Claude app: the drawer at the top left, the actions on the right). One
 * button, chosen in this order:
 *
 *   1. a search being typed in   → ← closes it (`headerSearch`)
 *   2. a page's own way back     → ‹ (`useRegisterHeaderBack`: a picker's
 *      "Back to the flight", the briefing's Back, a new crew member's Back)
 *   3. a page the Flight Deck sent the pilot to → ‹ Back to Flight Deck
 *   4. otherwise                 → the drawer (where the nav is at the bottom)
 *
 * Module stores, read with `useSyncExternalStore`: the header reads them, the
 * pages write them, and nothing else re-renders.
 */

// ─── The drawer ─────────────────────────────────────────────

const OPEN_SIDEBAR = "nav:open-sidebar"

/** Ask the phone's sidebar (the bottom bar's morph) to open. */
export function openOverlaySidebar(): void {
  window.dispatchEvent(new Event(OPEN_SIDEBAR))
}

export function onOpenOverlaySidebar(listener: () => void): () => void {
  window.addEventListener(OPEN_SIDEBAR, listener)
  return () => window.removeEventListener(OPEN_SIDEBAR, listener)
}

// ─── A page's own Back ──────────────────────────────────────

export interface HeaderBack {
  label: string
  onBack: () => void
}

let back: { token: symbol; value: HeaderBack } | null = null
const backListeners = new Set<() => void>()
const emitBack = () => backListeners.forEach((l) => l())

/**
 * A page that is a STEP (a picker, a page reached from another) puts its Back
 * in the leading slot, where the drawer would be. Only the active page
 * registers (pass its `isActive`); a page leaving clears only its own entry,
 * so a page arriving in the same commit keeps its claim.
 */
export function useRegisterHeaderBack(value: HeaderBack | null, isActive: boolean): void {
  const latest = useRef(value)
  useLayoutEffect(() => {
    latest.current = value
  })
  const label = value?.label ?? null
  useLayoutEffect(() => {
    if (!isActive || label === null) return
    const token = Symbol(label)
    back = { token, value: { label, onBack: () => latest.current?.onBack() } }
    emitBack()
    return () => {
      if (back?.token !== token) return
      back = null
      emitBack()
    }
  }, [isActive, label])
}

/**
 * `useRegisterHeaderBack` for a KEPT-ALIVE page, without the page rendering
 * when it is hidden or shown: the Back goes in and out of the header from the
 * route store's subscription (`usePageHiddenRef`), in the layout phase the
 * store publishes in. Passing `usePageActive()`'s boolean made the aircraft,
 * airports and crew pages render once more every time the pilot left them,
 * only to take a Back down that most of the time was not there.
 */
export function useRegisterHeaderBackWhileShown(value: HeaderBack | null): void {
  const latest = useRef(value)
  const labelRef = useRef<string | null>(value?.label ?? null)
  const tokenRef = useRef<symbol | null>(null)
  const drop = useCallback(() => {
    const token = tokenRef.current
    tokenRef.current = null
    if (token && back?.token === token) {
      back = null
      emitBack()
    }
  }, [])
  const put = useCallback(() => {
    const label = labelRef.current
    if (label === null) return drop()
    if (tokenRef.current && back?.token === tokenRef.current && back.value.label === label) return
    const token = Symbol(label)
    tokenRef.current = token
    back = { token, value: { label, onBack: () => latest.current?.onBack() } }
    emitBack()
  }, [drop])
  const hiddenRef = usePageHiddenRef((hidden) => (hidden ? drop() : put()))
  useLayoutEffect(() => {
    latest.current = value
    labelRef.current = value?.label ?? null
    if (!hiddenRef.current) put()
  })
  useLayoutEffect(() => drop, [drop])
}

export function useHeaderBack(): HeaderBack | null {
  return useSyncExternalStore(
    (l) => {
      backListeners.add(l)
      return () => backListeners.delete(l)
    },
    () => back?.value ?? null,
    () => null,
  )
}

// ─── The header search ─────────────────────────────────────

/**
 * The search in the header (`HeaderSearch`): idle (an icon among the
 * actions), EDITING (the field takes the bar, the drawer turns into ←, the
 * other actions step aside) or APPLIED (the keyboard gone, the field a little
 * shorter with its ×, the actions back). `close` clears it and returns it to
 * idle — what the leading ← does.
 */
export interface HeaderSearchState {
  editing: boolean
  active: boolean
  close: () => void
}

let search: { token: symbol; value: HeaderSearchState } | null = null
const searchListeners = new Set<() => void>()
const emitSearch = () => searchListeners.forEach((l) => l())

export function setHeaderSearch(token: symbol, value: HeaderSearchState | null): void {
  if (value === null) {
    if (search?.token !== token) return
    search = null
  } else {
    const cur = search?.token === token ? search.value : null
    if (cur && cur.editing === value.editing && cur.active === value.active && cur.close === value.close) return
    search = { token, value }
  }
  emitSearch()
}

export function getHeaderSearch(): HeaderSearchState | null {
  return search?.value ?? null
}

export function subscribeHeaderSearch(listener: () => void): () => void {
  searchListeners.add(listener)
  return () => searchListeners.delete(listener)
}

export function useHeaderSearch(): HeaderSearchState | null {
  return useSyncExternalStore(subscribeHeaderSearch, getHeaderSearch, () => null)
}

/**
 * Something that hangs from the bar over a page's large title (the Summary's
 * calendar) holds the title DOCKED while it is open, as the header search
 * does: the panel is scrolled past the title, and back when it closes. A
 * counted hold per token.
 */
const dockHolds = new Set<symbol>()
const dockListeners = new Set<() => void>()
export function holdTitleDocked(token: symbol, on: boolean): void {
  const had = dockHolds.has(token)
  if (on === had) return
  if (on) dockHolds.add(token)
  else dockHolds.delete(token)
  for (const l of dockListeners) l()
}
/** The title must stand in the bar: the search is open, or a hold is. */
export function titleDockHeld(): boolean {
  return dockHolds.size > 0 || !!getHeaderSearch()?.active
}
export function subscribeTitleDock(listener: () => void): () => void {
  dockListeners.add(listener)
  const off = subscribeHeaderSearch(listener)
  return () => {
    dockListeners.delete(listener)
    off()
  }
}
