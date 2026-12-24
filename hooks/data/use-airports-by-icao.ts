"use client"

/**
 * Several airports by ICAO at once — the Flight Deck's stations, a flight's
 * possible diversions — read from the reference table by key, never the list.
 */

import * as React from "react"
import type { Airport } from "@/lib/db"
import { getAirportsRevision, isAirportTableSeeded, onAirportSeedProgress, peekAirport, readAirportsByIcao } from "@/lib/db/stores/reference/airports.store"

const NO_AIRPORTS = new Map<string, Airport>()

/** The airports by ICAO, read from the reference table (and again after any write to it). */
function remembered(key: string): Map<string, Airport> {
  const map = new Map<string, Airport>()
  for (const c of key.split(",")) {
    const a = c ? peekAirport(c) : undefined
    if (a) map.set(c.toUpperCase(), a)
  }
  return map
}

function sameAirports(a: Map<string, Airport>, b: Map<string, Airport>): boolean {
  if (a.size !== b.size) return false
  for (const [k, v] of a) if (b.get(k) !== v) return false
  return true
}

export function useAirportsByIcao(icaos: readonly string[]): Map<string, Airport> {
  const key = icaos.join(",")
  const revision = getAirportsRevision()
  // What has been read before answers in the SAME render the duty changes
  // (`peekAirport`) — a read only fills what was never read, and refreshes
  // after a write. Waiting on the read blanked every city, name and local
  // time on the cards for a frame or two per duty crossed (Dec 2026).
  const [found, setFound] = React.useState<{ key: string; map: Map<string, Airport> } | null>(null)
  const seen = React.useMemo(() => remembered(key), [key])
  React.useEffect(() => {
    if (!key) return
    let alive = true
    const read = () =>
      void readAirportsByIcao(key.split(",")).catch(() => new Map<string, Airport>()).then((map) => {
        if (!alive) return
        setFound((prev) => (prev?.key === key && sameAirports(prev.map, map) ? prev : { key, map }))
      })
    read()
    // A new install is still writing the airport table: read again when it
    // has (the revision moves, but nothing re-renders this page for it).
    const off = isAirportTableSeeded() ? () => {} : onAirportSeedProgress((done) => {
      if (done >= 1) read()
    })
    return () => {
      alive = false
      off()
    }
  }, [key, revision])
  if (!key) return NO_AIRPORTS
  return found?.key === key ? found.map : seen
}
