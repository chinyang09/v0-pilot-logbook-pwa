/**
 * The days off and leave the roster holds between today and a document's
 * expiry: when a medical can be booked. The expiry was a countdown alone, and
 * the pilot went to the calendar to find the days (the audit, 25 Dec 2026 —
 * a medical with 37 days to run and thirteen days off before it). What the
 * roster HOLDS only: a month not rostered yet is not free, it is unknown. Pure.
 */

import type { ScheduleEntry } from "@/types/entities/roster.types"
import { isRestDay } from "@/lib/utils/roster/duty-runs"

export interface FreeRun {
  from: string
  to: string
  days: number
}

const nextDay = (ymd: string) => new Date(Date.parse(`${ymd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

/** Runs of consecutive days off after `today`, up to and including `until`. Days off and leave run on as one. */
export function freeDaysBefore(entries: readonly ScheduleEntry[], today: string, until: string): FreeRun[] {
  const days = [...new Set(entries.filter((e) => e.deletedAt == null && isRestDay(e) && e.date > today && e.date <= until).map((e) => e.date))].sort()
  const out: FreeRun[] = []
  for (const d of days) {
    const run = out[out.length - 1]
    if (run && nextDay(run.to) === d) {
      run.to = d
      run.days++
    } else out.push({ from: d, to: d, days: 1 })
  }
  return out
}
