/**
 * What a pilot reads first in a new roster: how much flying, how many days
 * off, the nights away and the early mornings, where they have not been and
 * whom they have not flown with, and how near a limit it goes. The import said
 * what it had written and what had changed, never what the month was. PURE.
 *
 * Months are HOME's, as the company's are: a flight is in the month its duty
 * reports in on the wall in Singapore, though it is stored in UTC. The month
 * under way counts from now.
 */

import { crewOnDuty } from "@/lib/utils/dashboard/flight-brief"
import { limitsAt, tightestLimit, type LimitAt } from "@/lib/utils/dashboard/deck-timeline"
import { getEntryType } from "@/lib/utils/entry-type"
import { DEFAULT_HOME_BASE, isAvailableDay, isBackupDay } from "@/lib/utils/roster/days-off"
import type { DutyBlock } from "@/lib/utils/roster/duty-timeline"
import { createRollingIndex } from "@/lib/utils/roster/rolling-at"
import type { Personnel } from "@/types/entities/crew.types"
import type { FlightLog } from "@/types/entities/flight.types"
import type { ScheduleEntry } from "@/types/entities/roster.types"

const MIN = 60_000
const HOUR = 60 * MIN
const HOME_MS = 8 * HOUR
/** An early report, on home's wall: from 0400, before 0700. One in the small hours is a night's work. */
const EARLY = { from: 4, to: 7 }
/** The hours that make a duty an overnight one: 0200–0459 at home, the window of circadian low. */
const NIGHT = { from: 2 * HOUR, to: 5 * HOUR }

/** Whether a duty is worked through any of those hours. */
export function isOvernight(startMs: number, endMs: number): boolean {
  const midnight = Math.floor((startMs + HOME_MS) / (24 * HOUR)) * 24 * HOUR - HOME_MS
  return [midnight, midnight + 24 * HOUR].some((at) => startMs < at + NIGHT.to && endMs > at + NIGHT.from)
}

/** "2027-01": the month an instant is in on home's calendar. */
export const homeMonthOf = (ms: number) => homeOf(ms).slice(0, 7)

const homeOf = (ms: number) => new Date(ms + HOME_MS).toISOString()
const home = new Set(DEFAULT_HOME_BASE)

export interface MonthAhead {
  /** "2027-01" */
  month: string
  /** The month under way: counted from now. */
  rest: boolean
  sectors: number
  blockMinutes: number
  /** Duties that report in it, a simulator's and a ground course's too; standbys apart. */
  duties: number
  standbys: number
  /** Backup days, no hours on them, and Available Days: working days with nothing planned. */
  backups: number
  available: number
  daysOff: number
  leave: number
  /** Rests taken away from home: where, and the home day it lands there. */
  layovers: { at: string; day: string }[]
  /** Reports from 0400 and before 0700 at home, and the earliest of them on the clock. */
  early: { count: number; earliestMs: number } | null
  /** The home day each duty worked through 0200–0459 at home reports on. */
  overnight: string[]
  /** Airports never flown to before (ICAO, else IATA), in the order they come. */
  newPlaces: string[]
  /** Flight crew never flown with before, in the order they come. */
  newCrew: string[]
  /** The limit with the fewest hours left on any day of it, and when. */
  tightest: { limit: LimitAt; atMs: number } | null
}

export interface MonthAheadInput {
  flights: readonly FlightLog[]
  entries: readonly ScheduleEntry[]
  /** Every duty, flown and rostered (`buildDutyTimeline`). */
  blocks: readonly DutyBlock[]
  personnel: readonly Pick<Personnel, "id" | "name" | "isMe">[]
  nowMs: number
}

export function monthsAhead({ flights, entries, blocks, personnel, nowMs }: MonthAheadInput): MonthAhead[] {
  const today = homeOf(nowMs).slice(0, 10)
  const months = new Map<string, MonthAhead>()
  const of = (day: string): MonthAhead => {
    const month = day.slice(0, 7)
    let m = months.get(month)
    if (!m) {
      m = { month, rest: month === today.slice(0, 7), sectors: 0, blockMinutes: 0, duties: 0, standbys: 0, backups: 0, available: 0, daysOff: 0, leave: 0, layovers: [], early: null, overnight: [], newPlaces: [], newCrew: [], tightest: null }
      months.set(month, m)
    }
    return m
  }

  const live = flights.filter((f) => f.deletedAt == null)
  const byId = new Map(live.map((f) => [f.id, f]))
  const been = new Set<string>()
  for (const f of live) {
    if (getEntryType(f) === "flight" && f.outTime) for (const code of [f.arrivalIcao, f.arrivalIata]) if (code) been.add(code.toUpperCase())
  }

  const ordered = [...blocks].sort((a, b) => a.startMs - b.startMs)
  const index = createRollingIndex(ordered)
  ordered.forEach((b, i) => {
    if (b.startMs < nowMs) return
    const day = homeOf(b.startMs).slice(0, 10)
    const m = of(day)
    if (b.kind === "standby") {
      m.standbys++
      return
    }
    m.duties++
    const hour = Number(homeOf(b.startMs).slice(11, 13))
    if (isOvernight(b.startMs, b.endMs)) m.overnight.push(day)
    else if (hour >= EARLY.from && hour < EARLY.to) {
      const clock = (ms: number) => homeOf(ms).slice(11, 16)
      m.early = { count: (m.early?.count ?? 0) + 1, earliestMs: m.early && clock(m.early.earliestMs) <= clock(b.startMs) ? m.early.earliestMs : b.startMs }
    }
    const flown = b.sectors.filter((s) => !s.simulator)
    for (const s of flown) {
      if (s.positioning) continue
      m.sectors++
      m.blockMinutes += (s.inMs - s.outMs) / MIN
      const f = byId.get(s.id)
      const to = (f?.arrivalIcao || f?.arrivalIata || s.to || "").toUpperCase()
      const known = [f?.arrivalIcao, f?.arrivalIata, s.to].some((c) => !!c && been.has(c.toUpperCase()))
      if (to && !home.has(to) && !known) {
        m.newPlaces.push(to)
        been.add(to)
      }
    }
    const last = flown[flown.length - 1]
    const next = ordered[i + 1]
    if (last && last.to && !home.has(last.to.toUpperCase()) && next && next.kind === "flight") m.layovers.push({ at: last.to.toUpperCase(), day: homeOf(last.inMs).slice(0, 10) })
    const now = tightestLimit(limitsAt(index, b.endMs))
    if (now && (!m.tightest || now.remainingMinutes < m.tightest.limit.remainingMinutes)) m.tightest = { limit: now, atMs: b.endMs }
  })

  // Whole days are the day they are given for; one with leave on it is leave.
  const rest = new Map<string, "off" | "leave">()
  for (const e of entries) {
    if (e.deletedAt != null || e.date < today) continue
    if (e.dutyType === "leave" || (e.dutyType === "off" && rest.get(e.date) !== "leave")) rest.set(e.date, e.dutyType)
  }
  for (const [day, kind] of rest) of(day)[kind === "leave" ? "leave" : "daysOff"]++
  for (const e of entries) {
    if (e.date <= today || rest.has(e.date)) continue
    if (isBackupDay(e)) of(e.date).backups++
    else if (isAvailableDay(e)) of(e.date).available++
  }

  const met = new Set<string>()
  for (const [month, m] of [...months].sort(([a], [b]) => a.localeCompare(b))) {
    const legs = ordered
      .filter((b) => b.kind === "flight" && b.startMs >= nowMs && homeOf(b.startMs).startsWith(month))
      .flatMap((b) => b.sectors.flatMap((s) => byId.get(s.id) ?? []))
      .filter((f) => getEntryType(f) === "flight")
    for (const c of crewOnDuty(legs, live, personnel, today)) {
      if (c.cabin || c.count > 0 || met.has(c.name)) continue
      met.add(c.name)
      m.newCrew.push(c.name)
    }
  }
  // A month of days off alone is not a roster that has come out.
  return [...months.values()].filter((m) => m.duties + m.standbys + m.backups > 0).sort((a, b) => a.month.localeCompare(b.month))
}
