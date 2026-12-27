/**
 * The online half of the airport lookup, for the browser — called once the
 * local reference table has answered "not here".
 *
 *   1. The shared pool — `lookup.poolAirports` (POST /api/lookup/pool/airport,
 *      MongoDB, Node)
 *   2. The gateway — `lookup.airport` (GET /api/lookup/airport, EDGE)
 *   3. A blank timezone derived from the coordinates — GET /api/timezone, else
 *      the nearest airport's on the device (`zoneAt`)
 *
 * The pool is asked first so an airport another pilot already added never
 * costs a gateway call. The two are separate routes because the gateway call
 * must run on the Edge runtime (see `app/api/lookup/[...path]/route.ts`) and
 * the MongoDB driver cannot.
 *
 * Step 3 matters because callers store a blank timezone as "UTC", which puts
 * every local time at that airport out. FR24's position-only sources carry no
 * zone; geo-tz cannot run on Edge, so it is derived here.
 *
 * Never throws. A failure at any step falls through to the next; `null`
 * means nobody could answer (manual entry).
 */

import { lookup, withTimeout } from "@/lib/lookup/client"
import type { EnrichedAirport } from "@/lib/lookup/types"

export type OnlineAirportSource = "cache" | "fr24"

export interface OnlineAirport {
  result: EnrichedAirport
  source: OnlineAirportSource
}

const TIMEOUT_MS = 12000
const timeoutSignal = (signal?: AbortSignal) => withTimeout(signal, TIMEOUT_MS)

async function fromPool(code: string, signal?: AbortSignal): Promise<EnrichedAirport | null> {
  const hit = (await lookup.poolAirports([code], timeoutSignal(signal)))?.[code]
  return hit?.icao ? hit : null
}

/** `asked` is false when nothing answered, which is not "no such airport". */
async function fromGateway(code: string, signal?: AbortSignal): Promise<{ airport: EnrichedAirport | null; asked: boolean }> {
  const answer = await lookup.airport(code, timeoutSignal(signal))
  if (!answer.ok) return { airport: null, asked: answer.status === 404 }
  if (!answer.data?.icao) return { airport: null, asked: true }
  const { timezoneOffsetSeconds: _offset, ...airport } = answer.data
  return { airport, asked: true }
}

/** Fill a blank timezone from the coordinates. Returns the airport unchanged when it cannot. */
export async function deriveTimezone<T extends { timezone: string; latitude: number; longitude: number }>(
  airport: T,
  signal?: AbortSignal
): Promise<T> {
  if (airport.timezone) return airport
  const { latitude, longitude } = airport
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return airport
  if (latitude === 0 && longitude === 0) return airport
  try {
    const res = await fetch(`/api/timezone?lat=${latitude}&lng=${longitude}`, {
      signal: timeoutSignal(signal),
    })
    const data = res.ok ? ((await res.json()) as { tz?: string }) : {}
    if (data.tz) return { ...airport, timezone: data.tz }
  } catch {
    // Off the airports on the device instead, below.
  }
  const { zoneAt } = await import("@/lib/db/stores/reference/airports.store")
  const near = await zoneAt({ lat: latitude, lon: longitude })
  return near ? { ...airport, timezone: near } : airport
}

/**
 * The gateway alone, its timezone filled — for a caller that has already asked
 * the pool (the import enricher asks it for every code in one request).
 */
export async function lookupAirportLive(code: string, signal?: AbortSignal): Promise<EnrichedAirport | null> {
  const { airport } = await fromGateway(code.trim().toUpperCase(), signal)
  return airport ? deriveTimezone(airport, signal) : null
}

/** The airport, and whether anybody could be asked: "not found" is only said where they were. */
export async function findAirportOnline(code: string, signal?: AbortSignal): Promise<{ found: OnlineAirport | null; asked: boolean }> {
  const key = code.trim().toUpperCase()
  if (key.length < 3) return { found: null, asked: true }

  const pooled = await fromPool(key, signal)
  if (pooled) return { found: { result: await deriveTimezone(pooled, signal), source: "cache" }, asked: true }
  if (signal?.aborted) return { found: null, asked: false }

  const { airport, asked } = await fromGateway(key, signal)
  return { found: airport ? { result: await deriveTimezone(airport, signal), source: "fr24" } : null, asked }
}

export async function lookupAirportOnline(code: string, signal?: AbortSignal): Promise<OnlineAirport | null> {
  return (await findAirportOnline(code, signal)).found
}
