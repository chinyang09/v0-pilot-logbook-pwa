/**
 * RUNS of whole-day duties — "LOFF 12–15 Nov", a week of leave — decided in
 * ONE place, for the calendar's bars and the logbook's cards alike.
 *
 * The two used to decide separately and disagreed:
 *
 * | | calendar (was) | list (was) |
 * |---|---|---|
 * | a whole day | no report time | off or leave, or no report time |
 * | the same run | type + its LABEL (leave's description) | type + code + description |
 * | two entries on one day | two overlapping bars | one card |
 *
 * so a day off carrying a window read "all day" on its card and a timed bar on
 * the calendar, and two codes sharing a description ("PL"/"AL" both
 * "Paternal Leave") were one bar but two cards. Pure.
 */

import { isSimulatorEntry } from "@/lib/utils/entry-type"
import type { FlightLog } from "@/types/entities/flight.types"
import type { ScheduleEntry } from "@/types/entities/roster.types"

/** BKUP, however the report spells it. */
export const isBackupCode = (code: string | null | undefined) => /^(BKUP|BACKUP)/i.test((code ?? "").trim())

/** Kinds that are a DATE, never a window: a day off, leave, a Backup day. */
export const isDateOnlyDuty = (type: ScheduleEntry["dutyType"]) => type === "off" || type === "leave" || type === "backup"

/**
 * A roster entry as it is meant. A Backup day was filed as a standby until
 * Dec 2026 and is stored so; it is a free day the company may still use (the
 * owner), so it is read as one. Every read of the table goes through this.
 */
export function asRostered(entry: ScheduleEntry): ScheduleEntry {
  return entry.dutyType === "standby" && !entry.reportTime && isBackupCode(entry.dutyCode) ? { ...entry, dutyType: "backup" } : entry
}

/**
 * A day off or leave is the whole day, whatever window a report put round it;
 * so is any duty recorded without a report time.
 */
export function isWholeDayDuty(entry: Pick<ScheduleEntry, "dutyType" | "reportTime">): boolean {
  return isDateOnlyDuty(entry.dutyType) || !entry.reportTime
}

/**
 * The days a pilot RESTS on — days off and every kind of leave (annual, sick,
 * parental). One hue on the calendar and the cards, because the question the
 * colour answers is "am I working that day".
 */
export function isRestDay(entry: Pick<ScheduleEntry, "dutyType">): boolean {
  return entry.dutyType === "off" || entry.dutyType === "leave"
}

/** What makes two days the same duty: its kind, code and (whitespace-folded) description. */
export function dutyRunKey(entry: Pick<ScheduleEntry, "dutyType" | "dutyCode" | "dutyDescription">): string {
  const description = (entry.dutyDescription ?? "").replace(/\s+/g, " ").trim()
  return `${entry.dutyType}|${(entry.dutyCode ?? "").trim().toUpperCase()}|${description}`
}

/** The day after a YYYY-MM-DD, on the calendar (no zone involved). */
function nextDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}

export interface DutyRun {
  /** The first day's entry first; a day holding two copies keeps both. */
  entries: ScheduleEntry[]
  startDate: string
  endDate: string
}

/**
 * Whole-day duties grouped into runs: the same duty on consecutive days (or
 * twice on one day — a past import's duplicate) is one run. In date order.
 * Timed duties are not grouped; pass only whole-day ones.
 */
export function groupDutyRuns(entries: readonly ScheduleEntry[]): DutyRun[] {
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  const runs: DutyRun[] = []
  const open = new Map<string, DutyRun>()
  for (const entry of sorted) {
    const key = dutyRunKey(entry)
    const run = open.get(key)
    if (run && (run.endDate === entry.date || nextDay(run.endDate) === entry.date)) {
      run.endDate = entry.date
      run.entries.push(entry)
      continue
    }
    const fresh: DutyRun = { entries: [entry], startDate: entry.date, endDate: entry.date }
    open.set(key, fresh)
    runs.push(fresh)
  }
  return runs
}

/**
 * The duties without the training days the logbook already has as a simulator
 * session: an older import wrote both, the roster's with no hours on it, so
 * one session was two bars, two cards and two lines of the roster sent home.
 */
export function withoutLoggedSims<E extends Pick<ScheduleEntry, "date" | "dutyType" | "reportTime">>(entries: readonly E[], flights: readonly FlightLog[]): E[] {
  const sims = new Set(flights.filter((f) => f.deletedAt == null && isSimulatorEntry(f)).map((f) => f.date))
  return entries.filter((e) => !(e.dutyType === "training" && !e.reportTime && sims.has(e.date)))
}
