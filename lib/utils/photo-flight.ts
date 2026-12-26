/**
 * Is a photo of the times really of the flight it is about to go into?
 *
 * The outbound's photo written onto the return leg moved the return to the
 * next day (the owner, 22 and 23 Dec 2026), and nothing said so. Every photo
 * is therefore checked against the flight before the pilot is asked to use it,
 * by whatever says most, in this order:
 *
 * | evidence | fits when |
 * |---|---|
 * | the photo's own PLANNED times (the EFB's Time Summary prints them) | both within `PLANNED_MIN` / `PLANNED_IN_MIN` of the flight's schedule |
 * | flight tracking's OUT and IN for the flight | both within `TRACKED_MIN` |
 * | the schedule alone (an MCDU report has no plan on it) | the OUT is no more than `EARLY_MIN` before it and `LATE_MIN` after |
 *
 * `photoFlight` answers the OTHER flight the photo is of — only when this one
 * does not fit and another within a day does. It never moves the times by
 * itself: the check says so and offers it (`photo-review.tsx`).
 */

import type { FlightLog } from "@/types/entities/flight.types"
import { getEntryType } from "./entry-type"
import { scheduledOutMs } from "./flight-day"

const PLANNED_MIN = 20
const PLANNED_IN_MIN = 45
const TRACKED_MIN = 20
const EARLY_MIN = 60
const LATE_MIN = 8 * 60
/** Short of a day: the same flight number the day before is not a candidate. */
const NEAR_MS = 20 * 3600_000

export interface PhotoTimes {
  outTime?: string
  inTime?: string
  scheduledOut?: string
  scheduledIn?: string
}

type Row = Pick<FlightLog, "id" | "date" | "scheduledOut" | "scheduledIn" | "entryType" | "isSimulator"> &
  Partial<Pick<FlightLog, "outTime" | "trackedTimes" | "signature" | "isLocked" | "deletedAt">>

const isClock = (t?: string | null): t is string => !!t && /^\d{1,2}:\d{2}$/.test(t)
const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number)
  return h * 60 + m
}
/** `a` from `b` in minutes, the short way round the clock: negative is before. */
const from = (a: string, b: string) => ((toMin(a) - toMin(b) + 720 + 1440) % 1440) - 720

/** Does the photo fit this flight? How well (minutes off, less is better), `false` when it does not, null when nothing says. */
export function photoFit(read: PhotoTimes, f: Row): { rank: number; off: number } | false | null {
  if (isClock(read.scheduledOut) && isClock(f.scheduledOut)) {
    const o = Math.abs(from(read.scheduledOut, f.scheduledOut))
    const i = isClock(read.scheduledIn) && isClock(f.scheduledIn) ? Math.abs(from(read.scheduledIn, f.scheduledIn)) : 0
    // A schedule that has moved since is not another flight: only a match settles it.
    if (o <= PLANNED_MIN && i <= PLANNED_IN_MIN) return { rank: 0, off: o + i }
  }
  const t = f.trackedTimes
  if (isClock(read.outTime) && isClock(t?.outTime)) {
    const o = Math.abs(from(read.outTime, t.outTime))
    const i = isClock(read.inTime) && isClock(t.inTime) ? Math.abs(from(read.inTime, t.inTime)) : 0
    return o <= TRACKED_MIN && i <= TRACKED_MIN ? { rank: 1, off: o + i } : false
  }
  if (isClock(read.outTime) && isClock(f.scheduledOut)) {
    // Past 12 hours either way the clock alone cannot say which it was.
    const late = from(read.outTime, f.scheduledOut)
    return late >= -EARLY_MIN && late <= LATE_MIN ? { rank: 2, off: Math.abs(late) } : false
  }
  return null
}

/** Where a flight sits in time, by its schedule — or its day. */
const placeMs = (f: Row) => scheduledOutMs({ ...f, outTime: f.outTime ?? "" }) ?? Date.parse(`${f.date}T12:00:00Z`)

/** The flight the photo is of, when it is not `current` — else null. */
export function photoFlight<F extends Row>(read: PhotoTimes, current: Row, flights: readonly F[], nowMs: number): F | null {
  const mine = photoFit(read, current)
  if (mine && mine.rank < 2) return null
  const here = placeMs(current)
  let best: { f: F; rank: number; off: number } | null = null
  for (const f of flights) {
    if (f.id === current.id || f.deletedAt || f.signature || f.isLocked || getEntryType(f) !== "flight") continue
    const at = placeMs(f)
    // Its times are in the photo, so it has left.
    if (Math.abs(at - here) > NEAR_MS || at > nowMs + EARLY_MIN * 60_000) continue
    const fit = photoFit(read, f)
    if (!fit) continue
    // This flight fits by its schedule: only better evidence says another.
    if (mine && fit.rank >= mine.rank) continue
    // Nothing says either way about this flight: only the photo's own plan, or tracking, does.
    if (mine === null && fit.rank === 2) continue
    if (!best || fit.rank < best.rank || (fit.rank === best.rank && fit.off < best.off)) best = { f, rank: fit.rank, off: fit.off }
  }
  return best?.f ?? null
}


/**
 * What a photo may say of the SCHEDULE: a blank, never the company's own. The
 * planned ON BLOCK on a flight record is worked out from the plan's trip time;
 * it is no published arrival (TR124's 1505 became 1446, TR308's 0630 0617,
 * each with its times and nothing said).
 */
export function photoSchedule(read: { scheduledOut?: string; scheduledIn?: string }, flight: { scheduledOut?: string | null; scheduledIn?: string | null }): { scheduledOut?: string; scheduledIn?: string } {
  return {
    ...(isClock(read.scheduledOut) && !flight.scheduledOut ? { scheduledOut: read.scheduledOut } : {}),
    ...(isClock(read.scheduledIn) && !flight.scheduledIn ? { scheduledIn: read.scheduledIn } : {}),
  }
}
