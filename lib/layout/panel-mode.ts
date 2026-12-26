"use client"

import { useEffect, useRef, useSyncExternalStore } from "react"

/**
 * Whether the main panel is currently at its DUAL-month width.
 *
 * The logbook used to work this out for itself by measuring its own container
 * with a ResizeObserver. That measurement necessarily lands a frame or two
 * after the panel actually resized, so for those frames the calendar was
 * rendering the OLD mode at the NEW width — two months squeezed into 360px on
 * the way in, and a moment of the wide layout on the way out. Either way you
 * saw a calendar that was never meant to exist, which is the "flash" on the
 * collapse.
 *
 * The layout knows the answer at the instant it resizes the panel, so it says
 * so here and the calendar re-renders in the same commit. A store rather than
 * context because the two live in different trees (the shell renders the
 * panels; the page renders inside one).
 */
let dualMonth = false
const listeners = new Set<() => void>()

export function setPanelDualMonth(next: boolean): void {
  if (next === dualMonth) return
  dualMonth = next
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Server snapshot is `false` — the split layout only exists on the client. */
export function usePanelDualMonth(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => dualMonth,
    () => false
  )
}

/**
 * Whether the main panel is wide enough for the logbook's calendar to sit
 * BESIDE its list (`SIDE_CALENDAR_PX`) rather than open over it (the owner,
 * Dec 2026: "Calendar beside the list"). Published by the layout from the
 * same callback as `setPanelDualMonth`, for the same reason.
 */
let sideCalendar = false
const sideListeners = new Set<() => void>()

export function setPanelSideCalendar(next: boolean): void {
  if (next === sideCalendar) return
  sideCalendar = next
  sideListeners.forEach((l) => l())
}

export function usePanelSideCalendar(): boolean {
  return useSyncExternalStore(
    (listener) => {
      sideListeners.add(listener)
      return () => sideListeners.delete(listener)
    },
    () => sideCalendar,
    () => false
  )
}

/**
 * Whether the page on screen wants the MAIN panel to take the whole width —
 * the detail panel and the divider step aside. The FDP page asks for it: its
 * chart is the page, and there is nothing behind a row to open beside it
 * until the Legality Check is opened, which gives the detail panel back.
 *
 * A COUNTED hold (`useMainPanelFullWidth` takes one while its argument is
 * true), so a page leaving as another arrives cannot release the newcomer's
 * claim. Only the split layout reads it; a phone has one panel anyway.
 */
let fullWidthHolds = 0
const fullWidthListeners = new Set<() => void>()

function subscribeFullWidth(listener: () => void): () => void {
  fullWidthListeners.add(listener)
  return () => fullWidthListeners.delete(listener)
}

export function useMainPanelFullWidth(active: boolean): void {
  useEffect(() => {
    if (!active) return
    fullWidthHolds += 1
    fullWidthListeners.forEach((l) => l())
    return () => {
      fullWidthHolds -= 1
      fullWidthListeners.forEach((l) => l())
    }
  }, [active])
}

export function useIsMainPanelFullWidth(): boolean {
  return useSyncExternalStore(
    subscribeFullWidth,
    () => fullWidthHolds > 0,
    () => false
  )
}


/**
 * In dual-month mode the two panes are a FIXED pair — odd month on the left,
 * even on the right (Jan|Feb, Mar|Apr, …), months 0-based. Every page that
 * shows two months anchors on this, so a pair never shuffles by one.
 */
export function pairStart(month: number): number {
  return month - (month % 2)
}

/**
 * The phone's sidebar (the bottom bar's morph, below 1120px) is up OVER the
 * page. It keeps its own open state — it is not the desktop push sidebar's —
 * so the shell could not see it, and the header, which sits above the
 * sidebar's backdrop in z-order, kept taking taps meant for that backdrop:
 * tapping the header behind an open sidebar scrolled the list to the top or
 * pressed an action button instead of closing it. The header is `inert` while
 * this holds.
 */
let overlaySidebarOpen = false
const overlayListeners = new Set<() => void>()

export function setOverlaySidebarOpen(next: boolean): void {
  if (next === overlaySidebarOpen) return
  overlaySidebarOpen = next
  overlayListeners.forEach((l) => l())
}

export function useIsOverlaySidebarOpen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      overlayListeners.add(listener)
      return () => overlayListeners.delete(listener)
    },
    () => overlaySidebarOpen,
    () => false
  )
}

/**
 * The phone's detail overlay has finished sliding in and COVERS the screen.
 * Set on the push's `animationend`, cleared as it leaves. The Flight Deck sets
 * its open card aside under a flight only once this holds: on a timer the card
 * vanished before a slow phone's slide had covered it, and the empty tile
 * showed through (the owner, Dec 2026).
 */
let detailOverlayCovers = false
const coverListeners = new Set<() => void>()

export function setDetailOverlayCovers(next: boolean): void {
  if (next === detailOverlayCovers) return
  detailOverlayCovers = next
  coverListeners.forEach((l) => l())
}

export function useDetailOverlayCovers(): boolean {
  return useSyncExternalStore(
    (listener) => {
      coverListeners.add(listener)
      return () => coverListeners.delete(listener)
    },
    () => detailOverlayCovers,
    () => false
  )
}

/**
 * How to CLOSE what the desktop detail panel shows, where the page has no
 * list beside it to choose something else from (the Flight Deck's flight,
 * the FDP page's Legality Check). The phone's overlay always has its Back; the
 * desktop panel had nothing, so a flight opened from a deck card stayed
 * open with no way out (the owner's iPad, Dec 2026). The page on screen
 * gives its close here while its detail is up, and the shell draws a Close
 * at the start of the detail's header (`desktop-layout.tsx`).
 *
 * The newest holder wins and only it can release, so a page leaving as
 * another arrives cannot clear the newcomer's.
 */
let detailClose: (() => void) | null = null
const detailCloseListeners = new Set<() => void>()

export function useDesktopDetailClose(onClose: (() => void) | null): void {
  const latest = useRef(onClose)
  useEffect(() => {
    latest.current = onClose
  })
  const on = onClose !== null
  useEffect(() => {
    if (!on) return
    const handler = () => latest.current?.()
    detailClose = handler
    detailCloseListeners.forEach((l) => l())
    return () => {
      if (detailClose !== handler) return
      detailClose = null
      detailCloseListeners.forEach((l) => l())
    }
  }, [on])
}

export function useDesktopDetailCloseHandler(): (() => void) | null {
  return useSyncExternalStore(
    (listener) => {
      detailCloseListeners.add(listener)
      return () => detailCloseListeners.delete(listener)
    },
    () => detailClose,
    () => null
  )
}

/**
 * The detail has been given the WHOLE width (the Expand button at the start of
 * its header, 27 Dec 2026): the main panel stays laid out under it, untouched
 * and out of reach. Published for what is drawn over the main panel from the
 * body (the Flight Deck's open card), which would otherwise stand on top of
 * the record.
 */
let detailWide = false
const detailWideListeners = new Set<() => void>()

export function setDetailWide(next: boolean): void {
  if (next === detailWide) return
  detailWide = next
  detailWideListeners.forEach((l) => l())
}

export function useIsDetailWide(): boolean {
  return useSyncExternalStore(
    (listener) => {
      detailWideListeners.add(listener)
      return () => detailWideListeners.delete(listener)
    },
    () => detailWide,
    () => false
  )
}
