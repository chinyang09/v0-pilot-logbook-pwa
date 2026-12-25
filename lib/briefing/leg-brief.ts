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
import { scheduledOutMs } from "@/lib/utils/flight-day"
import type { BriefingRecord } from "@/types/entities/briefing.types"
import type { FlightLog } from "@/types/entities/flight.types"
import { flightBriefingId, flightDigits } from "./ids"
import { flightClock } from "./significant"

const LEG_WITHIN_MS = 3 * 3_600_000

export type LegFlight = Pick<FlightLog, "flightNumber" | "date" | "departureIcao" | "arrivalIcao" | "scheduledOut" | "outTime"> & Partial<Pick<FlightLog, "diversion" | "entryType" | "isSimulator">>
type LegBrief = Pick<BriefingRecord, "id" | "date" | "dep" | "arr" | "data">

/** The same leg, whatever number each has. A diverted flight was planned to where it was going. */
export function sameLeg(r: LegBrief, f: LegFlight): boolean {
  if (r.dep !== f.departureIcao?.toUpperCase() || r.arr !== (f.diversion?.icao || f.arrivalIcao)?.toUpperCase()) return false
  const etd = r.data ? (flightClock(r.data)?.depMs ?? null) : null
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

/** The OFP's flight number where the logbook has another for the same leg, else null. */
export function otherNumber(f: Pick<LegFlight, "flightNumber">, r: Pick<BriefingRecord, "flightNumber"> | null | undefined): string | null {
  return r?.flightNumber && f.flightNumber && flightDigits(r.flightNumber.toUpperCase()) !== flightDigits(f.flightNumber.toUpperCase()) ? r.flightNumber : null
}
