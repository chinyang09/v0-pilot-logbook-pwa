"use client"

/**
 * The runway the pilot says a flight will use at one end, where it is not the
 * OFP's: the ATIS changed, or there is no brief yet. Per device and per
 * flight (its briefing id), so the brief and the Flight Deck's airport card
 * read the same one, and next week's flight on the route starts afresh.
 */

import { useCallback, useSyncExternalStore } from "react"

export type RunwayEndOf = "dep" | "arr"

const PREFIX = "ooo:rwy:"
/** The newest kept — a flight's runway is of no use a month on. */
const KEEP = 24
const listeners = new Set<() => void>()

const keyOf = (flightId: string, end: RunwayEndOf) => `${PREFIX}${flightId}:${end}`

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key)?.split("|")[0] || null
  } catch {
    return null
  }
}

function write(key: string, runway: string | null) {
  try {
    if (!runway) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, `${runway}|${Date.now()}`)
    const kept = Object.keys(window.localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .map((k) => ({ k, at: Number(window.localStorage.getItem(k)?.split("|")[1]) || 0 }))
      .sort((a, b) => b.at - a.at)
    for (const old of kept.slice(KEEP)) window.localStorage.removeItem(old.k)
  } catch {
    // Private mode: the OFP's runway stands.
  }
  listeners.forEach((l) => l())
}

const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

/** The runway picked for this flight's end, or null for the plan's. */
export function useRunwayPick(flightId: string | null | undefined, end: RunwayEndOf): [string | null, (runway: string | null) => void] {
  const key = flightId ? keyOf(flightId, end) : null
  const pick = useSyncExternalStore(
    subscribe,
    () => (key ? read(key) : null),
    () => null,
  )
  const set = useCallback((runway: string | null) => {
    if (key) write(key, runway)
  }, [key])
  return [pick, set]
}
