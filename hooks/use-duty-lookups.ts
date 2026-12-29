"use client"

/**
 * The gates of every leg of one duty, and where the aeroplane for its next
 * new one is — the two things a pilot wants on the way in — in ONE cached answer
 * that the dashboard's duty band and the duty panel share.
 *
 * It asks only while `active` (the band: on screen, and the duty close
 * enough for either to be published — from 18 hours before its report to
 * while it runs): on arriving, deduplicated to once in five minutes, again
 * every quarter hour while it stays up, and on `refresh`. A hidden page asks
 * nothing, and coming back to it asks about the duty as it now stands rather
 * than showing a stale "nothing yet".
 *
 * The aeroplane asked after is the next one the pilot TAKES OVER
 * (`inboundLeg`), and what each one flies after they leave it (`onward`).
 * Nothing is stored: a gate is published late
 * and moves, and the aeroplane moves by the minute, so the answer lives in
 * SWR's memory only (`lookup:` keys, which a sync refresh does not touch) and
 * `refresh` reads it again.
 */

import { useCallback, useMemo } from "react"
import useSWR from "swr"
import { useHiddenPause, useRevalidateOnReturn } from "@/hooks/use-page-active"
import { useDeckFlights } from "@/hooks/data/use-flights"
import { lookup } from "@/lib/lookup/client"
import { normalizeFlightNumber, type FlightGates, type FlightTimesLive } from "@/lib/lookup/flight-suggest"
import { pairedInbound, withGateInbound } from "@/lib/lookup/aircraft-whereabouts"
import { whereaboutsAnswer, type WhereaboutsAnswer } from "@/hooks/use-aircraft-whereabouts"
import { dutyFlights, handsOver, inboundLeg, legArrivalIso, legDepartureIso, outboundOf, sameAeroplane } from "@/lib/utils/dashboard/duty-flights"
import { scheduledOutMs } from "@/lib/utils/flight-day"
import { retimedTo } from "@/lib/utils/dashboard/live-schedule"
import { estimateDutyIn, type DutyInEstimate } from "@/lib/utils/dashboard/estimated-in"
import { normalizeRegistration } from "@/lib/utils/string"
import type { FlightLog } from "@/types/entities/flight.types"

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

const NO_FLIGHTS: FlightLog[] = []

async function fetchDutyLookups(legs: FlightLog[]): Promise<DutyLookups> {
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
        onward: handsOver(legs, i),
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
          )
        : byPair
      : null,
    Promise.all(
      legs.map(async (f, i): Promise<[string, WhereaboutsAnswer] | null> => {
        const at = legArrivalIso(f)
        const reg = regAt(i)
        return handsOver(legs, i, regOf) && reg && at ? [f.id, await whereabouts(reg, at, { after: f.flightNumber })] : null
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
  const arrivalMs = w?.inbound?.arrival ? Date.parse(w.inbound.arrival) : NaN
  const inbound = lookups?.inboundFlightId && Number.isFinite(arrivalMs) ? { legId: lookups.inboundFlightId, arrivalMs } : null
  return estimateDutyIn(legs, live, inbound, nowMs)
}

const shiftDay = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

export function useDutyLookups(atMs: number | null, opts: { fast?: boolean } = {}) {
  const { flights } = useDeckFlights()
  const legs = useMemo(() => (atMs === null ? NO_FLIGHTS : dutyFlights(flights ?? NO_FLIGHTS, atMs)), [flights, atMs])
  // The key names what is asked, so a leg renumbered, re-tailed or pushed
  // back (the inbound moves to the next leg) asks again. A hidden page asks
  // nothing: the lookup is PAUSED there (`useHiddenPause`), its answer kept.
  const pause = useHiddenPause()
  const key =
    legs.length > 0
      ? `lookup:duty:${legs
          .map(
            (f) =>
              `${normalizeFlightNumber(f.flightNumber || "")}|${f.date}|${f.scheduledOut || ""}|${normalizeRegistration(f.aircraftReg || "")}|${f.outTime ? "off" : ""}`
          )
          .join(",")}`
      : null
  const { data, isValidating, mutate } = useSWR(key, () => fetchDutyLookups(legs), {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    dedupingInterval: (opts.fast ? 2 : 5) * 60_000,
    // A gate is published late: ask again every quarter hour while on screen —
    // every five minutes within three hours of the duty and on it, where a
    // delay (the estimated IN, `FlightGates.times`) moves by the minute.
    refreshInterval: (opts.fast ? 5 : 15) * 60_000,
    ...pause.swr,
  })
  useRevalidateOnReturn(pause, mutate, (opts.fast ? 5 : 15) * 60_000)
  const refresh = useCallback(() => void mutate(), [mutate])
  return {
    legs,
    lookups: data ?? null,
    loading: isValidating,
    refresh,
  }
}
