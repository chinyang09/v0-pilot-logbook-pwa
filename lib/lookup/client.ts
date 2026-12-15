/**
 * Browser helpers for every online reference lookup — the gateway Worker's
 * routes and the ones the door composes, through `/api/lookup/[...path]`
 * (signed-in only; the Worker's secret stays on the server), and the shared
 * pool at `/api/lookup/pool/*`. Nothing in the app fetches a lookup URL by
 * hand: a route is added in `lib/lookup/types.ts` and reached from here.
 *
 *   const answer = await lookup.aircraftFlights("9V-TNL")
 *   if (answer.ok) answer.data.flights
 *   else if (answer.status === 404) // nothing found → manual entry
 *   else                            // 502 / offline → try later
 *
 * Never throws. Offline, or past the timeout, the answer is `status: 0`.
 * Nothing here may name the data source in the UI — lookups are meant to be
 * transparent to the pilot.
 */

import { readEnvelope, setQuery } from "@/lib/fr24/envelope"
import type { Fr24Result } from "@/lib/fr24/types"
import type { EnrichedAirport, LookupRoute, LookupRoutes, PooledAircraft } from "./types"
import type { WeatherAnswer } from "@/lib/weather/types"
import type { RunwayGeo } from "@/lib/runways/parse"
import type { AirportInfo } from "@/lib/weather/airport-info"
import type { Alternate } from "@/lib/weather/alternates"

const CLIENT_TIMEOUT_MS = 15000

/**
 * The caller's signal (a newer request cancelling this one) AND a timeout —
 * a caller passing its own signal used to drop the timeout, so a request that
 * never answered left the flight form's Lookup spinning for good.
 */
export function withTimeout(signal: AbortSignal | undefined, timeoutMs = CLIENT_TIMEOUT_MS): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs)
  if (!signal) return timeout
  if (typeof AbortSignal.any === "function") return AbortSignal.any([signal, timeout])
  // Engines before AbortSignal.any (Safari < 17.4): one controller both feed.
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal.aborted) abort()
  signal.addEventListener("abort", abort, { once: true })
  timeout.addEventListener("abort", abort, { once: true })
  return controller.signal
}

export async function lookupGet<R extends LookupRoute>(
  route: R,
  params: Record<string, string | number | undefined> = {},
  signal?: AbortSignal
): Promise<Fr24Result<LookupRoutes[R]>> {
  // Relative to the page; the base is only there to let URL build the query.
  const url = setQuery(new URL(`/api/lookup/${route}`, "http://door"), params)
  try {
    const response = await fetch(`${url.pathname}${url.search}`, { signal: withTimeout(signal) })
    return readEnvelope<LookupRoutes[R]>(response.status, await response.json().catch(() => null))
  } catch (err) {
    return { ok: false, status: 0, error: (err as Error).message }
  }
}

/**
 * The shared pool, keyed as the route keys it (an aircraft by
 * `normalizeRegistration`, an airport by the code asked). `null` when it could
 * not be asked — unreachable, or an error — which is not "nobody has it".
 */
async function poolPost<T>(path: string, body: unknown, signal?: AbortSignal): Promise<Record<string, T> | null> {
  try {
    const response = await fetch(`/api/lookup/pool/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: withTimeout(signal),
    })
    if (!response.ok) return null
    const data = (await response.json()) as { results?: Record<string, T> }
    return data.results ?? {}
  } catch {
    return null
  }
}

/** An airline by its IATA (2) or ICAO (3) designator, as the airline routes take it. */
const airlineQuery = (code: string): { iata: string } | { icao: string } => {
  const c = code.trim()
  return c.length === 3 ? { icao: c } : { iata: c }
}

/** METAR and TAF for stations (ICAO), from the weather cache — `/api/lookup/weather`, Node. */
async function weatherGet(ids: string[], opts: { fresh?: boolean; signal?: AbortSignal } = {}): Promise<Fr24Result<WeatherAnswer>> {
  try {
    const q = encodeURIComponent([...new Set(ids.map((i) => i.toUpperCase()))].join(","))
    const response = await fetch(`/api/lookup/weather?ids=${q}${opts.fresh ? "&fresh=1" : ""}`, {
      signal: withTimeout(opts.signal),
      cache: "no-store",
    })
    return readEnvelope<WeatherAnswer>(response.status, await response.json().catch(() => null))
  } catch (err) {
    return { ok: false, status: 0, error: (err as Error).message }
  }
}

/** A Node route beside the door, read through the one envelope reader. */
async function nodeGet<T>(url: string, signal?: AbortSignal): Promise<Fr24Result<T>> {
  try {
    const response = await fetch(url, { signal: withTimeout(signal) })
    return readEnvelope<T>(response.status, await response.json().catch(() => null))
  } catch (err) {
    return { ok: false, status: 0, error: (err as Error).message }
  }
}

const latLon = (ps: readonly { lat: number; lon: number }[]) => ps.map((p) => `${p.lat.toFixed(3)},${p.lon.toFixed(3)}`).join(";")

export const lookup = {
  /** METAR and TAF for up to 24 stations (ICAO). */
  weather: weatherGet,
  /** Runways (true headings) and frequencies, kept 30 days — `/api/lookup/airport-info`, Node. */
  airportInfo: (ids: string[], signal?: AbortSignal) =>
    nodeGet<Record<string, AirportInfo | null>>(`/api/lookup/airport-info?ids=${encodeURIComponent(ids.join(","))}`, signal),
  /** Runway thresholds and true headings (OurAirports), stored per airport — `/api/lookup/runways`, Node. `loaded` is false until the store has read the file. */
  runways: (ids: string[], signal?: AbortSignal) =>
    nodeGet<{ loaded: boolean; data: Record<string, RunwayGeo[] | null> }>(`/api/lookup/runways?ids=${encodeURIComponent(ids.join(","))}`, signal),
  /** The aerodromes near each destination and along each leg, with their weather — `/api/lookup/alternates`, Node. */
  alternates: (
    path: readonly { lat: number; lon: number }[],
    dests: readonly { lat: number; lon: number }[],
    exclude: readonly string[],
    signal?: AbortSignal,
  ) =>
    nodeGet<{ alternates: Alternate[]; weather: WeatherAnswer | null }>(
      `/api/lookup/alternates?path=${encodeURIComponent(latLon(path))}&dests=${encodeURIComponent(latLon(dests))}&exclude=${encodeURIComponent(exclude.join(","))}`,
      signal,
    ),
  /**
   * Every aircraft the text could be, each marked `exact`, exact first. Only an
   * exact one may be taken without the pilot choosing it.
   */
  aircraftCandidates: (q: string, signal?: AbortSignal) => lookupGet("aircraft/candidates", { q }, signal),
  /** That registration and no other — 404 when every source says so, 502 when one could not be asked. */
  aircraftExact: (reg: string, signal?: AbortSignal) => lookupGet("aircraft/candidates", { q: reg, exact: 1 }, signal),
  /** Every airport a partial code (or a name) could be. */
  airportCandidates: (q: string, signal?: AbortSignal) => lookupGet("airport/candidates", { q }, signal),
  /** Enriched aircraft other pilots added. */
  poolAircraft: (registrations: string[], signal?: AbortSignal) =>
    poolPost<PooledAircraft>("aircraft", { registrations }, signal),
  /** Enriched airports other pilots added; codes may mix ICAO and IATA. */
  poolAirports: (codes: string[], signal?: AbortSignal) => poolPost<EnrichedAirport>("airport", { codes }, signal),
  /** Aircraft by registration — the Worker's chain, every match, exact ones first. */
  aircraft: (reg: string, signal?: AbortSignal) => lookupGet("aircraft", { reg }, signal),
  /** The flights a registration has flown, newest first, with the airframe. */
  aircraftFlights: (reg: string, page = 1, limit = 25, signal?: AbortSignal) =>
    lookupGet("aircraft/flights", { reg, page, limit }, signal),
  /** Airport by ICAO or IATA. `timezone` may be "" — derive it, never assume UTC. */
  airport: (code: string, signal?: AbortSignal) => lookupGet("airport", { code }, signal),
  /** Details plus runways and current weather. */
  airportDetails: (code: string, signal?: AbortSignal) => lookupGet("airport/details", { code }, signal),
  /** An airport's departures or arrivals board; `timestamp` is epoch seconds. */
  airportSchedule: (
    code: string,
    mode: "arrivals" | "departures" = "departures",
    opts: { page?: number; limit?: number; timestamp?: number } = {},
    signal?: AbortSignal
  ) => lookupGet("airport/schedule", { code, mode, ...opts }, signal),
  airports: (signal?: AbortSignal) => lookupGet("airports", {}, signal),
  airlines: (signal?: AbortSignal) => lookupGet("airlines", {}, signal),
  search: (q: string, limit = 20, signal?: AbortSignal) => lookupGet("search", { q, limit }, signal),
  /** The flights a flight number has operated, newest first. */
  flightHistory: (number: string, page = 1, limit = 25, signal?: AbortSignal) =>
    lookupGet("flight", { number, page, limit }, signal),
  /** One live flight by its id from `live`. */
  liveFlight: (id: string, signal?: AbortSignal) => lookupGet("flight/details", { id }, signal),
  /**
   * A flight number on a UTC date (`FlightLog.date`). `basis: "scheduled"` is
   * that day's schedule; `"usual"` is another day's times moved onto it, and
   * never carries an aeroplane. Asked only when the pilot asks (the flight
   * form's Lookup) — `lookupPatch` decides what it may write.
   */
  flightSuggest: (number: string, date: string, out?: string, signal?: AbortSignal) =>
    lookupGet("flight/suggest", { number, date, out }, signal),
  /**
   * A flight's actual OUT / OFF / ON / IN — `date` and `out` its UTC date and
   * scheduled OUT, `dep` its departure code, `tz` that airport's offset in
   * minutes, `icao` its airline's ICAO designator (the tracking page's
   * callsign). Recorded times about three days back, tracked take-off and
   * landing (with estimated OUT / IN) about twelve.
   */
  flightTimes: (
    q: { number: string; date: string; out: string; dep?: string; tz?: number; icao?: string },
    signal?: AbortSignal,
  ) => lookupGet("flight/times", q, signal),
  /**
   * That flight's gates, terminals and belt — "" until published — and its
   * rotation. `onward` also scans the departures after it for the flight its
   * aeroplane goes on to (the duty's last leg); without it only the return an
   * outbound pairs with is tried.
   */
  flightGates: (number: string, date: string, out?: string, signal?: AbortSignal, onward?: boolean) =>
    lookupGet("flight/gates", { number, date, out, ...(onward ? { onward: "1" } : {}) }, signal),
  /**
   * Where an aeroplane is before `at` (ISO UTC; now when omitted): the flight
   * bringing it in — landed, airborne or not yet left, and its arrival gate —
   * and the one it flies after that.
   */
  aircraftWhereabouts: (reg: string, at?: string, signal?: AbortSignal) =>
    lookupGet("aircraft/whereabouts", { reg, at }, signal),
  /** An airline's fleet by type; `code` is its IATA (2) or ICAO (3) designator. */
  airlineFleet: (code: string, signal?: AbortSignal) => lookupGet("airline/fleet", airlineQuery(code), signal),
  /** Every airport pair an airline flies. */
  airlineRoutes: (code: string, signal?: AbortSignal) => lookupGet("airline/routes", airlineQuery(code), signal),
  /** One airport's destinations on an airline, with the flight numbers serving each. */
  airlineRoutesFrom: (code: string, airportIata: string, signal?: AbortSignal) =>
    lookupGet("airline/routes/from", { ...airlineQuery(code), airport: airportIata }, signal),
  /** Live positions; give at least one filter. `bounds` is "N,S,W,E". */
  live: (filters: { reg?: string; airline?: string; type?: string; bounds?: string; limit?: number }, signal?: AbortSignal) =>
    lookupGet("live", filters, signal),
}
