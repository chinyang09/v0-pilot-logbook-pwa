/**
 * A calendar MONTH or YEAR as a period of the Summary ("2026-12", "2026").
 *
 * The rolling windows (7 / 28 days, 12 months) are how the limits are written;
 * a payslip, the company's own report, a logbook's page totals and every
 * "hours last year" on a form go by the calendar. A flight is in the month of
 * its UTC date, as it is everywhere else. PURE.
 */
import { formatDay } from "./date"

/** "2026-12" for a month, "2026" for a year. */
export type CalendarSpan = string

export const isYear = (span: CalendarSpan): boolean => span.length === 4

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** "December 2026", or the year alone. */
export function spanName(span: CalendarSpan): string {
  return isYear(span) ? span : `${MONTHS[Number(span.slice(5, 7)) - 1]} ${span.slice(0, 4)}`
}

export const monthName = (span: CalendarSpan): string => MONTHS[Number(span.slice(5, 7)) - 1]

/** "Dec 26" / "2026", for a button. */
export function spanShort(span: CalendarSpan): string {
  return isYear(span) ? span : formatDay(`${span}-01`, { weekday: false }).replace(/^\d+ /, "")
}

/** The month before a "YYYY-MM". */
export function previousMonth(month: CalendarSpan): CalendarSpan {
  const [y, m] = month.split("-").map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`
}

/** Its days, no further than `today` while it is still running. */
export function resolveSpan(span: CalendarSpan, today: string): { fromIso: string; toIso: string; label: string } {
  const [y, m] = span.split("-").map(Number)
  const fromIso = isYear(span) ? `${span}-01-01` : `${span}-01`
  const end = isYear(span) ? `${span}-12-31` : `${span}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`
  const running = today >= fromIso && today < end
  return { fromIso, toIso: running ? today : end, label: running ? `${spanName(span)} so far` : spanName(span) }
}

/** What the period menu offers on `today`: this month and the last, this year and the last. */
export function spanChoices(today: string): { span: CalendarSpan; hint: string }[] {
  const month = today.slice(0, 7)
  const year = today.slice(0, 4)
  return [
    { span: month, hint: "This month" },
    { span: previousMonth(month), hint: "Last month" },
    { span: year, hint: "This year" },
    { span: String(Number(year) - 1), hint: "Last year" },
  ]
}
