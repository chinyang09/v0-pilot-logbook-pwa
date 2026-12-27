/**
 * Which aeroplane, where it is, and how long its engines will have been off at
 * our start (the owner, Dec 2026: "is the aircraft on ground already or still in
 * the air and how long more. Essentially the question to answer is do I need
 * engine idle time after starting").
 *
 * The engines-off time is measured from the aeroplane's arrival to our scheduled
 * off. A tracker's arrival is the LANDING, a taxi earlier than shutdown, so the
 * figure is "about"; off our own leg's IN it is exact. It is given only of the
 * flight that brings it to US (`standingOf`): the evening before, an aeroplane on
 * the ground here still flies a day's sectors first, and one at an outstation
 * has to come back. What it means for the
 * warm-up is the pilot's own rule (`warm-up.ts`). Pure.
 */

import { standingOf, type AircraftWhereabouts } from "@/lib/lookup/aircraft-whereabouts"
import { ICAO_CODES, type AirportCodes } from "@/lib/airports/airport-codes"

export interface AeroplaneAnswer {
  state: "ground" | "air" | "due" | "ours" | "unknown"
  /** "On the ground", "At WMSA", "In the air", "Not left yet", "Yours off TR124". */
  headline: string
  /** Here, but with time to fly out and back before ours: its engines will not have been off since. */
  mayFly: boolean
  /** The flight bringing it ("TR289 from DPS"). */
  flight: string
  gate: string
  /** When it arrives or arrived, ms. */
  arrivalMs: number | null
  /** Minutes from that arrival to our off as now expected; null when not known. */
  offMin: number | null
  /** It cannot be turned round by our scheduled off. */
  late: boolean
}

const TURN_MIN = 30
const minutes = (ms: number) => Math.round(ms / 60_000)

export function aeroplaneAnswer(q: {
  whereabouts: AircraftWhereabouts | null
  /** Our own sector on this aeroplane into the departure airport, just before. */
  own: { flightNumber: string; inMs: number; landed: boolean } | null
  offMs: number | null
  /** The airport we leave from, ICAO. */
  dep: string
  nowMs: number
  /** When we are now expected to leave, where that is not the schedule: the engines stay off until then. */
  leavesMs?: number | null
  code?: AirportCodes["short"]
}): AeroplaneAnswer {
  const { whereabouts: w, own, offMs } = q
  const start = q.leavesMs ?? offMs
  const off = (at: number | null) => (at !== null && start !== null ? Math.max(0, minutes(start - at)) : null)
  const late = (at: number | null) => at !== null && offMs !== null && at + TURN_MIN * 60_000 > offMs
  if (own)
    return {
      state: "ours",
      headline: own.landed ? `Yours, off ${own.flightNumber}` : `Yours, on ${own.flightNumber}`,
      mayFly: false,
      flight: "",
      gate: "",
      arrivalMs: own.inMs,
      offMin: off(own.inMs),
      late: !own.landed && late(own.inMs),
    }
  const i = w?.inbound
  if (!i) return { state: "unknown", headline: "Not known", mayFly: false, flight: "", gate: "", arrivalMs: null, offMin: null, late: false }
  const at = i.arrival ? Date.parse(i.arrival) : NaN
  const arrivalMs = Number.isNaN(at) ? null : at
  const code = q.code ?? ICAO_CODES.short
  const from = i.origin ? ` from ${code(i.origin.icao, i.origin.iata)}` : ""
  const standing = standingOf(i, { dep: { icao: q.dep }, offMs: start, nowMs: q.nowMs })
  const there = standing === "away" && i.destination ? code(i.destination.icao, i.destination.iata) : ""
  return {
    state: i.status === "landed" ? "ground" : i.status === "airborne" ? "air" : "due",
    headline:
      i.status === "landed" ? (there ? `At ${there}` : "On the ground") : i.status === "airborne" ? (there ? `In the air to ${there}` : "In the air") : there ? `Going to ${there}` : "Not left yet",
    mayFly: standing === "maybe",
    flight: `${i.flightNumber || "Flight"}${from}`,
    gate: i.arrivalGate,
    arrivalMs,
    offMin: standing === "ours" ? off(arrivalMs) : null,
    late: i.status !== "landed" && late(arrivalMs),
  }
}
