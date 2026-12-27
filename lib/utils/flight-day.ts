/**
 * Which DAY a flight's times fall on.
 *
 * A flight is keyed on the UTC date of its OUT — the actual OUT once there is
 * one (the importers write it so: `anchor = actOut || schedOut`), the
 * scheduled OUT before. So a red-eye scheduled 23:55 and off blocks at 00:28
 * is dated the NEXT day, and its schedule is the evening before that date.
 * Read on the flight's own date, the schedule was 23:55 of the wrong day: the
 * FDP read its report as 01:35 the next morning, and the Flight Deck a delay
 * of −23:27 (the owner's red-eye, Nov 2026).
 *
 * The rule both ways: an actual OUT lies between six hours BEFORE its
 * scheduled OUT and eighteen hours after it. It was two and twenty-two, and an
 * OUT of 11:09 against a 16:05 schedule — the outbound's times on the return
 * leg (the owner, 23 Dec 2026) — read as nineteen hours late: the flight moved
 * to the next day, and clearing the times then moved it a day back. Five hours
 * early is a schedule that has changed, or the wrong leg; either is this day.
 */

import { TAXI_IN_MIN } from "@/lib/lookup/taxi"

const DAY_MIN = 1440
/** How early a departure can be before it reads as the day before. */
export const EARLY_OUT_MIN = 360

const isClock = (t?: string | null): t is string => !!t && /^\d{1,2}:\d{2}$/.test(t)
const minutesOf = (t: string) => {
  const i = t.indexOf(":")
  return Number(t.slice(0, i)) * 60 + Number(t.slice(i + 1))
}

/** Minutes a flight takes, taxi out, in the air, taxi in (`flying-time.ts`). */
export interface FlyingTime {
  outMin: number
  airMin: number
  inMin: number
}

type Timed = { outTime?: string | null; offTime?: string | null; onTime?: string | null; scheduledOut?: string | null; scheduledIn?: string | null; flying?: FlyingTime }

/**
 * The scheduled OUT in minutes from the flight DATE's midnight: read on the
 * date when nothing has flown, else moved by whole days so the actual OUT
 * (on the date) lies within [scheduled − 6h, scheduled + 18h). −5 for a 23:55
 * schedule of a flight off blocks at 00:28. Null without a schedule.
 */
export function scheduledOutMinutes(f: Timed): number | null {
  if (!isClock(f.scheduledOut)) return null
  let m = minutesOf(f.scheduledOut)
  if (!isClock(f.outTime)) return m
  const a = minutesOf(f.outTime)
  while (a < m - EARLY_OUT_MIN) m -= DAY_MIN
  while (a >= m - EARLY_OUT_MIN + DAY_MIN) m += DAY_MIN
  return m
}

/** The scheduled IN in minutes from the date's midnight: the first at or after the scheduled OUT. */
export function scheduledInMinutes(f: Timed): number | null {
  if (!isClock(f.scheduledIn)) return null
  let m = minutesOf(f.scheduledIn)
  const out = scheduledOutMinutes(f)
  if (out === null) return m
  while (m < out) m += DAY_MIN
  while (m - DAY_MIN >= out) m -= DAY_MIN
  return m
}

const midnightMs = (date: string) => {
  const ms = Date.parse(`${date}T00:00:00Z`)
  return Number.isFinite(ms) ? ms : null
}

/** The scheduled OUT as an instant (`scheduledOutMinutes`). */
export function scheduledOutMs(f: Timed & { date: string }): number | null {
  const m = scheduledOutMinutes(f)
  const d = midnightMs(f.date)
  return m === null || d === null ? null : d + m * 60_000
}

/** The scheduled IN as an instant, after the scheduled OUT. */
export function scheduledInMs(f: Timed & { date: string }): number | null {
  const m = scheduledInMinutes(f)
  const d = midnightMs(f.date)
  return m === null || d === null ? null : d + m * 60_000
}

/**
 * A stated report in minutes from the flight DATE's midnight, −30 for 23:30 on
 * a 00:30 departure. Null without one. Off blocks it is before the OUT. Still
 * to go it may be AFTER the scheduled OUT: crewing moves the report when a
 * delay is known before leaving home, and the schedule stays (para 10). That
 * was read as the evening before: a duty of a day and more (Dec 2026).
 */
export function reportMinutesOf(f: Timed & { reportTime?: string | null }): number | null {
  if (!isClock(f.reportTime)) return null
  let m = minutesOf(f.reportTime)
  if (isClock(f.outTime)) return m > minutesOf(f.outTime) ? m - DAY_MIN : m
  if (!isClock(f.scheduledOut)) return m
  const out = minutesOf(f.scheduledOut)
  if (m > out + DAY_MIN / 2) m -= DAY_MIN
  else if (m <= out - DAY_MIN / 2) m += DAY_MIN
  return m
}

/** Para 7(2)'s hour from the report to the OUT, and what is no delay: a company reporting later than it. */
const REPORT_TO_OUT_MIN = 60
const REPORT_MOVED_MIN = 15

/** When a flight still to go can leave, its report moved past its schedule; null where it was not. */
export function outAfterReportMs(f: Timed & { date: string; reportTime?: string | null }): number | null {
  if (isClock(f.outTime) || !isClock(f.scheduledOut)) return null
  const report = reportMinutesOf(f)
  const d = midnightMs(f.date)
  if (report === null || d === null || report + REPORT_TO_OUT_MIN - minutesOf(f.scheduledOut) <= REPORT_MOVED_MIN) return null
  return d + (report + REPORT_TO_OUT_MIN) * 60_000
}

/**
 * Minutes from OUT to IN for a flight off blocks: by its flying time where that
 * is known, from its take-off once it has one, else the planned block. Down, its
 * landing and the taxi. Null with nothing to go by.
 */
function outToIn(f: Timed): number | null {
  const at = (t?: string | null) => (isClock(t) && isClock(f.outTime) ? (minutesOf(t) - minutesOf(f.outTime) + DAY_MIN) % DAY_MIN : null)
  const [off, on] = [at(f.offTime), at(f.onTime)]
  if (on !== null) return on + (f.flying?.inMin ?? TAXI_IN_MIN)
  if (f.flying) return (off ?? f.flying.outMin) + f.flying.airMin + f.flying.inMin
  if (!isClock(f.scheduledOut) || !isClock(f.scheduledIn)) return null
  return (minutesOf(f.scheduledIn) - minutesOf(f.scheduledOut) + DAY_MIN) % DAY_MIN
}

/**
 * When a flight not gone yet, leaving at `outMs`, gets in: its schedule while it
 * can still make it, else as long as the flying takes. Never past the block, and
 * never early: before it has left, neither is known.
 */
export function plannedArrivalMs(outMs: number, sched: { outMs: number; inMs: number }, flying?: FlyingTime): number {
  const byBlock = outMs + (sched.inMs - sched.outMs)
  if (!flying || outMs <= sched.outMs) return byBlock
  return Math.min(byBlock, Math.max(sched.inMs, outMs + (flying.outMin + flying.airMin + flying.inMin) * 60_000))
}

/**
 * The clock time a flight is, or will be, on blocks: its IN; off blocks and
 * not down yet, its OUT and the flying (`outToIn`); before that, the schedule.
 * "" when nothing says. The scheduled IN alone was read against the actual
 * OUT: a leg gone later than its whole block (three hours late, SIN–CGK) then
 * "arrived" before it left, so the next day — a 23:55 flight on the timeline,
 * a day's duty, and a rest too short (Dec 2026).
 */
export function expectedIn(f: Timed & { inTime?: string | null }): string {
  if (f.inTime) return f.inTime
  const takes = isClock(f.outTime) ? outToIn(f) : null
  if (takes === null) return f.scheduledIn || ""
  const m = (minutesOf(f.outTime!) + takes) % DAY_MIN
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
}

/**
 * The instant a flight is, or will be, on blocks (`expectedIn`): its IN, off
 * blocks its OUT and the flying, else its scheduled IN. The one to use
 * for "when did / does it get in"; `scheduledInMs` is for the SCHEDULE.
 */
export function expectedInMs(f: Timed & { date: string; inTime?: string | null }): number | null {
  const d = midnightMs(f.date)
  if (d === null) return null
  if (!isClock(f.inTime) && !isClock(f.outTime)) return scheduledInMs(f)
  const at = expectedIn(f)
  if (!isClock(at)) return null
  const out = isClock(f.outTime) ? minutesOf(f.outTime) : scheduledOutMinutes(f)
  const m = minutesOf(at)
  return d + (out !== null && m < out ? m + DAY_MIN : m) * 60_000
}

/** The UTC date a flight ARRIVES on (`expectedInMs`), else the date it is keyed on. */
export function arrivalDateOf(f: Timed & { date: string; inTime?: string | null }): string {
  const ms = expectedInMs(f)
  return ms === null ? f.date : new Date(ms).toISOString().slice(0, 10)
}

const shiftDate = (date: string, days: number) => {
  const d = midnightMs(date)
  return d === null ? date : new Date(d + days * 86_400_000).toISOString().slice(0, 10)
}

/** How far a schedule moved, the short way round the clock; 0 where either is blank. */
const retimed = (was?: string | null, now?: string | null) => {
  if (!isClock(was) || !isClock(now)) return 0
  const d = minutesOf(now) - minutesOf(was)
  return d > DAY_MIN / 2 ? d - DAY_MIN : d < -DAY_MIN / 2 ? d + DAY_MIN : d
}

/**
 * The date of a flight not yet flown once its SCHEDULED OUT changes: a retime
 * is the short way round the clock, so 22:50 to 00:10 is eighty minutes later
 * and the next day — 0650 to 0810 of one morning in Singapore. Left on the old
 * date it read as nearly a day EARLIER, and the duty with it. The date
 * unchanged off blocks (it is the OUT's), and where no schedule was there.
 *
 * `aheadInMs`: when the leg ahead of it was on blocks, if it has gone. A way
 * back cannot be retimed to before the way out: TR537's 0205 to 2100, after an
 * outbound in at 0745, is that evening and not the one before.
 */
export function dateForRetime(
  row: { date: string; outTime?: string | null; scheduledOut?: string | null },
  scheduledOut: string | null | undefined,
  aheadInMs: number | null = null,
): string {
  if (!row.date || isClock(row.outTime) || !isClock(row.scheduledOut) || !isClock(scheduledOut)) return row.date
  const date = shiftDate(row.date, Math.floor((minutesOf(row.scheduledOut) + retimed(row.scheduledOut, scheduledOut)) / DAY_MIN))
  const at = scheduledOutMs({ date, scheduledOut })
  return at !== null && aheadInMs !== null && at < aheadInMs && at + DAY_MIN * 60_000 > aheadInMs ? shiftDate(date, 1) : date
}

/**
 * The date a flight is keyed on once its OUT changes from `before` to
 * `after` — what an import writes, for an OUT typed by hand. From no OUT the
 * row is dated by its schedule, so the new OUT is placed against the
 * schedule; from an OUT, against that OUT (the nearest day). Clearing the OUT
 * dates it by its schedule again. The date unchanged where nothing says
 * otherwise.
 *
 * `scheduledOut` — the schedule the SAME edit writes, where it writes one (a
 * photo carries its planned times, its Undo puts the old ones back): the OUT
 * is placed against that one, not the one it replaces. The row's date is the
 * old schedule's, so the new one is taken as the nearest to it.
 */
export function dateForOut(
  row: { date: string; outTime?: string | null; scheduledOut?: string | null },
  out: string | null | undefined,
  scheduledOut: string | null | undefined = row.scheduledOut,
): string {
  if (!row.date) return row.date
  const had = isClock(row.outTime)
  if (!isClock(out)) {
    // Back to the schedule's own day.
    if (!had) return row.date
    const was = scheduledOutMinutes(row)
    const s = was === null ? scheduledOutMinutes({ outTime: row.outTime, scheduledOut }) : was + retimed(row.scheduledOut, scheduledOut)
    return s === null ? row.date : shiftDate(row.date, Math.floor(s / DAY_MIN))
  }
  let ref: number
  let earliest: number
  if (had) {
    ref = minutesOf(row.outTime!)
    earliest = ref - DAY_MIN / 2
  } else if (isClock(scheduledOut)) {
    ref = isClock(row.scheduledOut) ? minutesOf(row.scheduledOut) + retimed(row.scheduledOut, scheduledOut) : minutesOf(scheduledOut)
    earliest = ref - EARLY_OUT_MIN
  } else return row.date
  let a = minutesOf(out)
  let days = 0
  while (a < earliest) {
    a += DAY_MIN
    days++
  }
  while (a >= earliest + DAY_MIN) {
    a -= DAY_MIN
    days--
  }
  return shiftDate(row.date, days)
}
