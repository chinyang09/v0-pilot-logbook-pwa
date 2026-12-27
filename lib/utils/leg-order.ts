/**
 * The order legs are FLOWN in, when a delay has carried one past the next
 * one's schedule. A flown leg is placed by its OUT and an unflown one by its
 * schedule, so TR536 off blocks at 0530, six hours late, stood AFTER the
 * TR537 it goes out for (scheduled 0205): the Flight Deck asked for TR537's IN,
 * the turn was at Changi, and the FDP ended at TR536's arrival — "9:55 of
 * 10:15" with a leg still to fly that takes it to 13:00 (26 Dec 2026). On a
 * short sector two hours' delay does it.
 *
 * A leg not flown yet, scheduled after one that has gone, comes after it.
 * (None of the owner's 228 flown flights left out of their scheduled order.)
 * Pure, tested (`__tests__/leg-order.test.ts`).
 */

import { getEntryType } from "@/lib/utils/entry-type"
import { expectedInMs, outAfterReportMs, plannedArrivalMs, scheduledInMs, scheduledOutMs, type FlyingTime } from "@/lib/utils/flight-day"
import { delayHandedOn } from "@/lib/utils/roster/running-duty"
import type { FlightLog } from "@/types/entities/flight.types"

type Row = Pick<FlightLog, "date"> & Partial<Pick<FlightLog, "outTime" | "scheduledOut">>

/** Only legs this near each other can be one duty's. */
const NEAR_MS = 24 * 3_600_000
const TURN_MS = 30 * 60_000

/** `a` has gone, `b` has not, and `b` was scheduled after it. */
function goesFirst(a: Row, b: Row): boolean {
  if (!a.outTime || b.outTime || !b.scheduledOut || !a.scheduledOut) return false
  const [first, then] = [scheduledOutMs(a), scheduledOutMs(b)]
  return first !== null && then !== null && then > first && then - first < NEAR_MS
}

/** Rows in time order, EARLIEST first, put in the order they are flown. The same array when nothing moves. */
export function inFlownOrder<T>(rows: T[], of: (row: T) => Row): T[] {
  let out: T[] | null = null
  for (let i = 1; i < rows.length; i++) {
    const list: T[] = out ?? rows
    const row = list[i]
    let at = i
    while (at > 0 && goesFirst(of(row), of(list[at - 1]))) at--
    if (at === i) continue
    out ??= [...rows]
    out.splice(i, 1)
    out.splice(at, 0, row)
  }
  return out ?? rows
}

/** The same for a list NEWEST first, as the logbook's is. */
export function inFlownOrderNewestFirst<T extends Row>(rows: T[]): T[] {
  let out: T[] | null = null
  for (let i = rows.length - 2; i >= 0; i--) {
    const list: T[] = out ?? rows
    const row = list[i]
    let at = i
    while (at < list.length - 1 && goesFirst(row, list[at + 1])) at++
    if (at === i) continue
    out ??= [...rows]
    out.splice(i, 1)
    out.splice(at, 0, row)
  }
  return out ?? rows
}

/**
 * When a leg not flown yet can go, where the leg before it is still to be, or
 * was only just, on blocks after it was scheduled to leave: its schedule moved
 * by what that leg hands on (`delayHandedOn`, as the Flight Deck's estimate
 * has it). The first leg too, once the report has been moved past its schedule.
 * By flight id; only the legs it cannot have flown on time.
 */
export function pushedOn(flights: readonly (FlightLog & { flying?: FlyingTime })[]): Map<string, { outMs: number; inMs: number }> {
  const pushed = new Map<string, { outMs: number; inMs: number }>()
  const legs: { f: FlightLog & { flying?: FlyingTime }; out: number; inn: number }[] = []
  for (const f of flights) {
    if (f.deletedAt != null || !f.date || !f.scheduledOut || !f.scheduledIn || getEntryType(f) === "simulator") continue
    const [out, inn] = [scheduledOutMs(f), scheduledInMs(f)]
    if (out !== null && inn !== null) legs.push({ f, out, inn })
  }
  legs.sort((a, b) => a.out - b.out)
  let before: { leg: (typeof legs)[number]; inMs: number } | null = null
  for (const leg of legs) {
    let inMs = expectedInMs(leg.f) ?? leg.inn
    const reported = outAfterReportMs(leg.f)
    if (reported !== null) {
      inMs = plannedArrivalMs(reported, { outMs: leg.out, inMs: leg.inn }, leg.f.flying)
      pushed.set(leg.f.id, { outMs: reported, inMs })
    } else if (before && !leg.f.outTime && before.inMs > leg.out && leg.out - before.leg.out < NEAR_MS && !before.leg.f.diversion) {
      const outMs = Math.max(leg.out + delayHandedOn(before.inMs - before.leg.inn, leg.out - before.leg.inn), before.inMs + TURN_MS)
      inMs = plannedArrivalMs(outMs, { outMs: leg.out, inMs: leg.inn }, leg.f.flying)
      pushed.set(leg.f.id, { outMs, inMs })
    }
    before = { leg, inMs }
  }
  return pushed
}
