/**
 * A flight's FOUR times — OUT, OFF, ON, IN — off a public flight-status page
 * (the owner, Nov 2026: "this shows the out, off, on and in. with all present
 * especially in, we can safely assume that the flight has ended").
 *
 * The trackers the door already asks give a gate time at each end, and then
 * only while the flight is recent; nothing gave OFF and ON. This page does,
 * once the flight has flown, and with the aeroplane that flew it.
 *
 * What it is, measured 30 Nov 2026:
 *
 * | | |
 * |---|---|
 * | request | `GET /v2/flight-details/<carrier>/<number>?year=&month=&date=` — no cookie, no session |
 * | dates | the LOCAL date of the scheduled departure at the departure airport |
 * | reach | about three days back and two ahead; past that the page loads with `flightTrackerOutOfDateRange` |
 * | data | the page's own state as JSON in `window.__data`: `SingleFlightTracker.extendedData` |
 * | times | `schedule.{scheduled,actual,estimated}{Gate,Runway}{Departure,Arrival}UTC` — gate = OUT / IN, runway = OFF / ON |
 * | status | `statusCode` S scheduled, A airborne, L landed, C cancelled, D / R diverted |
 * | aeroplane | `additionalFlightInfo.equipment.tailNumber` ("9V-NCB") |
 *
 * Read by NAME off that state, never by position. A page with no such state
 * REJECTS (`fetchFlightTimes`), so a caller can tell "the page says there is
 * no such flight" from "the page could not be read". Server-side only (the
 * door, on the Edge): the page answers no CORS. Never named in the UI.
 */

export const FLIGHT_TIMES_HOST = "https://www.flightstats.com"

export type FlightTimesStatus = "scheduled" | "airborne" | "landed" | "cancelled" | "diverted" | "unknown"

/** One flight as the page knows it. Every time is ISO UTC, or null where it gives none. */
export interface FlightTimesRecord {
  /** "TR561". */
  flightNumber: string
  /** IATA codes of the two ends ("DVO", "SIN"). */
  departure: string
  arrival: string
  departureIcao: string
  arrivalIcao: string
  scheduledOut: string | null
  scheduledIn: string | null
  /** The actual gate departure — the OUT. */
  out: string | null
  /** The actual runway departure — the OFF. */
  off: string | null
  /** The actual runway arrival — the ON. */
  on: string | null
  /** The actual gate arrival — the IN. */
  in: string | null
  /** What it expects while they are still to come. */
  estimatedOut: string | null
  estimatedIn: string | null
  status: FlightTimesStatus
  /** "9V-NCB"; "" until the page names it. */
  registration: string
  /** The gates at each end and the baggage belt, "" when not given. */
  departureGate: string
  arrivalGate: string
  baggage: string
  /**
   * Which of OUT / IN are ESTIMATES rather than recorded — the tracking
   * page's gate times (`flightaware.ts`); empty off the flight-status page.
   */
  derived: ("out" | "in")[]
}

const STATUS: Record<string, FlightTimesStatus> = {
  S: "scheduled",
  A: "airborne",
  L: "landed",
  C: "cancelled",
  D: "diverted",
  R: "diverted",
}

/** The page's state: `window.__data = {…}` in one script. Null when the page carries none. */
export function readPageState(html: string): Record<string, unknown> | null {
  const at = html.indexOf("window.__data=")
  if (at < 0) return null
  const end = html.indexOf("</script>", at)
  const text = html.slice(at + "window.__data=".length, end < 0 ? undefined : end).trim().replace(/;\s*$/, "")
  try {
    const state = JSON.parse(text)
    return state && typeof state === "object" ? (state as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : "")
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {})
/** A UTC time the page wrote ("2026-11-28T01:59:00.000Z"), as ISO; null when absent or unreadable. */
function utc(v: unknown): string | null {
  const s = str(v)
  if (!s) return null
  const ms = Date.parse(s)
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}

export type FlightTimesPage =
  /** The page found the flight. */
  | { kind: "found"; record: FlightTimesRecord }
  /** It says there is no such flight on that date. */
  | { kind: "none" }
  /** It does not reach that date (about three days back). */
  | { kind: "out_of_range" }

/**
 * Read one page. Throws when it is not the flight page at all (an error page,
 * a challenge) — never read as "no such flight".
 */
export function parseFlightTimesPage(html: string): FlightTimesPage {
  const state = readPageState(html)
  const tracker = state && obj(state.SingleFlightTracker)
  if (!tracker || !("extendedData" in tracker || "error" in tracker)) {
    throw new Error("Not a flight-status page")
  }
  if (tracker.flightTrackerOutOfDateRange === true) return { kind: "out_of_range" }
  const e = obj(tracker.extendedData)
  const schedule = obj(e.schedule)
  if (!e.carrier || !schedule.scheduledGateDepartureUTC) return { kind: "none" }

  const carrier = obj(e.carrier)
  const dep = obj(e.departureAirport)
  const arr = obj(e.arrivalAirport)
  const status = obj(e.status)
  const code = str(status.statusCode)
  const equipment = obj(obj(e.additionalFlightInfo).equipment)
  return {
    kind: "found",
    record: {
      flightNumber: `${str(carrier.fs) || str(carrier.iata)}${str(carrier.flightNumber)}`,
      departure: str(dep.iata) || str(dep.fs),
      arrival: str(arr.iata) || str(arr.fs),
      departureIcao: str(dep.icao),
      arrivalIcao: str(arr.icao),
      scheduledOut: utc(schedule.scheduledGateDepartureUTC),
      scheduledIn: utc(schedule.scheduledGateArrivalUTC),
      out: utc(schedule.actualGateDepartureUTC),
      off: utc(schedule.actualRunwayDepartureUTC),
      on: utc(schedule.actualRunwayArrivalUTC),
      in: utc(schedule.actualGateArrivalUTC),
      estimatedOut: utc(schedule.estimatedGateDepartureUTC),
      estimatedIn: utc(schedule.estimatedGateArrivalUTC),
      status: status.diverted === true ? "diverted" : (STATUS[code] ?? "unknown"),
      registration: str(equipment.tailNumber).toUpperCase(),
      departureGate: str(dep.gate),
      arrivalGate: str(arr.gate),
      baggage: str(arr.baggage),
      derived: [],
    },
  }
}

/** `TR561` → `["TR", "561"]`; null when it is not a designator and a number. */
export function splitFlightNumber(number: string): [string, string] | null {
  const m = /^([A-Z0-9]{2})0*(\d{1,4})([A-Z]?)$/.exec((number || "").toUpperCase().replace(/[^A-Z0-9]/g, ""))
  // A designator has a letter in it ("TR", "3K"); "288" is a bare number.
  return m && /[A-Z]/.test(m[1]) ? [m[1], `${m[2]}${m[3]}`] : null
}

export function flightTimesUrl(carrier: string, number: string, localDate: string): string {
  const [y, m, d] = localDate.split("-").map(Number)
  return `${FLIGHT_TIMES_HOST}/v2/flight-details/${encodeURIComponent(carrier)}/${encodeURIComponent(number)}?year=${y}&month=${m}&date=${d}`
}

/** Ask the page for a flight on the LOCAL date of its scheduled departure. */
export async function fetchFlightTimes(
  flightNumber: string,
  localDate: string,
  timeoutMs = 7000,
  fetchImpl: typeof fetch = fetch,
): Promise<FlightTimesPage> {
  const parts = splitFlightNumber(flightNumber)
  if (!parts || !/^\d{4}-\d{2}-\d{2}$/.test(localDate)) return { kind: "none" }
  const res = await fetchImpl(flightTimesUrl(parts[0], parts[1], localDate), {
    headers: {
      accept: "text/html,application/xhtml+xml",
      "accept-language": "en",
      // The page answers a browser; a bare client is sent elsewhere.
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
    },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`Flight-status page answered ${res.status}`)
  return parseFlightTimesPage(await res.text())
}

const DAY_MS = 86_400_000
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/**
 * The local dates a flight scheduled out at `scheduledOutMs` could carry:
 * the one at `offsetMinutes` when the departure's offset is known, else the
 * UTC date and the day either side (the page is keyed on local dates, which
 * run from UTC−12 to UTC+14).
 */
export function candidateLocalDates(scheduledOutMs: number, offsetMinutes?: number | null): string[] {
  if (offsetMinutes != null && Number.isFinite(offsetMinutes)) return [isoDay(scheduledOutMs + offsetMinutes * 60_000)]
  const utcDay = isoDay(scheduledOutMs)
  const days = [utcDay, isoDay(scheduledOutMs + DAY_MS), isoDay(scheduledOutMs - DAY_MS)]
  // Only the days a real offset could reach.
  return days.filter(
    (d) => Date.parse(`${d}T00:00:00Z`) <= scheduledOutMs + 14 * 3600_000 && Date.parse(`${d}T00:00:00Z`) + DAY_MS > scheduledOutMs - 12 * 3600_000,
  )
}

/**
 * Of the records the pages gave, the one that IS this flight: from `dep`
 * where the caller knows it, scheduled out nearest `scheduledOutMs`, within
 * twelve hours — never the same number on another day.
 */
export function pickFlightTimes(records: FlightTimesRecord[], scheduledOutMs: number, dep?: string): FlightTimesRecord | null {
  const want = (dep || "").toUpperCase()
  let best: FlightTimesRecord | null = null
  let bestGap = 12 * 3600_000
  for (const r of records) {
    if (want && want !== r.departure && want !== r.departureIcao) continue
    const at = r.scheduledOut ? Date.parse(r.scheduledOut) : NaN
    const gap = Math.abs(at - scheduledOutMs)
    if (gap <= bestGap) {
      best = r
      bestGap = gap
    }
  }
  return best
}

/**
 * A flight is OVER once the page has an actual IN and says it landed at the
 * airport it was going to — the owner's rule for closing the loop. A diverted
 * flight is not: its IN is at another airport.
 */
export function hasArrived(r: FlightTimesRecord): boolean {
  return r.status === "landed" && !!r.in && !!r.out
}

/**
 * The flight-status page's record with the tracking page's laid under it: a
 * time the first gives is kept, a missing one is taken from the second (and
 * stays an estimate if it was one there). For a flight the status page saw
 * leave but has no IN for, or no longer reaches.
 */
export function mergeFlightTimes(primary: FlightTimesRecord | null, fallback: FlightTimesRecord | null): FlightTimesRecord | null {
  if (!primary) return fallback
  if (!fallback) return primary
  const derived = new Set(primary.derived)
  const take = (k: "out" | "in") => {
    if (primary[k]) return primary[k]
    if (fallback[k] && fallback.derived.includes(k)) derived.add(k)
    return fallback[k]
  }
  const out = take("out")
  const inn = take("in")
  const arrived = hasArrived(primary) || (fallback.status === "landed" && primary.status !== "diverted" && primary.status !== "cancelled")
  return {
    ...primary,
    out,
    off: primary.off ?? fallback.off,
    on: primary.on ?? fallback.on,
    in: inn,
    status: arrived ? "landed" : primary.status,
    registration: primary.registration || fallback.registration,
    departureGate: primary.departureGate || fallback.departureGate,
    arrivalGate: primary.arrivalGate || fallback.arrivalGate,
    derived: [...derived],
  }
}
