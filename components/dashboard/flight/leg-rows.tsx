"use client"

/** A leg's rows in the card's table, and the way into its entry. */

import { formatDutyClock } from "@/lib/utils/dashboard/duty-status"
import type { FlightBrief } from "./model"
import { arrivalLocal, reportLocal } from "./report-local"
import { sameFlightNumber } from "@/lib/utils/roster/flight-number"
import { MIN_TURN_MIN } from "@/lib/utils/dashboard/turn"
import { scheduledOutMs } from "@/lib/utils/flight-day"
import { ChevronRight } from "lucide-react"
import type { CardRow } from "./card-table"
import { legLine, legAircraft, landingOf, reportOf, inboundOf, legGone, onwardOf, turnBefore } from "./leg-facts"

/**
 * Leg `i` in the flights CARD, in the order it runs (the owner, Nov 2026:
 * "a revamp on the contents between the timeline and crew. No repetition.
 * Content from widget move to position"): the route and number as the tile
 * has them, then a table — the inbound aeroplane, our aeroplane, the
 * departure gate, the OUT and IN where they are not the schedule (actual, or
 * the live estimate), the arrival gate, the block, the flight after ours —
 * each of the tile's lines flying into its row. Nothing the number line says
 * is said again.
 */
/**
 * Leg `i` in the flights CARD, in the order it runs: the inbound aeroplane,
 * our aeroplane, the departure gate, OUT and IN (the schedule until recorded,
 * then the recorded time with its "(+0:33)"), the arrival gate, the flight
 * after ours. No estimates, no block, no terminals (the owner, Nov 2026).
 */
export function legRows(brief: FlightBrief, i: number): CardRow[] {
  const { duty } = brief
  const f = duty.legs[i]
  const t = duty.times[i]
  const flown = !!f.inTime
  const g = duty.lookups?.gates[f.id]
  const gates = g?.status === "done" ? g.gates : null
  const line = legLine(brief, i)
  const ac = legAircraft(brief, i)
  const rows: CardRow[] = []
  // The duty's REPORT, on its first leg — first, as the day runs: when, and
  // how long before the STD.
  // In the air, the landing: on the clock and day there, as the cabin is told.
  const lands = landingOf(brief, i)
  if (lands) {
    rows.push({ label: "Landing", value: brief.clock(lands.ms), sub: arrivalLocal(brief, i, lands.ms) ?? undefined, morph: `fl-lands-${i}`, at: lands.ms })
  }
  const report = reportOf(brief, i)
  if (report && !lands) {
    const std = scheduledOutMs(f) ?? t?.departMs ?? null
    const before = std !== null ? Math.round((std - report.ms) / 60_000) : null
    rows.push({
      label: "Report",
      value: brief.clock(report.ms),
      // Where the pilot's clock is not the station's, its clock and day: the
      // alarm is set by those, and the STD two lines up says how long before.
      sub: reportLocal(brief, report.ms) ?? (before !== null && before > 0 ? `${formatDutyClock(before)} before STD` : undefined),
      morph: "fl-report",
      at: report.ms,
    })
  }
  // The aeroplane coming in, on the leg the pilot takes it over for. Its
  // arrival gate rides in the line (`legLine`) unless it is our departure gate.
  const w = inboundOf(brief, i)
  const prev = duty.legs[i - 1]
  if (w) {
    const maybe = w.standing === "maybe"
    rows.push({
      label: maybe ? "Last Flight" : "Inbound",
      value: line?.kind === "inbound" ? line.text : `${w.flight.split(" ")[0]} · ${w.primary}`,
      sub: [w.flight.split(" ").slice(1).join(" "), w.std, maybe && "may fly again before yours", w.ready, gates?.inboundByGate?.gate === "" && "Expected, the outbound"].filter(Boolean).join(" · ") || undefined,
      tone: line?.late ? "caution" : undefined,
      morph: maybe ? undefined : `fl-next-${i}`,
    })
  } else if (gates?.inboundFlight && !flown && !legGone(brief, i) && !(prev?.flightNumber && sameFlightNumber(gates.inboundFlight, prev.flightNumber))) {
    rows.push({ label: "Inbound", value: gates.inboundFlight })
  }
  // The flight that takes the aeroplane over after ours — at the TOP with the
  // inbound (the owner, Nov 2026: "so users know where to look for
  // connecting flight").
  const o = onwardOf(brief, i)
  if (o) {
    rows.push({
      label: "Next Flight",
      value: o.next || "Night stop",
      sub: [o.next && o.nightStop && "Night stop", o.flight, o.std, o.expected && (o.gate ? `Expected, next off ${o.gate}` : "Expected, the return")].filter(Boolean).join(" · ") || undefined,
      morph: line?.kind === "onward" ? `fl-next-${i}` : undefined,
    })
  }
  // Where it was going, on a leg that landed somewhere else.
  if (f.diversion) rows.push({ label: "Diverted", value: `Was going to ${brief.code(f.diversion.icao, f.diversion.iata)}` })
  // None named yet: the type beside the flight number has said all there is.
  if (ac.reg || ac.other) rows.push({
    label: "Aircraft",
    value: ac.reg ? `${ac.reg}${ac.type ? ` ${ac.type}` : ""}` : ac.type || "TBA",
    // The card's say of another aeroplane: on the leg's line, Open cut it short.
    tone: ac.other ? "caution" : undefined,
    sub: ac.other
      ? `${ac.other.source} names ${ac.other.reg}`
      : ac.via
      ? ac.gate
        ? `Expected · ${ac.from} is at ${ac.gate}`
        : `Expected · as ${ac.from}, the connecting flight`
      : ac.expected
        ? `Expected · after ${ac.from || "the leg before"}, not yet confirmed`
        : ac.atGate,
    morph: `fl-ac-${i}`,
  })
  // The TURN before this leg: the time on the ground since the leg before
  // landed (recorded IN, else its schedule), against this leg's OUT —
  // what the turnaround allows for the walk-round, fuel and the brief.
  const turnMin = turnBefore(brief, i)
  if (turnMin !== null && prev) {
    rows.push({
      label: "Turn",
      value: formatDutyClock(Math.max(0, turnMin)),
      sub: `At ${brief.code(prev.arrivalIcao, prev.arrivalIata)}${turnMin < MIN_TURN_MIN ? " · short" : ""}`,
      tone: turnMin < MIN_TURN_MIN ? "caution" : undefined,
      morph: `fl-turn-${i}`,
      // The turn starts as the leg before reaches the stand.
      at: duty.times[i - 1]?.arriveMs ?? null,
    })
  }
  // The gates and the times are the ticket's, beside their airports
  // (`LegTicket`) — said once. A row is left only for what a chip cannot say:
  // why a gate is EXPECTED (the one across a short turn, `acrossTurns`).
  const turn = duty.info?.legGates[i]
  if (!gates?.departure.gate && turn?.depFrom && turn.dep) rows.push({ label: "Departure", value: `Gate ${turn.dep}`, sub: `Expected · ${turn.depFrom} arrives there` })
  if (!gates?.arrival.gate && turn?.arrFrom && turn.arr) rows.push({ label: "Arrival", value: `Gate ${turn.arr}`, sub: `Expected · ${turn.arrFrom} leaves from it` })
  return rows
}

export function OpenFlight({ brief, i, openFlight }: { brief: FlightBrief; i: number; openFlight: (id: string) => void }) {
  const f = brief.duty.legs[i]
  if (!f) return null
  return (
    <button
      type="button"
      onClick={() => openFlight(f.id)}
      aria-label={`Open ${f.flightNumber || "flight"}`}
      className="control-surface grow-hit flex h-8 shrink-0 items-center gap-1 rounded-full pl-3 pr-2 text-[13px] font-medium text-foreground transition-colors max-[350px]:pl-2 @max-[13rem]/ac:pl-2"
    >
      <span className="max-[350px]:hidden @max-[13rem]/ac:hidden">Open</span>
      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
    </button>
  )
}
