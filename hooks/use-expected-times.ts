"use client"

/**
 * When a flight is now EXPECTED out and in, where that is not its schedule:
 * the logbook's own OUT and what the leg before it brings, then what the
 * sources say (`dutyEstimate`, the Flight Deck's own figure and its cache).
 * A brief read on a flight three hours late is read over those hours: its
 * weather, its NOTAMs, the taxiways closed. Null while it is on schedule, on
 * blocks, or nothing is known.
 */

import { useMemo } from "react"
import { useDeckFlights } from "@/hooks/data/use-flights"
import { dutyEstimate, useDutyLookups } from "@/hooks/use-duty-lookups"
import { useMinute } from "@/hooks/use-minute"
import { dutySectorsOf } from "@/lib/utils/dashboard/duty-flights"
import { scheduledOutMs } from "@/lib/utils/flight-day"
import type { FlightClock } from "@/lib/briefing/significant"
import type { FlightLog } from "@/types/entities/flight.types"

/** A gate, a delay and the aeroplane are published the day of the flight. */
export const LOOKUP_WINDOW_MS = 18 * 3600_000

export interface ExpectedTimes extends FlightClock {
  /** Seen off blocks by a source: its OUT, or its take-off less the usual taxi. */
  goneMs?: number
  /** Seen, or logged, airborne at. */
  airborneMs?: number
}

export function useExpectedTimes(flight: FlightLog | null): ExpectedTimes | null {
  const { flights } = useDeckFlights()
  const now = useMinute()
  const id = flight && !flight.inTime ? flight.id : null
  const startMs = useMemo(() => {
    const self = id ? flights?.find((f) => f.id === id) : null
    const first = self ? dutySectorsOf(flights ?? [], self)[0] : null
    return first ? scheduledOutMs(first) : null
  }, [flights, id])
  const near = startMs !== null && Math.abs(startMs - now) <= LOOKUP_WINDOW_MS
  const { legs, lookups } = useDutyLookups(near ? startMs : null, { fast: near && Math.abs(startMs - now) <= 3 * 3600_000 })
  const leg = useMemo(() => {
    const at = id ? legs.findIndex((l) => l.id === id) : -1
    return at < 0 ? null : (dutyEstimate(legs, lookups, null)?.legs[at] ?? null)
  }, [legs, lookups, id])
  const [outMs, inMs] = leg && leg.outMs !== null && leg.inMs !== null && (leg.outKind !== "scheduled" || leg.inKind !== "scheduled") ? [leg.outMs, leg.inMs] : [null, null]
  const gone = !!leg?.gone
  const offMs = leg?.offMs
  return useMemo(() => (outMs === null || inMs === null ? null : { depMs: outMs, arrMs: inMs, ...(gone ? { goneMs: outMs } : {}), ...(offMs !== undefined ? { airborneMs: offMs } : {}) }), [outMs, inMs, gone, offMs])
}
