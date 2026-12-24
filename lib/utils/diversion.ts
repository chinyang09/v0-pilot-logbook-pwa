/**
 * A DIVERSION: the aeroplane landed somewhere other than planned. PURE.
 *
 * What makes it more than another airport in the To field is the DUTY. The
 * crew are not home, and usually fly on; until that leg is in the logbook the
 * duty reads as finished at the diversion, the FDP stops counting and the
 * Flight Deck moves on to tomorrow — just when the FDP matters most (the
 * pilot's-day audit, Dec 2026). So recording one does two things at once:
 *
 * | | |
 * |---|---|
 * | the flight | its arrival becomes where it landed; where it was going is kept (`FlightLog.diversion`) |
 * | the leg on | from there to where it was going, with the times the pilot expects — an ordinary scheduled sector, so the duty, the FDP, the timeline and the latest IN all count it as they count any other |
 *
 * Every sector counts toward the FDP maximum, the extra one included. The
 * regulation's own words on a diversion have not been read (the published text
 * could not be reached), and counting it is the stricter reading.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import { deriveFlight } from "@/lib/utils/derive-flight"
import { isSimulatorEntry } from "@/lib/utils/entry-type"
import { scheduledInMs, scheduledOutMs } from "@/lib/utils/flight-day"
import { flightInstantMs } from "@/lib/airports/code-changes"
import type { NewFlightStart } from "@/lib/utils/flight-calculations"

/** Where a diverted flight was going. */
export type Diversion = NonNullable<FlightLog["diversion"]>

export interface DivertAirport {
  icao: string
  iata: string
  /** UTC offset in hours on the day. */
  timezone: number
}

const MIN = 60_000
/** A first guess at the time on the ground: fuel, a new flight plan, a new slot. The pilot changes it. */
export const ONWARD_GROUND_MIN = 60
/** Block for a short sector: taxi, climb and approach, then the cruise. A first guess, like the above. */
const BLOCK_FIXED_MIN = 35
const BLOCK_KT = 420
/** With no positions to measure between. */
const BLOCK_UNKNOWN_MIN = 90

type Row = Pick<
  FlightLog,
  "deletedAt" | "isLocked" | "signature" | "entryType" | "isSimulator" | "departureIcao" | "arrivalIcao" | "date" | "outTime" | "inTime" | "scheduledOut" | "scheduledIn"
> &
  Partial<Pick<FlightLog, "diversion" | "trackedTimes">>

/** A sector going somewhere, that may still be changed. */
export function canDivert(f: Row): boolean {
  return f.deletedAt == null && !f.isLocked && !f.signature && !isSimulatorEntry(f) && !!f.arrivalIcao && !!f.date
}

/** Off blocks and not in: the leg a diversion is being decided on now. */
export function isAirborneLeg(f: Pick<FlightLog, "outTime" | "inTime">): boolean {
  return !!f.outTime && !f.inTime
}

const roundUp = (ms: number, min: number) => Math.ceil(ms / (min * MIN)) * min * MIN

/** When the diverted leg is on blocks, as well as it is known: its IN, the tracked one, else its OUT plus the planned block. */
export function divertedInMs(f: Row): number | null {
  const inTime = f.inTime || f.trackedTimes?.inTime
  const out = f.outTime || f.trackedTimes?.outTime
  if (inTime) return flightInstantMs(f.date, inTime, out || f.scheduledOut)
  const schedOut = scheduledOutMs(f)
  const schedIn = scheduledInMs(f)
  const outMs = out ? flightInstantMs(f.date, out) : schedOut
  if (outMs === null) return null
  return schedOut !== null && schedIn !== null ? outMs + (schedIn - schedOut) : outMs
}

/** The onward leg's first guess: an hour on the ground (never in the past), then a block for the distance. */
export function onwardGuess(f: Row, distanceNm: number | null, nowMs: number): { outMs: number; inMs: number } {
  const landed = divertedInMs(f) ?? nowMs
  // A flight being logged long after keeps its own day; one happening now cannot leave in the past.
  const live = nowMs - landed < 12 * 60 * MIN
  const outMs = roundUp(live ? Math.max(landed + ONWARD_GROUND_MIN * MIN, nowMs) : landed + ONWARD_GROUND_MIN * MIN, 5)
  const block = distanceNm === null ? BLOCK_UNKNOWN_MIN : BLOCK_FIXED_MIN + (distanceNm / BLOCK_KT) * 60
  return { outMs, inMs: outMs + roundUp(block * MIN, 5) }
}

/** What recording it writes on the flight. A second diversion keeps the FIRST plan: that is where it was going. */
export function divertPatch(f: Row & Pick<FlightLog, "arrivalIata" | "arrivalTimezone">, to: DivertAirport, atMs: number, onwardId?: string): Partial<FlightLog> {
  const planned = f.diversion ?? { icao: f.arrivalIcao, iata: f.arrivalIata, timezone: f.arrivalTimezone }
  return {
    arrivalIcao: to.icao,
    arrivalIata: to.iata,
    arrivalTimezone: to.timezone,
    diversion: { icao: planned.icao, iata: planned.iata, timezone: planned.timezone, at: atMs, ...(onwardId ? { onwardId } : {}) },
  }
}

/** Not diverted after all: the arrival is the planned one again. */
export function undoDivertPatch(f: Pick<FlightLog, "diversion">): Partial<FlightLog> | null {
  const d = f.diversion
  if (!d) return null
  // `null`, not undefined: an undefined does not survive the push.
  return { arrivalIcao: d.icao, arrivalIata: d.iata, arrivalTimezone: d.timezone, diversion: null }
}

const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16)

/**
 * The leg on: from where it landed to where it was going, on the same
 * aeroplane with the same crew. Its times are the ones the pilot expects, as
 * its schedule; the company's replace them when a report has it.
 */
export function onwardLeg(
  diverted: FlightLog,
  plan: { flightNumber: string; outMs: number; inMs: number },
  start: NewFlightStart = {},
): ReturnType<typeof deriveFlight> {
  const d = diverted.diversion
  const leg = deriveFlight(diverted, "next-leg", start)
  return {
    ...leg,
    flightNumber: plan.flightNumber.trim().toUpperCase(),
    date: new Date(plan.outMs).toISOString().slice(0, 10),
    arrivalIcao: d?.icao ?? "",
    arrivalIata: d?.iata ?? "",
    arrivalTimezone: d?.timezone ?? 0,
    scheduledOut: hhmm(plan.outMs),
    scheduledIn: hhmm(plan.inMs),
    cabinCrew: diverted.cabinCrew ? [...diverted.cabinCrew] : [],
  }
}

/**
 * An expected clock time as an instant: the first time the clock reads it at
 * or after `afterMs`, so 00:20 typed for a 23:05 landing is the next day.
 */
export function clockAfter(time: string, afterMs: number): number {
  const [h, m] = time.split(":").map(Number)
  const midnight = Math.floor(afterMs / 86_400_000) * 86_400_000
  const at = midnight + (h * 60 + m) * MIN
  return at < afterMs ? at + 86_400_000 : at
}
