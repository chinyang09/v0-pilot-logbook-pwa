/**
 * Closing a flight from its TRACKED times (the owner, Nov 2026: "with all
 * present especially in, we can safely assume that the flight has ended. we
 * can store the tentative time into flight form … easier for user to make
 * small changes to timings … or use OCR to override the times. but we can
 * close the loop that the FDP has indeed ended").
 *
 * Until now a flight not logged by hand never ended: the duty ran on until a
 * live source happened to report the landing while the Flight Deck was on
 * screen, and the flight-status trackers say nothing a few days on. The
 * flight-status page (`flight/times`) records all four times once a flight
 * has arrived, so a flight it has seen arrive is WRITTEN — its blank OUT,
 * OFF, ON and IN — and from then on it is an ordinary logged flight: the duty
 * ends at its IN, rest counts from there, the hours are computed.
 *
 * | | Rule |
 * |---|---|
 * | asked | a live flight or positioning sector with a flight number, no IN, not signed or locked, due in (its scheduled IN) and no more than `TRACKED_REACH_MS` ago — the page reaches about three days back |
 * | written | only when the page says it ARRIVED where this flight was going (`hasArrived`, its departure and arrival match), and only into BLANK times — anything the pilot entered is kept |
 * | the date | a flight with no OUT takes the UTC date of the tracked OUT, the date every import keys a flight on |
 * | sanity | the tracked OUT within the window an actual OUT can lie in (2h before its schedule to 22h after, `flight-day.ts`), IN after OUT, under 20 hours |
 * | marked | `trackedTimes` records what was written and when, and which were ESTIMATES (the tracking page's gate times — its OUT is the take-off less 30 minutes), so the form says "Tracked · check" or "Estimated · check"; a time the pilot changes no longer matches it |
 */

import type { FlightLog } from "@/types/entities/flight.types"
import { hasArrived, type FlightTimesRecord } from "@/lib/lookup/flightstats"
import { EARLY_OUT_MIN, scheduledInMs, scheduledOutMs } from "@/lib/utils/flight-day"
import { isSimulatorEntry } from "@/lib/utils/entry-type"

/**
 * How far back a flight is asked about: the tracking page's log reaches about
 * twelve days (the status page three, `flight/times` asks whichever reaches).
 */
export const TRACKED_REACH_MS = 12 * 86_400_000
/** Not asked before the flight is due in, less this. */
export const TRACKED_EARLIEST_BEFORE_IN_MS = 30 * 60_000
const MAX_BLOCK_MS = 20 * 3600_000

export type TrackedField = "outTime" | "offTime" | "onTime" | "inTime"
export const TRACKED_FIELDS: readonly TrackedField[] = ["outTime", "offTime", "onTime", "inTime"]

/** What tracking wrote onto a flight: the times, as written, and when; `estimated` the ones that were estimates. */
export interface TrackedTimes {
  at: number
  outTime?: string
  offTime?: string
  onTime?: string
  inTime?: string
  estimated?: TrackedField[]
}

const blank = (t?: string | null) => !t || !/^\d{1,2}:\d{2}$/.test(t)
const hhmm = (iso: string) => iso.slice(11, 16)

/** The flight's scheduled OUT instant — its schedule, else its own OUT. */
function plannedOutMs(f: FlightLog): number | null {
  return scheduledOutMs(f) ?? (blank(f.outTime) ? null : Date.parse(`${f.date}T${f.outTime}:00Z`))
}

/**
 * Should this flight's times be asked for at `nowMs`? A flight or positioning
 * sector (not a simulator), with a flight number, a schedule, no IN, not
 * signed or locked, due in, and inside the page's reach.
 */
export function wantsTrackedTimes(f: FlightLog, nowMs: number): boolean {
  if (f.deletedAt || isSimulatorEntry(f) || f.signature || f.isLocked) return false
  if (!blank(f.inTime) || !(f.flightNumber || "").trim()) return false
  const out = plannedOutMs(f)
  if (out === null) return false
  const due = scheduledInMs(f) ?? out + 30 * 60_000
  return nowMs >= due - TRACKED_EARLIEST_BEFORE_IN_MS && nowMs - out <= TRACKED_REACH_MS
}

/**
 * The question the door is asked for this flight: its UTC date and scheduled
 * OUT, its departure, that airport's offset, and its airline's ICAO
 * designator (`icao`, the tracking page's callsign) where known.
 */
export function trackedTimesQuery(
  f: FlightLog,
  icao?: string,
): { number: string; date: string; out: string; dep: string; tz?: number; icao?: string } | null {
  const out = plannedOutMs(f)
  if (out === null) return null
  const iso = new Date(out).toISOString()
  const tz = Number.isFinite(f.departureTimezone) && f.departureTimezone !== 0 ? Math.round(f.departureTimezone * 60) : undefined
  return { number: f.flightNumber.trim(), date: iso.slice(0, 10), out: hhmm(iso), dep: f.departureIata || f.departureIcao || "", tz, icao: icao || undefined }
}

const sameEnd = (mine: { iata?: string; icao?: string }, iata: string, icao: string) => {
  const a = (mine.iata || "").toUpperCase()
  const b = (mine.icao || "").toUpperCase()
  if (!a && !b) return true
  return (!!a && a === iata.toUpperCase()) || (!!b && !!icao && b === icao.toUpperCase())
}

/**
 * What to write onto `f` from the page's record — null when nothing may be:
 * the flight has not arrived, it is another leg, or the times are not
 * plausibly this flight's. Only blank times are filled.
 */
export function trackedTimesPatch(f: FlightLog, r: FlightTimesRecord, nowMs: number): Partial<FlightLog> | null {
  if (!hasArrived(r) || !r.out || !r.in) return null
  if (!sameEnd({ iata: f.departureIata, icao: f.departureIcao }, r.departure, r.departureIcao)) return null
  if (!sameEnd({ iata: f.arrivalIata, icao: f.arrivalIcao }, r.arrival, r.arrivalIcao)) return null
  const outMs = Date.parse(r.out)
  const inMs = Date.parse(r.in)
  if (!(inMs > outMs) || inMs - outMs > MAX_BLOCK_MS) return null
  const planned = plannedOutMs(f)
  if (planned !== null && (outMs < planned - EARLY_OUT_MIN * 60_000 || outMs > planned + 22 * 3600_000)) return null

  const instants: Record<TrackedField, string | null> = { outTime: r.out, offTime: r.off, onTime: r.on, inTime: r.in }
  // OFF and ON only where they lie between OUT and IN.
  for (const k of ["offTime", "onTime"] as const) {
    const at = instants[k] ? Date.parse(instants[k]!) : NaN
    if (!(at >= outMs && at <= inMs)) instants[k] = null
  }
  const patch: Partial<FlightLog> = {}
  const tracked: TrackedTimes = { at: nowMs }
  const estimated = new Set<TrackedField>((f.trackedTimes?.estimated ?? []) as TrackedField[])
  const estimate: Partial<Record<TrackedField, boolean>> = { outTime: r.derived.includes("out"), inTime: r.derived.includes("in") }
  for (const k of TRACKED_FIELDS) {
    const iso = instants[k]
    if (!iso || !blank(f[k])) continue
    patch[k] = hhmm(iso)
    tracked[k] = hhmm(iso)
    if (estimate[k]) estimated.add(k)
    else estimated.delete(k)
  }
  if (estimated.size) tracked.estimated = TRACKED_FIELDS.filter((k) => estimated.has(k))
  if (!patch.inTime) return null
  // A flight with no OUT is keyed on the UTC date of the one written.
  if (patch.outTime) patch.date = r.out.slice(0, 10)
  if (!(f.aircraftReg || "").trim() && r.registration) patch.aircraftReg = r.registration
  patch.trackedTimes = { ...(f.trackedTimes ?? {}), ...tracked }
  return patch
}

/**
 * Which of the flight's times still hold what tracking wrote — what the form
 * marks — each as "tracked" (recorded by a source) or "estimated".
 */
export function trackedFieldsOf(f: Pick<FlightLog, TrackedField | "trackedTimes">): Map<TrackedField, "tracked" | "estimated"> {
  const t = f.trackedTimes
  const out = new Map<TrackedField, "tracked" | "estimated">()
  if (!t) return out
  for (const k of TRACKED_FIELDS) {
    if (t[k] && t[k] === f[k]) out.set(k, t.estimated?.includes(k) ? "estimated" : "tracked")
  }
  return out
}
