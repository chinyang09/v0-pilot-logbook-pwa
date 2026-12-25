/**
 * Another entry a flight cannot stand beside: the same number from the same
 * place on the same day, or one flown at the same time. A sector already on
 * the roster and typed again counted twice, in the hours and toward the
 * limits, and nothing said so. PURE.
 */

import { getEntryType } from "@/lib/utils/entry-type"
import { scheduledInMs, scheduledOutMs } from "@/lib/utils/flight-day"
import { sameFlightNumber } from "@/lib/utils/roster/flight-number"
import type { FlightLog } from "@/types/entities/flight.types"

const MIN = 60_000
const DAY = 1440 * MIN
/** A minute or two of overlap is a clock read off another watch, not a clash. */
const SLACK_MS = 5 * MIN

export interface Clash {
  flight: FlightLog
  /** `twice`: the same flight again. `overlap`: another at the same time. */
  kind: "twice" | "overlap"
}

const instant = (date: string, time: string | undefined) => {
  const at = /^\d{2}:\d{2}/.test(time ?? "") ? Date.parse(`${date}T${time!.slice(0, 5)}:00Z`) : NaN
  return Number.isNaN(at) ? null : at
}

/** Off blocks to on blocks as FLOWN, else as scheduled where nothing has been. A leg under way has neither. */
function span(f: FlightLog): { from: number; to: number; flown: boolean } | null {
  if (f.outTime || f.inTime) {
    const [from, to] = [instant(f.date, f.outTime), instant(f.date, f.inTime)]
    return from !== null && to !== null ? { from, to: to <= from ? to + DAY : to, flown: true } : null
  }
  const [from, to] = [scheduledOutMs(f), scheduledInMs(f)]
  return from !== null && to !== null && to > from ? { from, to, flown: false } : null
}

const placeOf = (icao: string | undefined, iata: string | undefined) => (icao || iata || "").toUpperCase()

export function clashingFlight(flight: FlightLog, others: readonly FlightLog[]): Clash | null {
  if (getEntryType(flight) === "simulator") return null
  const mine = span(flight)
  const from = placeOf(flight.departureIcao, flight.departureIata)
  let overlap: Clash | null = null
  for (const o of others) {
    if (o.id === flight.id || o.deletedAt != null || getEntryType(o) === "simulator") continue
    const there = placeOf(o.departureIcao, o.departureIata)
    // One of them came back to where it left: the same number flown again after an air return.
    const returned = [flight, o].some((f) => placeOf(f.departureIcao, f.departureIata) !== "" && placeOf(f.departureIcao, f.departureIata) === placeOf(f.arrivalIcao, f.arrivalIata))
    if (!returned && o.date === flight.date && sameFlightNumber(flight.flightNumber, o.flightNumber) && (!from || !there || from === there)) return { flight: o, kind: "twice" }
    // Flown against flown, plan against plan: a late leg runs into the next one's schedule.
    const theirs = mine && span(o)
    if (!overlap && mine && theirs && mine.flown === theirs.flown && Math.min(mine.to, theirs.to) - Math.max(mine.from, theirs.from) > SLACK_MS) overlap = { flight: o, kind: "overlap" }
  }
  return overlap
}
