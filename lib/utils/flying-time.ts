/**
 * How long a flight takes from OUT to IN, better than its block: the flight
 * time its OFP plans, else the one this pilot has flown on the route, with the
 * taxi seen at each end (the owner, 27 Dec 2026: "late off blocks could result
 * in arriving on time. We can use our flight time from brief along with
 * estimated taxi time of previous flights … block time is an even more
 * ballpark estimate"). A block has minutes in hand; a flight ten minutes late
 * off blocks was not late in on 31 of the owner's 115.
 *
 * | IN worked out as | typical miss |
 * |---|---|
 * | OUT + planned block | 12.5 min on the 16 flights with an OFP, 7 on routes flown before |
 * | OUT + taxi + the OFP's trip + taxi | 6 |
 * | OUT + taxi + the route as last flown + taxi | 6 |
 * | OFF + the same, once airborne | 4 |
 *
 * What it cannot know is a hold: TR289 was 47 minutes longer in the air than
 * planned, TR533 24, both into Changi.
 *
 * Laid on the flights still to come in (`flying`, never stored) by
 * `useDeckFlights`, and read by `expectedIn` and `estimateDutyIn` alone, so the
 * Flight Deck, the timeline, the FDP and the brief say one time. PURE.
 */

import { TAXI_IN_MIN, TAXI_OUT_MIN } from "@/lib/lookup/taxi"
import { isOperatedFlight } from "@/lib/utils/entry-type"
import type { FlyingTime } from "@/lib/utils/flight-day"
import type { FlightLog } from "@/types/entities/flight.types"

/** How many of the last flights are read, and how many the usual taxi counts as. */
const LAST = 10
const LAST_ON_ROUTE = 5
const USUAL_COUNTS = 2
/** A total this far from the block is another flight's plan, or a slip. */
const FAR_FROM_BLOCK_MIN = 60

const minutes = (t?: string | null): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t ?? "")
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}
const span = (a?: string | null, b?: string | null): number | null => {
  const [x, y] = [minutes(a), minutes(b)]
  return x === null || y === null ? null : (y - x + 1440) % 1440
}
const median = (xs: readonly number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const h = s.length >> 1
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2
}

export interface FlownTimes {
  /** Minutes from off blocks to airborne at an airport, from landing to on blocks at one. */
  out: (icao: string) => number
  in: (icao: string) => number
  /** Minutes in the air on a route, null where it has not been flown. */
  air: (dep: string, arr: string) => number | null
}

/** What the logbook says of taxiing and of each route. Flights newest first, as every list of them is. */
export function flownTimes(flights: readonly FlightLog[]): FlownTimes {
  const [outs, ins, airs] = [new Map<string, number[]>(), new Map<string, number[]>(), new Map<string, number[]>()]
  const add = (to: Map<string, number[]>, key: string, value: number | null, most: number, longest: number) => {
    if (value === null || value <= 0 || value > longest) return
    const held = to.get(key)
    if (!held) to.set(key, [value])
    else if (held.length < most) held.push(value)
  }
  for (const f of flights) {
    if (f.deletedAt != null || f.diversion || !f.offTime || !f.onTime || !isOperatedFlight(f)) continue
    add(outs, f.departureIcao, span(f.outTime, f.offTime), LAST, 90)
    add(ins, f.arrivalIcao, span(f.onTime, f.inTime), LAST, 90)
    add(airs, `${f.departureIcao}-${f.arrivalIcao}`, span(f.offTime, f.onTime), LAST_ON_ROUTE, 1200)
  }
  const usual = (seen: number[] | undefined, normal: number) => (seen ? Math.round((median(seen) * seen.length + normal * USUAL_COUNTS) / (seen.length + USUAL_COUNTS)) : normal)
  return {
    out: (icao) => usual(outs.get(icao), TAXI_OUT_MIN),
    in: (icao) => usual(ins.get(icao), TAXI_IN_MIN),
    air: (dep, arr) => {
      const seen = airs.get(`${dep}-${arr}`)
      return seen ? Math.round(median(seen)) : null
    },
  }
}

/** The flying time of one flight, or null where neither an OFP nor the logbook has it, or it is nothing like the block. */
export function flyingTimeOf(f: FlightLog, flown: FlownTimes, tripMin: number | null | undefined): FlyingTime | null {
  // A diverted flight's plan was to somewhere else.
  if (f.diversion || !f.departureIcao || !f.arrivalIcao || f.departureIcao === f.arrivalIcao) return null
  const airMin = tripMin ?? flown.air(f.departureIcao, f.arrivalIcao)
  if (!airMin) return null
  const t: FlyingTime = { outMin: flown.out(f.departureIcao), airMin, inMin: flown.in(f.arrivalIcao) }
  const block = span(f.scheduledOut, f.scheduledIn)
  return block !== null && Math.abs(t.outMin + t.airMin + t.inMin - block) > FAR_FROM_BLOCK_MIN ? null : t
}

const same = (a: FlyingTime | undefined, b: FlyingTime) => !!a && a.outMin === b.outMin && a.airMin === b.airMin && a.inMin === b.inMin

type Flying = FlightLog & { flying?: FlyingTime }
/** The same object for the same flight and figures, so a row's memo holds. */
const laid = new WeakMap<FlightLog, Flying>()

/**
 * The flights with `flying` on each one still to come in. `tripMin`: the OFP's
 * flight time by flight id. The array itself back when there is none to lay.
 */
export function withFlyingTimes<T extends FlightLog>(flights: readonly T[], tripMin: ReadonlyMap<string, number>): readonly T[] {
  let flown: FlownTimes | null = null
  let out: T[] | null = null
  flights.forEach((f, i) => {
    if (f.inTime || f.deletedAt != null || !f.scheduledOut || !isOperatedFlight(f)) return
    flown ??= flownTimes(flights)
    const flying = flyingTimeOf(f, flown, tripMin.get(f.id))
    if (!flying) return
    const held = laid.get(f)
    const next = held && same(held.flying, flying) ? held : { ...f, flying }
    laid.set(f, next)
    out ??= [...flights]
    out[i] = next as unknown as T
  })
  return out ?? flights
}
