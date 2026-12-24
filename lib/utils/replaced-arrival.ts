/**
 * The arrival a pick has just replaced, by flight, for as long as the app is
 * open — so the flight form can ask whether the flight DIVERTED while it still
 * knows where it was going. Nothing is stored: unanswered, it is only an
 * edited airport.
 */
export interface ReplacedArrival {
  icao: string
  iata: string
  timezone: number
}

const replaced = new Map<string, ReplacedArrival>()

/** The FIRST arrival replaced stands: a second pick corrects the first, not the plan. */
export function rememberReplacedArrival(flightId: string, arrival: ReplacedArrival): void {
  if (!replaced.has(flightId)) replaced.set(flightId, arrival)
}

export const replacedArrivalOf = (flightId: string | undefined): ReplacedArrival | null => (flightId && replaced.get(flightId)) || null

export function forgetReplacedArrival(flightId: string): void {
  replaced.delete(flightId)
}
