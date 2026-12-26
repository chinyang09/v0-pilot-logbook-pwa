/**
 * The roster as a message for the people at home: which days the pilot is
 * working, where they are going, when they leave and when they are back. PURE.
 *
 * Everything is on ONE clock, home's, whatever the pilot reads the app in —
 * "back 13:20" has to be the time on the kitchen wall. No other crew are
 * named, and no company codes: a standby is "On standby", a day off "Off". A
 * day nothing is known about says so rather than reading as free.
 */

import { inFlownOrder, pushedOn } from "@/lib/utils/leg-order"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { formatDayAt } from "@/lib/utils/date"
import { getEntryType } from "@/lib/utils/entry-type"
import { expectedInMs, scheduledOutMs } from "@/lib/utils/flight-day"
import { withoutLoggedSims } from "@/lib/utils/roster/duty-runs"
import { DEFAULT_HOME_BASE, isBackupDay, isOpenDay } from "@/lib/utils/roster/days-off"
import type { CheckTimesOn } from "@/lib/utils/roster/duty-times"
import type { FlightLog } from "@/types/entities/flight.types"
import type { ScheduleEntry } from "@/types/entities/roster.types"

const MIN = 60_000
const DAY = 86_400_000
/** This long on the ground is a night, not a turnaround. */
const REST_GAP_MS = 8 * 60 * MIN

export interface RosterShareInput {
  flights: readonly FlightLog[]
  entries: readonly ScheduleEntry[]
  /** Now; the first day is home's today. */
  nowMs: number
  days: number
  /** What an airport is called: its city. */
  placeOf: (code: string) => string
  timesOn: CheckTimesOn
  /** An instant on home's clock, as the pilot writes one. */
  clock: (ms: number) => string
  /** "Singapore" — whose clock it is. */
  zoneName: string
  zone?: string
  /** Home's offset from UTC, ms. */
  offsetMs?: number
}

interface Leg {
  number: string
  from: string
  to: string
  outMs: number
  inMs: number
  reportMs: number | null
}
interface Item {
  atMs: number
  title: string
  detail: string
}

const home = new Set(DEFAULT_HOME_BASE)
const codeOf = (icao: string | undefined, iata: string | undefined) => (icao || iata || "").toUpperCase()

function legsOf(flights: readonly FlightLog[]): Leg[] {
  const out: (Leg & { f: FlightLog })[] = []
  const pushed = pushedOn(flights)
  for (const f of flights) {
    if (f.deletedAt != null || !f.date || getEntryType(f) === "simulator") continue
    // One a late leg has already made later says when it can go, not when it was to.
    const late = pushed.get(f.id)
    const outMs = late ? late.outMs : f.outTime ? flightInstantMs(f.date, f.outTime) : scheduledOutMs(f)
    if (outMs === null) continue
    const inMs = late ? late.inMs : expectedInMs(f)
    let reportMs: number | null = null
    if (f.reportTime) {
      const at = flightInstantMs(f.date, f.reportTime)
      reportMs = at === null ? null : at > outMs ? at - DAY : at
    }
    out.push({ f, number: f.flightNumber || "", from: codeOf(f.departureIcao, f.departureIata), to: codeOf(f.arrivalIcao, f.arrivalIata), outMs, inMs: Math.max(inMs ?? outMs, outMs), reportMs })
  }
  return inFlownOrder(out.sort((a, b) => a.outMs - b.outMs), (l) => l.f)
}

/** "Penang and back", "To Jakarta", "Home from Jakarta", "Penang, Medan and back". */
export function whereTo(legs: readonly Pick<Leg, "from" | "to">[], placeOf: (code: string) => string): string {
  const first = legs[0].from
  const last = legs[legs.length - 1].to
  const away: string[] = []
  const visits = new Map<string, number>()
  for (const l of legs) {
    if (!l.to || home.has(l.to)) continue
    const p = placeOf(l.to)
    if (!visits.has(p)) away.push(p)
    visits.set(p, (visits.get(p) ?? 0) + 1)
  }
  if (home.has(first) && home.has(last)) {
    if (away.length === 0) return "A flight from home and back"
    const twice = away.length === 1 && (visits.get(away[0]) ?? 0) > 1
    return `${away.join(", ")} and back${twice ? `, ${visits.get(away[0]) === 2 ? "twice" : `${visits.get(away[0])} times`}` : ""}`
  }
  if (home.has(last)) return `Home from ${placeOf(first)}`
  const to = away.length > 0 ? away.join(", ") : placeOf(last)
  return home.has(first) || !first ? `To ${to}` : `${placeOf(first)} to ${to}`
}

const REST = { off: "Off", leave: "On leave" } as const
const STANDBY = "On standby"
const OPEN_DAY = "Nothing planned"
const MAY_CHANGE = "Free, may change"
const OPEN = new Set([OPEN_DAY, MAY_CHANGE])

function instant(date: string, time: string | undefined): number | null {
  if (!time) return null
  const at = Date.parse(`${date}T${time}:00Z`)
  return Number.isNaN(at) ? null : at
}

export function rosterShareText(input: RosterShareInput): string {
  const { flights, entries, nowMs, days, placeOf, timesOn, clock, zoneName, zone = "Asia/Singapore", offsetMs = 8 * 60 * MIN } = input
  const dayIndex = (ms: number) => Math.floor((ms + offsetMs) / DAY)
  const dayStart = (index: number) => index * DAY - offsetMs
  const dayName = (index: number) => formatDayAt(dayStart(index) + DAY / 2, zone, { year: false })
  const weekday = (ms: number) => dayName(dayIndex(ms)).split(",")[0]
  const first = dayIndex(nowMs)
  const last = first + days - 1
  /** A time, with its day where that is another one. */
  const when = (ms: number, on: number) => `${clock(ms)}${dayIndex(ms) === on ? "" : ` ${weekday(ms)}`}`

  const items = new Map<number, Item[]>()
  const put = (day: number, item: Item) => items.set(day, [...(items.get(day) ?? []), item])

  /* The flying: sectors with no night between them are one duty. */
  const duties: Leg[][] = []
  for (const l of legsOf(flights)) {
    const open = duties[duties.length - 1]
    if (open && l.outMs - open[open.length - 1].inMs < REST_GAP_MS) open.push(l)
    else duties.push([l])
  }
  /** Where each duty left the pilot, for the nights between. */
  const left: { atMs: number; at: string }[] = []
  duties.forEach((legs, i) => {
    const end = legs[legs.length - 1]
    const report = legs[0].reportMs ?? legs[0].outMs - timesOn(new Date(legs[0].outMs).toISOString().slice(0, 10)).report * MIN
    const on = dayIndex(report)
    left.push({ atMs: end.inMs, at: end.to })
    const away = !!end.to && !home.has(end.to)
    const nextOut = duties[i + 1]?.[0].outMs
    const back = away ? "lands" : "back"
    put(on, {
      atMs: report,
      title: whereTo(legs, placeOf) + (away && nextOut !== undefined && dayIndex(nextOut) > dayIndex(end.inMs) ? ", staying over" : ""),
      detail: [legs.map((l) => l.number).filter(Boolean).join(", "), `report ${when(report, on)}, ${back} ${when(end.inMs, on)}`].filter(Boolean).join(" · "),
    })
  })

  for (const f of flights) {
    if (f.deletedAt != null || getEntryType(f) !== "simulator") continue
    const start = instant(f.date, f.outTime || f.scheduledOut)
    if (start === null) continue
    let end = instant(f.date, f.inTime || f.scheduledIn)
    if (end !== null && end <= start) end += DAY
    put(dayIndex(start), { atMs: start, title: "Simulator", detail: `${clock(start)}${end === null ? "" : `–${when(end, dayIndex(start))}`}` })
  }

  for (const e of withoutLoggedSims(entries, flights)) {
    if (e.deletedAt != null || e.dutyType === "flight") continue
    if (e.dutyType === "off" || e.dutyType === "leave") {
      // A whole day is its own date, whatever the clock.
      put(Math.floor(Date.parse(`${e.date}T00:00:00Z`) / DAY), { atMs: 0, title: REST[e.dutyType], detail: "" })
      continue
    }
    const start = instant(e.date, e.reportTime)
    // A working day with nothing on it. A Backup day ahead is free unless the company uses it.
    const day = Math.floor(Date.parse(`${e.date}T00:00:00Z`) / DAY)
    if (isOpenDay(e)) {
      put(day, { atMs: 0, title: isBackupDay(e) && day > first ? MAY_CHANGE : OPEN_DAY, detail: "" })
      continue
    }
    const title = e.dutyType === "standby" ? STANDBY : e.dutyType === "training" ? "Training" : (e.dutyDescription || "Ground duty").trim()
    if (start === null) {
      put(day, { atMs: 0, title, detail: "" })
      continue
    }
    const on = dayIndex(start)
    let end = instant(e.date, e.debriefTime)
    if (end !== null && end <= start) end += DAY
    // Called out: the flight says the rest of the day.
    if (e.dutyType === "standby" && end !== null && duties.some((d) => d[0].outMs > start && d[0].outMs < end! + 3 * 60 * MIN)) continue
    put(on, { atMs: start, title, detail: `${clock(start)}${end === null ? "" : `–${when(end, on)}`}` })
  }

  /* A line a day; days that say the same thing are one line. */
  const rows: { from: number; to: number; title: string; detail: string; whole: boolean }[] = []
  for (let day = first; day <= last; day++) {
    const all = (items.get(day) ?? []).sort((a, b) => a.atMs - b.atMs).filter((x, i, same) => same.findIndex((y) => y.title === x.title && y.detail === x.detail) === i)
    // On leave from a standby, or called for a flight after all: that says the day.
    const list = all.some((x) => x.title === REST.leave)
      ? all.filter((x) => x.title !== STANDBY && !OPEN.has(x.title))
      : all.some((x) => x.detail)
        ? all.filter((x) => x.detail || (!OPEN.has(x.title) && x.title !== STANDBY))
        : all
    if (list.length === 0) {
      // Landed by the END of the day: a flight in at 00:45 leaves the whole of
      // that day away (TR134 to Xi'an), and it read "Nothing rostered".
      const stay = left.filter((l) => l.atMs < dayStart(day + 1)).at(-1)
      // Home in the small hours: "Nothing rostered" was said of the morning they land.
      const landed = stay && home.has(stay.at) && stay.atMs >= dayStart(day)
      const title = landed ? `Home from ${clock(stay.atMs)}` : stay?.at && !home.has(stay.at) && duties.some((d) => d[0].outMs >= dayStart(day)) ? `In ${placeOf(stay.at)}` : "Nothing rostered"
      list.push({ atMs: 0, title, detail: "" })
    }
    for (const x of list) {
      const was = rows[rows.length - 1]
      if (list.length === 1 && !x.detail && was?.whole && was.title === x.title && was.to === day - 1) was.to = day
      else rows.push({ from: day, to: day, title: x.title, detail: x.detail, whole: list.length === 1 && !x.detail })
    }
  }
  const lines = rows.map((r) => {
    const name = r.from === r.to ? dayName(r.from) : `${dayName(r.from)} – ${dayName(r.to)}`
    return `${name} · ${r.title}${r.detail ? `\n${r.detail}` : ""}`
  })
  return [`My roster, ${formatDayAt(dayStart(first) + DAY / 2, zone, { weekday: false, year: false })} – ${formatDayAt(dayStart(last) + DAY / 2, zone, { weekday: false, year: false })}`, `${zoneName} time`, "", lines.join("\n\n")].join("\n")
}

/** Every airport the text could name, for reading them once. */
export function rosterPlaces(flights: readonly FlightLog[], fromDate: string): string[] {
  const out = new Set<string>()
  for (const f of flights) {
    if (f.deletedAt != null || f.date < fromDate) continue
    if (f.departureIcao) out.add(f.departureIcao)
    if (f.arrivalIcao) out.add(f.arrivalIcao)
  }
  return [...out].sort()
}
