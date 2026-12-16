"use client"

import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react"
import { usePageHiddenRef } from "@/hooks/use-page-active"
import {
  getAirportList,
  getAirportsRevision,
  getAirportByIcao,
  ensureAirportDatabase,
  isAirportTableSeeded,
  onAirportSeedProgress,
  type Airport,
  type AirportListRow,
} from "@/lib/db"

/**
 * The airports LIST — every stored airport in the slim shape the list draws
 * and searches (`AirportListRow`), not the whole row. Only the airports page
 * reads it; anything that needs an airport's position or zone asks by key.
 *
 * The loaded list is cached at module scope, so a page that mounts again has it
 * on its first render instead of an empty list and a re-read.
 */
let airportDbCache: AirportListRow[] | null = null
/** The store revision `airportDbCache` was read at. -1 = never loaded. */
let airportDbCacheRevision = -1

export function useAirportDatabase() {
  const [airports, setAirports] = useState<AirportListRow[]>(() => airportDbCache ?? [])
  const [isLoading, setIsLoading] = useState(!airportDbCache)
  const [error, setError] = useState<Error | null>(null)

  useEffect(() => {
    let mounted = true

    async function load() {
      try {
        // Only show the loading state when we have nothing cached to render yet.
        if (!airportDbCache) setIsLoading(true)
        // Captured BEFORE the read: a write that lands while we are loading
        // must leave the cache looking stale, not falsely current.
        const revisionAtLoad = getAirportsRevision()
        const data = await getAirportList()
        airportDbCache = data
        airportDbCacheRevision = revisionAtLoad

        if (mounted) {
          setAirports(airportDbCache)
          console.log("[Airport DB] Database ready with", data.length, "records")
        }
      } catch (err) {
        if (mounted) {
          setError(err as Error)
          console.error("[Airport DB] Load failed:", err)
        }
      } finally {
        if (mounted) {
          setIsLoading(false)
        }
      }
    }

    // Reload only when the table has actually changed since the cached copy was
    // read. This hook used to re-read all ~10k airports from IndexedDB on EVERY
    // mount, and the flight form mounts on every flight tap. The blind reload
    // existed because the import enricher adds airports through Dexie directly
    // rather than through `mutate` below; the store's revision counter reports
    // that precisely, and covers a write while a component stays mounted, which
    // reload-on-mount never did.
    if (airportDbCache && airportDbCacheRevision === getAirportsRevision()) {
      // `airports` was already seeded from the cache in useState, and
      // `isLoading` initialised false — there is nothing to do.
      return
    }

    load()

    return () => {
      mounted = false
    }
  }, [])

  const mutate = useCallback((updater: SetStateAction<AirportListRow[]>) => {
    setAirports((prev) => {
      const next = typeof updater === "function" ? (updater as (p: AirportListRow[]) => AirportListRow[])(prev) : updater
      // Keep the module cache coherent with local mutations (e.g. adding a custom airport)
      airportDbCache = next
      return next
    })
  }, [])

  return { airports, isLoading, error, mutate }
}

/**
 * How far a running seed has got, 0..1 — null until the first report. Only
 * listens while `active`, which is while a screen is actually waiting on it.
 *
 * Inside a kept-alive page it reports nothing while the page is hidden and
 * catches up when it is shown (`usePageHiddenRef`), without the page having
 * to render on its visibility: the airports page passed `usePageActive()`
 * into `active`, and so rendered once more every time it was left.
 */
export function useAirportSeedProgress(active: boolean): number | null {
  const [fraction, setFraction] = useState<number | null>(null)
  const latest = useRef<number | null>(null)
  const hiddenRef = usePageHiddenRef((hidden) => {
    if (!hidden && latest.current !== null) setFraction(latest.current)
  })
  useEffect(() => {
    if (!active) return
    // Whole percent: that is all the screen prints, and a report per 250-row
    // chunk is a re-render per chunk otherwise.
    return onAirportSeedProgress((done) => {
      const pct = Math.round(done * 100) / 100
      latest.current = pct
      if (hiddenRef.current) return
      setFraction((prev) => (prev === pct ? prev : pct))
    })
  }, [active, hiddenRef])
  return active ? fraction : null
}

/**
 * ONE airport by ICAO, for a screen that needs a couple of them rather than
 * the list.
 *
 * The flight form used `useAirportDatabase` to find its departure and arrival,
 * so the first flight opened after every cold start read and deserialised the
 * whole ~29k-row table on the main thread to answer two primary-key lookups.
 * This answers from a small per-code cache, and otherwise with one `get` on
 * the primary key. (The airports page's list holds slim rows — no position or
 * zone — so it is no answer here.)
 *
 * It still makes sure the table is SEEDED (`ensureAirportDatabase`, which never
 * reads it back) — the flight form is where a new install's seed starts — and
 * looks again once a seed or any other write moves the revision.
 *
 * `undefined` = not known yet; `null` = looked up, no such airport.
 */
const icaoLookups = new Map<string, Airport | null>()
let icaoLookupsRevision = -1

function peekAirport(code: string): Airport | null | undefined {
  if (!code) return null
  const revision = getAirportsRevision()
  if (icaoLookupsRevision !== revision) {
    icaoLookups.clear()
    icaoLookupsRevision = revision
  }
  return icaoLookups.get(code)
}

/**
 * The last answer per code, whatever revision it was read at. A write to the
 * table (a custom airport, a favourite, a seed) invalidates `icaoLookups`, and
 * a screen that is still open must not see its airports go missing while it
 * looks them up again — the flight form read that gap as "no airport" and
 * zeroed the night time and the takeoffs and landings it then saved.
 */
const lastKnown = new Map<string, Airport | null>()

async function lookUpAirport(code: string): Promise<Airport | null | undefined> {
  const revision = getAirportsRevision()
  const airport = (await getAirportByIcao(code)) ?? null
  // Not there, but the seed has not finished: it may simply not be written
  // yet. Unknown, then — the seed's revision bump brings the hook back.
  if (!airport && !isAirportTableSeeded()) return undefined
  if (icaoLookupsRevision !== revision) {
    icaoLookups.clear()
    icaoLookupsRevision = revision
  }
  icaoLookups.set(code, airport)
  lastKnown.set(code, airport)
  return airport
}

/** Start the lookups for a screen about to open, so its first render has them. */
export function prefetchAirports(...icaos: (string | undefined | null)[]): void {
  for (const icao of icaos) {
    const code = icao?.trim().toUpperCase()
    if (code && peekAirport(code) === undefined) void lookUpAirport(code).catch(() => {})
  }
}

export function useAirportByIcao(icao: string | undefined | null): Airport | null | undefined {
  const code = icao?.trim().toUpperCase() ?? ""
  // Read on every render: a write moves it, and the lookup has to run again.
  // Keyed on the code alone, the effect never noticed — so after any write the
  // peek below came back empty and stayed empty for as long as the screen did.
  const revision = getAirportsRevision()
  // Only here to re-render when a lookup lands; the answer is in `lastKnown`.
  const [, setFound] = useState<{ code: string; airport: Airport | null | undefined } | null>(null)

  useEffect(() => {
    if (!code) return
    let alive = true
    const read = () =>
      lookUpAirport(code)
        .then((airport) => {
          if (alive) setFound({ code, airport })
        })
        .catch(() => {})
    const revisionBefore = getAirportsRevision()
    if (peekAirport(code) === undefined) void read()
    // A first seed (or any write) moves the revision: look again afterwards.
    void ensureAirportDatabase().then(() => {
      if (alive && getAirportsRevision() !== revisionBefore) void read()
    })
    return () => {
      alive = false
    }
  }, [code, revision])

  const cached = peekAirport(code)
  if (cached !== undefined) return cached
  // Stale while the re-read runs — the previous answer, not a gap.
  return lastKnown.get(code)
}
