/**
 * A flight's own record from a flight-status service's data API — the
 * replacement for Changi's flight enquiry (`icargo.net`), which stopped
 * answering in Dec 2026 ("Invalid path"). The owner, Dec 2026: "the
 * objective is to replace AND improve on what we have existing with icargo".
 *
 * What it is, measured 15 Dec 2026:
 *
 * | | |
 * |---|---|
 * | request | `GET /v2/flight/<airline>/<number>?departureDate=YYYY-MM-DD[&departureAirport=SIN]` — JSON, no session. It answers what the service's own flight page asks with that page's headers; a bare request is 403 |
 * | date | the LOCAL date of the departure at its origin |
 * | reach | ten days back (and more), weeks ahead on the schedule; gates appear on the day |
 * | two legs | a number flown twice that day answers `flights: [...]` and no `flight` — asked again with `departureAirport` |
 * | none | `{ flight: null, emptyResults: true }` |
 * | times | "13:08, Dec 15", LOCAL at that end, no year — the end's `…DateTime` carries the offset and the year |
 * | offset | "-00:00" on a flight it holds only the SCHEDULE of (a return leg, any flight days ahead), its times still local; or no `…DateTime` at all. That is "not known", never UTC: the caller's offset, else worked out from the other end and the `duration` |
 * | gives | status; gate, terminal at each end, the baggage belt; scheduled, estimated; ONE actual time per end, the latest event (OUT, then OFF in its place; ON, then "IN"); the type ("32N", "Airbus A320neo"); and `previousFlight` — the flight this aeroplane flies in on, at ANY airport |
 * | its times | checked against the status page's four recorded times (14–15 Dec 2026): OFF and ON to the minute; its arrival "at gate" time is the IN at CGK, BKK and HKG and the LANDING at DPS, DAD and MNL (26 Dec 2026) — so OUT and IN from it are ESTIMATES (`flightViewTimes`) |
 * | lacks | the registration, the stand, the onward flight (worked out: `isOnwardOf`) |
 *
 * Read by NAME, never by position; an answer that is not that JSON REJECTS,
 * so "no such flight" is never confused with "could not ask". Pinned on real
 * answers in `__tests__/fixtures/flightview/`. Server-side only (the door):
 * no CORS for another origin.
 */

import type { FlightTimesRecord, FlightTimesStatus } from "./flightstats"
import { TAXI_IN_MIN, TAXI_OUT_MIN } from "./taxi"

export const FLIGHTVIEW_API = "https://app-api.flightview.com/api"
const SITE = "https://www.flightview.com"

/** The headers the service's own flight page sends. */
export const FLIGHTVIEW_HEADERS: Record<string, string> = {
  accept: "*/*",
  "accept-language": "en-GB",
  "content-type": "text/json",
  origin: SITE,
  referer: `${SITE}/`,
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
}

export interface FlightViewEnd {
  /** IATA code. */
  airport: string
  gate: string
  terminal: string
  /** ISO UTC, null where not given. */
  scheduled: string | null
  estimated: string | null
  /** The OUT at the departure, until take-off; the IN at the arrival, or at some airports the landing. */
  gateTime: string | null
  /** OFF at the departure, ON at the arrival — recorded. */
  runwayTime: string | null
  /** The end's UTC offset in minutes, as the record gives it; null when it gives none. */
  offsetMinutes: number | null
}

export interface FlightViewFlight {
  /** "TR288". */
  flightNumber: string
  status: FlightTimesStatus
  /** The service's own word: "Arrived", "In Air", "Scheduled"… */
  statusText: string
  departure: FlightViewEnd
  arrival: FlightViewEnd & { baggage: string }
  /** IATA equipment code, "32N"; "" when not given. */
  aircraftType: string
  aircraftName: string
  /** The flight the aeroplane flies in on: its number, local departure date and origin. */
  previousFlight: { flightNumber: string; date: string; departure: string } | null
}

export type FlightViewAnswer =
  | { kind: "found"; flight: FlightViewFlight }
  /** The number flies more than one leg that day: ask again with one of these origins. */
  | { kind: "legs"; departures: string[] }
  | { kind: "none" }

const MONTHS: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
}

/**
 * "+08:00" off "2026-12-15T13:08:00+08:00" → 480; null without one, and for
 * "-00:00", which says the offset is NOT KNOWN (the digits are local): read as
 * UTC it put TR537's 0905 at Ho Chi Minh City at 0905Z, seven hours out.
 */
function offsetOf(dateTime: unknown): number | null {
  if (/-00:00$/.test(String(dateTime ?? ""))) return null
  const m = typeof dateTime === "string" ? /([+-])(\d{2}):(\d{2})$/.exec(dateTime) : null
  if (!m) return /Z$/.test(String(dateTime ?? "")) ? 0 : null
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]))
}

/**
 * "13:08, Dec 15" at `offsetMin`, its year the one that puts it nearest
 * `nearMs` (a Dec 31 departure lands Jan 1) → ISO UTC.
 */
export function flightViewTimeToIso(text: unknown, offsetMin: number | null, nearMs: number): string | null {
  if (typeof text !== "string" || offsetMin === null || !Number.isFinite(nearMs)) return null
  const m = /^(\d{1,2}):(\d{2}),\s*([A-Z][a-z]{2})\s+(\d{1,2})$/.exec(text.trim())
  if (!m || MONTHS[m[3]] === undefined) return null
  const year = new Date(nearMs).getUTCFullYear()
  let best: number | null = null
  for (const y of [year - 1, year, year + 1]) {
    const ms = Date.UTC(y, MONTHS[m[3]], Number(m[4]), Number(m[1]), Number(m[2])) - offsetMin * 60_000
    if (best === null || Math.abs(ms - nearMs) < Math.abs(best - nearMs)) best = ms
  }
  return best === null ? null : new Date(best).toISOString()
}

const STATUS: [RegExp, FlightTimesStatus][] = [
  [/cancel/i, "cancelled"],
  [/divert|return/i, "diverted"],
  [/arriv|landed/i, "landed"],
  [/depart|in air|en ?route|airborne/i, "airborne"],
  [/schedul|delay|on time|expected/i, "scheduled"],
]

function statusOf(text: string): FlightTimesStatus {
  for (const [re, s] of STATUS) if (re.test(text)) return s
  return "unknown"
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "")
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

/** Each end's UTC offset in minutes, where the caller knows it — for a record that does not say. */
export interface KnownOffsets {
  departure?: number | null
  arrival?: number | null
}

const dateTimeKey = (side: "departure" | "arrival") => (side === "departure" ? "departureDateTime" : "arrivalDateTime")

/** "2 hr 5 min" → 125; null for anything else. */
function durationMinutes(text: unknown): number | null {
  const m = /^(?:(\d+)\s*hr)?\s*(?:(\d+)\s*min)?$/.exec(str(text))
  return m && (m[1] || m[2]) ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : null
}

/**
 * Both ends' offsets: the record's own, else the caller's, else the one end's
 * from the other's and the scheduled block (`duration`).
 */
function offsetsOf(dep: Record<string, unknown>, arr: Record<string, unknown>, known: KnownOffsets, nearMs: number) {
  let departure = offsetOf(dep.departureDateTime) ?? known.departure ?? null
  let arrival = offsetOf(arr.arrivalDateTime) ?? known.arrival ?? null
  const block = durationMinutes(dep.duration)
  // Each end's local clock, read as if UTC.
  const out = Date.parse(flightViewTimeToIso(dep.scheduledTime, 0, nearMs) ?? "")
  const inn = Date.parse(flightViewTimeToIso(arr.scheduledTime, 0, nearMs) ?? "")
  if (block !== null && Number.isFinite(out) && Number.isFinite(inn) && (departure === null) !== (arrival === null)) {
    const apart = Math.round((inn - out) / 60_000) - block // arrival's offset less the departure's
    const worked = departure !== null ? departure + apart : (arrival as number) - apart
    if (worked >= -720 && worked <= 840 && worked % 15 === 0) {
      if (departure === null) departure = worked
      else arrival = worked
    }
  }
  return { departure, arrival }
}

function endOf(raw: Record<string, unknown>, side: "departure" | "arrival", offset: number | null, near: number): FlightViewEnd {
  const t = (k: string) => flightViewTimeToIso(raw[k], offset, near)
  return {
    airport: str(raw.airportCode).toUpperCase(),
    gate: str(raw.gate),
    terminal: str(raw.terminal),
    scheduled: t("scheduledTime"),
    estimated: t("estimatedTime"),
    gateTime: t(side === "departure" ? "outGateTime" : "inGateTime"),
    runwayTime: t(side === "departure" ? "offGroundTime" : "onGroundTime"),
    offsetMinutes: offset,
  }
}

/** The number off the title "Tigerair (TR) 288" → "TR288". */
function numberOf(raw: Record<string, unknown>): string {
  const title = str(obj(raw.titles)?.main)
  const m = /\(([A-Z0-9]{2})\)\s*(\d+[A-Z]?)\s*$/.exec(title)
  return m ? `${m[1]}${m[2]}` : ""
}

/**
 * The service's answer read. Throws on anything that is not its answer, so a
 * page or an error is never taken for "no such flight".
 */
export function parseFlightViewAnswer(json: unknown, known: KnownOffsets = {}): FlightViewAnswer {
  const root = obj(json)
  if (!root || !("flight" in root) || !Array.isArray(root.flights)) throw new Error("Flight record answered something else")
  const raw = obj(root.flight)
  if (!raw) {
    const departures = [...new Set(root.flights.map((f) => str(obj(f)?.departureAirportCode).toUpperCase()).filter(Boolean))]
    return departures.length ? { kind: "legs", departures } : { kind: "none" }
  }
  const depRaw = obj(raw.departure) ?? {}
  const arrRaw = obj(raw.arrival) ?? {}
  const instant = (r: Record<string, unknown>, side: "departure" | "arrival") => {
    const v = r[dateTimeKey(side)]
    return typeof v === "string" ? Date.parse(v) : NaN
  }
  const near = [instant(depRaw, "departure"), instant(arrRaw, "arrival")]
  const nearOf = (i: 0 | 1) => (Number.isFinite(near[i]) ? near[i] : near[1 - i])
  const offsets = offsetsOf(depRaw, arrRaw, known, nearOf(0))
  const dep = endOf(depRaw, "departure", offsets.departure, nearOf(0))
  const statusText = str(raw.flightStatus)
  const aircraft = obj(raw.aircraft)
  const prev = obj(raw.previousFlight)
  const prevNumber = prev ? `${str(prev.airlineCode).toUpperCase()}${str(prev.flightNumber)}` : ""
  return {
    kind: "found",
    flight: {
      flightNumber: numberOf(raw),
      status: statusOf(statusText),
      statusText,
      departure: dep,
      arrival: { ...endOf(arrRaw, "arrival", offsets.arrival, nearOf(1)), baggage: str(arrRaw.baggage) },
      aircraftType: str(aircraft?.code),
      aircraftName: str(aircraft?.name),
      previousFlight:
        prev && /^[A-Z0-9]{2}\d+/.test(prevNumber)
          ? { flightNumber: prevNumber, date: str(prev.departureDate), departure: str(prev.departureAirport).toUpperCase() }
          : null,
    },
  }
}

/** "TR0288" / "tr 288" → ["TR", "288"]; null for anything else. */
function splitNumber(number: string): [string, string] | null {
  const m = /^([A-Z][A-Z0-9]|[0-9][A-Z])0*(\d+[A-Z]?)$/.exec(number.toUpperCase().replace(/[^A-Z0-9]/g, ""))
  return m ? [m[1], m[2]] : null
}

/** The request path for `number` departing on a LOCAL date, optionally from one airport. */
export function flightViewPath(number: string, localDate: string, departure?: string): string | null {
  const parts = splitNumber(number)
  if (!parts || !/^\d{4}-\d{2}-\d{2}$/.test(localDate)) return null
  const dep = departure && /^[A-Z]{3}$/i.test(departure) ? `&departureAirport=${departure.toUpperCase()}` : ""
  return `/v2/flight/${parts[0]}/${parts[1]}?departureDate=${localDate}${dep}`
}

/**
 * Ask for one flight. Resolves to its record, the legs it flies that day, or
 * none; rejects when the answer could not be read. With `departure` given, a
 * two-leg answer is resolved by asking again for that leg.
 */
export async function fetchFlightView(
  number: string,
  localDate: string,
  departure?: string,
  timeoutMs = 7000,
  fetchImpl: typeof fetch = fetch,
  known: KnownOffsets = {},
): Promise<FlightViewAnswer> {
  const path = flightViewPath(number, localDate, departure)
  if (!path) return { kind: "none" }
  const res = await fetchImpl(`${FLIGHTVIEW_API}${path}`, { headers: FLIGHTVIEW_HEADERS, signal: AbortSignal.timeout(timeoutMs) })
  if (!res.ok) throw new Error(`Flight record answered ${res.status}`)
  const json = await res.json().catch(() => {
    throw new Error("Flight record answered something else")
  })
  return parseFlightViewAnswer(json, known)
}

/**
 * The LOCAL date of an instant at an offset in minutes; the UTC date when the
 * offset is unknown.
 */
export function localDateAt(ms: number, offsetMin: number | null): string {
  return new Date(ms + (offsetMin ?? 0) * 60_000).toISOString().slice(0, 10)
}

/**
 * `candidate` is the flight our aeroplane goes on to after `ours`: it names
 * ours — number, origin and local departure date where both say — as its
 * inbound. A day's TR289 names that day's TR288, not ours of the day before.
 */
export function isOnwardOf(candidate: FlightViewFlight, ours: { flightNumber: string; departure: string; date?: string }): boolean {
  const p = candidate.previousFlight
  const a = p && splitNumber(p.flightNumber)
  const b = splitNumber(ours.flightNumber)
  if (!p || !a || !b || a[0] !== b[0] || a[1] !== b[1]) return false
  if (p.departure && ours.departure && p.departure !== ours.departure.toUpperCase()) return false
  return !p.date || !ours.date || p.date === ours.date
}

/**
 * The record as the logbook's tracked-times record (`FlightTimesRecord`): OFF
 * and ON RECORDED, OUT and IN always ESTIMATES (`derived`), a taxi either side
 * of them. Its arrival "gate" time is the landing at some airports (TR282 at
 * DPS, 26 Dec 2026: 1056, on blocks 1107) and nothing in it says which, and
 * once airborne its departure has no OUT. A recorded time
 * from the status page always beats them (`mergeFlightTimes`). No
 * registration — the service gives none.
 */
export function flightViewTimes(f: FlightViewFlight): FlightTimesRecord {
  const off = f.departure.runwayTime
  const on = f.arrival.runwayTime
  const moved = (iso: string | null, min: number) => (iso ? new Date(Date.parse(iso) + min * 60_000).toISOString() : null)
  const out = f.departure.gateTime ?? moved(off, -TAXI_OUT_MIN)
  const inn = f.arrival.gateTime ?? moved(on, TAXI_IN_MIN)
  return {
    flightNumber: f.flightNumber,
    departure: f.departure.airport,
    arrival: f.arrival.airport,
    departureIcao: "",
    arrivalIcao: "",
    scheduledOut: f.departure.scheduled,
    scheduledIn: f.arrival.scheduled,
    out,
    off,
    on,
    in: inn,
    estimatedOut: f.departure.estimated,
    estimatedIn: f.arrival.estimated,
    status: f.status,
    registration: "",
    departureGate: f.departure.gate,
    arrivalGate: f.arrival.gate,
    baggage: f.arrival.baggage,
    derived: [...(out ? (["out"] as const) : []), ...(inn ? (["in"] as const) : [])],
  }
}
