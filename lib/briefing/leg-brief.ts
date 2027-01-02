/**
 * Which briefing is a flight's when the NUMBERS differ. The id finds it by
 * number (`flightBriefingId`), and a logbook TR533 with a package for TR553 —
 * the same leg, that day, a digit out in one of them — read "No briefing" for
 * ever, the package held all the while under a flight nobody has (the owner,
 * 26 Dec 2026: "nothing was saved and i cant access the brief"). So a brief no
 * flight answers to by number is the flight's that flew its leg: the same two
 * airports, off within three hours. The difference is SAID, and the number
 * changed only by the pilot (`OfpNumberNote`). PURE.
 */

import { getEntryType } from "@/lib/utils/entry-type"
import { scheduledInMs, scheduledOutMs } from "@/lib/utils/flight-day"
import type { BriefingRecord } from "@/types/entities/briefing.types"
import type { FlightLog } from "@/types/entities/flight.types"
import { flightBriefingId, flightDigits } from "./ids"
import { flightClock } from "./flight-clock"

const LEG_WITHIN_MS = 3 * 3_600_000

export type LegFlight = Pick<FlightLog, "flightNumber" | "date" | "departureIcao" | "arrivalIcao" | "scheduledOut" | "outTime"> & Partial<Pick<FlightLog, "diversion" | "entryType" | "isSimulator">>
type LegBrief = Pick<BriefingRecord, "id" | "date" | "dep" | "arr"> & { data?: BriefingRecord["data"]; depMs?: number | null }

/** The same leg, whatever number each has. A diverted flight was planned to where it was going. */
export function sameLeg(r: LegBrief, f: LegFlight): boolean {
  if (r.dep !== f.departureIcao?.toUpperCase() || r.arr !== (f.diversion?.icao || f.arrivalIcao)?.toUpperCase()) return false
  const etd = r.depMs ?? (r.data ? (flightClock(r.data)?.depMs ?? null) : null)
  const out = scheduledOutMs(f)
  return etd === null || out === null ? r.date === f.date : Math.abs(etd - out) <= LEG_WITHIN_MS
}

const numbered = (f: LegFlight) => !!f.flightNumber && !!f.departureIcao && getEntryType(f) === "flight"

/** The logbook flights a briefing is for: by its number, else — nobody having that — by its leg. */
export function flightsOfBrief<T extends LegFlight>(r: LegBrief, flights: readonly T[]): T[] {
  const mine = flights.filter((f) => numbered(f) && flightBriefingId(f) === r.id)
  return mine.length ? mine : flights.filter((f) => numbered(f) && sameLeg(r, f))
}

/** The brief of a flight whose own number has none, out of the ones for its airport. `flights`: the logbook round that day. */
export function legBrief<T extends LegBrief>(f: LegFlight, briefs: readonly T[], flights: readonly LegFlight[]): T | null {
  return briefs.find((r) => sameLeg(r, f) && !flights.some((o) => numbered(o) && flightBriefingId(o) === r.id)) ?? null
}

/** This far ahead another day's package is worth preparing from by itself. */
const AHEAD_MS = 7 * 86_400_000

/**
 * The pilot's own flight a package of ANOTHER day's is meant for: nobody in the
 * logbook flew its leg, and the same route is ahead. The owner, 30 Dec 2026, took
 * that day's TR982 and TR983 to prepare the next day's, and was left on a
 * flight that is not theirs, with theirs nowhere on the page. The same number
 * before another one on the route, then the soonest.
 */
export function flightAhead<T extends LegFlight>(r: LegBrief & Pick<BriefingRecord, "flightNumber">, flights: readonly T[], nowMs: number): T | null {
  if (flightsOfBrief(r, flights).length) return null
  const same = (f: T) => flightDigits(f.flightNumber.toUpperCase()) === flightDigits(r.flightNumber.toUpperCase())
  const out = (f: T) => scheduledOutMs(f) ?? 0
  return (
    flights
      .filter((f) => numbered(f) && !f.outTime && r.dep === f.departureIcao?.toUpperCase() && r.arr === f.arrivalIcao?.toUpperCase() && out(f) > nowMs && out(f) - nowMs < AHEAD_MS)
      .sort((x, y) => Number(same(y)) - Number(same(x)) || out(x) - out(y))[0] ?? null
  )
}

/** The OFP's flight number where the logbook has another for the same leg, else null. */
export function otherNumber(f: Pick<LegFlight, "flightNumber">, r: Pick<BriefingRecord, "flightNumber"> | null | undefined): string | null {
  return r?.flightNumber && f.flightNumber && flightDigits(r.flightNumber.toUpperCase()) !== flightDigits(f.flightNumber.toUpperCase()) ? r.flightNumber : null
}

export interface OtherSchedule {
  /** The logbook's, then the OFP's, each end only where they differ. */
  dep: { logged: number; ofp: number } | null
  arr: { logged: number; ofp: number } | null
  /** What takes the OFP's; a flight not yet off blocks is dated by its schedule. */
  patch: Pick<FlightLog, "scheduledOut" | "scheduledIn"> & { date?: string }
}

/** The OFP's scheduled times where the logbook has others (a retime the plan has first), else null. A time the logbook lacks is no difference. */
export function otherSchedule(f: Pick<LegFlight, "date" | "scheduledOut" | "outTime"> & { scheduledIn?: string | null }, r: Pick<BriefingRecord, "data"> | null | undefined): OtherSchedule | null {
  return scheduleAgainst(f, r?.data ? flightClock(r.data) : null)
}

/** The logbook's schedule against another's (`ofp`): the OFP's, or the live one of a flight since retimed. */
export function scheduleAgainst(f: Pick<LegFlight, "date" | "scheduledOut" | "outTime"> & { scheduledIn?: string | null }, c: { depMs: number; arrMs: number } | null): OtherSchedule | null {
  const [out, arr] = [scheduledOutMs(f), scheduledInMs(f)]
  if (!c || out === null || arr === null || !f.scheduledOut || !f.scheduledIn) return null
  const dep = c.depMs !== out ? { logged: out, ofp: c.depMs } : null
  const land = c.arrMs !== arr ? { logged: arr, ofp: c.arrMs } : null
  if (!dep && !land) return null
  const iso = (ms: number) => new Date(ms).toISOString()
  return { dep, arr: land, patch: { scheduledOut: iso(c.depMs).slice(11, 16), scheduledIn: iso(c.arrMs).slice(11, 16), ...(f.outTime ? {} : { date: iso(c.depMs).slice(0, 10) }) } }
}
