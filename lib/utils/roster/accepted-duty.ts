/**
 * A duty said yes to on the phone, onto the roster (Dec 2026). The Legality
 * Check answered "can I", and then the pilot typed the same day, report and
 * times again into a new duty or two new flights. PURE — the writes are
 * `lib/utils/add-to-roster.ts`.
 *
 * | | Becomes |
 * |---|---|
 * | a standby or ground duty | a roster entry on its UTC date, under the code the company gives those hours (`usualCode`: 06:00–18:00 is SBYC) |
 * | a flight duty | a scheduled flight per sector, so the duty, the FDP, the timeline and the gates know it as they know a rostered one |
 *
 * Crewing gives a report and a time back, not the sectors' own times. Those
 * are spread over the duty as a FIRST GUESS (`guessSectors`), said to be one,
 * until the published schedule is looked up, the pilot types them, or the next
 * roster brings them.
 */

import type { Fr24Timetable } from "@/lib/fr24/types"
import type { DutyPeriod, DutyType, ScheduleEntry, ScheduleEntryCreate } from "@/types/entities/roster.types"
import type { AskedDuty } from "@/lib/utils/roster/legality-check"
import type { CheckTimesOn } from "@/lib/utils/roster/duty-times"

const MIN = 60_000
const DAY = 86_400_000

export interface AcceptedSector {
  flightNumber: string
  /** ICAO, "" until chosen. */
  from: string
  to: string
  outMs: number
  inMs: number
  /** Where its times are from; "guess" is said on the row. "out": only its OUT is known ("outUsual": by its usual time), the IN still guessed. */
  times: "guess" | "schedule" | "usual" | "pilot" | "out" | "outUsual"
}

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16)

/**
 * The sectors of a duty known by its report, its last IN and how many there
 * are: equal blocks with equal turns between them, the first OUT the company's
 * report time after the report and the last IN the one crewing gave. Every
 * second sector goes home, as a turnaround does.
 */
export function guessSectors(asked: AskedDuty, start: string, home: string, timesOn: CheckTimesOn): AcceptedSector[] {
  const n = Math.max(1, asked.sectors)
  const firstOut = asked.reportMs + timesOn(dayOf(asked.reportMs)).report * MIN
  const span = Math.max(0, asked.endMs - firstOut)
  const block = Math.min(span / n, (asked.flightMinutes * MIN) / n)
  const turn = n > 1 ? (span - block * n) / (n - 1) : 0
  const round = (ms: number) => Math.round(ms / (5 * MIN)) * 5 * MIN
  let from = start
  return Array.from({ length: n }, (_, i) => {
    const outMs = i === 0 ? firstOut : round(firstOut + i * (block + turn))
    const inMs = i === n - 1 ? asked.endMs : round(firstOut + i * (block + turn) + block)
    // Away from home the first sector may be the one home; from it, the even ones are.
    const to = (from !== home && from !== "") || i % 2 === 1 ? home : ""
    const sector: AcceptedSector = { flightNumber: "", from, to, outMs, inMs: Math.max(inMs, outMs + 5 * MIN), times: "guess" }
    from = to
    return sector
  })
}

/** Each sector leaves from where the one before it arrives. */
export function chained(sectors: readonly AcceptedSector[]): AcceptedSector[] {
  return sectors.map((s, i) => (i === 0 || s.from === sectors[i - 1].to ? s : { ...s, from: sectors[i - 1].to }))
}

/** The number a return is flown under: TR274 out, TR275 back. "" where that says nothing. */
export function returnNumber(outbound: string): string {
  const m = /^([A-Z]{2,3}|[A-Z0-9]{2})?(\d{1,4})$/.exec(outbound.trim().toUpperCase().replace(/\s/g, ""))
  if (!m || Number(m[2]) % 2 !== 0) return ""
  return `${m[1] ?? ""}${String(Number(m[2]) + 1).padStart(m[2].length, "0")}`
}

/**
 * The flights of a route's timetable that leave inside a duty, nearest its own
 * guess first kept, in the order they leave. The timetable reaches about a
 * week: past its last day a flight is taken at the time it leaves on that day,
 * and `usual` says so.
 */
export function flightsInside(
  flights: Fr24Timetable["flights"],
  sector: Pick<AcceptedSector, "outMs">,
  fromMs: number,
  toMs: number,
  limit = 6,
): { number: string; outMs: number; usual: boolean }[] {
  const reach = Math.max(0, ...flights.flatMap((f) => f.departures.map((d) => Date.parse(d.at))))
  return flights
    .flatMap((f) => {
      const times = f.departures.map((d) => Date.parse(d.at))
      const listed = times.find((ms) => ms >= fromMs && ms <= toMs)
      if (listed !== undefined) return [{ number: f.number, outMs: listed, usual: false }]
      const last = times[times.length - 1]
      if (fromMs <= reach || last === undefined) return []
      const outMs = last + Math.ceil((fromMs - last) / DAY) * DAY
      return outMs <= toMs ? [{ number: f.number, outMs, usual: true }] : []
    })
    .sort((a, b) => Math.abs(a.outMs - sector.outMs) - Math.abs(b.outMs - sector.outMs))
    .slice(0, limit)
    .sort((a, b) => a.outMs - b.outMs)
}

/** One sector numbered. The way back is numbered off the way out, until the pilot numbers it. */
export function numbered(sectors: readonly AcceptedSector[], at: number, value: string): AcceptedSector[] {
  const back = sectors[at + 1]
  const follows = at % 2 === 0 && back && back.flightNumber === returnNumber(sectors[at].flightNumber)
  return sectors.map((s, i) => (i === at ? { ...s, flightNumber: value } : follows && i === at + 1 ? { ...s, flightNumber: returnNumber(value) } : s))
}

/**
 * A flight of the timetable taken for a sector: its number and its OUT. What is
 * only guessed after it moves with it; the last IN is crewing's and stays.
 */
export function withFlight(sectors: readonly AcceptedSector[], at: number, flight: { number: string; outMs: number; usual: boolean }): AcceptedSector[] {
  const by = flight.outMs - sectors[at].outMs
  return numbered(sectors, at, flight.number).map((s, i) => {
    if (i < at || (i > at && s.times !== "guess")) return s
    const outMs = s.outMs + by
    const inMs = i === sectors.length - 1 && s.inMs > outMs ? s.inMs : s.inMs + by
    return { ...s, outMs, inMs, ...(i === at ? { times: flight.usual ? ("outUsual" as const) : ("out" as const) } : {}) }
  })
}

/** Why it cannot go onto the roster yet, in words. */
export function sectorsBlocked(sectors: readonly AcceptedSector[]): string | null {
  for (let i = 0; i < sectors.length; i++) {
    const s = sectors[i]
    const which = sectors.length > 1 ? `sector ${i + 1}` : "the flight"
    if (!s.from) return `Where does ${which} leave from?`
    if (!s.to) return `Where does ${which} go?`
    if (i > 0 && s.outMs < sectors[i - 1].inMs) return `Sector ${i + 1} leaves before sector ${i} is in`
  }
  return null
}

/** The duty as its sectors now have it: what the check is asked again. */
export function askedOf(asked: AskedDuty, sectors: readonly AcceptedSector[]): AskedDuty {
  if (asked.kind !== "flight" || sectors.length === 0) return asked
  return {
    ...asked,
    legs: sectors.map(({ outMs, inMs }) => ({ outMs, inMs })),
    endMs: sectors[sectors.length - 1].inMs,
    flightMinutes: Math.round(sectors.reduce((n, s) => n + Math.max(0, s.inMs - s.outMs), 0) / MIN),
  }
}

/** What each sector writes on a new flight. The report is kept where it is not the one the first OUT implies — and is the duty's (`runsOn`: it was reported for already). */
export function sectorFields(sectors: readonly AcceptedSector[], reportMs: number, timesOn: CheckTimesOn, runsOn = false) {
  return sectors.map((s, i) => {
    const implied = s.outMs - timesOn(dayOf(s.outMs)).report * MIN
    return {
      date: dayOf(s.outMs),
      flightNumber: s.flightNumber.trim().toUpperCase().replace(/\s/g, ""),
      scheduledOut: hhmm(s.outMs),
      scheduledIn: hhmm(s.inMs),
      ...(i === 0 && !runsOn && implied !== reportMs ? { reportTime: hhmm(reportMs) } : {}),
    }
  })
}

type EntryLike = Pick<ScheduleEntry, "date" | "dutyType" | "dutyCode" | "dutyDescription" | "reportTime" | "debriefTime" | "deletedAt">

/**
 * What the company calls these hours: the code its own reports have put on the
 * same window, the latest one; for a standby with no such window, the code it
 * uses most. A ground duty of no known window has no name of its own.
 */
export function usualCode(entries: readonly EntryLike[], type: DutyType, startMs: number, endMs: number): { code: string; description: string } {
  const start = hhmm(startMs)
  // A standby to 23:59 is one to midnight.
  const near = (a: string | undefined, b: string) => {
    if (!a) return false
    const [h, m] = a.split(":").map(Number)
    const [p, q] = b.split(":").map(Number)
    const gap = Math.abs(h * 60 + m - (p * 60 + q))
    return Math.min(gap, 1440 - gap) <= 1
  }
  const own = entries.filter((e) => e.deletedAt == null && e.dutyType === type && e.dutyCode && e.dutyCode !== "CNX")
  const same = own.filter((e) => near(e.reportTime, start) && near(e.debriefTime, hhmm(endMs)))
  const latest = same.reduce<EntryLike | null>((a, e) => (!a || e.date > a.date ? e : a), null)
  if (latest) return { code: latest.dutyCode!, description: latest.dutyDescription ?? "" }
  return { code: type === "standby" ? "SBY" : "", description: "" }
}

/** A standby or ground duty as the roster keeps one, in UTC. */
export function entryOf(asked: AskedDuty, code: string, description: string, nowMs: number): ScheduleEntryCreate {
  const standby = asked.kind === "standby"
  return {
    date: dayOf(asked.reportMs),
    timeReference: "UTC",
    reportTime: hhmm(asked.reportMs),
    debriefTime: hhmm(asked.endMs),
    dutyType: standby ? "standby" : "ground",
    dutyCode: code.trim().toUpperCase() || (standby ? "SBY" : "GND"),
    dutyDescription: description.trim() || (standby ? "Standby" : "Ground Duty"),
    sectors: [],
    crew: [],
    importedAt: nowMs,
  } as ScheduleEntryCreate
}

/** The records of the duties these take the place of. */
export function replacedBy(asked: readonly AskedDuty[], duties: readonly DutyPeriod[]): { flightIds: string[]; entryIds: string[] } {
  const ids = new Set(asked.map((a) => a.insteadOf).filter(Boolean))
  const gone = duties.filter((dp) => ids.has(dp.id))
  return { flightIds: [...new Set(gone.flatMap((dp) => dp.flightIds))], entryIds: [...new Set(gone.flatMap((dp) => dp.scheduleEntryIds))] }
}

/**
 * The duty a report brings is one the pilot had put on by hand: the same kind,
 * the same day, over some of the same hours. The report's copy then takes its
 * place rather than standing beside it — a standby taken by phone as "SBY"
 * came back in the next roster as "SBYC", and counted twice.
 */
export function isSameDutyByHand(
  held: Pick<ScheduleEntry, "id" | "date" | "dutyType" | "reportTime" | "debriefTime" | "reportAt" | "deletedAt" | "dutyCode">,
  reported: Pick<ScheduleEntry, "date" | "dutyType" | "reportTime" | "debriefTime">,
): boolean {
  if (held.deletedAt != null || held.reportAt || held.id.startsWith("duty:") || held.dutyCode === "CNX") return false
  if (held.dutyType !== reported.dutyType || held.date !== reported.date) return false
  const span = (e: { reportTime?: string; debriefTime?: string }) => {
    if (!e.reportTime || !e.debriefTime) return null
    const at = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
    const from = at(e.reportTime)
    const to = at(e.debriefTime)
    return { from, to: to <= from ? to + 1440 : to }
  }
  const a = span(held)
  const b = span(reported)
  return !!a && !!b && a.from < b.to && b.from < a.to
}

/** An OUT read on the clock the form shows, at or after `afterMs`. */
export function clockFrom(afterMs: number, clockMinutes: number, offsetMs: number): number {
  const midnight = Math.floor((afterMs + offsetMs) / DAY) * DAY - offsetMs
  const at = midnight + clockMinutes * MIN
  return at < afterMs ? at + DAY : at
}
