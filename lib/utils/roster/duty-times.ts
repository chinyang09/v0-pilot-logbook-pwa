/**
 * How long before the scheduled OUT a pilot reports, and how long after the
 * last IN the duty goes on — the company's own figures (the owner, 24 Dec
 * 2026: "adjustable through settings … it can change anytime or between
 * companies").
 *
 * They are DATED. A new figure applies to duties from the day it took effect,
 * so a change of company does not work last month's duties out again: their
 * report, FDP and rest stay as they were flown. Pure.
 */

import type { DutyTimeChange, DutyTimeDefaults } from "@/types/db/stores.types"
import { POST_FLIGHT_CHECK_MIN, PRE_FLIGHT_CHECK_MIN } from "./regulation-definitions"

export interface CheckTimes {
  /** Minutes from report to the scheduled OUT. */
  report: number
  /** Minutes from the last IN to the end of the duty. */
  debrief: number
}

export type CheckTimesOn = (date: string) => CheckTimes

export const REGULATION_CHECK_TIMES: CheckTimes = { report: PRE_FLIGHT_CHECK_MIN, debrief: POST_FLIGHT_CHECK_MIN }

/** Everything on the regulation's minimum — what a caller with no settings gets. */
export const regulationCheckTimes: CheckTimesOn = () => REGULATION_CHECK_TIMES

/** The choices offered: every five minutes to two hours, report never 0. */
const MAX_MIN = 240
const minutes = (v: unknown, fallback: number, least: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= least && v <= MAX_MIN ? Math.round(v) : fallback

const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s)

/** The dated changes, oldest first; one that is not readable is left out. */
export function changesOf(d: Pick<DutyTimeDefaults, "changes"> | null | undefined): DutyTimeChange[] {
  if (!Array.isArray(d?.changes)) return []
  return d.changes.filter((c) => c && isDay(c.from)).sort((a, b) => a.from.localeCompare(b.from))
}

/** The report and debrief in force on a duty's date. */
export function checkTimesOf(d: DutyTimeDefaults | null | undefined): CheckTimesOn {
  const base: CheckTimes = {
    report: minutes(d?.minutesBeforeOut, PRE_FLIGHT_CHECK_MIN, 5),
    debrief: minutes(d?.minutesAfterIn, POST_FLIGHT_CHECK_MIN, 0),
  }
  const changes = changesOf(d).map((c) => ({ from: c.from, times: { report: minutes(c.report, base.report, 5), debrief: minutes(c.debrief, base.debrief, 0) } }))
  if (changes.length === 0) return () => base
  return (date) => {
    let out = base
    for (const c of changes) {
      if (c.from > date) break
      out = c.times
    }
    return out
  }
}

/**
 * Para 7(2): at least 90 minutes for the checks before and after a flight, at
 * least 60 of them before it. What is short of it, in a few words; "" when it
 * is met. Said, never refused: the figure is the pilot's company's.
 */
export function underRegulation(t: CheckTimes): string {
  if (t.report < PRE_FLIGHT_CHECK_MIN) return `Under CAAS's ${PRE_FLIGHT_CHECK_MIN} min before a flight.`
  const both = PRE_FLIGHT_CHECK_MIN + POST_FLIGHT_CHECK_MIN
  if (t.report + t.debrief < both) return `Under CAAS's ${both} min for both together.`
  return ""
}
