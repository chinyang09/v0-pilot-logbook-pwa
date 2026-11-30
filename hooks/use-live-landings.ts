"use client"

import { useSyncExternalStore } from "react"

/**
 * Landings a live source has reported for flights the pilot has not logged
 * IN on yet, by FLIGHT id — what ends a delayed duty before the logbook does
 * (the owner, Nov 2026: a duty ends when IN is logged "or gate in can be
 * derived from fr24").
 *
 * A module store, written by the Flight Deck when its estimate says a leg is
 * down (`recordLiveLanding`) and read by the timeline (`withRunningDuties`)
 * and the duty status (`usePilotStatus`'s arrivals). It is ADD-ONLY on
 * purpose: the lookups follow the duty CHOSEN, and the landing used to go
 * with them — the landing ended the duty, the choice moved on to the next
 * duty, the landing went away and the duty ran on again: the bar flashed. A
 * landing, once reported, does not un-happen. Once the flight's IN is logged
 * the logbook answers and this entry is no longer read.
 */

let landings: ReadonlyMap<string, number> = new Map()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Remember a landing; true when it is new (or moved). */
export function recordLiveLanding(flightId: string, ms: number): boolean {
  if (!Number.isFinite(ms) || landings.get(flightId) === ms) return false
  const next = new Map(landings)
  next.set(flightId, ms)
  landings = next
  listeners.forEach((l) => l())
  return true
}

const EMPTY: ReadonlyMap<string, number> = new Map()

export function useLiveLandings(): ReadonlyMap<string, number> {
  return useSyncExternalStore(subscribe, () => landings, () => EMPTY)
}
