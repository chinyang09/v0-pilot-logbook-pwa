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
import type { AircraftWhereabouts } from "@/lib/lookup/aircraft-whereabouts"
import type { FlightClock } from "@/lib/briefing/flight-clock"
import type { FlightLog } from "@/types/entities/flight.types"

/** A gate, a delay and the aeroplane are published the day of the flight. */
export const LOOKUP_WINDOW_MS = 18 * 3600_000

export interface ExpectedTimes extends FlightClock {
  /** Seen off blocks by a source: its OUT, or its take-off less the usual taxi. */
  goneMs?: number
  /** Seen, or logged, airborne at. */
  airborneMs?: number
  /** Seen down by a source, its IN not logged yet. */
  landed?: boolean
}

/** The flight's duty as the Flight Deck asks about it, on the same cache, and which of its legs this is. */
function useDutyOf(flight: FlightLog | null) {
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
  return { legs, lookups, at: id ? legs.findIndex((l) => l.id === id) : -1 }
}

/**
 * The aeroplane a flight with none assigned is expected on, and the flight
 * bringing it (`DutyLookups`): what the Flight Deck says of it, for the brief.
 */
export function useComingAircraft(flight: FlightLog | null): ComingAircraft | null {
  const { legs, lookups, at } = useDutyOf(flight)
  const leg = legs[at]
  return useMemo(() => {
    if (!leg || !lookups || leg.aircraftReg) return null
    const via = lookups.viaConnection?.[leg.id]
    const inbound = lookups.inboundFlightId === leg.id && lookups.inbound?.status === "done" ? lookups.inbound.whereabouts : null
    return via || inbound?.inbound ? { registration: via?.registration ?? "", whereabouts: inbound } : null
  }, [leg, lookups])
}

export interface ComingAircraft {
  /** "" where only the flight is known. */
  registration: string
  whereabouts: AircraftWhereabouts | null
}

export function useExpectedTimes(flight: FlightLog | null): ExpectedTimes | null {
  const { legs, lookups, at } = useDutyOf(flight)
  const leg = useMemo(() => (at < 0 ? null : (dutyEstimate(legs, lookups, null)?.legs[at] ?? null)), [legs, lookups, at])
  const [outMs, inMs] = leg && leg.outMs !== null && leg.inMs !== null && (leg.outKind !== "scheduled" || leg.inKind !== "scheduled") ? [leg.outMs, leg.inMs] : [null, null]
  const gone = !!leg?.gone
  const offMs = leg?.offMs
  const landed = !!leg && (leg.onMs !== undefined || leg.inKind === "actual")
  return useMemo(() => (outMs === null || inMs === null ? null : { depMs: outMs, arrMs: inMs, ...(gone ? { goneMs: outMs } : {}), ...(offMs !== undefined ? { airborneMs: offMs } : {}), ...(landed ? { landed } : {}) }), [outMs, inMs, gone, offMs, landed])
}
