/**
 * Where an aeroplane is, relative to a flight it is about to operate — read
 * off its registration's flight list (the Worker's `/aircraft/flights`, newest
 * first, the day's assigned flights included).
 *
 *   inbound  the last flight it DEPARTS on before `at` (our departure): has it
 *            landed, is it in the air, or has it not left yet — and at which
 *            gate it arrives, which is usually where the crew joins it
 *   next     the flight after that one — normally ours; for a leg being
 *            planned (`at` = the previous leg's arrival) the one it flies next
 *
 * The list holds a flight only once it is GOING (27 Dec 2026): what comes
 * between the last one on it and ours is not known, so "landed" may be at an
 * outstation, or before two more sectors. `standingOf` says which.
 *
 * Where our own flight is on the list it is what is counted from, not `at`: by
 * the clock alone, a leg three hours late was the "next" flight after itself.
 *
 * Pure, so the door (Edge) and the tests share it; the gate is added by the
 * composite route, which asks the live flight or the arrivals board.
 */

import type { Fr24Flight } from "@/lib/fr24/types"
import { formatZulu } from "@/lib/utils/tz-format"
import { normalizeRegistration } from "@/lib/utils/string"
import { normalizeFlightNumber, suggestedAirport, type FlightGates, type SuggestedAirport } from "./flight-suggest"
import { TAXI_IN_MIN } from "./taxi"
import { ICAO_CODES, type AirportCodes } from "@/lib/airports/airport-codes"

export interface AircraftMovement {
  flightNumber: string
  origin: SuggestedAirport | null
  destination: SuggestedAirport | null
  scheduledDeparture: string | null
  scheduledArrival: string | null
  /** When a source now has it leaving, where it says so. */
  estimatedDeparture?: string | null
  actualDeparture: string | null
  actualArrival: string | null
  estimatedArrival: string | null
  /** Landed (an actual arrival), airborne (an actual departure), or not yet left. */
  status: "landed" | "airborne" | "scheduled"
  /** The arrival time that matters: actual once landed, the estimate once airborne, else the schedule moved by its estimated departure. */
  arrival: string | null
}

export interface AircraftWhereabouts {
  registration: string
  typecode: string
  /** The instant the question was asked about (ISO UTC). */
  at: string
  inbound: (AircraftMovement & { arrivalGate: string; arrivalTerminal: string }) | null
  next: AircraftMovement | null
}

/** When a flight left or leaves: actual, then estimated, then scheduled. */
export function departureMs(f: Fr24Flight): number | null {
  const iso = f.actualDeparture ?? f.estimatedDeparture ?? f.scheduledDeparture
  return iso ? Date.parse(iso) : null
}

/**
 * When a flight arrives. Not yet left, a source's arrival is its guess at the
 * flying time (`estimated-in.ts`): what says it is late is its DEPARTURE, so
 * the schedule is moved by that.
 */
function arrivalOf(
  f: Pick<Fr24Flight, "actualArrival" | "actualDeparture" | "scheduledArrival" | "estimatedArrival" | "estimatedDeparture" | "scheduledDeparture"> & { live?: boolean },
): string | null {
  if (f.actualArrival) return f.actualArrival
  if (f.actualDeparture || f.live || !f.scheduledArrival) return f.estimatedArrival ?? f.scheduledArrival
  const late = f.estimatedDeparture && f.scheduledDeparture ? Date.parse(f.estimatedDeparture) - Date.parse(f.scheduledDeparture) : 0
  return late > 0 ? new Date(Date.parse(f.scheduledArrival) + late).toISOString() : f.scheduledArrival
}

export function movementOf(f: Fr24Flight): AircraftMovement {
  const status = f.actualArrival ? "landed" : f.actualDeparture || f.live ? "airborne" : "scheduled"
  return {
    flightNumber: f.flightNumber,
    origin: suggestedAirport(f.origin),
    destination: suggestedAirport(f.destination),
    scheduledDeparture: f.scheduledDeparture,
    scheduledArrival: f.scheduledArrival,
    estimatedDeparture: f.estimatedDeparture,
    actualDeparture: f.actualDeparture,
    actualArrival: f.actualArrival,
    estimatedArrival: f.estimatedArrival,
    status,
    arrival: arrivalOf(f),
  }
}

/**
 * When the aeroplane is DOWN: its landing, the estimate of one in the air, else
 * its schedule in, which is at the stand, less the taxi.
 */
export function landingMsOf(m: AircraftMovement | null | undefined): number | null {
  const iso = m && (m.actualArrival ?? (m.status === "airborne" ? m.estimatedArrival : null))
  const ms = Date.parse(iso || m?.arrival || "")
  return Number.isFinite(ms) ? ms - (iso ? 0 : TAXI_IN_MIN * 60_000) : null
}

/**
 * Twenty minutes before `at`: a departure inside it is the flight AT `at`
 * (ours, pushing back a little early), not the one bringing the aeroplane in.
 */
const OWN_FLIGHT_MARGIN_MS = 20 * 60_000

/** Our own flight: the aeroplane BEFORE it (what brings it to us), or AFTER it (what takes it on). */
export interface OwnFlight {
  number: string
  side: "before" | "after"
}

/** Our flight's row is within this of the instant asked about, however late it runs. */
const OWN_FLIGHT_REACH_MS = 12 * 3600_000

/** The inbound flight's row and the one after it, out of the registration's list. A cancelled flight moves no aeroplane. */
export function pickWhereabouts(flights: Fr24Flight[], atMs: number, own?: OwnFlight | null): { inbound: Fr24Flight | null; next: Fr24Flight | null } {
  const ours = own ? normalizeFlightNumber(own.number) : ""
  const dated = flights
    .filter((f) => !/cancel/i.test(f.status) || !!f.actualDeparture)
    .map((f) => ({ f, dep: departureMs(f) }))
    .filter((x): x is { f: Fr24Flight; dep: number } => x.dep !== null)
    .sort((a, b) => a.dep - b.dep)
  if (own && ours) {
    let at = -1
    dated.forEach((x, k) => {
      if (normalizeFlightNumber(x.f.flightNumber) !== ours || Math.abs(x.dep - atMs) > OWN_FLIGHT_REACH_MS) return
      if (at < 0 || Math.abs(x.dep - atMs) < Math.abs(dated[at].dep - atMs)) at = k
    })
    if (at >= 0) {
      const from = own.side === "before" ? at - 1 : at
      return { inbound: dated[from]?.f ?? null, next: dated[from + 1]?.f ?? null }
    }
  }
  let i = -1
  for (let k = 0; k < dated.length; k++) if (dated[k].dep <= atMs - OWN_FLIGHT_MARGIN_MS) i = k
  return { inbound: i >= 0 ? dated[i].f : null, next: dated[i + 1]?.f ?? null }
}

/** The least it takes to fly out of here and back: two hour-long sectors and their turns. */
export const ROUND_TRIP_MS = 4 * 3600_000

const sameAirport = (a: SuggestedAirport | null, b: { icao?: string; iata?: string }) => (!!a?.icao && a.icao === b.icao) || (!!a?.iata && a.iata === b.iata)

/**
 * Whether the last flight on the aeroplane's list is the one that brings it to
 * US: `ours`; `away`, it goes to another airport and has to come from there; or
 * `maybe`, it is here with time to fly out and back before we leave.
 */
export function standingOf(
  m: AircraftMovement & { arrivalGate?: string },
  q: { dep: { icao?: string; iata?: string }; depGate?: string; offMs: number | null; nowMs: number },
): "ours" | "away" | "maybe" {
  if (m.destination && !sameAirport(m.destination, q.dep)) return "away"
  if (m.arrivalGate && q.depGate && m.arrivalGate === q.depGate) return "ours"
  if (q.offMs === null) return "ours"
  const free = Math.max(q.nowMs, m.arrival ? Date.parse(m.arrival) : 0)
  return q.offMs - free >= ROUND_TRIP_MS ? "maybe" : "ours"
}

/**
 * The flight coming onto OUR gate in place of the last on the list, where it is
 * the same aeroplane: by its registration, or, not named yet, leaving from
 * where the list last has ours.
 */
export function withGateInbound(w: AircraftWhereabouts, onto: { gate: string; registration: string; movement: AircraftMovement } | undefined): AircraftWhereabouts {
  const m = onto?.movement
  if (!onto || !m || (w.inbound && normalizeFlightNumber(w.inbound.flightNumber) === normalizeFlightNumber(m.flightNumber))) return w
  const same = onto.registration
    ? normalizeRegistration(onto.registration) === normalizeRegistration(w.registration)
    : !!m.origin && !!w.inbound?.destination && sameAirport(w.inbound.destination, m.origin)
  return same ? { ...w, inbound: { ...m, arrivalGate: onto.gate, arrivalTerminal: "" } } : w
}

/** Between the outbound's schedule in and the return's out on one aeroplane: a turn, not a night stop. */
const PAIR_GROUND_MS = { from: 20 * 60_000, to: 6 * 3600_000 }

/**
 * The flight OUT that the pilot's return pairs with (TR134, for a crew taking
 * TR135 over on a layover), off its own gates answer: the aeroplane they wait
 * for all day, which nothing names until it has left. It is on time or not
 * hours before that, and its gate names the aeroplane (`inboundByGate`: TR289
 * onto D35 is the 9V-TNH that flies TR134). Expected, never known. Null where it goes
 * somewhere else, does not land on a turn's time before ours, or is cancelled.
 */
export function pairedInbound(
  g: FlightGates,
  ours: { dep: { icao?: string; iata?: string }; offMs: number | null },
): { gate: string; registration: string; movement: AircraftMovement } | null {
  const f = g.flight
  const dueIn = f.scheduledArrival ? Date.parse(f.scheduledArrival) : NaN
  if (g.cancelled || f.basis !== "scheduled" || ours.offMs === null || !sameAirport(f.destination, ours.dep)) return null
  const ground = ours.offMs - dueIn
  if (!(ground >= PAIR_GROUND_MS.from && ground <= PAIR_GROUND_MS.to)) return null
  const t = g.times
  const seen = {
    scheduledDeparture: f.scheduledDeparture,
    scheduledArrival: f.scheduledArrival,
    estimatedDeparture: t?.estimatedDeparture ?? null,
    actualDeparture: t?.actualDeparture ?? t?.takeOff ?? null,
    actualArrival: t?.landing ?? t?.actualArrival ?? null,
    estimatedArrival: t?.estimatedArrival ?? null,
  }
  return {
    gate: "",
    registration: f.registration || g.inboundByGate?.registration || "",
    movement: {
      flightNumber: f.flightNumber,
      origin: f.origin,
      destination: f.destination,
      ...seen,
      status: seen.actualArrival ? "landed" : seen.actualDeparture ? "airborne" : "scheduled",
      arrival: arrivalOf(seen),
    },
  }
}

/** "30m", "1h 05m". */
function span(ms: number): string {
  const minutes = Math.round(Math.abs(ms) / 60_000)
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
}

/**
 * How a clock is written — the caller's, so a line on the Flight Deck reads in
 * the pilot's own (Zulu or local, 12 or 24 hours) like the times beside it.
 * "Landed 03:00Z" sat under a leg written "11:05 AM" (Dec 2026 audit).
 */
type ClockOf = (ms: number) => string

/**
 * The inbound flight in two lines, relative to `nowMs` — what it is doing, and
 * which flight it is with its own STD and arrival gate (the owner: the gate
 * means little without the flight it belongs to):
 *
 *   Landed 03:00Z · 30m ago          TR289 from DPS · STD 00:10Z · Gate D41
 *   Landing 03:00Z · in 30m          TR289 from DPS · STD 00:10Z · Gate D41
 *   Due 03:00Z · not departed yet    TR289 from DPS · STD 00:10Z
 *
 * The parts are returned too, for a caller that lays them out itself.
 */
export function whereaboutsLines(
  w: AircraftWhereabouts,
  nowMs: number,
  clock: ClockOf = formatZulu,
  opts: { gate?: boolean; code?: AirportCodes["short"]; away?: boolean } = {}
): { primary: string; secondary: string; flight: string; std: string; gate: string } | null {
  const inbound = w.inbound
  if (!inbound) return null
  const at = inbound.arrival ? Date.parse(inbound.arrival) : null
  const arrives = at !== null ? clock(at) : "time unknown"
  const there = opts.away && inbound.destination ? (opts.code ?? ICAO_CODES.short)(inbound.destination.icao, inbound.destination.iata) : ""
  const primary = there
    ? inbound.status === "landed"
      ? `At ${there}, landed ${arrives}`
      : inbound.status === "airborne"
        ? `In the air to ${there}, lands ${arrives}`
        : `Going to ${there}, not departed yet`
    : inbound.status === "landed"
      ? `Landed ${arrives}${at !== null ? ` · ${span(nowMs - at)} ago` : ""}`
      : inbound.status === "airborne"
        ? at !== null && at < nowMs
          ? `Landing ${arrives} · due now`
          : `Landing ${arrives}${at !== null ? ` · in ${span(at - nowMs)}` : ""}`
        : `Due ${arrives} · not departed yet`
  const from = inbound.origin ? ` from ${(opts.code ?? ICAO_CODES.short)(inbound.origin.icao, inbound.origin.iata)}` : ""
  const flight = `${inbound.flightNumber || "Flight"}${from}`
  const std = inbound.scheduledDeparture ? `STD ${clock(Date.parse(inbound.scheduledDeparture))}` : ""
  // The gate alone (the owner, Nov 2026: "remove all terminal … gate number is good enough").
  const gate = opts.gate === false || !inbound.arrivalGate ? "" : `Gate ${inbound.arrivalGate}`
  return { primary, secondary: [flight, std, gate].filter(Boolean).join(" · "), flight, std, gate }
}

/** The next crew reports at the aircraft an hour before its scheduled off (the owner's rule). */
export const NEXT_CREW_BEFORE_MS = 3600_000

/**
 * The flight that takes the aeroplane OVER after ours (the owner, Nov 2026:
 * to init the MCDU for them, and to know when their crew reports at the
 * aircraft — its STD less an hour — which decides whether to secure it):
 *
 *   TR290 to DPS · STD 06:30Z · crew 05:30Z
 *
 * Running late itself (ours brought it in late), its crew comes by the time it
 * now leaves: four hours down, "crew 1655Z" was four hours gone.
 *
 * Null when the list has no flight after ours.
 */
export function onwardLines(
  next: Pick<AircraftMovement, "flightNumber" | "destination" | "scheduledDeparture" | "estimatedDeparture"> | null,
  clock: ClockOf = formatZulu,
  code: AirportCodes["short"] = ICAO_CODES.short,
): { flight: string; std: string; crew: string; line: string } | null {
  if (!next || !next.flightNumber) return null
  const to = next.destination ? ` to ${code(next.destination.icao, next.destination.iata)}` : ""
  const stdMs = next.scheduledDeparture ? Date.parse(next.scheduledDeparture) : NaN
  const flight = `${next.flightNumber}${to}`
  const estMs = next.estimatedDeparture ? Date.parse(next.estimatedDeparture) : NaN
  const late = Number.isFinite(estMs) && !(estMs - stdMs < 10 * 60_000)
  const leavesMs = late ? estMs : stdMs
  const std = [Number.isFinite(stdMs) && `STD ${clock(stdMs)}`, late && `now ${clock(estMs)}`].filter(Boolean).join(" · ")
  const crew = Number.isFinite(leavesMs) ? `crew ${clock(leavesMs - NEXT_CREW_BEFORE_MS)}` : ""
  return { flight, std, crew, line: [flight, std, crew].filter(Boolean).join(" · ") }
}
