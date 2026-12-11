"use client"

import { useSyncExternalStore } from "react"
import { setNextPageTransition } from "@/lib/layout/page-transition"

/**
 * The way back to the Flight Deck from a page one of its cards led to (the
 * owner, Nov 2026: "navigating from widget/card to other pages doesn't allow
 * return to flight deck. Only flight form allows that"). An installed iOS app
 * has no back gesture and no back button, so a card's Currencies ›, FDP ›,
 * Briefing or a crew member left the pilot on that page with only the tabs —
 * and the Flight Deck tab put them back at the TOP of a page they had been
 * reading in.
 *
 * A module store: the deck marks the PATH it is sending the pilot to
 * (`markDeckReturn`, before the navigation), the shell's header shows a Back
 * while that page is on screen (`useDeckReturn`), and Back pops the entry the
 * navigation pushed — the deck is a kept-alive page, so it is still where it
 * was. Leaving that page any other way forgets it (`forgetDeckReturnUnless`).
 */

let target: string | null = null
/** `history.length` before the navigation: one entry more is the deck straight behind. */
let lengthAtMark = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** The deck is about to send the pilot to `href` — its path gets a Back. */
export function markDeckReturn(href: string): void {
  const path = href.split(/[?#]/)[0] || "/"
  if (path === "/") return
  // A page reached from the deck slides in over it.
  setNextPageTransition("push")
  lengthAtMark = typeof window === "undefined" ? 0 : window.history.length
  if (target === path) return
  target = path
  emit()
}

/** On a route change: kept only while the pilot is on the page it was set for. */
export function forgetDeckReturnUnless(pathname: string): void {
  if (target === null || target === pathname) return
  target = null
  emit()
}

export function clearDeckReturn(): void {
  if (target === null) return
  target = null
  emit()
}

/**
 * Back to the deck: the entry the navigation pushed is popped when it is the
 * only one since (the deck is straight behind it, kept alive as it was);
 * where the page has pushed entries of its own (a section opened on a
 * tablet), the deck is navigated to instead, so Back never just closes a
 * section.
 */
export function goBackToDeck(router: { back: () => void; push: (href: string, opts?: { scroll?: boolean }) => void }): void {
  const straightBehind = typeof window !== "undefined" && window.history.length === lengthAtMark + 1
  clearDeckReturn()
  setNextPageTransition("pop")
  if (straightBehind) router.back()
  else router.push("/", { scroll: false })
}

/**
 * Pages that draw a Back of their own in the header (the briefing, which is
 * also reached from the logbook's swipe). The shell's Back stands down there
 * and the page's own Back goes to the deck when the deck sent the pilot —
 * two Backs side by side was the owner's report (Nov 2026).
 */
export const OWN_BACK_PATHS: ReadonlySet<string> = new Set(["/briefing"])

/** The path that carries a Back to the Flight Deck, null when none does. */
export function useDeckReturn(): string | null {
  return useSyncExternalStore(subscribe, () => target, () => null)
}
