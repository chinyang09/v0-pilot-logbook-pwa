/**
 * Where a duty's aeroplanes are, and its gates, worked out of several lookups:
 * the Flight Deck's (`use-duty-lookups.ts`) and, from the server with the app
 * closed, the "aircraft not landed" notification's (`lib/alerts/server.ts`).
 * ONE reading, so what the notification says is what the deck shows.
 */

import type { Fr24Result } from "@/lib/fr24/types"
import type { LookupRoute, LookupRoutes } from "@/lib/lookup/types"
import { normalizeFlightNumber, type FlightGates, type FlightTimesLive } from "@/lib/lookup/flight-suggest"
import { landingMsOf, pairedInbound, withGateInbound, type AircraftWhereabouts } from "@/lib/lookup/aircraft-whereabouts"
import { handsOver, inboundLeg, legArrivalIso, legDepartureIso, outboundOf, sameAeroplane } from "@/lib/utils/dashboard/duty-flights"
import { scheduledOutMs } from "@/lib/utils/flight-day"
import { retimedTo } from "@/lib/utils/dashboard/live-schedule"
import { estimateDutyIn, type DutyInEstimate } from "@/lib/utils/dashboard/estimated-in"
import type { FlightLog } from "@/types/entities/flight.types"

type Get = <R extends LookupRoute>(route: R, params: Record<string, string | number | undefined>, signal?: AbortSignal) => Promise<Fr24Result<LookupRoutes[R]>>

/** The three questions, through the browser's door or the server's hand-off. */
export const flightAsks = (get: Get) => ({
  flightSuggest: (number: string, date: string, out?: string, signal?: AbortSignal) => get("flight/suggest", { number, date, out }, signal),
  flightGates: (
    q: { number: string; date: string; out?: string; dep?: string; tz?: number; onward?: boolean; inbound?: boolean },
    signal?: AbortSignal,
  ) => get("flight/gates", { ...q, tz: q.tz === undefined ? undefined : String(q.tz), onward: q.onward ? "1" : undefined, inbound: q.inbound ? "1" : undefined }, signal),
  aircraftWhereabouts: (reg: string, at?: string, own: { before?: string; after?: string } = {}, signal?: AbortSignal) =>
    get("aircraft/whereabouts", { reg, at, before: own.before || undefined, after: own.after || undefined }, signal),
})
export type FlightAsks = ReturnType<typeof flightAsks>

/** A whereabouts answer as it is shown: found, nothing found (404), or not asked (anything else). */
export type WhereaboutsAnswer =
  | { status: "done"; whereabouts: AircraftWhereabouts; checkedAt: number }
  | { status: "missing" }
  | { status: "failed" }

/** The answer kept with the instant it landed, so "30m ago" is said relative to the check. */
export function whereaboutsAnswer(answer: Fr24Result<AircraftWhereabouts>): WhereaboutsAnswer {
  if (answer.ok) return { status: "done", whereabouts: answer.data, checkedAt: Date.now() }
  return { status: answer.status === 404 ? "missing" : "failed" }
}

export type GateState = { status: "done"; gates: FlightGates } | { status: "missing" } | { status: "failed" }
export interface DutyLookups {
  /** By flight id; a leg with no flight number is absent. */
  gates: Record<string, GateState>
  /** The aeroplane before `inboundFlightId` departs, or null when no leg names one. */
  inbound: WhereaboutsAnswer | null
  inboundRegistration: string
  inboundFlightId: string | null
  /**
   * Where the aeroplane goes after the pilot leaves it, by the id of the leg
   * they leave it after (`handsOver`: the duty's last, or the one before a
   * change of aeroplane) — its `next` is the flight that takes it over (the
   * owner: to init the MCDU for that crew and to know when they report at the
   * aircraft, its STD less an hour, which decides whether to secure it).
   */
  onward: Record<string, WhereaboutsAnswer>
  /**
   * The aeroplane a leg the logbook has no registration for is flying, found
   * through a CONNECTING flight (the owner, Nov 2026: "we already know the
   * connecting flight TR537, we can do a lookup on TR537 aircraft in use"):
   * the flight that brings it in or takes it on, as the airport's rotation
   * names them, asked for its registration on the day. Those names come late:
   * before, the aeroplane is read off our departure gate (`gate`). By flight id.
   */
  viaConnection?: Record<string, { registration: string; via: string; gate?: string }>
}

export async function fetchDutyLookups(legs: FlightLog[], lookup: FlightAsks, opts: { onward?: boolean } = {}): Promise<DutyLookups> {
  const wantsOnward = opts.onward !== false
  // 1. Every leg's gates — whose flight carries the registration assigned to
  //    it on the day, where a source has it.
  const gateAnswers = await Promise.all(
    legs.map(async (f, i): Promise<[string, GateState] | null> => {
      if (normalizeFlightNumber(f.flightNumber || "").length < 3 || !f.date) return null
      // Where the pilot leaves the aeroplane, its onward flight is looked for among the departures after it.
      const answer = await lookup.flightGates({
        number: f.flightNumber,
        date: f.date,
        out: f.scheduledOut || undefined,
        dep: f.departureIata || undefined,
        tz: Number.isFinite(f.departureTimezone) ? Math.round(f.departureTimezone * 60) : undefined,
        onward: wantsOnward && handsOver(legs, i),
        // An aeroplane the pilot takes over: the one parked at our departure gate, named or not.
        inbound: !f.outTime && (i === 0 || sameAeroplane(legs[i - 1], f) === false),
      })
      return [f.id, answer.ok ? { status: "done", gates: answer.data } : { status: answer.status === 404 ? "missing" : "failed" }]
    }),
  )
  const gates: Record<string, GateState> = Object.fromEntries(gateAnswers.filter((e): e is [string, GateState] => !!e))
  // 1b. The way home from a layover, nothing naming its aeroplane yet: the
  //     flight out it pairs with, which brings it (`pairedInbound`).
  await Promise.all(
    legs.map(async (f, i) => {
      const g = gates[f.id]
      const pair = outboundOf(normalizeFlightNumber(f.flightNumber || ""))
      if (!pair || g?.status !== "done" || g.gates.inboundFlight || g.gates.inboundByGate) return
      if (f.outTime || g.gates.times?.actualDeparture || g.gates.times?.takeOff || (i > 0 && sameAeroplane(legs[i - 1], f) !== false)) return
      const ours = { dep: { icao: f.departureIcao, iata: f.departureIata }, offMs: scheduledOutMs(f) }
      for (const date of [f.date, shiftDay(f.date, -1)]) {
        const answer = await lookup.flightGates({ number: pair, date, inbound: true })
        const into = answer.ok ? pairedInbound(answer.data, ours) : null
        if (!into) continue
        gates[f.id] = { status: "done", gates: { ...g.gates, inboundFlight: pair, inboundByGate: into } }
        return
      }
    }),
  )
  const known = (f: FlightLog) => {
    const g = gates[f.id]
    return f.aircraftReg || (g?.status === "done" ? g.gates.flight.registration : "") || ""
  }

  // 2. A leg still without one: the flights its aeroplane connects with — the
  //    one bringing it in and the one taking it on, as the flight's own record
  //    names them — asked for THEIR registration (the same aeroplane).
  const viaConnection: Record<string, { registration: string; via: string; gate?: string }> = {}
  await Promise.all(
    legs.map(async (f) => {
      if (known(f)) return
      const g = gates[f.id]
      if (g?.status !== "done") return
      const ours = normalizeFlightNumber(f.flightNumber || "")
      const gate = g.gates.inboundByGate
      if (gate?.registration) {
        viaConnection[f.id] = { registration: gate.registration, via: g.gates.inboundFlight ?? "", gate: gate.gate }
        return
      }
      // The inbound flies the same day or the day before; the onward the same day or the next.
      // And a step further back (the owner: "we can even do a further
      // traceback"): an inbound RETURN (an odd number, TR537) is flown by the
      // aeroplane of its OUTBOUND (TR536), assigned earlier.
      const candidates = [
        { number: g.gates.inboundFlight, dates: [f.date, shiftDay(f.date, -1)] },
        { number: outboundOf(g.gates.inboundFlight), dates: [f.date, shiftDay(f.date, -1)] },
        { number: g.gates.onwardFlight, dates: [f.date, shiftDay(f.date, 1)] },
      ].filter((c): c is { number: string; dates: string[] } => !!c.number && normalizeFlightNumber(c.number) !== ours)
      for (const { number, dates } of candidates) {
        for (const date of dates) {
          const answer = await lookup.flightSuggest(number, date)
          const reg = answer.ok && answer.data.basis === "scheduled" ? answer.data.registration : ""
          if (reg) {
            viaConnection[f.id] = { registration: reg, via: number }
            return
          }
        }
      }
    }),
  )
  const regOf = (f: FlightLog | null | undefined) => (f ? known(f) || viaConnection[f.id]?.registration || "" : "")

  // 3. Where the next aeroplane to take over is, and what each one flies after us.
  const gone = (f: FlightLog) => {
    const g = gates[f.id]
    return g?.status === "done" && !!(g.gates.times?.actualDeparture || g.gates.times?.takeOff)
  }
  // No aeroplane named, but the flight that brings it is: that is the inbound.
  const bringing = (f: FlightLog) => {
    const g = gates[f.id]
    return !regOf(f) && !f.outTime && !gone(f) && g?.status === "done" && g.gates.inboundByGate?.gate === "" ? g.gates.inboundByGate : null
  }
  const first = inboundLeg(legs, regOf, gone) ?? legs.find(bringing) ?? null
  const firstReg = regOf(first)
  // Its list has only flights that have gone: the one coming onto our gate is ahead of it.
  const onto = first && gates[first.id]?.status === "done" ? (gates[first.id] as { gates: FlightGates }).gates.inboundByGate : undefined
  const byPair: WhereaboutsAnswer | null =
    onto?.gate === ""
      ? {
          status: "done",
          checkedAt: Date.now(),
          whereabouts: { registration: onto.registration, typecode: "", at: new Date().toISOString(), inbound: { ...onto.movement, arrivalGate: "", arrivalTerminal: "" }, next: null },
        }
      : null
  const whereabouts = (reg: string, at: string | null, own: { before?: string; after?: string }) =>
    lookup.aircraftWhereabouts(reg, at ?? undefined, own).then(whereaboutsAnswer)
  // A leg with no aeroplane named yet is flown on the one before it.
  const regAt = (i: number): string => (i < 0 ? "" : regOf(legs[i]) || regAt(i - 1))
  const [inbound, onward] = await Promise.all([
    first
      ? firstReg
        ? whereabouts(firstReg, legDepartureIso(first), { before: first.flightNumber }).then((a) =>
            a.status === "done" ? { ...a, whereabouts: withGateInbound(a.whereabouts, onto) } : (byPair ?? a),
          ).then((a) => seenDown(a, lookup))
        : byPair
      : null,
    Promise.all(
      legs.map(async (f, i): Promise<[string, WhereaboutsAnswer] | null> => {
        const at = legArrivalIso(f)
        const reg = regAt(i)
        return wantsOnward && handsOver(legs, i, regOf) && reg && at ? [f.id, await whereabouts(reg, at, { after: f.flightNumber })] : null
      }),
    ),
  ])
  return {
    gates,
    inbound,
    inboundRegistration: firstReg,
    inboundFlightId: first?.id ?? null,
    onward: Object.fromEntries(onward.filter((e): e is [string, WhereaboutsAnswer] => !!e)),
    viaConnection,
  }
}

/** The aeroplane's list says it lands within this: its flight's own record is asked too. */
const NEARLY_DOWN_MS = 10 * 60_000

/**
 * The list is minutes behind on a landing: TR119, down at 0650Z on 31 Dec 26 by
 * its own record, was still in the air on it at 0653. So as it comes in, or once
 * its time has gone by, the record is asked as well.
 */
export async function seenDown(a: WhereaboutsAnswer, lookup: FlightAsks): Promise<WhereaboutsAnswer> {
  const m = a.status === "done" ? a.whereabouts.inbound : null
  const due = landingMsOf(m)
  if (a.status !== "done" || !m?.scheduledDeparture || m.status !== "airborne" || due === null || due - Date.now() > NEARLY_DOWN_MS) return a
  const own = await lookup.flightGates({ number: m.flightNumber, date: m.scheduledDeparture.slice(0, 10), out: m.scheduledDeparture.slice(11, 16), dep: m.origin?.iata || undefined })
  const down = own.ok ? (own.data.times?.landing ?? own.data.times?.actualArrival) : null
  return down ? { ...a, whereabouts: { ...a.whereabouts, inbound: { ...m, status: "landed", actualArrival: down, arrival: down } } } : a
}

/**
 * When each leg is now expected, and the duty's last IN: the logbook's times,
 * the sources' live ones, and the aeroplane coming in for the next leg to fly
 * (`estimateDutyIn`). `nowMs` only for the duty in progress.
 */
export function dutyEstimate(legs: readonly FlightLog[], lookups: DutyLookups | null, nowMs: number | null): DutyInEstimate | null {
  const live: Record<string, FlightTimesLive | null> = {}
  for (const f of legs) {
    const g = lookups?.gates[f.id]
    if (g?.status !== "done" || !g.gates.times) continue
    // Retimed since the roster: the live schedule is when it leaves.
    const retimed = g.gates.times.estimatedDeparture ? null : retimedTo(f, g.gates)?.dep
    live[f.id] = retimed ? { ...g.gates.times, estimatedDeparture: new Date(retimed.ofp).toISOString() } : g.gates.times
  }
  const w = lookups?.inbound?.status === "done" ? lookups.inbound.whereabouts : null
  const landMs = landingMsOf(w?.inbound)
  const inbound = lookups?.inboundFlightId && landMs !== null ? { legId: lookups.inboundFlightId, landMs } : null
  return estimateDutyIn(legs, live, inbound, nowMs)
}

const shiftDay = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
