/**
 * The `/api/lookup` routes the door COMPOSES from the Worker's own, rather than
 * passing one through — EDGE (they call the Worker, which the upstream only
 * answers from Edge; see `cloudflare-worker/README.md`).
 *
 *   aircraft/candidates?q=9VB        every aircraft the text could be
 *   aircraft/candidates?q=9V-TNL&exact=1   that registration, or 404
 *   airport/candidates?q=VOV         every airport a partial code could be
 *   flight/suggest?number=TR288&date=2026-10-30[&out=02:25]   that flight that day
 *   flight/gates?number=TR288&date=2026-10-30[&out=02:25]     its gates, when published
 *   aircraft/whereabouts?reg=9V-NCA[&at=ISO]   where the aeroplane is before `at`
 *   flight/times?number=TR561&date=2026-11-27&out=21:55[&dep=DVO][&tz=480][&icao=TGW]   its OUT / OFF / ON / IN
 *
 * They were `/api/search/aircraft` and `/api/search/airport/candidates`. Under
 * the door they share its sign-in rule and its envelope: 200 `{ ok, data,
 * source }`, 404 nothing found, 502 the lookup could not be made — which a
 * caller must not read as "not found".
 *
 * Search does not index every airframe, so when nothing it returned IS the
 * query and the query could be a whole registration, the registration's
 * flight history (`aircraft/flights`) is asked as well, which knows an
 * aeroplane by its full mark.
 */

import { callFr24Worker } from "@/lib/fr24/worker-client"
import type { Fr24Flight, Fr24Result } from "@/lib/fr24/types"
import { normalizeRegistration } from "@/lib/utils/string"
import { findOnBoard, normalizeFlightNumber, pickFlightOnDate, suggestFlight, type FlightGates, type FlightTimesLive } from "./flight-suggest"
import { fetchChangiFlights, singaporeDate, type ChangiFlight } from "./changi"
import {
  candidateLocalDates,
  fetchFlightTimes,
  hasArrived,
  mergeFlightTimes,
  pickFlightTimes,
  splitFlightNumber,
  type FlightTimesRecord,
} from "./flightstats"
import { fetchTrackedFlights, parseTrackState, type TrackedFlightRecord } from "./flightaware"
import { offsetHoursFromName, tzOffsetName } from "@/lib/utils/tz-format"
import { movementOf, pickWhereabouts } from "./aircraft-whereabouts"
import { aircraftCandidates, airportCandidates } from "./search-candidates"
import type { LookupRoutes } from "./types"

type Query = Record<string, string>

const SEARCH_LIMIT = 30
const STEP_TIMEOUT_MS = 7000
/** A whole registration is rarely under five characters once the dash goes. */
const WHOLE_REGISTRATION = 5

/** A step answered — found something or said it has nothing — rather than failing. */
const answered = (r: Fr24Result<unknown>) => r.ok || r.status === 404

async function aircraftCandidatesRoute(query: Query): Promise<Fr24Result<LookupRoutes["aircraft/candidates"]>> {
  const q = (query.q || query.reg || "").trim()
  const exactOnly = query.exact === "1"
  if (q.length < 2) return exactOnly ? { ok: false, status: 404, error: "Query too short" } : { ok: true, status: 200, data: [], source: "" }

  const search = await callFr24Worker("search", { q, limit: SEARCH_LIMIT }, STEP_TIMEOUT_MS)
  let results = search.ok ? aircraftCandidates(search.data, q) : []
  const sources = search.ok ? [search.source] : []
  // The first step that could not be made — the error a 502 carries.
  let failure = !search.ok && !answered(search) ? search.error : null

  const wanted = normalizeRegistration(q)
  if (!results.some((r) => r.exact) && (exactOnly || wanted.length >= WHOLE_REGISTRATION || results.length === 0)) {
    const history = await callFr24Worker("aircraft/flights", { reg: q, limit: 1 }, STEP_TIMEOUT_MS)
    if (!history.ok && !answered(history)) failure ??= history.error
    const aircraft = history.ok ? history.data.aircraft : null
    if (history.ok) sources.push(history.source)
    if (aircraft && normalizeRegistration(aircraft.registration) === wanted) {
      results = [
        { registration: aircraft.registration, icao24: aircraft.icao24, typecode: aircraft.typecode, operator: aircraft.operator, source: "fr24", exact: true },
        ...results,
      ]
    }
  }

  if (exactOnly) {
    const exact = results.find((r) => r.exact)
    if (exact) return { ok: true, status: 200, data: [exact], source: sources.join("+") }
    // "Not found" only when every source asked has answered.
    if (failure !== null) return { ok: false, status: 502, error: failure }
    return { ok: false, status: 404, error: `No aircraft found for ${q}` }
  }
  if (results.length === 0 && failure !== null) return { ok: false, status: 502, error: failure }
  return { ok: true, status: 200, data: results, source: sources.join("+") }
}

async function airportCandidatesRoute(query: Query): Promise<Fr24Result<LookupRoutes["airport/candidates"]>> {
  const q = (query.q || "").trim()
  if (q.length < 2) return { ok: true, status: 200, data: [], source: "" }
  const search = await callFr24Worker("search", { q, limit: SEARCH_LIMIT }, STEP_TIMEOUT_MS)
  if (search.ok) return { ok: true, status: 200, data: airportCandidates(search.data, q), source: search.source }
  return search.status === 404 ? { ok: true, status: 200, data: [], source: "" } : search
}

/** A flight number's list (a week back, a week ahead), or the reason it could not be had. */
async function flightList(query: Query): Promise<{ number: string; date: string; out?: string; flights: Fr24Flight[]; source: string } | Fr24Result<never>> {
  const number = (query.number || query.flight || "").trim()
  const date = (query.date || "").trim()
  if (normalizeFlightNumber(number).length < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, status: 400, error: "number= and date=YYYY-MM-DD are required" }
  }
  const list = await callFr24Worker("flight", { number, limit: 100 }, STEP_TIMEOUT_MS)
  if (!list.ok) return list.status === 404 ? { ok: false, status: 404, error: `No flight ${number} found` } : list
  const out = /^\d{2}:\d{2}$/.test(query.out || "") ? query.out : undefined
  return { number, date, out, flights: list.data.flights, source: list.source }
}

const isFailure = (v: object): v is Fr24Result<never> => "ok" in v

async function flightSuggestRoute(query: Query): Promise<Fr24Result<LookupRoutes["flight/suggest"]>> {
  const list = await flightList(query)
  if (isFailure(list)) return list
  const suggestion = suggestFlight(list.flights, list.number, list.date, list.out)
  if (!suggestion) return { ok: false, status: 404, error: `No flight ${list.number} found` }
  // The day's aeroplane, where the trackers have none yet and one end is
  // Singapore: Changi assigns it before they list it. Never for `usual`, whose
  // times are another day's.
  if (suggestion.basis === "scheduled" && !suggestion.registration) {
    const atSin =
      suggestion.origin?.iata === "SIN" || suggestion.origin?.icao === "WSSS"
        ? { direction: "departure" as const, at: suggestion.scheduledDeparture }
        : suggestion.destination?.iata === "SIN" || suggestion.destination?.icao === "WSSS"
          ? { direction: "arrival" as const, at: suggestion.scheduledArrival }
          : null
    if (atSin?.at) {
      const found = await fetchChangiFlights(list.number, singaporeDate(Date.parse(atSin.at)), STEP_TIMEOUT_MS).catch(() => [])
      const match = found.find(
        (f) => f.direction === atSin.direction && normalizeFlightNumber(f.flightNumber) === normalizeFlightNumber(list.number),
      )
      if (match?.registration) {
        return { ok: true, status: 200, data: { ...suggestion, registration: match.registration, typecode: suggestion.typecode || match.aircraftType }, source: list.source }
      }
    }
  }
  return { ok: true, status: 200, data: suggestion, source: list.source }
}

/**
 * The gates of the flight that day: the tracked flight's own when it is in
 * the air or about to be, else the departures board at its origin and the
 * arrivals board at its destination, each read from an hour before the
 * scheduled time. A gate not yet published is "" — answered, not failed.
 */
async function flightGatesRoute(query: Query): Promise<Fr24Result<LookupRoutes["flight/gates"]>> {
  const list = await flightList(query)
  if (isFailure(list)) return list
  const row = pickFlightOnDate(list.flights, list.number, list.date, list.out)
  const flight = row && suggestFlight([row], list.number, list.date)
  if (!row || !flight) return { ok: false, status: 404, error: `No flight ${list.number} on ${list.date}` }

  const code = (a: Fr24Flight["origin"]) => a?.iata || a?.icao || ""
  // A SINGAPORE end is asked of Changi's own record first — the most current
  // gate there is, with the stand, the belt and the aeroplane — alongside the
  // trackers rather than before them, so it costs no time.
  const changi = (end: Fr24Flight["origin"], direction: ChangiFlight["direction"], at: string | null) =>
    end && at && (end.iata === "SIN" || end.icao === "WSSS")
      ? fetchChangiFlights(list.number, singaporeDate(Date.parse(at)), STEP_TIMEOUT_MS)
          .then(
            (found) =>
              found.find(
                (f) => f.direction === direction && normalizeFlightNumber(f.flightNumber) === normalizeFlightNumber(list.number),
              ) ?? null,
          )
          .catch(() => null)
      : Promise.resolve(null)
  const changiPending = Promise.all([
    changi(row.origin, "departure", row.scheduledDeparture),
    changi(row.destination, "arrival", row.scheduledArrival),
  ])
  // Away from Singapore, the flight-status page sometimes names a gate the
  // trackers and the boards do not (the owner, Nov 2026) — asked only then.
  let statusPagePending: Promise<FlightTimesRecord | null> | null = null
  const statusPage = () =>
    (statusPagePending ??= (async () => {
      const at = row.scheduledDeparture ? Date.parse(row.scheduledDeparture) : NaN
      if (!Number.isFinite(at) || Math.abs(Date.now() - at) > STATUS_PAGE_REACH_MS) return null
      const tz = offsetMinutesOf(row.origin?.timezone, at)
      const pages = await Promise.allSettled(candidateLocalDates(at, tz).map((d) => fetchFlightTimes(list.number, d, STEP_TIMEOUT_MS)))
      const records = pages.flatMap((p) => (p.status === "fulfilled" && p.value.kind === "found" ? [p.value.record] : []))
      return pickFlightTimes(records, at, code(row.origin))
    })().catch(() => null))
  const isSin = (a: Fr24Flight["origin"]) => a?.iata === "SIN" || a?.icao === "WSSS"
  const answer = async (dep: Fr24Flight | null, arr: Fr24Flight | null, source: FlightGates["source"], from: string) => {
    const [atDep, atArr] = await changiPending
    const depGate = atDep?.gate || (dep?.origin?.gate ?? "")
    const arrGate = atArr?.gate || (arr?.destination?.gate ?? "")
    const fromStatus =
      (!depGate && !isSin(row.origin)) || (!arrGate && !isSin(row.destination)) ? await statusPage() : null
    const departure = {
      airport: code(row.origin),
      gate: depGate || fromStatus?.departureGate || "",
      terminal: atDep?.terminal || (dep?.origin?.terminal ?? ""),
      ...(atDep?.stand ? { stand: atDep.stand } : {}),
    }
    const arrival = {
      airport: code(row.destination),
      gate: arrGate || fromStatus?.arrivalGate || "",
      terminal: atArr?.terminal || (arr?.destination?.terminal ?? ""),
      baggage: atArr?.belt || (arr?.destination?.baggage ?? ""),
      ...(atArr?.stand ? { stand: atArr.stand } : {}),
    }
    const fromAirport = !!(atDep?.gate || atDep?.stand || atArr?.gate || atArr?.stand)
    // The live times: the airport's record at a Singapore end, the tracked
    // flight (or the board's row, or the list's) otherwise.
    const tracked = (k: "estimatedDeparture" | "actualDeparture" | "estimatedArrival" | "actualArrival") =>
      (k.endsWith("Departure") ? dep : arr)?.[k] ?? row[k] ?? null
    const times: FlightTimesLive = {
      estimatedDeparture: atDep?.estimated ?? tracked("estimatedDeparture"),
      actualDeparture: atDep?.actual ?? tracked("actualDeparture"),
      estimatedArrival: atArr?.estimated ?? tracked("estimatedArrival"),
      actualArrival: atArr?.actual ?? tracked("actualArrival"),
      source: atDep?.estimated || atDep?.actual || atArr?.estimated || atArr?.actual ? "airport" : "tracker",
    }
    return {
      ok: true as const,
      status: 200,
      source: fromAirport ? "changi" : from,
      data: {
        flight: {
          ...flight,
          // The airport knows the aeroplane before the trackers do.
          registration: flight.registration || atDep?.registration || atArr?.registration || "",
        },
        departure,
        arrival,
        source: fromAirport ? ("airport" as const) : source,
        inboundFlight: atDep?.linkedFlight ?? "",
        onwardFlight: atArr?.linkedFlight ?? "",
        times,
      },
    }
  }

  if (row.live && row.fr24Id) {
    const live = await callFr24Worker("flight/details", { id: row.fr24Id }, STEP_TIMEOUT_MS)
    if (live.ok && (live.data.origin?.gate || live.data.destination?.gate)) return answer(live.data, live.data, "live", live.source)
  }

  const board = (a: Fr24Flight["origin"], mode: "departures" | "arrivals", at: string | null) =>
    a && at
      ? callFr24Worker("airport/schedule", { code: code(a), mode, limit: 100, timestamp: Math.floor(Date.parse(at) / 1000) - 3600 }, STEP_TIMEOUT_MS)
      : null
  const [departures, arrivals] = await Promise.all([
    board(row.origin, "departures", row.scheduledDeparture),
    board(row.destination, "arrivals", row.scheduledArrival),
  ])
  const dep = departures?.ok ? findOnBoard(departures.data.flights, list.number, row.scheduledDeparture) : null
  const arr = arrivals?.ok ? findOnBoard(arrivals.data.flights, list.number, row.scheduledDeparture) : null
  if (dep?.origin?.gate || dep?.origin?.terminal || arr?.destination?.gate || arr?.destination?.terminal) {
    return answer(dep, arr, "board", "airport.json")
  }
  // Neither board could be READ: that is a failure, not "no gate yet".
  const failure = [departures, arrivals].find((b) => b && !b.ok && b.status !== 404)
  if (failure && !failure.ok && !departures?.ok && !arrivals?.ok) {
    // The trackers' boards could not be read — the airport's record may
    // still have answered for a Singapore end.
    const [atDep, atArr] = await changiPending
    if (!atDep && !atArr) return { ok: false, status: 502, error: failure.error }
  }
  return answer(null, null, "none", list.source)
}

/** Boards reach about a day either side of now; an arrival outside that is not asked about. */
const BOARD_REACH_MS = { back: 12 * 3600_000, ahead: 24 * 3600_000 }

/**
 * Where an aeroplane is before `at` (default now): its registration's list,
 * the last flight it departs on before then — landed, airborne or not yet
 * left — and the one after it. The inbound's ARRIVAL gate is where the crew
 * usually joins it: the tracked flight's own while it is live, else the
 * arrivals board at its destination, read from an hour before it lands.
 */
async function aircraftWhereaboutsRoute(query: Query): Promise<Fr24Result<LookupRoutes["aircraft/whereabouts"]>> {
  const reg = (query.reg || "").trim()
  if (normalizeRegistration(reg).length < 3) return { ok: false, status: 400, error: "reg= is required" }
  const atMs = query.at ? Date.parse(query.at) : Date.now()
  if (Number.isNaN(atMs)) return { ok: false, status: 400, error: "at= must be an ISO time" }

  const list = await callFr24Worker("aircraft/flights", { reg, limit: 30 }, STEP_TIMEOUT_MS)
  if (!list.ok) return list.status === 404 ? { ok: false, status: 404, error: `No flights found for ${reg}` } : list
  const { inbound, next } = pickWhereabouts(list.data.flights, atMs)

  let gate = { gate: "", terminal: "" }
  if (inbound?.live && inbound.fr24Id) {
    const live = await callFr24Worker("flight/details", { id: inbound.fr24Id }, STEP_TIMEOUT_MS)
    if (live.ok && live.data.destination) gate = { gate: live.data.destination.gate, terminal: live.data.destination.terminal }
  }
  const arrival = inbound && movementOf(inbound).arrival
  const arrivalMs = arrival ? Date.parse(arrival) : null
  const destination = inbound?.destination?.iata || inbound?.destination?.icao
  if (inbound && !gate.gate && destination && arrivalMs !== null && arrivalMs > Date.now() - BOARD_REACH_MS.back && arrivalMs < Date.now() + BOARD_REACH_MS.ahead) {
    const board = await callFr24Worker(
      "airport/schedule",
      { code: destination, mode: "arrivals", limit: 100, timestamp: Math.floor(arrivalMs / 1000) - 3600 },
      STEP_TIMEOUT_MS
    )
    const row = board.ok ? findOnBoard(board.data.flights, inbound.flightNumber, inbound.scheduledDeparture) : null
    if (row?.destination) gate = { gate: row.destination.gate, terminal: row.destination.terminal }
  }

  return {
    ok: true,
    status: 200,
    source: list.source,
    data: {
      registration: list.data.aircraft?.registration || inbound?.registration || reg.toUpperCase(),
      typecode: list.data.aircraft?.typecode || inbound?.typecode || "",
      at: new Date(atMs).toISOString(),
      inbound: inbound ? { ...movementOf(inbound), arrivalGate: gate.gate, arrivalTerminal: gate.terminal } : null,
      next: next ? movementOf(next) : null,
    },
  }
}


/** A zone's offset in minutes at an instant; null when the zone is unknown. */
function offsetMinutesOf(zone: string | undefined, atMs: number): number | null {
  if (!zone) return null
  try {
    return Math.round(offsetHoursFromName(tzOffsetName(zone, "longOffset", new Date(atMs))) * 60)
  } catch {
    return null
  }
}

/**
 * The tracking page's flights for a callsign: asked directly, and through the
 * gateway Worker when it refuses (it answers Vercel's servers 402).
 */
async function trackedFlights(callsign: string): Promise<{ ok: true; data: TrackedFlightRecord[]; source: string } | { ok: false; error: string }> {
  try {
    return { ok: true, data: await fetchTrackedFlights(callsign, STEP_TIMEOUT_MS), source: "track-page" }
  } catch (direct) {
    const viaWorker = await callFr24Worker("flight/track", { ident: callsign }, STEP_TIMEOUT_MS)
    if (viaWorker.ok) {
      try {
        return { ok: true, data: parseTrackState(viaWorker.data.state), source: "track-page" }
      } catch (err) {
        return { ok: false, error: (err as Error).message }
      }
    }
    return { ok: false, error: `${(direct as Error)?.message || "Flight-tracking page could not be read"}; via the gateway: ${viaWorker.error}` }
  }
}

/** How far back the flight-status page reaches (three local dates, measured) — past it, it is not asked. */
const STATUS_PAGE_REACH_MS = 3.5 * 86_400_000

/**
 * A flight's OUT / OFF / ON / IN, for the logbook to close a flight with
 * (`lib/utils/tracked-times.ts`). Two pages, by what each knows:
 *
 * - the flight-status page (`flightstats.ts`) RECORDS all four, about three
 *   days back — asked first, within its reach;
 * - the flight-tracking page (`flightaware.ts`) TRACKS the take-off and the
 *   landing about twelve days back, its gate times only estimates — asked
 *   when the first has no IN (or no longer reaches) and `icao` names the
 *   airline's ICAO designator its callsign is written in.
 *
 * Merged so a recorded time always beats an estimate (`mergeFlightTimes`).
 * `date` and `out` are the flight's UTC date and scheduled OUT, `tz` the
 * departure's offset in minutes. 404: answered and has no such flight; 502:
 * could not be read.
 */
async function flightTimesRoute(query: Query): Promise<Fr24Result<LookupRoutes["flight/times"]>> {
  const number = (query.number || "").trim()
  const date = (query.date || "").trim()
  const out = (query.out || "").trim()
  if (normalizeFlightNumber(number).length < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(out)) {
    return { ok: false, status: 400, error: "number=, date=YYYY-MM-DD and out=HH:MM are required" }
  }
  const scheduledOutMs = Date.parse(`${date}T${out}:00Z`)
  const tz = query.tz !== undefined && query.tz !== "" ? Number(query.tz) : null
  let failure: string | null = null
  const sources: string[] = []

  let status: FlightTimesRecord | null = null
  if (Date.now() - scheduledOutMs <= STATUS_PAGE_REACH_MS) {
    const pages = await Promise.allSettled(candidateLocalDates(scheduledOutMs, tz).map((d) => fetchFlightTimes(number, d, STEP_TIMEOUT_MS)))
    const records: FlightTimesRecord[] = []
    for (const p of pages) {
      if (p.status === "rejected") failure ??= (p.reason as Error)?.message || "Flight-status page could not be read"
      else if (p.value.kind === "found") records.push(p.value.record)
    }
    status = pickFlightTimes(records, scheduledOutMs, query.dep)
    if (status) sources.push("status-page")
    if (status && (hasArrived(status) || status.status === "scheduled" || status.status === "cancelled")) {
      return { ok: true, status: 200, data: status, source: sources.join("+") }
    }
  }

  let tracked: FlightTimesRecord | null = null
  const parts = splitFlightNumber(number)
  const icao = (query.icao || "").toUpperCase()
  if (parts && /^[A-Z]{3}$/.test(icao)) {
    const records = await trackedFlights(`${icao}${parts[1]}`)
    if (records.ok) {
      tracked = pickFlightTimes(records.data, scheduledOutMs, query.dep)
      if (tracked) sources.push(records.source)
    } else failure ??= records.error
  }

  const found = mergeFlightTimes(status, tracked)
  if (found) return { ok: true, status: 200, data: found, source: sources.join("+") }
  if (failure !== null) return { ok: false, status: 502, error: failure }
  return { ok: false, status: 404, error: `No times for ${number} on ${date}` }
}

type CompositeRoute =
  | "aircraft/candidates"
  | "airport/candidates"
  | "flight/suggest"
  | "flight/gates"
  | "aircraft/whereabouts"
  | "flight/times"

const COMPOSITE_ROUTES: { [R in CompositeRoute]: (query: Query) => Promise<Fr24Result<LookupRoutes[R]>> } = {
  "aircraft/candidates": aircraftCandidatesRoute,
  "airport/candidates": airportCandidatesRoute,
  "flight/suggest": flightSuggestRoute,
  "flight/gates": flightGatesRoute,
  "aircraft/whereabouts": aircraftWhereaboutsRoute,
  "flight/times": flightTimesRoute,
}

export const COMPOSITE_ROUTE_NAMES = Object.keys(COMPOSITE_ROUTES) as CompositeRoute[]

export function isCompositeRoute(route: string): route is CompositeRoute {
  return Object.prototype.hasOwnProperty.call(COMPOSITE_ROUTES, route)
}

export function runCompositeRoute<R extends CompositeRoute>(route: R, query: Query): Promise<Fr24Result<LookupRoutes[R]>> {
  return (COMPOSITE_ROUTES[route] as (query: Query) => Promise<Fr24Result<LookupRoutes[R]>>)(query)
}
