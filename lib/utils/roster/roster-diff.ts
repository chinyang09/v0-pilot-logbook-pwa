/**
 * What a NEW roster changes about the one held.
 *
 * Roster duties (standby, days off, leave, ground) used only to be ADDED: a
 * standby the company turned into leave stayed beside it for good, counted
 * toward the duty limits, and could be the Flight Deck's next duty. And an
 * older report put back what a newer one had withdrawn. So a report is read
 * for what it no longer says as well:
 *
 * | | Rule |
 * |---|---|
 * | the days it speaks for | every day of its range it could READ a row on, and the day after a flight row with none of its own (the duty that spills over midnight has one row). A day whose row was not read is never touched |
 * | withdrawn | a duty an IMPORT wrote, on such a day, that the report does not carry. One the pilot added, or changed by hand since, stays |
 * | an older report | says nothing about a day a newer one has spoken for |
 *
 * Withdrawn means binned (30 days), and every changed day is SAID once the
 * import is written (`rosterChanges`). Pure.
 */

import { isDateOnlyDuty } from "@/lib/utils/roster/duty-runs"
import type { FlightLog } from "@/types/entities/flight.types"
import type { DutyType, ScheduleEntry } from "@/types/entities/roster.types"
import { getEntryType, isSimulatorEntry } from "@/lib/utils/entry-type"
import { isLoggedFlight } from "@/lib/utils/flight-calculations"
import { DUTY_BREAK_MINUTES } from "@/lib/utils/roster/fdp-calculator"
import { shiftIsoDate } from "@/lib/utils/roster/sim-sessions"
import { scheduledInMs, scheduledOutMs } from "@/lib/utils/flight-day"

const MIN = 60_000

/** The days a schedule report speaks for, on its own calendar. */
export interface ReportDays {
  range: { start: string; end: string }
  /** Minutes the report's calendar runs ahead of UTC (480 for a Singapore base). */
  offsetMin: number
  /** Days with a row that was read. */
  read: string[]
  /** Days with a row that was NOT — nothing on them is concluded. */
  unread: string[]
  /** Of `read`, the days with a flight duty. */
  flown: string[]
}

/** Is this day one the report can be held to? */
export function speaksFor(report: ReportDays | null | undefined, day: string): boolean {
  if (!report?.range.start || !report.range.end) return false
  if (day < report.range.start || day > report.range.end) return false
  if (report.unread.includes(day)) return false
  if (report.read.includes(day)) return true
  return report.flown.includes(shiftIsoDate(day, -1))
}

const dayAt = (ms: number, offsetMin: number) => new Date(ms + offsetMin * MIN).toISOString().slice(0, 10)

function instant(date: string, time: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time ?? "")
  const midnight = Date.parse(`${date}T00:00:00Z`)
  return m && !Number.isNaN(midnight) ? midnight + (Number(m[1]) * 60 + Number(m[2])) * MIN : null
}

type DutyLike = Pick<ScheduleEntry, "date" | "reportTime" | "dutyType">

/** The report's day a duty is on: a day off is its date, a timed one the day it starts at base. */
export function dutyDay(entry: DutyLike, offsetMin: number): string {
  const at = isDateOnlyDuty(entry.dutyType) ? null : instant(entry.date, entry.reportTime)
  return at === null ? entry.date : dayAt(at, offsetMin)
}

type FlightLike = Pick<FlightLog, "date" | "scheduledOut" | "scheduledIn" | "outTime" | "inTime">

/** The report's day a flight leaves on. */
export function flightDay(flight: FlightLike, offsetMin: number): string {
  const at = scheduledOutMs(flight) ?? instant(flight.date, flight.outTime)
  return at === null ? flight.date : dayAt(at, offsetMin)
}

/** An entry an import wrote and nobody has touched since. */
export function isReportsOwn(e: Pick<ScheduleEntry, "id" | "reportAt" | "importedAt" | "updatedAt">): boolean {
  if (!e.reportAt && !e.id.startsWith("duty:")) return false
  // An import stamps both within the same write; a hand edit or a restore moves only `updatedAt`.
  return (e.updatedAt ?? 0) - (e.importedAt ?? 0) < MIN
}

/** The newest schedule report each day has heard from. */
function heardByDay(entries: readonly ScheduleEntry[], flights: readonly FlightLog[], offsetMin: number): Map<string, number> {
  const heard = new Map<string, number>()
  const hear = (day: string, at: number | undefined | null) => {
    if (at && at > (heard.get(day) ?? 0)) heard.set(day, at)
  }
  // An entry from before the stamp was kept says only WHEN it was imported: the
  // report that brought it is no newer than that, and one generated before it
  // must not undo it (the sick leave of 24 Nov, taken off by November's report
  // read again).
  for (const e of entries) hear(dutyDay(e, offsetMin), e.reportAt ?? (e.id.startsWith("duty:") ? e.importedAt : null))
  for (const f of flights) if (f.deletedAt == null) hear(flightDay(f, offsetMin), f.scheduleReportAt)
  return heard
}

/**
 * Marks the sectors an OLDER report has still ahead on a day a newer one has
 * spoken for: swapped or dropped since (October's, read again in December, put
 * TR124 and TR125 back on the 16th). One it lists as flown is a fact, however old.
 */
export function markSuperseded<T extends { date: string; scheduledOut?: string; scheduledIn?: string; actualOut?: string }>(
  sectors: readonly T[],
  held: { entries: readonly ScheduleEntry[]; flights: readonly FlightLog[]; report: Pick<ReportDays, "offsetMin">; generatedAt: number | null | undefined },
): (T & { superseded?: true })[] {
  const { entries, flights, report, generatedAt } = held
  if (!generatedAt) return [...sectors]
  const heard = heardByDay(entries, flights, report.offsetMin)
  const legs = sectors
    .map((s, i) => ({ i, s, like: { date: s.date, scheduledOut: s.scheduledOut ?? "", scheduledIn: s.scheduledIn ?? "", outTime: "", inTime: "" } }))
    .map((l) => ({ ...l, at: scheduledOutMs(l.like) ?? instant(l.s.date, "12:00") ?? 0 }))
    .sort((a, b) => a.at - b.at)
  const gone = new Set<number>()
  // The way back goes with the way out: TR125 left on the 17th at home, a day the newer one had nothing to say of.
  let released = 0
  for (const { i, s, like, at } of legs) {
    if (s.actualOut) continue
    if ((heard.get(flightDay(like, report.offsetMin)) ?? 0) > generatedAt || at < released) {
      gone.add(i)
      released = (scheduledInMs(like) ?? at) + DUTY_BREAK_MINUTES * MIN
    }
  }
  return sectors.map((s, i) => (gone.has(i) ? { ...s, superseded: true as const } : s))
}

/** When the newest schedule report anything held came from was generated: synced, where the device's own watermark is not. */
export function newestScheduleReport(entries: readonly ScheduleEntry[], flights: readonly FlightLog[]): number {
  return [...entries.map((e) => e.reportAt), ...flights.map((f) => f.scheduleReportAt)].reduce<number>((n, at) => Math.max(n, at ?? 0), 0)
}

export interface RosterDutyPlan<T> {
  /** The report's duties to write. */
  write: T[]
  /** Entries it no longer carries. */
  withdraw: ScheduleEntry[]
}

export function planRosterDuties<T extends { date: string; dutyCode: string; dutyType: DutyType; startTime?: string }>(args: {
  report: ReportDays | null | undefined
  generatedAt: number | null | undefined
  duties: readonly T[]
  /** Every entry held, the binned ones included. */
  entries: readonly ScheduleEntry[]
  flights: readonly FlightLog[]
}): RosterDutyPlan<T> {
  const { report, generatedAt, duties, entries, flights } = args
  if (!report || !generatedAt) return { write: [...duties], withdraw: [] }
  const { offsetMin } = report

  const heard = heardByDay(entries, flights, offsetMin)
  const older = (day: string) => (heard.get(day) ?? 0) > generatedAt

  const carried = new Set(duties.map((d) => `${d.date}|${d.dutyCode}`))
  return {
    write: duties.filter((d) => !older(dutyDay({ date: d.date, reportTime: d.startTime, dutyType: d.dutyType }, offsetMin))),
    withdraw: entries.filter((e) => {
      if (e.deletedAt != null || e.dutyType === "flight" || !isReportsOwn(e)) return false
      if (carried.has(`${e.date}|${e.dutyCode ?? ""}`)) return false
      const day = dutyDay(e, offsetMin)
      return speaksFor(report, day) && !older(day)
    }),
  }
}

/**
 * A flight still AHEAD that the report has dropped: rostered by an import,
 * nothing on it yet, on a day the report speaks for. It is offered for
 * removal already ticked — anything else missing from a report is the pilot's
 * to tick.
 */
export function isWithdrawnFlight(
  flight: FlightLog,
  report: ReportDays | null | undefined,
  generatedAt: number | null | undefined,
  todayUtc: string,
): boolean {
  if (!report || !generatedAt) return false
  if (flight.date < todayUtc || flight.outTime || flight.inTime) return false
  if (flight.signature || flight.isLocked) return false
  if (!flight.scheduleReportAt || flight.scheduleReportAt >= generatedAt) return false
  return speaksFor(report, flightDay(flight, report.offsetMin))
}

// ---------------------------------------------------------------- the changes

export interface RosterItem {
  /** "TR602 WSSS–WIII", "SBYE", "LOFF", "Simulator EBT1". */
  label: string
  startMs: number | null
  endMs: number | null
  /** Flown: its times are the record, not the roster's. */
  flown: boolean
}

export interface RosterChange {
  /** The day, on the report's calendar. */
  day: string
  /** What stood there and does not any more. */
  gone: RosterItem[]
  /** What stands there now and did not. */
  added: RosterItem[]
  /** The same duty at other times. */
  moved: { from: RosterItem; to: RosterItem }[]
}

const wrap = (start: number | null, end: number | null) => (start !== null && end !== null && end <= start ? end + 1440 * MIN : end)

/** What each day of the roster holds. */
export function rosterByDay(
  flights: readonly FlightLog[],
  entries: readonly ScheduleEntry[],
  report: ReportDays,
): Map<string, RosterItem[]> {
  const { offsetMin, range } = report
  const out = new Map<string, RosterItem[]>()
  const put = (day: string, item: RosterItem) => {
    if (day < range.start || day > range.end) return
    const list = out.get(day)
    if (list) list.push(item)
    else out.set(day, [item])
  }
  for (const f of flights) {
    if (f.deletedAt != null) continue
    if (isSimulatorEntry(f)) {
      const start = instant(f.date, f.outTime)
      put(start === null ? f.date : dayAt(start, offsetMin), {
        label: `Simulator${f.simSessionCode ? ` ${f.simSessionCode}` : ""}`,
        startMs: start,
        endMs: wrap(start, instant(f.date, f.inTime)),
        flown: false,
      })
      continue
    }
    const route = [f.departureIcao || f.departureIata, f.arrivalIcao || f.arrivalIata].filter(Boolean).join("–")
    put(flightDay(f, offsetMin), {
      label: [f.flightNumber, route].filter(Boolean).join(" ") || "Flight",
      startMs: scheduledOutMs(f),
      endMs: scheduledInMs(f),
      flown: isLoggedFlight(f) || getEntryType(f) !== "flight",
    })
  }
  for (const e of entries) {
    if (e.deletedAt != null) continue
    const whole = isDateOnlyDuty(e.dutyType)
    const start = whole ? null : instant(e.date, e.reportTime)
    put(dutyDay(e, offsetMin), {
      label: e.dutyCode || e.dutyDescription || "Duty",
      startMs: start,
      endMs: whole ? null : wrap(start, instant(e.date, e.debriefTime)),
      flown: false,
    })
  }
  for (const list of out.values()) list.sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
  return out
}

/**
 * The days that differ, in date order. Only days inside what was HELD before:
 * the first import of a month is a new roster, not forty changes to one.
 */
export function rosterChanges(before: Map<string, RosterItem[]>, after: Map<string, RosterItem[]>): RosterChange[] {
  const held = [...before.keys()].sort()
  if (held.length === 0) return []
  const [first, last] = [held[0], held[held.length - 1]]
  const days = [...new Set([...before.keys(), ...after.keys()])].filter((d) => d >= first && d <= last).sort()
  const changes: RosterChange[] = []
  for (const day of days) {
    const now = [...(after.get(day) ?? [])]
    const gone: RosterItem[] = []
    const moved: RosterChange["moved"] = []
    for (const item of before.get(day) ?? []) {
      const at = now.findIndex((n) => n.label === item.label)
      if (at < 0) {
        gone.push(item)
        continue
      }
      const [same] = now.splice(at, 1)
      const timed = !item.flown && !same.flown && item.startMs !== null && same.startMs !== null
      if (timed && (item.startMs !== same.startMs || item.endMs !== same.endMs)) moved.push({ from: item, to: same })
    }
    if (gone.length || now.length || moved.length) changes.push({ day, gone, added: now, moved })
  }
  return changes
}
