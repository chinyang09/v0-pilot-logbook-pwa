/**
 * Whose aeroplane it is, read off the GATE.
 *
 * The aeroplane's own list and the flights' records name the flight after
 * ours, or the one bringing ours in, only once that flight has LEFT: an hour
 * and a half after TR537 parked (27 Dec 2026) neither knew who had 9V-NCE
 * next. The boards did: TR537 into D32, and the next departure from D32 was
 * TR698, an A21N. The gates are out about six hours ahead.
 *
 * Checked over a day of Changi's boards against the registrations flown: the
 * right aeroplane 165 times in 174 going on (Scoot 26 of 28), 178 in 186
 * coming in. So it is EXPECTED, never said as known, and never set against an
 * aeroplane something else names. Any doubt is no answer: another aeroplane
 * on the gate in between, another airline or type next off it.
 *
 * Pure: the door (Edge) asks the boards.
 */

import type { Fr24Flight } from "@/lib/fr24/types"
import { normalizeFlightNumber } from "./flight-suggest"
import { normalizeAircraftType } from "@/lib/utils/parsers/shared/aircraft-type-map"

/** The least time on the ground a turn is believed at while the aeroplane is still on its way. */
const LEAST_TURN_MS = 30 * 60_000
/** Past this the aeroplane may well have been towed off and another put on the gate. */
const MOST_GROUND_MS = 6 * 3600_000

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN)
const gateOf = (end: Fr24Flight["origin"]) => (end?.gate ?? "").trim().toUpperCase()
const airlineOf = (number: string) => normalizeFlightNumber(number).slice(0, 2)
const cancelled = (f: Fr24Flight) => /cancel/i.test(f.status)
/** One list writes a day ahead's type as "32N", another as "A20N": the same aeroplane. */
const sameType = (a: string, b: string) => !a || !b || normalizeAircraftType(a) === normalizeAircraftType(b)

/** When a flight leaves: as recorded, else its schedule or a later estimate. */
const leavesAt = (f: Fr24Flight) => ms(f.actualDeparture) || Math.max(ms(f.scheduledDeparture) || 0, ms(f.estimatedDeparture) || 0) || NaN
/** When a flight gets in: as recorded, estimated, else scheduled. */
const arrivesAt = (f: Fr24Flight) => ms(f.actualArrival) || ms(f.estimatedArrival) || ms(f.scheduledArrival)

export interface OnGate {
  flightNumber: string
  gate: string
  typecode: string
}

/** The flight that leaves next from the gate ours arrives at, `arriveMs` its arrival and `landed` whether that is a fact. */
export function nextFromGate(departures: Fr24Flight[], arrivals: Fr24Flight[], ours: OnGate & { arriveMs: number; landed: boolean }): Fr24Flight | null {
  const gate = ours.gate.trim().toUpperCase()
  if (!gate || !Number.isFinite(ours.arriveMs)) return null
  const next = departures
    .filter((f) => !cancelled(f) && gateOf(f.origin) === gate && leavesAt(f) > ours.arriveMs)
    .sort((a, b) => leavesAt(a) - leavesAt(b))[0]
  if (!next || airlineOf(next.flightNumber) !== airlineOf(ours.flightNumber) || !sameType(next.typecode, ours.typecode)) return null
  const ground = leavesAt(next) - ours.arriveMs
  // Parked there, what leaves it next is ours however short the turn.
  if (ground > MOST_GROUND_MS || (!ours.landed && ground < LEAST_TURN_MS)) return null
  const own = normalizeFlightNumber(ours.flightNumber)
  const other = arrivals.some(
    (f) =>
      !cancelled(f) &&
      gateOf(f.destination) === gate &&
      normalizeFlightNumber(f.flightNumber) !== own &&
      arrivesAt(f) > ours.arriveMs &&
      arrivesAt(f) < leavesAt(next),
  )
  return other ? null : next
}

/** The flight last into the gate ours leaves from at `departMs`: the aeroplane ours is flown with. */
export function lastIntoGate(arrivals: Fr24Flight[], ours: OnGate & { departMs: number }): Fr24Flight | null {
  const gate = ours.gate.trim().toUpperCase()
  if (!gate || !Number.isFinite(ours.departMs)) return null
  const last = arrivals
    .filter((f) => {
      const ground = ours.departMs - arrivesAt(f)
      return !cancelled(f) && gateOf(f.destination) === gate && ground >= LEAST_TURN_MS && ground <= MOST_GROUND_MS
    })
    .sort((a, b) => arrivesAt(b) - arrivesAt(a))[0]
  return last && airlineOf(last.flightNumber) === airlineOf(ours.flightNumber) && sameType(last.typecode, ours.typecode) ? last : null
}
