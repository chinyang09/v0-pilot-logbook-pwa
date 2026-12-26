/**
 * Calling in sick, and any other leave or day off that lands on a day already
 * rostered: which duties it takes off, and the company's codes for the kind of
 * duty being entered. PURE — `duty-detail-panel.tsx` asks and writes.
 *
 * The leave went onto the roster beside the duty it was instead of. The Flight
 * Deck went on counting down to a report nobody was going to, its hours stayed
 * in the limits ahead, and each sector had to be found and binned by itself.
 *
 * | | Rule |
 * |---|---|
 * | whose day | HOME's: a leave day is a day in Singapore, and TR536 of "26 Dec" reports at 05:50 on the 27th |
 * | a duty is on | the day it REPORTS. One that lands in the small hours of a leave day was flown the day before |
 * | a trip | is one thing: not going out is not coming back either, whichever of its days the leave is on |
 * | never | a sector off blocks, signed or locked, and the duty it is in |
 */

import { inFlownOrder } from "@/lib/utils/leg-order"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { getEntryType } from "@/lib/utils/entry-type"
import { expectedInMs, scheduledOutMs } from "@/lib/utils/flight-day"
import { DEFAULT_HOME_BASE } from "@/lib/utils/roster/days-off"
import type { CheckTimesOn } from "@/lib/utils/roster/duty-times"
import type { FlightLog } from "@/types/entities/flight.types"
import type { DutyType, ScheduleEntry } from "@/types/entities/roster.types"

const MIN = 60_000
const DAY = 86_400_000
const HOME_OFFSET_MS = 8 * 60 * MIN
/** This long on the ground is a rest, not a turnaround. */
const REST_GAP_MS = 8 * 60 * MIN

export interface RosteredDuty {
  id: string
  /** "TR536, TR537", "SBYC". */
  label: string
  /** Its report, or null where the roster gives the day no times. */
  startMs: number | null
  /** The day at home it is on. */
  day: string
  flightIds: string[]
  entryIds: string[]
}

export const homeDayOf = (ms: number): string => new Date(ms + HOME_OFFSET_MS).toISOString().slice(0, 10)

/**
 * The UTC date of a duty that starts at `start` (HH:MM, UTC) on a day at HOME.
 * The company's SBYC is "0600L - 1800L" and its window is kept as 22:00–10:00:
 * for a standby on the 29th that is 22:00 on the 28th.
 */
export function utcDateFor(homeDay: string, start: string): string {
  const same = Date.parse(`${homeDay}T${start}:00Z`)
  return homeDayOf(same) === homeDay ? homeDay : new Date(same - DAY).toISOString().slice(0, 10)
}

const home = new Set(DEFAULT_HOME_BASE)

interface Leg {
  f: FlightLog
  outMs: number
  inMs: number
}

function reportOf(leg: Leg, timesOn: CheckTimesOn): number {
  const stated = leg.f.reportTime ? flightInstantMs(leg.f.date, leg.f.reportTime) : null
  if (stated !== null) return stated > leg.outMs ? stated - DAY : stated
  return leg.outMs - timesOn(leg.f.date).report * MIN
}

/** The rostered duties, not begun, that report on one of the home days `from` … `to`; earliest first. */
export function dutiesOnDays(flights: readonly FlightLog[], entries: readonly ScheduleEntry[], from: string, to: string, timesOn: CheckTimesOn): RosteredDuty[] {
  if (!from || !to || to < from) return []
  const inRange = (day: string) => day >= from && day <= to
  const out: RosteredDuty[] = []

  const legs: Leg[] = []
  for (const f of flights) {
    if (f.deletedAt != null || !f.date) continue
    const outMs = f.outTime ? flightInstantMs(f.date, f.outTime) : scheduledOutMs(f)
    if (outMs === null) continue
    const inMs = expectedInMs(f) ?? outMs
    if (getEntryType(f) === "simulator") {
      const day = homeDayOf(outMs)
      if (inRange(day) && !f.outTime && !f.signature && !f.isLocked) out.push({ id: f.id, label: f.simSessionCode || "Simulator", startMs: outMs, day, flightIds: [f.id], entryIds: [] })
      continue
    }
    legs.push({ f, outMs, inMs: Math.max(inMs, outMs) })
  }
  legs.sort((a, b) => a.outMs - b.outMs || a.f.id.localeCompare(b.f.id))
  const flown = inFlownOrder(legs, (l) => l.f)

  const duties: Leg[][] = []
  for (const l of flown) {
    const open = duties[duties.length - 1]
    if (open && l.outMs - open[open.length - 1].inMs < REST_GAP_MS) open.push(l)
    else duties.push([l])
  }
  /* Duties are one TRIP while the one before left the pilot away from home. */
  const trips: Leg[][][] = []
  for (const d of duties) {
    // One with a sector flown, signed or locked is over: what follows it stands on its own.
    if (d.some(({ f }) => f.outTime || f.inTime || f.signature || f.isLocked)) {
      trips.push([])
      continue
    }
    const open = trips[trips.length - 1]
    const at = open?.length ? open[open.length - 1][open[open.length - 1].length - 1].f : null
    const away = !!at && !!(at.arrivalIcao || at.arrivalIata) && !home.has(at.arrivalIcao) && !home.has(at.arrivalIata)
    if (away) open.push(d)
    else trips.push([d])
  }
  for (const trip of trips) {
    const reports = trip.map((d) => reportOf(d[0], timesOn))
    if (!reports.some((ms) => inRange(homeDayOf(ms)))) continue
    const all = trip.flat().map((l) => l.f)
    out.push({
      id: all[0].id,
      label: all.map((f) => f.flightNumber || "Flight").join(", "),
      startMs: reports[0],
      day: homeDayOf(reports[0]),
      flightIds: all.map((f) => f.id),
      entryIds: [],
    })
  }

  for (const e of entries) {
    if (e.deletedAt != null || e.dutyType === "off" || e.dutyType === "leave" || e.dutyType === "flight" || e.dutyCode === "CNX") continue
    const at = e.reportTime ? Date.parse(`${e.date}T${e.reportTime}:00Z`) : NaN
    const startMs = Number.isNaN(at) ? null : at
    const day = startMs === null ? e.date : homeDayOf(startMs)
    if (inRange(day)) out.push({ id: e.id, label: e.dutyCode || "Duty", startMs, day, flightIds: [], entryIds: [e.id] })
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || (a.startMs ?? 0) - (b.startMs ?? 0))
}

export interface KnownCode {
  code: string
  description: string
  start: string
  end: string
}

/**
 * The codes the company has used on this roster for one kind of duty, the most
 * used first, each with the words and the hours it last had: nobody remembers
 * whether sick leave is PSL or CSL.
 */
export function knownCodes(entries: readonly ScheduleEntry[], type: DutyType, max = 10): KnownCode[] {
  const seen = new Map<string, { n: number; last: ScheduleEntry }>()
  for (const e of entries) {
    if (e.deletedAt != null || e.dutyType !== type || !e.dutyCode || e.dutyCode === "CNX") continue
    const held = seen.get(e.dutyCode)
    if (!held) seen.set(e.dutyCode, { n: 1, last: e })
    else {
      held.n++
      if (e.date > held.last.date) held.last = e
    }
  }
  return [...seen.entries()]
    .sort(([a, x], [b, y]) => y.n - x.n || a.localeCompare(b))
    .slice(0, max)
    .map(([code, { last }]) => ({ code, description: (last.dutyDescription ?? "").replace(/\s+/g, " ").trim(), start: last.reportTime ?? "", end: last.debriefTime ?? "" }))
}
