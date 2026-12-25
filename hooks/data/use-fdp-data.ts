"use client"

import { useMemo, useState, useEffect } from "react"
import { useDeckFlights } from "./use-flights"
import { useScheduleEntries } from "./use-schedule"
import { useDayKey } from "@/hooks/use-day-key"
import { useDBReady } from "./use-db"
import type { DutyPeriod } from "@/types/entities/roster.types"
import type { CheckTimesOn } from "@/lib/utils/roster/duty-times"
import { useCheckTimes } from "@/hooks/use-check-times"
import { runFDPPipeline } from "@/lib/utils/roster/fdp-pipeline"
import type { RestUntilLegalResult } from "@/lib/utils/roster/fdp-calculator"
import { getAirportByIata } from "@/lib/db/stores/reference/airports.store"
import { getAirportTimeInfo } from "@/lib/db/stores/reference/airports.store"

/** Safe empty defaults — avoids recreating objects on every render */
const EMPTY_CAPACITY = {
  duty14Days: { used: 0, limit: 0, remaining: 0 },
  duty28Days: { used: 0, limit: 0, remaining: 0 },
  flight28Days: { used: 0, limit: 0, remaining: 0 },
  flight365Days: { used: 0, limit: 0, remaining: 0 },
  canAcceptMore: true,
  bottleneck: "",
}

const EMPTY_RESULT = {
  allDutyPeriods: [] as DutyPeriod[],
  /**
   * The roster's own view, BEFORE it is merged with the logbook.
   *
   * `mergeDutyPeriods` prefers the logbook for any date that is not in the
   * future, which is right for the cumulative and rolling calculations — flown
   * hours are the truth. It is wrong for "am I still on duty": mid-duty the
   * logbook only holds the sectors already flown, so a two-sector day with one
   * sector logged looks like a duty that finished at lunchtime. The dashboard
   * needs the PLAN alongside the record to tell the difference.
   */
  scheduleDutyPeriods: [] as DutyPeriod[],
  /**
   * The day's shape taken from the FLIGHTS, with each sector falling back to
   * its scheduled times. The pipeline's own duty periods are built from flown
   * flights only, so on a part-flown day nothing else knows the duty continues.
   * Used for duty shape and FDP only — never for cumulative limits.
   */
  plannedDutyPeriods: [] as DutyPeriod[],
  pastDuties: [] as DutyPeriod[],
  futureDuties: [] as DutyPeriod[],
  cumulativeLimits: {
    last14Days: { dutyHours: 0, flightHours: 0, maxDutyHours: 0, maxFlightHours: 0, utilizationPercent: 0 },
    last28Days: { dutyHours: 0, flightHours: 0, maxDutyHours: 0, maxFlightHours: 0, utilizationPercent: 0 },
    last365Days: { flightHours: 0, maxFlightHours: 0, utilizationPercent: 0 },
    calculatedAt: 0,
    calculatedForDate: "",
  },
  capacity: EMPTY_CAPACITY,
  forecast: { exceedances: [] as Array<{ date: string; limitName: string; projected: number; limit: number }>, hasExceedance: false },
  restViolations: [] as DutyPeriod[],
  restUntilLegal: null as RestUntilLegalResult | null,
  /** The pipeline threw: the empty figures above are NOT a clear pilot. */
  heldDates: new Set() as ReadonlySet<string>,
  failed: false as boolean,
}

type FDPResult = typeof EMPTY_RESULT

/**
 * Module-level cache of the last computed FDP result. The full pipeline (duty
 * periods → rest → forecast) is expensive, and the dashboard is NOT
 * a keep-alive page — its useMemo dies on every navigation, so without this the
 * whole pipeline re-ran on every dashboard visit (the residual mount hitch).
 *
 * Keyed on the INPUT ARRAYS THEMSELVES (plus the tz entries and a 5-minute
 * time bucket, because the results are relative to "now"). SWR hands back the
 * SAME array while the content is deep-equal and a new one the moment any row
 * changes, so identity is exactly "did the data change" — and a remount reads
 * the same cached array, so it is still a hit. The key used to be the row
 * count and the LARGEST `updatedAt`: a row pulled from another device with an
 * older clock, or any edit while some row carried a later stamp, left that
 * key unchanged, and the stale result — a new flight with no duty bar —
 * stayed until the app was restarted (the owner's report, Nov 2026).
 *
 * The cache lives in this plain module function (not in the hook) so the render
 * path stays pure per the React Compiler rules — the hook's useMemo simply
 * calls a memoized function.
 */
let fdpCache: {
  flights: unknown
  scheduleEntries: unknown
  tzKey: string
  timesOn: unknown
  bucket: number
  value: FDPResult
} | null = null

function computeFDPResult(
  flights: Parameters<typeof runFDPPipeline>[0],
  scheduleEntries: Parameters<typeof runFDPPipeline>[1],
  airportTimezones: Map<string, number>,
  timesOn: CheckTimesOn,
): FDPResult {
  const tzKey = [...airportTimezones.entries()].map(([k, v]) => `${k}:${v}`).sort().join(",")
  const bucket = Math.floor(Date.now() / 300_000)
  if (
    fdpCache &&
    fdpCache.flights === flights &&
    fdpCache.scheduleEntries === scheduleEntries &&
    fdpCache.tzKey === tzKey &&
    fdpCache.timesOn === timesOn &&
    fdpCache.bucket === bucket
  ) {
    return fdpCache.value
  }

  try {
    const value: FDPResult = runFDPPipeline(flights, scheduleEntries, airportTimezones, Date.now(), timesOn)
    fdpCache = { flights, scheduleEntries, tzKey, timesOn, bucket, value }
    return value
  } catch (err) {
    console.error("[FDP] Error computing duty data:", err)
    // Flagged, not just empty — the legal page reads empty as "all clear".
    return { ...EMPTY_RESULT, failed: true }
  }
}

/**
 * Combined FDP data hook.
 * Merges actual flights (logbook) with scheduled flights for a unified
 * picture of duty periods, rest compliance, capacity remaining, and
 * forecast exceedances per CAAS regulations.
 */
export function useFDPData() {
  const { isReady: dbReady } = useDBReady()
  const { flights, isLoading: flightsLoading } = useDeckFlights()
  const { scheduleEntries, isLoading: scheduleLoading } = useScheduleEntries()

  // Pre-resolve airport timezone offsets for schedule entries.
  //
  // IMPORTANT: this state MUST only update when the resolved content actually
  // changes. SWR hands us a new `scheduleEntries` array reference on every
  // revalidation, which re-runs this effect. If each run called
  // setAirportTimezones(new Map(...)) unconditionally, the downstream useMemo
  // (result) would recompute → `allDutyPeriods` gets a new reference → the
  // FDPPage quick-check effect fires → router.replace → searchParams churn →
  // eventually React error #185 ("Maximum update depth exceeded"), which the
  // chart error boundary reports as "Chart failed to render". With roster
  // imports this loop is easier to trigger because schedule entries are
  // present and the effect actually does work.
  const [airportTimezones, setAirportTimezones] = useState<Map<string, number>>(() => new Map())

  // Build a stable key of departure IATAs so the effect only re-resolves when
  // the *set* of airports actually changes — not on every SWR revalidation
  // that hands us an identical list in a new array reference.
  const depIatasKey = useMemo(() => {
    const iatas = new Set<string>()
    for (const entry of scheduleEntries) {
      const depIata = entry.sectors?.[0]?.departureIata
      if (depIata) iatas.add(depIata)
    }
    return [...iatas].sort().join(",")
  }, [scheduleEntries])

  useEffect(() => {
    if (!dbReady) return
    if (depIatasKey === "") {
      // Only swap to a fresh empty Map if we don't already have one.
      setAirportTimezones((prev) => (prev.size === 0 ? prev : new Map()))
      return
    }

    let cancelled = false
    ;(async () => {
      try {
        const iatas = depIatasKey.split(",")
        const entries: Array<[string, number]> = []
        await Promise.all(
          iatas.map(async (iata) => {
            try {
              const airport = await getAirportByIata(iata)
              if (airport?.tz) {
                entries.push([iata, getAirportTimeInfo(airport.tz).offset])
              }
            } catch {
              // Individual airport lookup failed — skip, will use default SGT offset
            }
          })
        )
        if (cancelled) return
        setAirportTimezones((prev) => {
          // Bail out (keep previous ref) when content is identical — prevents
          // the result memo from recomputing and avoids the loop described above.
          if (prev.size === entries.length) {
            let same = true
            for (const [k, v] of entries) {
              if (prev.get(k) !== v) { same = false; break }
            }
            if (same) return prev
          }
          return new Map(entries)
        })
      } catch (err) {
        console.warn("[FDP] Failed to resolve timezones:", err)
      }
    })()

    return () => { cancelled = true }
  }, [dbReady, depIatasKey])

  // The rolling limits and the forecast are "as of today" — whole UTC days —
  // so the pipeline re-runs when the date turns, not only when the data
  // changes: left open overnight, the limits kept yesterday's windows.
  const dayKey = useDayKey()
  const timesOn = useCheckTimes()
  const result = useMemo(() => {
    if (!dbReady) return EMPTY_RESULT
    return computeFDPResult(flights, scheduleEntries, airportTimezones, timesOn)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dayKey is the clock, read inside via Date.now()
  }, [dbReady, flights, scheduleEntries, airportTimezones, timesOn, dayKey])

  // NOTE: we deliberately do NOT keep a separate `liveRestUntilLegal` state
  // here anymore. The previous implementation stored `result.restUntilLegal`
  // into useState and synced it with a useEffect, but because
  // `calculateRestUntilLegal()` returns a fresh object on every memo run,
  // every SWR revalidation that gave us a new `flights` / `scheduleEntries`
  // array reference would:
  //   result memo recomputes → result.restUntilLegal = new object ref
  //     → sync useEffect fires → setLiveRestUntilLegal(new ref)
  //     → React re-renders (Object.is mismatch)
  //     → next data revalidation repeats it
  // which surfaced as React error #185 ("Maximum update depth exceeded")
  // and the chart error boundary caught it as "Chart failed to render".
  //
  // Callers that need `isLegalNow` to transition over time (i.e. once the
  // user has rested past `legalAtUtc`) should derive it from Date.now() at
  // render time, typically using the same interval that drives the UI
  // countdown. `result.restUntilLegal` itself is stable across renders as
  // long as the underlying data is stable, which is the invariant the chart
  // and the quick-check panel rely on.
  return {
    ...result,
    isLoading: !dbReady || flightsLoading || scheduleLoading,
  }
}
