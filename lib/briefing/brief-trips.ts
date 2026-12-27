/**
 * The flights still to come in, each with how long it takes: the flight time
 * its own brief plans, else what the logbook has of the route
 * (`lib/utils/flying-time.ts`). PURE.
 */

import { withFlyingTimes } from "@/lib/utils/flying-time"
import type { FlyingTime } from "@/lib/utils/flight-day"
import type { FlightLog } from "@/types/entities/flight.types"
import { flightsOfBrief } from "./leg-brief"

/** A brief's planned flight time, and enough to say whose it is. */
export interface BriefTrip {
  id: string
  date: string
  dep: string
  arr: string
  depMs: number | null
  tripMin: number
}

const seen = new WeakMap<readonly FlightLog[], { trips: readonly BriefTrip[]; out: (FlightLog & { flying?: FlyingTime })[] }>()

/** ONE array for the same flights and briefs, whoever asks: the FDP's result is kept by it. */
export function flyingFlights<T extends FlightLog>(flights: T[], trips: readonly BriefTrip[]): (T & { flying?: FlyingTime })[] {
  const held = seen.get(flights)
  if (held?.trips === trips) return held.out as (T & { flying?: FlyingTime })[]
  const tripMin = new Map<string, number>()
  for (const t of trips) for (const f of flightsOfBrief(t, flights)) tripMin.set(f.id, t.tripMin)
  const out = withFlyingTimes(flights, tripMin) as (T & { flying?: FlyingTime })[]
  seen.set(flights, { trips, out })
  return out
}
