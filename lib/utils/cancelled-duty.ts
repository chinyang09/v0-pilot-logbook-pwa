/**
 * A flight CANCELLED AFTER THE REPORT (the owner, Dec 2026: "if I have
 * reported then it counts as duty"). Deleting the flight was the only way to
 * say it did not go, and that took the duty with it: the hours from the
 * report to being released reached no limit, and no rest was measured after
 * them. PURE — the writes are `cancel-flight.ts`.
 *
 * What is kept is a ground duty on the roster ("CNX"), from the report to the
 * release: duty in full, and no flight duty period, because no flight was
 * made. Where the duty had flown a sector already it runs from that sector's
 * IN, and the two are one duty (`ground-duty.ts`), its FDP ending where it
 * did. The cancelled sectors go to the Bin: a logbook holds what was flown.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import type { ScheduleEntryCreate } from "@/types/entities/roster.types"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { dutySectorsOf } from "@/lib/utils/dashboard/duty-flights"
import { isSimulatorEntry } from "@/lib/utils/entry-type"
import { scheduledOutMs } from "@/lib/utils/flight-day"
import { hhmmToMinutes } from "@/lib/utils/time"
import type { CheckTimesOn } from "@/lib/utils/roster/duty-times"

const MIN = 60_000
const DAY = 86_400_000
export const CANCELLED_CODE = "CNX"
/** Past this the release is not "about now": the pilot says when it was. */
const RELEASE_NOW_MS = 16 * 60 * MIN

/** A sector that has not gone, and may still be changed. */
export function canCancel(f: FlightLog): boolean {
  if (f.deletedAt != null || f.isLocked || f.signature || !f.date || isSimulatorEntry(f)) return false
  if (f.outTime || f.offTime || f.onTime || f.inTime || f.trackedTimes?.outTime) return false
  return scheduledOutMs(f) !== null
}

const inMsOf = (f: FlightLog): number | null => {
  const inTime = f.inTime || f.trackedTimes?.inTime
  return inTime ? flightInstantMs(f.date, inTime, f.outTime || f.trackedTimes?.outTime || f.scheduledOut) : null
}

/** The clock time nearest an instant: 23:50 typed for a 00:10 report is the evening before. */
export function clockNear(time: string, nearMs: number): number {
  const at = Math.floor(nearMs / DAY) * DAY + hhmmToMinutes(time) * MIN
  return at - nearMs > DAY / 2 ? at - DAY : nearMs - at > DAY / 2 ? at + DAY : at
}

export interface CancelledDuty {
  /** From here the hours are the cancelled flight's: the report, or the IN of the sector flown before it. */
  startMs: number
  /** The sector already flown in this duty, or null when the crew only reported. */
  after: FlightLog | null
  /** This sector and the ones after it in the duty that have not gone either, in the order flown. */
  legs: FlightLog[]
}

/** The duty a sector would have been in, as it stands with that sector cancelled. */
export function cancelledDuty(flights: readonly FlightLog[], flight: FlightLog, timesOn: CheckTimesOn): CancelledDuty | null {
  if (!canCancel(flight)) return null
  const sectors = dutySectorsOf(flights, flight)
  const at = sectors.indexOf(flight)
  let after: FlightLog | null = null
  for (let i = at - 1; i >= 0 && !after; i--) if (inMsOf(sectors[i]) !== null) after = sectors[i]
  const legs = sectors.slice(at).filter((f) => f === flight || canCancel(f))
  if (after) return { startMs: inMsOf(after)!, after, legs }
  const first = sectors[0]
  const out = scheduledOutMs(first) ?? scheduledOutMs(flight)!
  const report = out - timesOn(first.date).report * MIN
  const stated = first.reportTime || flight.reportTime
  return { startMs: stated ? clockNear(stated, report) : report, after: null, legs }
}

/** When the crew were let go, as a first answer: now, while it is being recorded as it happens. */
export function releasedNow(startMs: number, nowMs: number): number | null {
  return nowMs > startMs && nowMs - startMs < RELEASE_NOW_MS ? Math.floor(nowMs / MIN) * MIN : null
}

/** Offered once the crew have reported: before that a flight that does not go is no duty at all. */
export function reportedFor(f: FlightLog, nowMs: number, timesOn: CheckTimesOn): boolean {
  const out = scheduledOutMs(f)
  if (out === null) return false
  const report = out - timesOn(f.date).report * MIN
  return nowMs >= (f.reportTime ? clockNear(f.reportTime, report) : report)
}

const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16)

/** "Cancelled TR438 WSSS–WADD, TR439": what happened first, where a card cuts the line. */
function describe(legs: readonly FlightLog[]): string {
  const [first, ...rest] = legs
  const route = [first.departureIcao || first.departureIata, first.arrivalIcao || first.arrivalIata].filter(Boolean).join("–")
  const names = [[first.flightNumber, route].filter(Boolean).join(" ") || "Flight", ...rest.map((f) => f.flightNumber || "Flight")]
  return `Cancelled ${names.join(", ")}`
}

/** The roster duty that keeps the hours, in UTC. */
export function cancelledEntry(legs: readonly FlightLog[], startMs: number, endMs: number, nowMs: number): ScheduleEntryCreate {
  return {
    date: new Date(startMs).toISOString().slice(0, 10),
    timeReference: "UTC",
    reportTime: hhmm(startMs),
    debriefTime: hhmm(endMs),
    dutyType: "ground",
    dutyCode: CANCELLED_CODE,
    dutyDescription: describe(legs),
    sectors: [],
    crew: [],
    importedAt: nowMs,
  } as ScheduleEntryCreate
}
