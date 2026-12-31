/**
 * Where the duty is ACTUALLY heading — its estimated last on-blocks, from what
 * the logbook has recorded and what the sources say now (the owner, Nov 2026:
 * "have a line of estimated IN. That would be more reactive").
 *
 * Each leg, in the order flown, takes the best answer for each end:
 *
 * | | OUT | IN |
 * |---|---|---|
 * | 1 | the logbook's OUT (the pilot stamped it) | the logbook's IN |
 * | 2 | the source's OUT; its take-off less a taxi (`TAXI_OUT_MIN`) where it gives no OUT | the source's IN; its landing and a taxi (`TAXI_IN_MIN`) |
 * | 3 | the source's estimated departure, where it says anything but the schedule and the aeroplane can make it | the source's estimated arrival — only once it is OFF BLOCKS; until the source itself has seen it go, only if LATER than the OUT + the flying |
 * | 4 | the schedule, moved by the delay the leg before brings (a turnaround is not shortened) — or by the INBOUND aeroplane's arrival plus a turnaround (`MIN_TURN_MIN`), whichever is later | off blocks, the OUT (the take-off, once there is one) + the flying: the brief's flight time and the taxi at each end (`flying-time.ts`), else the planned block. Before that its schedule while the flying can make it (`plannedArrivalMs`) |
 *
 * Before a flight has left, a source's arrival is its own guess at the flying
 * time, not a delay: on 26 Dec 26 TR536, eight hours from pushing back and
 * estimated out ON TIME, was "in" 24 minutes late, and TR537 read +0:24 in
 * amber (TR121 the same night, 24 minutes early). The logbook's own flights
 * run 7 minutes UNDER the planned block (225 of them), so until then it
 * is no later than the OUT and the planned block. What a leg really brings in late is handed on
 * whole: on 51 late arrivals into a turn the next OUT was as late as the IN.
 *
 * A take-off is not an OUT: a flight off blocks on time was "+0:19" late by it
 * (`live-times.ts`). And one still at the gate past its time is late by as much
 * as that (`atGateAt`), whatever is "estimated" for it.
 *
 * The source is the airport's own record for a Singapore end, the tracker
 * elsewhere (`FlightGates.times`). Pure, so it is tested (`estimated-in.test.ts`).
 */

import type { FlightLog } from "@/types/entities/flight.types"
import type { FlightTimesLive } from "@/lib/lookup/flight-suggest"
import { TAXI_IN_MIN, TAXI_OUT_MIN } from "@/lib/lookup/taxi"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { UNLOGGED_AFTER_MIN, delayHandedOn } from "@/lib/utils/roster/running-duty"
import { outAfterReportMs, plannedArrivalMs, scheduledInMs, scheduledOutMs, type FlyingTime } from "@/lib/utils/flight-day"

const isClock = (t?: string | null) => !!t && /^\d{1,2}:\d{2}$/.test(t)
const MIN = 60_000
const isoMs = (iso: string | null | undefined) => {
  const ms = iso ? Date.parse(iso) : NaN
  return Number.isFinite(ms) ? ms : null
}

/**
 * The shortest turnaround assumed for a late inbound aeroplane — a rough
 * figure for a narrowbody on a quick turn, used ONLY to say "it cannot leave
 * before this", never to plan by.
 */
export const MIN_TURN_MIN = 30

/** A delay under this is not said: a few minutes either way is the schedule. */
export const DELAY_SAID_MIN = 10

export type EstimateKind = "actual" | "estimated" | "scheduled"

export interface LegEstimate {
  outMs: number | null
  outKind: EstimateKind
  inMs: number | null
  inKind: EstimateKind
  /** Off blocks, by the pilot's OUT or a source that has seen it go. */
  gone?: boolean
  /** Airborne at: the logbook's OFF, else a source's take-off. */
  offMs?: number
  /** Down, by a source that has the landing and not the IN: `inMs` is that and a taxi. */
  onMs?: number
  /** Minutes late at the IN against the schedule (negative early); null without a scheduled IN. */
  delayMin: number | null
  /** Off blocks and not down yet, past every estimate: the IN is held at NOW (`nowMs`). */
  overdue?: boolean
  /** When it should have been down, as last estimated — `inMs` before the hold. */
  dueMs?: number | null
}

/**
 * When a leg in the air is expected DOWN: its IN as now expected, less the taxi
 * in — the time the cabin is told. Null on the ground, once it has landed or
 * been logged, and where the estimate has gone by. `about`: worked from the
 * OUT, no take-off known.
 */
export function landsAt(e: LegEstimate | undefined, taxiInMin: number = TAXI_IN_MIN): { ms: number; about: boolean } | null {
  if (!e?.gone || e.overdue || e.inMs === null || e.inKind === "actual" || e.onMs !== undefined) return null
  return { ms: e.inMs - taxiInMin * MIN, about: e.offMs === undefined }
}

export interface DutyInEstimate {
  /** The last leg's estimated on-blocks, ms. */
  ms: number
  /** Recorded, said by a source (or carried from one), or no more than the schedule. */
  kind: EstimateKind
  /** Minutes late against the last leg's scheduled IN; null without a schedule. */
  delayMin: number | null
  /** A leg is off blocks past its estimated IN with nothing heard: the IN is no earlier than now. */
  overdue?: boolean
  legs: LegEstimate[]
}

/**
 * Each leg's estimated OUT and IN, and the duty's last IN. `live` is by
 * flight id (a leg the sources do not know is absent). Null when no leg has a
 * time at all.
 */
export function estimateDutyIn(
  legs: readonly (FlightLog & { flying?: FlyingTime })[],
  live: Readonly<Record<string, FlightTimesLive | null | undefined>>,
  /** The aeroplane coming in for a leg not yet flown: its arrival, ms. */
  inbound: { legId: string; arrivalMs: number } | null = null,
  /**
   * The clock, for the duty IN PROGRESS only: a leg that is off blocks and
   * not down yet cannot land in the past, so its IN is held at now and the
   * legs after it are pushed on by it. Off a duty in progress, leave it out —
   * a past duty not logged is not "landing now".
   */
  nowMs: number | null = null,
): DutyInEstimate | null {
  const out: LegEstimate[] = []
  // The delay the previous leg hands on: its IN past its schedule.
  let carried = 0
  let carriedKind: EstimateKind = "scheduled"
  // When the leg before is on blocks: a leg SCHEDULED to leave before that
  // (after a diversion the leg on to the destination lands past the next
  // sector's STD) leaves a turnaround after it, not on its schedule.
  let prevIn: number | null = null
  let prevSchedIn: number | null = null
  for (const f of legs) {
    const t = live[f.id] ?? null
    // The schedule against the OUT the flight is dated by: a red-eye off
    // blocks after midnight was scheduled the evening before its date.
    const schedOut = scheduledOutMs(f)
    const schedIn = scheduledInMs(f)
    const planned = schedOut !== null && schedIn !== null ? schedIn - schedOut : null

    const estOut = isoMs(t?.estimatedDeparture)
    let outMs: number | null = null
    let outKind: EstimateKind = "scheduled"
    const liveOut = isoMs(t?.actualDeparture)
    const takeOff = isoMs(t?.takeOff)
    if (isClock(f.outTime)) {
      outMs = flightInstantMs(f.date, f.outTime)
      outKind = "actual"
    } else if (liveOut !== null) {
      outMs = liveOut
      outKind = "actual"
    } else if (takeOff !== null) {
      outMs = takeOff - (f.flying?.outMin ?? TAXI_OUT_MIN) * MIN
      outKind = "estimated"
    } else if (schedOut !== null || estOut !== null) {
      // A source's estimate that is the schedule over again says nothing: with
      // TR536 in the air 45 minutes late, TR537's "estimated 0205" hid it.
      const handed = delayHandedOn(carried, schedOut !== null && prevSchedIn !== null ? schedOut - prevSchedIn : null)
      const said = estOut !== null && estOut !== schedOut
      outMs = said || schedOut === null ? (estOut as number) : schedOut + handed
      outKind = said || schedOut === null ? "estimated" : handed > 0 ? carriedKind : "scheduled"
      // A late aeroplane cannot leave before it has turned round — whether it
      // is ours from the leg before, or the inbound landing from elsewhere.
      const turned = inbound?.legId === f.id ? inbound.arrivalMs + MIN_TURN_MIN * MIN : null
      if (turned !== null && turned > outMs) {
        outMs = turned
        outKind = "estimated"
      }
      if (prevIn !== null && prevIn > outMs) {
        outMs = prevIn + MIN_TURN_MIN * MIN
        outKind = "estimated"
      }
      // Crewing moved the report: nobody is there to go before it.
      const reported = outAfterReportMs(f)
      if (reported !== null && reported > outMs) {
        outMs = reported
        outKind = "estimated"
      }
      const atGate = isoMs(t?.atGateAt)
      if (atGate !== null && atGate > outMs) {
        outMs = atGate
        outKind = "estimated"
      }
    }

    let inMs: number | null = null
    let inKind: EstimateKind = "scheduled"
    const estIn = isoMs(t?.estimatedArrival)
    const seenGone = liveOut !== null || takeOff !== null
    const gone = outKind === "actual" || seenGone
    const taxiIn = (f.flying?.inMin ?? TAXI_IN_MIN) * MIN
    const loggedOff = isClock(f.offTime) ? flightInstantMs(f.date, f.offTime!, f.outTime || null) : null
    const loggedOn = isClock(f.onTime) ? flightInstantMs(f.date, f.onTime!, f.outTime || null) : null
    // How long it takes: the brief's flight time and the taxi at each end
    // (`flying-time.ts`), from the take-off once there is one; else the block.
    let byPlan: number | null = null
    if (outMs !== null && gone && f.flying) byPlan = (loggedOff ?? takeOff ?? outMs + f.flying.outMin * MIN) + f.flying.airMin * MIN + taxiIn
    else if (outMs !== null && planned !== null) byPlan = gone ? outMs + planned : plannedArrivalMs(outMs, { outMs: schedOut!, inMs: schedIn! }, f.flying)
    // Not off blocks: a guess. Off on the pilot's word alone: the source still
    // reckons from its schedule, so it may only put the IN later.
    // The schedule over again is no estimate, as for the departure: off blocks
    // TR536 was "in at 0105" having left 11 late. Over the owner's flights 20
    // to 40 minutes late it is 24 minutes out, the OUT and the block 10.
    const believed =
      estIn !== null &&
      estIn !== schedIn &&
      (outMs === null || estIn > outMs) &&
      (byPlan === null || seenGone || (outKind === "actual" && estIn > byPlan))
    const landing = isoMs(t?.landing)
    let onMs: number | null = null
    if (isClock(f.inTime)) {
      inMs = flightInstantMs(f.date, f.inTime, f.outTime || f.scheduledOut || null)
      inKind = "actual"
    } else if (isoMs(t?.actualArrival) !== null) {
      inMs = isoMs(t?.actualArrival)
      inKind = "actual"
    } else if (landing !== null) {
      onMs = landing
      inMs = landing + taxiIn
      inKind = "estimated"
    } else if (loggedOn !== null) {
      inMs = loggedOn + taxiIn
      inKind = "estimated"
    } else if (believed) {
      inMs = estIn
      inKind = "estimated"
    } else if (byPlan !== null) {
      inMs = byPlan
      inKind = outKind === "scheduled" ? "scheduled" : "estimated"
    } else if (schedIn !== null) {
      inMs = schedIn
    }

    // Off blocks, nothing heard of a landing, and the estimate gone by: it is
    // still flying (or not logged yet), so it lands no earlier than now.
    let overdue = false
    const dueMs = inMs
    if (nowMs !== null && gone && inKind !== "actual" && onMs === null && inMs !== null && inMs < nowMs) {
      inMs = nowMs
      inKind = "estimated"
      overdue = true
    }
    // A diverted leg's schedule was to somewhere else: it is neither late nor
    // early there, and hands nothing on — the leg on was planned after it.
    const delayMin = inMs !== null && schedIn !== null && !f.diversion ? Math.round((inMs - schedIn) / MIN) : null
    out.push({ outMs, outKind, inMs, inKind, delayMin, ...(overdue ? { overdue, dueMs } : {}), ...(gone ? { gone: true } : {}), ...((loggedOff ?? takeOff) !== null ? { offMs: (loggedOff ?? takeOff)! } : {}), ...(onMs !== null ? { onMs } : {}) })
    prevIn = inMs
    prevSchedIn = f.diversion ? null : schedIn
    if (delayMin !== null) {
      carried = delayMin * MIN
      carriedKind = inKind === "scheduled" ? "scheduled" : "estimated"
    } else if (f.diversion) carried = 0
  }
  const last = out[out.length - 1]
  if (!last || last.inMs === null) return null
  const overdue = out.some((l) => l.overdue)
  return overdue ? { ms: last.inMs, kind: last.inKind, delayMin: last.delayMin, overdue, legs: out } : { ms: last.inMs, kind: last.inKind, delayMin: last.delayMin, legs: out }
}

/**
 * The first leg that should have been on blocks over an hour ago — by a
 * source's estimate, by its OUT and the planned block, else by its schedule —
 * with no IN. The duty is still open then (the clock never ends one), but what
 * the app knows is that the IN is missing, not that the crew is still flying:
 * on a layover with no signal the deck read "FDP exceeded" all night, a
 * breach nobody had committed (24 Dec 2026). -1 when there is none.
 */
export function unloggedLegIndex(legs: readonly Pick<FlightLog, "inTime">[], estimate: DutyInEstimate | null, nowMs: number): number {
  return legs.findIndex((f, i) => {
    const e = estimate?.legs[i]
    if (isClock(f.inTime) || !e || e.inKind === "actual" || e.onMs !== undefined) return false
    const due = e.dueMs ?? e.inMs
    return due !== null && nowMs > due + UNLOGGED_AFTER_MIN * MIN
  })
}
