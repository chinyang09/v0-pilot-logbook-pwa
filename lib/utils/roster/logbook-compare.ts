/**
 * The company's crew logbook against the pilot's own, flight by flight.
 *
 * A licence office reads the two side by side, and the company's is filled in by
 * hand: over the owner's nineteen months it has 48 of 148 takeoffs and 41 of 147
 * landings on the wrong side of night. The app puts those right as it imports,
 * and until 27 Dec 2026 said nothing of it: two of the 89 were on record.
 *
 * What the report said is kept (`LogbookRead`) and read against the logbook as
 * it stands, so a flight corrected since is off the list.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import type { ParsedLogbookSector } from "@/lib/utils/parsers/logbook-parser-v2"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { isReturnToRamp } from "@/lib/utils/flight-calculations"
import { isOperatedFlight } from "@/lib/utils/entry-type"
import { hhmmToMinutes } from "@/lib/utils/time"

/** One flown row, as the company printed it. UTC. */
export interface CompanyFlight {
  date: string
  dep: string
  arr: string
  depIcao?: string
  arrIcao?: string
  out: string
  in: string
  block: string
  dayTakeoffs: number
  nightTakeoffs: number
  dayLandings: number
  nightLandings: number
}

export interface LogbookRead {
  generatedAt: number | null
  importedAt: number
  range: { start: string; end: string }
  flights: CompanyFlight[]
}

export function logbookRead(
  plan: { generatedAt: number | null; dateRange: { start: string; end: string }; sectors: readonly ParsedLogbookSector[] },
  importedAt: number,
): LogbookRead {
  return {
    generatedAt: plan.generatedAt,
    importedAt,
    range: plan.dateRange,
    flights: plan.sectors
      .filter((s) => !s.planned)
      .map((s) => ({
        date: s.date,
        dep: s.departureIata,
        arr: s.arrivalIata,
        ...(s.departureIcao ? { depIcao: s.departureIcao } : {}),
        ...(s.arrivalIcao ? { arrIcao: s.arrivalIcao } : {}),
        out: s.outTime,
        in: s.inTime,
        block: s.blockTime,
        dayTakeoffs: s.dayTakeoffs,
        nightTakeoffs: s.nightTakeoffs,
        dayLandings: s.dayLandings,
        nightLandings: s.nightLandings,
      })),
  }
}

type Counts = Pick<CompanyFlight, "dayTakeoffs" | "nightTakeoffs" | "dayLandings" | "nightLandings">
/** By day, by night, or not made by this pilot. */
export type Side = "day" | "night" | "none"

export interface FlightDifference {
  flight: FlightLog
  company: CompanyFlight
  /** Each only where the two disagree. */
  takeoff?: { company: Side; mine: Side }
  landing?: { company: Side; mine: Side }
  /** Whether this pilot flew it, where the two say otherwise: the counts above then follow from it and are not said. */
  flew?: { company: boolean; mine: boolean }
  out?: { company: string; mine: string }
  in?: { company: string; mine: string }
}

export interface LogbookComparison {
  totals: { company: Counts & { blockMinutes: number; flights: number }; mine: Counts & { blockMinutes: number; flights: number } }
  /** Newest first. */
  dayNight: FlightDifference[]
  flew: FlightDifference[]
  times: FlightDifference[]
  /** In the company's and not in the pilot's; and the other way round. */
  onlyCompany: CompanyFlight[]
  onlyMine: FlightLog[]
}

const sideOf = (day: number, night: number): Side => (night > 0 ? "night" : day > 0 ? "day" : "none")
/** The same leg at most this far apart: a day of the same route twice is hours apart. */
const SAME_LEG_MS = 3 * 3_600_000

export function compareWithCompany(read: LogbookRead, flights: readonly FlightLog[]): LogbookComparison {
  // Only what the report can speak for: on blocks before it was generated, inside its dates.
  const until = read.generatedAt ?? read.importedAt
  const mine = flights
    .filter((f) => f.deletedAt == null && isOperatedFlight(f) && f.outTime && f.inTime && f.date >= read.range.start && f.date <= read.range.end)
    .map((f) => ({ f, at: flightInstantMs(f.date, f.outTime), landed: flightInstantMs(f.date, f.inTime, f.outTime) }))
    .filter((x): x is { f: FlightLog; at: number; landed: number } => x.at !== null && x.landed !== null && x.landed <= until)

  const pairs: { c: number; m: number; apart: number }[] = []
  read.flights.forEach((c, i) => {
    const at = flightInstantMs(c.date, c.out)
    if (at === null) return
    mine.forEach(({ f, at: own }, m) => {
      if (f.departureIata !== c.dep || f.arrivalIata !== c.arr) return
      const apart = Math.abs(own - at)
      if (apart <= SAME_LEG_MS) pairs.push({ c: i, m, apart })
    })
  })
  pairs.sort((a, b) => a.apart - b.apart)
  const ofCompany = new Map<number, number>()
  const taken = new Set<number>()
  for (const p of pairs) {
    if (ofCompany.has(p.c) || taken.has(p.m)) continue
    ofCompany.set(p.c, p.m)
    taken.add(p.m)
  }

  const out: LogbookComparison = {
    totals: { company: total(read.flights.map((c) => ({ ...c, blockTime: c.block }))), mine: total(mine.map((x) => x.f)) },
    dayNight: [],
    flew: [],
    times: [],
    onlyCompany: read.flights.filter((_, i) => !ofCompany.has(i)),
    onlyMine: mine.filter((_, i) => !taken.has(i)).map((x) => x.f),
  }
  for (const [c, m] of ofCompany) {
    const company = read.flights[c]
    const flight = mine[m].f
    const base = { flight, company }
    const flown = (n: Counts) => n.dayTakeoffs + n.nightTakeoffs + n.dayLandings + n.nightLandings > 0
    const [theirs, ours] = [flown(company), flight.pilotFlying ?? flown(flight)]
    if (!isReturnToRamp(flight)) {
      if (theirs !== ours) out.flew.push({ ...base, flew: { company: theirs, mine: ours } })
      else if (ours) {
        const takeoff = { company: sideOf(company.dayTakeoffs, company.nightTakeoffs), mine: sideOf(flight.dayTakeoffs, flight.nightTakeoffs) }
        const landing = { company: sideOf(company.dayLandings, company.nightLandings), mine: sideOf(flight.dayLandings, flight.nightLandings) }
        const apart = { ...(takeoff.company !== takeoff.mine ? { takeoff } : {}), ...(landing.company !== landing.mine ? { landing } : {}) }
        if (apart.takeoff || apart.landing) out.dayNight.push({ ...base, ...apart })
      }
    }
    const times = {
      ...(company.out !== flight.outTime ? { out: { company: company.out, mine: flight.outTime } } : {}),
      ...(company.in !== flight.inTime ? { in: { company: company.in, mine: flight.inTime } } : {}),
    }
    if (times.out || times.in) out.times.push({ ...base, ...times })
  }
  const newest = (a: FlightDifference, b: FlightDifference) =>
    b.flight.date.localeCompare(a.flight.date) || b.flight.outTime.localeCompare(a.flight.outTime)
  for (const list of [out.dayNight, out.flew, out.times]) list.sort(newest)
  return out
}

function total(list: ReadonlyArray<Counts & { blockTime?: string }>): LogbookComparison["totals"]["mine"] {
  const sum = (k: keyof Counts) => list.reduce((n, f) => n + (f[k] ?? 0), 0)
  return {
    flights: list.length,
    blockMinutes: list.reduce((n, f) => n + hhmmToMinutes(f.blockTime || "00:00"), 0),
    dayTakeoffs: sum("dayTakeoffs"),
    nightTakeoffs: sum("nightTakeoffs"),
    dayLandings: sum("dayLandings"),
    nightLandings: sum("nightLandings"),
  }
}

const SAID: Record<Side, string> = { day: "Day", night: "Night", none: "none" }

/** What the pilot has, then what the company has: "Takeoff Night, company Day". */
export function differenceText(d: FlightDifference, clock: (date: string, hhmm: string, out?: string) => string = (_, t) => `${t}Z`): string[] {
  if (d.flew) return [`You ${d.flew.mine ? "PF" : "PM"}, company ${d.flew.company ? "PF" : "PM"}`]
  const lines: string[] = []
  if (d.takeoff) lines.push(`Takeoff ${SAID[d.takeoff.mine]}, company ${SAID[d.takeoff.company]}`)
  if (d.landing) lines.push(`Landing ${SAID[d.landing.mine]}, company ${SAID[d.landing.company]}`)
  const { flight: f, company: c } = d
  if (d.out) lines.push(`Out ${clock(f.date, d.out.mine)}, company ${clock(c.date, d.out.company)}`)
  if (d.in) lines.push(`In ${clock(f.date, d.in.mine, f.outTime)}, company ${clock(c.date, d.in.company, c.out)}`)
  return lines
}

/**
 * The day and night corrections as a message for crew records, oldest first in
 * the report's own order, terms and clock.
 */
export function correctionsText(list: readonly FlightDifference[], route: (d: FlightDifference) => string, day: (ymd: string) => string): string {
  const fix = (what: string, s: { company: Side; mine: Side } | undefined) =>
    s ? `${what} ${SAID[s.mine].toLowerCase()} (${s.company === "none" ? "not recorded" : `recorded ${s.company}`})` : null
  return [
    "Crew logbook, day and night corrections. Times UTC.",
    "",
    ...[...list].reverse().map((d) =>
      [`${day(d.company.date)} ${d.flight.flightNumber} ${route(d)} ${d.company.out}-${d.company.in}:`.replace("  ", " "), [fix("takeoff", d.takeoff), fix("landing", d.landing)].filter(Boolean).join(", ")].join(" "),
    ),
  ].join("\n")
}
