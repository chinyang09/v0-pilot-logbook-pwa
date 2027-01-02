/**
 * A stored time and its day as the PILOT reads them.
 *
 * Everything stored is UTC: a flight's `date` is the UTC day of its OUT and
 * its times are UTC "HH:MM". The logbook printed them so, "2230Z" on the 30th,
 * whatever Settings › Display said: with Zulu off the calendar over it, the
 * Flight Deck and the FDP page all read 0630 on the 31st (the owner, 31 Dec
 * 2026). A time moved to another clock takes its day with it, so the two are
 * worked out together, here. The other clock is HOME BASE's, never the phone's
 * (`home-clock.ts`).
 *
 * What a day COUNTS toward (a period, a limit, a total, an export) stays on
 * the UTC date the logbook is kept by. Pure.
 */

import type { DisplayPreferences } from "@/types/db/stores.types"
import { formatClockDisplay, hhmmToMinutes, isValidHHMM } from "@/lib/utils/time"
import { addDays, daysBetween } from "@/lib/utils/dashboard/currency-dots"
import { formatInstant } from "@/lib/utils/tz-format"
import { fromWall, wall } from "@/lib/utils/home-clock"
import { dayKeyAt, utcInstant } from "@/lib/utils/roster/roster-days"

export type ShownClock = Partial<Pick<DisplayPreferences, "useZuluTime" | "timeFormat" | "clockSeparator">>

/** Anything dated by the UTC day of a time: a flight, or a duty with its report as the OUT. */
export interface DatedRow {
  date?: string | null
  outTime?: string | null
  scheduledOut?: string | null
}

/** The day ("YYYY-MM-DD") a flight is on, on the pilot's clock. Its own date with no time to move it. */
export function shownDay(row: DatedRow, zulu: boolean): string {
  if (zulu || !row.date) return row.date ?? ""
  const ms = utcInstant(row.date, row.outTime || row.scheduledOut)
  return ms === null ? row.date : dayKeyAt(ms, { zulu: false })
}

/**
 * Whether a flight's IN (or scheduled IN, whichever is shown) falls on a later
 * day than the one it is shown under, on the pilot's clock: "+1" beside it.
 */
export function inIsNextDay(row: DatedRow & { inTime?: string | null; scheduledIn?: string | null }, zulu: boolean): boolean {
  const out = (row.outTime || row.scheduledOut || "").slice(0, 5)
  const inn = (row.inTime || row.scheduledIn || "").slice(0, 5)
  if (!row.date || !isValidHHMM(out) || !isValidHHMM(inn)) return false
  const ms = utcInstant(row.date, out)
  if (ms === null) return false
  const took = (hhmmToMinutes(inn) - hhmmToMinutes(out) + 1440) % 1440
  return dayKeyAt(ms + took * 60_000, { zulu }) !== dayKeyAt(ms, { zulu })
}

/**
 * One stored UTC time on the pilot's clock: "0435Z", "12:35", "12:35 PM"; ""
 * for a blank. `from` is the time the row's date belongs to (its OUT, a duty's
 * report): one earlier in the day than that is the next day's, which matters
 * only where the clocks change in between. `zone`: an airport's own clock, where that is what is asked.
 */
export function shownClock(date: string, hhmm: string | null | undefined, display?: ShownClock, from?: string | null, zone?: string): string {
  if (!hhmm) return ""
  const ms = utcInstant(date, hhmm.slice(0, 5))
  // A row with no date yet: the time as it stands, in UTC.
  if (ms === null) return formatClockDisplay(hhmm, display?.clockSeparator)
  const next = !!from && hhmmToMinutes(hhmm) < hhmmToMinutes(from)
  return formatInstant(ms + (next ? 86_400_000 : 0), display, zone)
}

/** A duty's days and its hours, as a form holds them: every day from `from` to `to` starts at `start`. */
export interface DutyHours {
  from: string
  to: string
  start: string
  end: string
}

const DAY_MS = 86_400_000
const homeHHMM = (ms: number) => wall(ms, false).toISOString().slice(11, 16)

/** The same duty read by another clock: its start moved, its days with it, its end after it. */
function moveHours(h: DutyHours, startMs: number, endMs: number | null, day: (ms: number) => string, clock: (ms: number) => string): DutyHours {
  const from = day(startMs)
  return { from, to: h.to && addDays(h.to, daysBetween(h.from, from)), start: clock(startMs), end: endMs === null ? h.end : clock(endMs) }
}

const isTimed = (h: DutyHours) => !!h.from && isValidHHMM(h.start)

/** Stored UTC days and hours as the pilot's own clock has them, to be edited in it. */
export function shownHours(h: DutyHours, zulu: boolean): DutyHours {
  if (zulu || !isTimed(h)) return h
  const start = utcInstant(h.from, h.start)!
  const end = isValidHHMM(h.end) ? utcInstant(h.from, h.end)! + (h.end <= h.start ? DAY_MS : 0) : null
  return moveHours(h, start, end, (ms) => dayKeyAt(ms, { zulu: false }), homeHHMM)
}

/** What `shownHours` gave, or the pilot typed over it, back as it is stored. */
export function storedHours(h: DutyHours, zulu: boolean): DutyHours {
  if (zulu || !isTimed(h)) return h
  const at = (time: string, days: number) => {
    const [y, m, d] = h.from.split("-").map(Number)
    return fromWall(Date.UTC(y, m - 1, d + days, Number(time.slice(0, 2)), Number(time.slice(3, 5))), false)
  }
  const iso = (ms: number) => new Date(ms).toISOString()
  return moveHours(h, at(h.start, 0), isValidHHMM(h.end) ? at(h.end, h.end <= h.start ? 1 : 0) : null, (ms) => iso(ms).slice(0, 10), (ms) => iso(ms).slice(11, 16))
}

/**
 * The UTC date to keep for a flight leaving at `out` (UTC) on `day` of the
 * pilot's clock: 2235Z of the 31st at home is the 30th's. The day itself on
 * Zulu, or while there is no time to move it.
 */
export function dateOn(day: string, out: string | null | undefined, zulu: boolean): string {
  if (zulu || !day) return day
  return addDays(day, daysBetween(shownDay({ date: day, outTime: out }, false), day))
}
