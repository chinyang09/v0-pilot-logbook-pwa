/**
 * The page and detail titles that have scrolled under the header.
 *
 * A panel names itself with a large title at the top of its scroller
 * (`PageContainer`'s `title`, `DetailFormPanel`'s heading). Scrolled away it
 * was gone, so a reader halfway down Settings was back to not knowing where
 * they were. The answer is the collapsing title: as the panel scrolls, the
 * large title rises into the bar, shrinking and sliding to the bar's start,
 * and stays there — it never goes up under the bar (the owner, Dec 2026,
 * after the Claude app).
 *
 * The large title lives inside a page and the bar lives in the shell, outside
 * every page's tree, so the two meet here: a module store the panel writes and
 * the header reads through `useSyncExternalStore` (the same shape as
 * `useDBReady` / `useIsDesktop`). Only the header's title cell subscribes; a
 * panel writes on mount, and the header follows the scroll itself (a passive
 * listener writing one transform), so scrolling re-renders nothing.
 *
 * Keyed by slot: the MAIN panel's entry by the page's pathname (keep-alive
 * pages stay mounted behind the active one, each holding its own entry, and
 * the header reads the one for the route on screen), the DETAIL panel's by
 * the single key `"detail"` (there is only ever one).
 */

import { useSyncExternalStore } from "react"

export interface HeaderTitleEntry {
  title: string
  /**
   * "fly": the panel's large title (`titleEl`) RISES into the bar as the
   * panel scrolls — the header draws it, moving and shrinking with the
   * scroll, and it stays there (`components/header-title.tsx`). "fade": a
   * small copy fades in once `collapsed` (the flight form, whose "title" is
   * its route row, not a heading). "bar": the title stands in the bar as a
   * docked title does, for a page with no large title to scroll (the Flight
   * Deck, laid out to the screen's height).
   */
  mode: "fly" | "fade" | "bar"
  /** "fade" only: the large title has scrolled under the bar. */
  collapsed: boolean
  /** "fly" only: the large title, and the scroller it rides in. */
  titleEl: HTMLElement | null
  scroller: HTMLElement | null
  /** Whoever wrote it — a panel clears only its own entry on unmount. */
  owner: symbol
}

export const DETAIL_TITLE_KEY = "detail"

const entries = new Map<string, HeaderTitleEntry>()
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

export function setHeaderTitle(key: string, entry: HeaderTitleEntry) {
  const prev = entries.get(key)
  if (
    prev &&
    prev.title === entry.title &&
    prev.mode === entry.mode &&
    prev.collapsed === entry.collapsed &&
    prev.titleEl === entry.titleEl &&
    prev.scroller === entry.scroller &&
    prev.owner === entry.owner
  )
    return
  entries.set(key, entry)
  emit()
}

export function clearHeaderTitle(key: string, owner: symbol) {
  if (entries.get(key)?.owner !== owner) return
  entries.delete(key)
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The entry for a key — the SAME object until it changes, as the store requires. */
export function useHeaderTitle(key: string): HeaderTitleEntry | null {
  return useSyncExternalStore(
    subscribe,
    () => entries.get(key) ?? null,
    () => null
  )
}
