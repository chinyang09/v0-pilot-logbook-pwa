/**
 * The logbook flights of the duty starting at `atMs` (the report on duty, or
 * the next duty's): those departing from half an hour before it to eighteen
 * hours after, which covers any duty paragraph 14 allows — and only up to the
 * first long time on the ground, because eighteen hours can also reach the
 * NEXT duty's first sector after a minimum rest. Simulators and binned
 * flights are not legs.
 */

import { expectedIn } from "@/lib/utils/flight-day"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { inFlownOrder, pushedOn } from "@/lib/utils/leg-order"
import { getEntryType } from "@/lib/utils/entry-type"
import { normalizeRegistration } from "@/lib/utils/string"
import type { FlightLog } from "@/types/entities/flight.types"

const BEFORE_MS = 30 * 60_000
const DUTY_SPAN_MS = 18 * 3600_000
/** A turnaround is an hour or two; this much on the ground is a rest, so another duty. */
const REST_GAP_MS = 8 * 3600_000

/**
 * In the order they are FLOWN (the logbook's own order, `sortFlights`, is
 * newest first) — the first leg is the one whose inbound aeroplane matters,
 * and the chain's stops are matched to the legs by position.
 */
export function dutyFlights(flights: readonly FlightLog[], atMs: number): FlightLog[] {
  const timed: { f: FlightLog; departs: number; arrives: number }[] = []
  // A leg goes when it now can: with the report moved from 0550 to 1000, both
  // legs' schedules were before it and the deck lost them (Dec 2026).
  const days = [-1, 1].map((n) => new Date(atMs + n * 24 * 3600_000).toISOString().slice(0, 10))
  const pushed = pushedOn(flights.filter((f) => f.date >= days[0] && f.date <= days[1]))
  for (const f of flights) {
    // `== null`: a restored flight carries `deletedAt: null` (isLiveFlight).
    if (f.deletedAt != null || getEntryType(f) === "simulator" || !f.date) continue
    const out = f.outTime || f.scheduledOut
    // No time at all is not noon (what `flightInstantMs` answers): a flight
    // just added and still blank became a leg of today's duty, and the deck
    // opened on it instead of the leg being flown.
    const later = pushed.get(f.id)
    const departs = later?.outMs ?? (out ? flightInstantMs(f.date, out) : null)
    if (departs === null || departs < atMs - BEFORE_MS || departs > atMs + DUTY_SPAN_MS) continue
    const arrives = later?.inMs ?? flightInstantMs(f.date, expectedIn(f), out) ?? departs
    timed.push({ f, departs, arrives: Math.max(arrives, departs) })
  }
  timed.sort((a, b) => a.departs - b.departs || a.f.id.localeCompare(b.f.id))
  const legs = inFlownOrder(timed, (l) => l.f)
  const duty: FlightLog[] = []
  let down = -Infinity
  for (let i = 0; i < legs.length; i++) {
    if (i > 0 && legs[i].departs - down > REST_GAP_MS) break
    down = Math.max(down, legs[i].arrives)
    duty.push(legs[i].f)
  }
  return duty
}

/**
 * The sectors of the duty `flight` belongs to — a turnaround's two, or a
 * day's four — for the briefing page to move between (the owner, Dec 2026:
 * "flights are usually turnaround, so it'll be ideal and useful to be able to
 * access two flight brief"). The chain runs out from `flight` both ways while
 * no long time on the ground (`REST_GAP_MS`) comes between two legs, and no
 * further than a duty's span from it, in the order they are FLOWN. A
 * positioning sector holds the chain together but is not listed — it has no
 * brief — and neither is a sector with no number or departure, which has no
 * briefing id. `flight` itself is always listed.
 */
export function dutySectorsOf(flights: readonly FlightLog[], flight: FlightLog): FlightLog[] {
  const timed = (f: FlightLog) => {
    const out = f.outTime || f.scheduledOut
    // No time at all is not midnight: such a row cannot be placed in a duty.
    const departs = f.date && out ? flightInstantMs(f.date, out) : null
    if (departs === null) return null
    const arrives = flightInstantMs(f.date, expectedIn(f), out) ?? departs
    return { f, departs, arrives: Math.max(arrives, departs) }
  }
  const self = timed(flight)
  if (!self) return [flight]
  const near: { f: FlightLog; departs: number; arrives: number }[] = []
  for (const f of flights) {
    if (f.id === flight.id) continue
    // `== null`: a restored flight carries `deletedAt: null` (isLiveFlight).
    if (f.deletedAt != null || getEntryType(f) === "simulator") continue
    const t = timed(f)
    if (t && Math.abs(t.departs - self.departs) <= DUTY_SPAN_MS) near.push(t)
  }
  near.push(self)
  near.sort((a, b) => a.departs - b.departs || a.f.id.localeCompare(b.f.id))
  const legs = inFlownOrder(near, (l) => l.f)
  const at = legs.indexOf(self)
  let first = at
  while (first > 0 && legs[first].departs - legs[first - 1].arrives <= REST_GAP_MS) first--
  let last = at
  while (last < legs.length - 1 && legs[last + 1].departs - legs[last].arrives <= REST_GAP_MS) last++
  return legs
    .slice(first, last + 1)
    .map((l) => l.f)
    .filter((f) => f === flight || (getEntryType(f) === "flight" && !!f.flightNumber && !!f.departureIcao))
}

/**
 * Whether leg `f` is flown on the aeroplane the leg before it came in on: false
 * where the two name different ones or it leaves from somewhere else, null
 * where one of them names none yet.
 */
export function sameAeroplane(prev: FlightLog, f: FlightLog, regOf: RegOf = REG): boolean | null {
  if (prev.arrivalIcao && f.departureIcao && prev.arrivalIcao !== f.departureIcao) return false
  const a = normalizeRegistration(regOf(prev))
  const b = normalizeRegistration(regOf(f))
  return a && b ? a === b : null
}

type RegOf = (f: FlightLog) => string
const REG: RegOf = (f) => f.aircraftReg || ""

/**
 * The leg whose aeroplane is worth asking after: the first still to go that
 * the pilot TAKES OVER — the duty's first, or one on another aeroplane than
 * the leg before it. On a turnaround the aeroplane coming in is the one the
 * pilot is sitting in (the owner, 27 Dec 2026: "there's no value in showing
 * 536 landed as I was in the aircraft"). `regOf` as a source found it, where
 * the logbook has none; `gone` for a leg a source has seen leave.
 */
export function inboundLeg(legs: readonly FlightLog[], regOf: RegOf = REG, gone: (f: FlightLog) => boolean = () => false): FlightLog | null {
  return legs.find((f, i) => !!regOf(f) && !f.outTime && !gone(f) && (i === 0 || sameAeroplane(legs[i - 1], f, regOf) === false)) ?? null
}

/**
 * The pilot leaves leg `i`'s aeroplane after it: the last leg they operate, or
 * the next is on another one. One they only ride on is not theirs to hand over.
 */
export function handsOver(legs: readonly FlightLog[], i: number, regOf: RegOf = REG): boolean {
  const f = legs[i]
  const next = legs[i + 1]
  if (!f || getEntryType(f) === "positioning") return false
  if (!next) return true
  const same = sameAeroplane(f, next, regOf)
  return same === false || (same === null && getEntryType(next) === "positioning")
}

/** When a leg departs, as an ISO instant — its schedule first, else its OUT. */
export function legDepartureIso(f: Pick<FlightLog, "date" | "scheduledOut" | "outTime">): string | null {
  const time = f.scheduledOut || f.outTime
  if (!f.date || !time) return null
  const ms = flightInstantMs(f.date, time)
  return ms === null ? null : new Date(ms).toISOString()
}

/** When a leg arrives, as an ISO instant — its schedule first, else its IN; past midnight the next day. */
export function legArrivalIso(f: Pick<FlightLog, "date" | "scheduledOut" | "scheduledIn" | "outTime" | "inTime">): string | null {
  const out = f.scheduledOut || f.outTime
  const time = f.scheduledIn || f.inTime
  if (!f.date || !time) return null
  const ms = flightInstantMs(f.date, time, out || undefined)
  return ms === null ? null : new Date(ms).toISOString()
}

/** "TR537" → "TR536": the outbound a return pairs with — an odd number less one. */
export function outboundOf(number: string | undefined): string | undefined {
  const m = number?.match(/^([A-Z]{2,3})0*(\d+)$/i)
  if (!m) return undefined
  const n = Number(m[2])
  return n % 2 === 1 && n > 1 ? `${m[1].toUpperCase()}${n - 1}` : undefined
}
