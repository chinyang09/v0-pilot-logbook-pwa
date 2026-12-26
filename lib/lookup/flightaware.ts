/**
 * A flight's take-off and landing — and the flights before it, about two
 * weeks back — off a public flight-tracking page (the owner, Nov 2026: past a
 * few days the flight-status page "cant pull those information").
 *
 * What it is, measured 30 Nov 2026:
 *
 * | | |
 * |---|---|
 * | request | `GET /live/flight/<ICAO callsign>` (`TGW561`; the IATA number is not recognised) — no session |
 * | data | the page's own state in `var trackpollBootstrap = {…}`: the flight on show and its `activityLog` — that number's flights about 12 days back and 2 ahead |
 * | times | Unix seconds: `takeoffTimes` / `landingTimes` `.actual` are TRACKED (they agree with the flight-status page to the minute); the GATE times are not — at these airports the "actual" gate departure is the take-off copied, and the estimated ones are take-off − 30 min and landing + its taxi |
 * | who may ask | it answered this container and refused Vercel's servers (402, Nov 2026): the door asks it directly first and through the gateway Worker's `/flight/track` on a refusal |
 * | the history pages | `/live/flight/<ident>/history/<UTC date of the schedule>/<scheduled OFF>Z/<dep>/<arr>` reach further back, but answer a script challenge ("Enable JavaScript and cookies") to a client that is not a browser — not used |
 *
 * So OFF and ON are taken as recorded, and OUT / IN only as ESTIMATES
 * (`derived`), which the logbook writes marked as such. Read by name off the
 * page's state; a page without it REJECTS. Server-side only, never named in
 * the UI.
 */

import { TAXI_OUT_MIN } from "./taxi"
import type { FlightTimesRecord, FlightTimesStatus } from "./flightstats"

export const FLIGHT_TRACK_HOST = "https://www.flightaware.com"

/** One flight off the page, in the flight-status record's shape, with which of its times are estimates. */
export type TrackedFlightRecord = FlightTimesRecord

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {})
const str = (v: unknown) => (typeof v === "string" ? v : "")
const iso = (v: unknown): string | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? new Date(v * 1000).toISOString() : null)

/** The page's state; null when it carries none. */
export function readTrackState(html: string): Record<string, unknown> | null {
  const mark = "var trackpollBootstrap = "
  const at = html.indexOf(mark)
  if (at < 0) return null
  const end = html.indexOf("</script>", at)
  const text = html.slice(at + mark.length, end < 0 ? undefined : end).trim().replace(/;\s*$/, "")
  try {
    const state = JSON.parse(text)
    return state && typeof state === "object" ? (state as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function statusOf(f: Record<string, unknown>): FlightTimesStatus {
  if (f.cancelled === true) return "cancelled"
  if (f.diverted === true) return "diverted"
  const s = str(f.flightStatus).toLowerCase()
  if (s === "arrived") return "landed"
  if (s === "airborne" || s === "departed" || s === "taxiing") return "airborne"
  if (s === "scheduled" || s === "") return obj(f.takeoffTimes).actual ? "airborne" : "scheduled"
  return "unknown"
}

function recordOf(f: Record<string, unknown>, ident: string): TrackedFlightRecord | null {
  const dep = obj(f.origin)
  const arr = obj(f.destination)
  const outT = obj(f.gateDepartureTimes)
  const offT = obj(f.takeoffTimes)
  const onT = obj(f.landingTimes)
  const inT = obj(f.gateArrivalTimes)
  const scheduledOut = iso(outT.scheduled)
  if (!scheduledOut) return null
  const off = iso(offT.actual)
  const on = iso(onT.actual)
  // An "actual" gate time that is the take-off (or landing) copied is not a gate time.
  const outActual = iso(outT.actual)
  const inActual = iso(inT.actual)
  const out = outActual && outActual !== off ? outActual : null
  const inn = inActual && inActual !== on ? inActual : null
  const estimatedOut = iso(outT.estimated)
  const estimatedIn = iso(inT.estimated)
  const status = statusOf(f)
  const derived: ("out" | "in")[] = []
  // Once it has flown, the estimated gate times are what there is — its OUT
  // the take-off less a TAXI, not the page's half hour (TR561: airborne 2243,
  // off blocks 2230, the page 2213).
  const outGiven = out ?? (off ? new Date(Date.parse(off) - TAXI_OUT_MIN * 60_000).toISOString() : null)
  const inGiven = inn ?? (on && status === "landed" ? estimatedIn : null)
  if (!out && outGiven) derived.push("out")
  if (!inn && inGiven) derived.push("in")
  const aircraft = obj(f.aircraft)
  return {
    flightNumber: str(f.ident) || ident,
    departure: str(dep.iata),
    arrival: str(arr.iata),
    departureIcao: str(dep.icao),
    arrivalIcao: str(arr.icao),
    scheduledOut,
    scheduledIn: iso(inT.scheduled),
    out: outGiven,
    off,
    on,
    in: inGiven,
    estimatedOut,
    estimatedIn,
    status,
    registration: str(aircraft.tail).toUpperCase(),
    departureGate: str(dep.gate),
    arrivalGate: str(arr.gate),
    baggage: "",
    derived,
  }
}

/** Every flight the page carries — the one on show and its log. Throws when it is not the tracking page. */
export function parseTrackPage(html: string): TrackedFlightRecord[] {
  const state = readTrackState(html)
  const flights = state && obj(state.flights)
  if (!flights) throw new Error("Not a flight-tracking page")
  const out: TrackedFlightRecord[] = []
  const seen = new Set<string>()
  for (const [key, value] of Object.entries(flights)) {
    const f = obj(value)
    const ident = str(f.ident)
    const rows = [f, ...((obj(f.activityLog).flights as unknown[]) ?? []).map(obj)]
    for (const row of rows) {
      if (!obj(row.origin).icao && !obj(row.origin).iata) continue
      const id = str(row.flightId) || key
      if (seen.has(id)) continue
      seen.add(id)
      const r = recordOf({ ident, ...row }, ident)
      if (r) out.push(r)
    }
  }
  return out
}

/** The records off the state text the gateway Worker hands back (`/flight/track`). */
export function parseTrackState(state: string): TrackedFlightRecord[] {
  return parseTrackPage(`<script>var trackpollBootstrap = ${state};</script>`)
}

/** Ask the page for an ICAO callsign (`TGW561`). It refuses Vercel's servers (402) — the door then asks the Worker. */
export async function fetchTrackedFlights(
  callsign: string,
  timeoutMs = 7000,
  fetchImpl: typeof fetch = fetch,
): Promise<TrackedFlightRecord[]> {
  const ident = (callsign || "").toUpperCase().replace(/[^A-Z0-9]/g, "")
  if (!/^[A-Z]{3}\d{1,4}[A-Z]?$/.test(ident)) return []
  const res = await fetchImpl(`${FLIGHT_TRACK_HOST}/live/flight/${ident}`, {
    headers: {
      accept: "text/html,application/xhtml+xml",
      "accept-language": "en",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
    },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`Flight-tracking page answered ${res.status}`)
  return parseTrackPage(await res.text())
}
