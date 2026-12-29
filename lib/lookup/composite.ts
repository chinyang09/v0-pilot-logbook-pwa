/**
 * The `/api/lookup` routes the door COMPOSES from the Worker's own, rather than
 * passing one through — EDGE (they call the Worker, which the upstream only
 * answers from Edge; see `cloudflare-worker/README.md`).
 *
 *   aircraft/candidates?q=9VB        every aircraft the text could be
 *   aircraft/candidates?q=9V-TNL&exact=1   that registration, or 404
 *   airport/candidates?q=VOV         every airport a partial code could be
 *   flight/suggest?number=TR288&date=2026-10-30[&out=02:25]   that flight that day
 *   flight/gates?number=TR288&date=2026-10-30[&out=02:25][&dep=SIN][&tz=480]     its gates, when published
 *   aircraft/whereabouts?reg=9V-NCA[&at=ISO][&before=TR288|&after=TR289]   where the aeroplane is before `at`,
 *                                             or either side of our own flight where its list has it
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
import { liveTimes, saysCancelled, type TrackerTimes } from "./live-times"
import { lastIntoGate, nextFromGate } from "./gate-turn"
import { findOnBoard, normalizeFlightNumber, pickFlightOnDate, suggestedAirport, suggestFlight, type FlightGates, type SuggestedAirport } from "./flight-suggest"
import {
  fetchFlightView,
  flightViewPath,
  flightViewTimes,
  type KnownOffsets,
  isOnwardOf,
  localDateAt,
  parseFlightViewAnswer,
  type FlightViewAnswer,
  type FlightViewFlight,
} from "./flightview"
import { normalizeAircraftType } from "@/lib/utils/parsers/shared/aircraft-type-map"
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

const sameNumber = (a: string, b: string) => normalizeFlightNumber(a) === normalizeFlightNumber(b)

const isFailure = (v: object): v is Fr24Result<never> => "ok" in v

async function flightSuggestRoute(query: Query): Promise<Fr24Result<LookupRoutes["flight/suggest"]>> {
  const list = await flightList(query)
  if (isFailure(list)) return list
  const suggestion = suggestFlight(list.flights, list.number, list.date, list.out)
  if (!suggestion) return { ok: false, status: 404, error: `No flight ${list.number} found` }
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
  // The trackers' list failed, or lists no such flight that day: the flight's
  // own record may still answer by itself.
  if (isFailure(list)) return list.status === 400 ? list : ((await recordOnlyGates(query)) ?? list)
  const row = pickFlightOnDate(list.flights, list.number, list.date, list.out)
  const flight = row && suggestFlight([row], list.number, list.date)
  if (!row || !flight) return (await recordOnlyGates(query)) ?? { ok: false, status: 404, error: `No flight ${list.number} on ${list.date}` }

  const code = (a: Fr24Flight["origin"]) => a?.iata || a?.icao || ""
  // The flight's own record (`flightview.ts`) — the gates, belt and block
  // times at EVERY airport, and the aeroplane's inbound flight — asked
  // alongside the trackers rather than before them, so it costs no time. It
  // replaced Changi's enquiry, which answered for a Singapore end only.
  const departureMs = row.scheduledDeparture ? Date.parse(row.scheduledDeparture) : NaN
  const recordPending = flightRecord(list.number, departureMs, row.origin, row.destination)
  // The flight our aeroplane goes on to: the record names only the inbound,
  // so the onward is the departure that names US as its inbound.
  const onwardPending = recordPending.then((rec) =>
    onwardFlight(list.number, departureMs, row, rec, query.onward === "1").catch(() => null),
  )
  // The flight-status page sometimes names a gate the record, the trackers and
  // the boards do not (the owner, Nov 2026) — asked only then.
  let statusPagePending: Promise<FlightTimesRecord | null> | null = null
  const statusPage = () => (statusPagePending ??= statusPageOf(list.number, departureMs, offsetMinutesOf(row.origin?.timezone, departureMs), code(row.origin)))
  const answer = async (dep: Fr24Flight | null, arr: Fr24Flight | null, source: FlightGates["source"], from: string) => {
    const [rec, onward] = await Promise.all([recordPending, onwardPending])
    const depGate = rec?.departure.gate || (dep?.origin?.gate ?? "")
    const arrGate = rec?.arrival.gate || (arr?.destination?.gate ?? "")
    // Asked too once it is due out, for its OUT and IN: the others give the
    // take-off and the landing (`live-times.ts`).
    const dueOut = departureMs <= Date.now()
    const trackerStatus = `${row.status} ${dep?.status ?? ""}`
    const fromStatus = !depGate || !arrGate || dueOut || rec?.status === "cancelled" || /cancel/i.test(trackerStatus) ? await statusPage() : null
    const departure = {
      airport: code(row.origin),
      gate: depGate || fromStatus?.departureGate || "",
      terminal: rec?.departure.terminal || (dep?.origin?.terminal ?? ""),
    }
    const arrival = {
      airport: code(row.destination),
      gate: arrGate || fromStatus?.arrivalGate || "",
      terminal: rec?.arrival.terminal || (arr?.destination?.terminal ?? ""),
      baggage: rec?.arrival.baggage || (arr?.destination?.baggage ?? "") || fromStatus?.baggage || "",
    }
    const into = query.inbound === "1" && !flight.registration ? await inboundByGate(row, departure.gate, departureMs) : null
    const fromRecord = !!(rec?.departure.gate || rec?.arrival.gate)
    const tracked = (k: keyof TrackerTimes) => (k.endsWith("Departure") ? dep : arr)?.[k] ?? row[k] ?? null
    const times = liveTimes(
      {
        estimatedDeparture: tracked("estimatedDeparture"),
        actualDeparture: tracked("actualDeparture"),
        estimatedArrival: tracked("estimatedArrival"),
        actualArrival: tracked("actualArrival"),
      },
      rec,
      fromStatus,
      Date.now(),
    )
    return {
      ok: true as const,
      status: 200,
      source: fromRecord ? "flight-record" : from,
      data: {
        flight: {
          ...flight,
          scheduledDeparture: rec?.departure.scheduled ?? flight.scheduledDeparture,
          scheduledArrival: rec?.arrival.scheduled ?? flight.scheduledArrival,
          typecode: flight.typecode || (rec?.aircraftType ? normalizeAircraftType(rec.aircraftType) : ""),
        },
        departure,
        arrival,
        source: fromRecord ? ("airport" as const) : source,
        inboundFlight: rec?.previousFlight?.flightNumber || (into ? normalizeFlightNumber(into.flightNumber) : ""),
        // The record names the flight and not its aeroplane: the gate's stays where they agree.
        ...(into && (!rec?.previousFlight || sameNumber(rec.previousFlight.flightNumber, into.flightNumber)) ? { inboundByGate: { gate: departure.gate, registration: into.registration, movement: movementOf(into) } } : {}),
        ...onwardFields(onward),
        times,
        ...(saysCancelled(trackerStatus, rec, fromStatus) ? { cancelled: true } : {}),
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
    // The trackers' boards could not be read — the flight's own record may
    // still have answered.
    if (!(await recordPending)) return { ok: false, status: 502, error: failure.error }
  }
  return answer(null, null, "none", list.source)
}

/** What a leg's onward flight adds to its gates. */
const onwardFields = (o: Onward | null) => ({
  onwardFlight: o?.flightNumber ?? "",
  onwardDeparture: o?.scheduledDeparture ?? null,
  ...(o?.expected ? { onwardExpected: o.expected } : {}),
})

/** The aeroplane at our departure gate, off the arrivals board there, while we have not left. */
async function inboundByGate(row: Fr24Flight, gate: string, departureMs: number): Promise<Fr24Flight | null> {
  const from = row.origin?.iata || row.origin?.icao
  if (!gate || !from || !Number.isFinite(departureMs) || row.actualDeparture || departureMs > Date.now() + BOARD_REACH_MS.ahead) return null
  const board = await callFr24Worker(
    "airport/schedule",
    { code: from, mode: "arrivals", limit: 100, timestamp: Math.floor(departureMs / 1000) - 4 * 3600 },
    STEP_TIMEOUT_MS,
  )
  return board.ok ? lastIntoGate(board.data.flights, { flightNumber: row.flightNumber, gate, typecode: row.typecode, departMs: departureMs }) : null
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
  const { inbound, next } = pickWhereabouts(
    list.data.flights,
    atMs,
    query.after ? { number: query.after, side: "after" } : query.before ? { number: query.before, side: "before" } : null,
  )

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
      // The board is in the order of the SCHEDULE: hours late, it is listed where it was due.
      { code: destination, mode: "arrivals", limit: 100, timestamp: Math.floor(Math.min(arrivalMs, Date.parse(inbound.scheduledArrival ?? arrival!)) / 1000) - 3600 },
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


/**
 * One flight's own record (`flightview.ts`), or null when it has none or
 * could not be asked: asked directly, and through the gateway Worker's
 * `/flight/view` when refused (as the tracking page is, by Vercel's servers).
 */
async function askFlightRecord(number: string, localDate: string, departure: string, known: KnownOffsets = {}): Promise<FlightViewFlight | null> {
  let answer: FlightViewAnswer
  try {
    answer = await fetchFlightView(number, localDate, departure, STEP_TIMEOUT_MS, undefined, known)
  } catch {
    if (!flightViewPath(number, localDate, departure)) return null
    const via = await callFr24Worker("flight/view", { number, date: localDate, ...(departure ? { dep: departure } : {}) }, STEP_TIMEOUT_MS)
    if (!via.ok) return null
    try {
      answer = parseFlightViewAnswer(JSON.parse(via.data.json), known)
    } catch {
      return null
    }
  }
  return answer.kind === "found" ? answer.flight : null
}

/**
 * The flight-status page's record of the flight scheduled out at `departureMs`,
 * within its reach; null where it has none or could not be asked.
 */
async function statusPageOf(number: string, departureMs: number, offsetMinutes: number | null, from: string): Promise<FlightTimesRecord | null> {
  if (!Number.isFinite(departureMs) || Math.abs(Date.now() - departureMs) > STATUS_PAGE_REACH_MS) return null
  const pages = await Promise.allSettled(candidateLocalDates(departureMs, offsetMinutes).map((d) => fetchFlightTimes(number, d, STEP_TIMEOUT_MS)))
  const records = pages.flatMap((p) => (p.status === "fulfilled" && p.value.kind === "found" ? [p.value.record] : []))
  return pickFlightTimes(records, departureMs, from)
}

/** The record for a list row: keyed on the LOCAL date of its departure at its origin. */
function flightRecord(number: string, departureMs: number, origin: Fr24Flight["origin"], destination: Fr24Flight["destination"]): Promise<FlightViewFlight | null> {
  if (!Number.isFinite(departureMs)) return Promise.resolve(null)
  const known = { departure: offsetMinutesOf(origin?.timezone, departureMs), arrival: offsetMinutesOf(destination?.timezone, departureMs) }
  return askFlightRecord(number, localDateAt(departureMs, known.departure), /^[A-Z]{3}$/.test(origin?.iata ?? "") ? origin!.iata : "", known).catch(() => null)
}

/** An onward flight leaves 20 minutes to 6 hours after we arrive — a turn, not a night stop. */
const ONWARD_WINDOW_MS = { from: 20 * 60_000, to: 6 * 3600_000 }
/** How many of the airline's departures in that window are asked whether we are their inbound. */
const ONWARD_CANDIDATES = 6

/** "TR288" → "TR289": the return an outbound pairs with — an even number plus one. */
export function returnOf(number: string): string | null {
  const m = /^([A-Z0-9]{2})0*(\d+)$/.exec(normalizeFlightNumber(number))
  if (!m) return null
  const n = Number(m[2])
  return n % 2 === 0 ? `${m[1]}${n + 1}` : null
}

type Onward = {
  flightNumber: string
  scheduledDeparture: string | null
  /** Not confirmed by any record yet: read off the gate (`gate-turn.ts`), or "" where it is the return ours pairs with. */
  expected?: { gate: string; to: SuggestedAirport | null; estimatedDeparture: string | null }
}

/**
 * The flight our aeroplane goes on to after ours: the departure from our
 * arrival airport whose record names OURS as its inbound. Asked of the return
 * an outbound pairs with (TR288 → TR289, on the day it lands and the next);
 * with `scanBoard`, also of the airline's departures from there 20 minutes to
 * 6 hours after we arrive, off the departures board — what a leg back into a
 * base needs, where no number pairs with ours. A record names its inbound
 * only once its flight is about to go, so until then the return leaving on a
 * turn's time, or what leaves the GATE we park at (`gate-turn.ts`), is given as
 * expected.
 */
type RowEnds = {
  typecode?: string
  origin: { iata?: string; timezone?: string } | null
  destination: { iata?: string; timezone?: string } | null
  scheduledArrival: string | null
}

async function onwardFlight(
  number: string,
  departureMs: number,
  row: RowEnds,
  rec: FlightViewFlight | null,
  scanBoard: boolean,
): Promise<Onward | null> {
  const there = row.destination?.iata || rec?.arrival.airport || ""
  if (!/^[A-Z]{3}$/.test(there) || !Number.isFinite(departureMs)) return null
  const ours = {
    flightNumber: number,
    departure: row.origin?.iata || rec?.departure.airport || "",
    date: localDateAt(departureMs, rec?.departure.offsetMinutes ?? offsetMinutesOf(row.origin?.timezone, departureMs)),
  }
  const arrivalIso = rec?.arrival.gateTime ?? rec?.arrival.estimated ?? rec?.arrival.scheduled ?? row.scheduledArrival
  const arrivalMs = arrivalIso ? Date.parse(arrivalIso) : NaN
  if (!Number.isFinite(arrivalMs)) return null
  const offsetThere = rec?.arrival.offsetMinutes ?? offsetMinutesOf(row.destination?.timezone, arrivalMs)
  const ask = (candidate: string, atMs: number) => askFlightRecord(candidate, localDateAt(atMs, offsetThere), there, { departure: offsetThere })
  const confirm = async (candidate: string, atMs: number): Promise<Onward | null> => {
    const found = await ask(candidate, atMs)
    return found && isOnwardOf(found, ours) ? { flightNumber: normalizeFlightNumber(candidate), scheduledDeparture: found.departure.scheduled } : null
  }

  const pair = returnOf(number)
  if (pair) {
    const sameDay = await ask(pair, arrivalMs)
    if (sameDay && isOnwardOf(sameDay, ours)) return { flightNumber: pair, scheduledDeparture: sameDay.departure.scheduled }
    const nextDay = await confirm(pair, arrivalMs + 86_400_000)
    if (nextDay) return nextDay
    // It names nobody yet, and leaves on a turn's time from where we land: our return.
    const ground = Date.parse(sameDay?.departure.scheduled ?? "") - arrivalMs
    if (sameDay && !sameDay.previousFlight && sameDay.status !== "cancelled" && ground >= ONWARD_WINDOW_MS.from && ground <= ONWARD_WINDOW_MS.to) {
      const home = sameDay.arrival.airport
      return {
        flightNumber: pair,
        scheduledDeparture: sameDay.departure.scheduled,
        expected: { gate: "", to: home ? { icao: "", iata: home, name: "" } : null, estimatedDeparture: sameDay.departure.estimated },
      }
    }
  }
  if (!scanBoard) return null

  // From our SCHEDULED arrival where we are late: the flight waiting for our
  // aeroplane is listed at its own time, which may have gone.
  const dueMs = row.scheduledArrival ? Math.min(Date.parse(row.scheduledArrival), arrivalMs) : arrivalMs
  const boardAt = (mode: "departures" | "arrivals", atMs: number) =>
    callFr24Worker("airport/schedule", { code: there, mode, limit: 100, timestamp: Math.floor(atMs / 1000) }, STEP_TIMEOUT_MS)
  const [board, arrivals] = await Promise.all([boardAt("departures", dueMs), boardAt("arrivals", dueMs - 3600_000)])
  if (!board.ok) return null
  if (arrivals.ok) {
    const own = findOnBoard(arrivals.data.flights, number, new Date(departureMs).toISOString())
    const gate = rec?.arrival.gate || own?.destination?.gate || ""
    const next = nextFromGate(board.data.flights, arrivals.data.flights, {
      flightNumber: number,
      gate,
      typecode: row.typecode || own?.typecode || "",
      arriveMs: arrivalMs,
      landed: !!(rec?.arrival.gateTime || own?.actualArrival),
    })
    if (next) {
      const sure = next.scheduledDeparture ? await confirm(next.flightNumber, Date.parse(next.scheduledDeparture)).catch(() => null) : null
      return (
        sure ?? {
          flightNumber: normalizeFlightNumber(next.flightNumber),
          scheduledDeparture: next.scheduledDeparture,
          expected: { gate, to: suggestedAirport(next.destination), estimatedDeparture: next.estimatedDeparture },
        }
      )
    }
  }
  const airline = normalizeFlightNumber(number).slice(0, 2)
  const seen = new Set([normalizeFlightNumber(number), pair && normalizeFlightNumber(pair)])
  const candidates = board.data.flights
    .map((f) => ({ number: normalizeFlightNumber(f.flightNumber || ""), at: f.scheduledDeparture ? Date.parse(f.scheduledDeparture) : NaN }))
    .filter((c) => c.number.startsWith(airline) && Number.isFinite(c.at) && c.at - arrivalMs >= ONWARD_WINDOW_MS.from && c.at - arrivalMs <= ONWARD_WINDOW_MS.to)
    .filter((c) => !seen.has(c.number) && (seen.add(c.number), true))
    .sort((a, b) => a.at - b.at)
    .slice(0, ONWARD_CANDIDATES)
  const confirmed = await Promise.all(candidates.map((c) => confirm(c.number, c.at).catch(() => null)))
  return confirmed.find(Boolean) ?? null
}

/**
 * `flight/gates` from the flight's own record alone — for when the trackers'
 * list failed or lists no such flight that day. Needs the scheduled OUT
 * (`out`, which the dashboard sends): the record is keyed on the local date,
 * so the UTC date and the days either side are asked and the record whose
 * schedule lies within 12 hours of it is taken. Null when there is none.
 */
async function recordOnlyGates(query: Query): Promise<Fr24Result<LookupRoutes["flight/gates"]> | null> {
  const number = (query.number || query.flight || "").trim()
  const date = (query.date || "").trim()
  const out = (query.out || "").trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(out)) return null
  const scheduledOutMs = Date.parse(`${date}T${out}:00Z`)
  const tz = offsetAsked(query)
  const dep = departureAsked(query)
  const found = await Promise.all(candidateLocalDates(scheduledOutMs, tz).map((d) => askFlightRecord(number, d, dep, { departure: tz })))
  let rec: FlightViewFlight | null = null
  let gap = 12 * 3600_000
  for (const f of found) {
    const at = f?.departure.scheduled ? Date.parse(f.departure.scheduled) : NaN
    if (f && Math.abs(at - scheduledOutMs) <= gap) {
      rec = f
      gap = Math.abs(at - scheduledOutMs)
    }
  }
  if (!rec) return null
  const departureMs = rec.departure.scheduled ? Date.parse(rec.departure.scheduled) : scheduledOutMs
  const onward = await onwardFlight(
    number,
    departureMs,
    { origin: { iata: rec.departure.airport }, destination: { iata: rec.arrival.airport }, scheduledArrival: rec.arrival.scheduled },
    rec,
    query.onward === "1",
  ).catch(() => null)
  const airport = (iata: string) => (iata ? { icao: "", iata, name: "" } : null)
  const page =
    departureMs <= Date.now() || rec.status === "cancelled"
      ? await statusPageOf(number, departureMs, rec.departure.offsetMinutes, rec.departure.airport)
      : null
  return {
    ok: true,
    status: 200,
    source: "flight-record",
    data: {
      flight: {
        flightNumber: normalizeFlightNumber(number),
        date,
        basis: "scheduled",
        basedOn: null,
        origin: airport(rec.departure.airport),
        destination: airport(rec.arrival.airport),
        scheduledDeparture: rec.departure.scheduled,
        scheduledArrival: rec.arrival.scheduled,
        registration: "",
        typecode: rec.aircraftType ? normalizeAircraftType(rec.aircraftType) : "",
        model: rec.aircraftName,
      },
      departure: { airport: rec.departure.airport, gate: rec.departure.gate, terminal: rec.departure.terminal },
      arrival: { airport: rec.arrival.airport, gate: rec.arrival.gate, terminal: rec.arrival.terminal, baggage: rec.arrival.baggage },
      source: rec.departure.gate || rec.arrival.gate ? "airport" : "none",
      inboundFlight: rec.previousFlight?.flightNumber ?? "",
      ...onwardFields(onward),
      times: liveTimes(null, rec, page, Date.now()),
      ...(saysCancelled("", rec, page) ? { cancelled: true } : {}),
    },
  }
}

/** `dep=`: the departure's IATA code; "" when not given. */
const departureAsked = (query: Query): string => (/^[A-Z]{3}$/i.test(query.dep || "") ? query.dep!.toUpperCase() : "")

/** `tz=`: the departure's UTC offset in minutes, as the logbook has it; null when not given. */
function offsetAsked(query: Query): number | null {
  const tz = query.tz ? Number(query.tz) : NaN
  return Number.isFinite(tz) ? tz : null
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

/** How far back the flight's own record is asked: it answered ten days back (measured), the logbook asks up to twelve. */
const RECORD_REACH_MS = 12.5 * 86_400_000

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
  const tz = offsetAsked(query)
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

  // The flight's own record: every time RECORDED, about ten days back.
  if (Date.now() - scheduledOutMs <= RECORD_REACH_MS) {
    const dep = departureAsked(query)
    const found = await Promise.all(candidateLocalDates(scheduledOutMs, tz).map((d) => askFlightRecord(number, d, dep, { departure: tz })))
    const record = pickFlightTimes(found.flatMap((f) => (f ? [flightViewTimes(f)] : [])), scheduledOutMs, query.dep)
    if (record) {
      sources.push("flight-record")
      status = mergeFlightTimes(status, record)
      if (status && (hasArrived(status) || status.status === "scheduled" || status.status === "cancelled")) {
        return { ok: true, status: 200, data: status, source: sources.join("+") }
      }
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
