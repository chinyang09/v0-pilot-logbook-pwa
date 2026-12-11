"use client"

import { useLayoutEffect, useRef, useSyncExternalStore } from "react"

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
 * The search in the header (`GlassSearchButton`): idle (an icon among the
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
