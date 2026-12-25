/**
 * Every date and time the app stores is UTC (the owner, 25 Dec 2026: "all date
 * and time should uniformly be stored as UTC … depends on report import and
 * export we can pre/post process the time"). A report is converted as it is
 * READ; this file is the two things the crew logbook report does not say.
 *
 * | | |
 * |---|---|
 * | the company's own clock | "Generated on …", at the foot of both reports, is SINGAPORE time whatever clock the flights are in: the owner's schedule of 18 Nov 26 says 22:19 and its file was made at 22:19+08:00. Read as UTC it stamped every import eight hours into the future |
 * | which clock its flights are in | the schedule report states it ("All times in …") and the crew logbook report does not. It has always been UTC; it is CHECKED, because one read in the wrong clock is hours out in every flight |
 */

import { localToUtc, wrappedSpan } from "../logten/time-reference"
import { flightInstantMs } from "@/lib/airports/code-changes"

/** The clock the company's system prints "Generated on" in. */
export const COMPANY_CLOCK_OFFSET_MIN = 8 * 60

export type ReportFrame = "UTC" | "LOCAL_BASE" | "LOCAL_STATION"

export interface FrameRow {
  date: string
  outT: string
  inT: string
  blockT: string
  dep: string
  arr: string
  /** Hours from UTC at each end, on the day. */
  depOffset: number
  arrOffset: number
}

/** A flight already in the logbook, on the times it was logged with. */
export interface FrameWitness {
  date: string
  outTime: string
  departureIata: string
  arrivalIata: string
}

export interface FrameVerdict {
  frame: ReportFrame
  /** Said to the pilot when the times were converted; empty for a report in UTC. */
  evidence: string
}

const TOLERANCE_MIN = 2
/** Flights that must agree before a whole report is read in another clock. */
const MIN_VOTES = 3

/** "All times in …", should a report say it. */
export function statedFrame(text: string): ReportFrame | null {
  const m = /All times in\s+(UTC|Local Base|Local Station)/i.exec(text)
  if (!m) return null
  const said = m[1].toLowerCase()
  return said === "utc" ? "UTC" : said === "local base" ? "LOCAL_BASE" : "LOCAL_STATION"
}

/**
 * Which clock a crew logbook report's rows are in: what it states; else what
 * its own BLOCK times prove (between two zones only one reading of OUT and IN
 * gives the block printed beside them); else the flights already logged (every
 * one of them exactly the base's offset away is the base's clock, which moves
 * both ends alike and so leaves the block right). UTC unless shown otherwise.
 */
export function logbookFrame(text: string, rows: readonly FrameRow[], held: readonly FrameWitness[]): FrameVerdict {
  const stated = statedFrame(text)
  if (stated) return { frame: stated, evidence: stated === "UTC" ? "" : "The report says so." }

  let utc = 0
  let station = 0
  for (const r of rows) {
    const block = wrappedSpan("00:00", r.blockT)
    const span = wrappedSpan(r.outT, r.inT)
    const apart = Math.round((r.arrOffset - r.depOffset) * 60)
    if (block <= 0 || span < 0 || apart === 0) continue
    const near = (min: number) => Math.abs((((min - block) % 1440) + 1440 + 720) % 1440 - 720) <= TOLERANCE_MIN
    if (near(span)) utc++
    else if (near(span - apart)) station++
  }
  if (station >= MIN_VOTES && station > utc * 2) {
    return { frame: "LOCAL_STATION", evidence: `${station} flights between two time zones only add up to their block time in local time.` }
  }

  let same = 0
  let shifted = 0
  for (const r of rows) {
    const at = flightInstantMs(r.date, r.outT)
    if (at === null || !r.outT) continue
    let votes: "same" | "shifted" | null = null
    for (const f of held) {
      if (f.departureIata !== r.dep || f.arrivalIata !== r.arr || !f.outTime) continue
      const was = flightInstantMs(f.date, f.outTime)
      if (was === null) continue
      const min = (at - was) / 60_000
      if (Math.abs(min) <= TOLERANCE_MIN) votes = "same"
      else if (votes !== "same" && Math.abs(min - COMPANY_CLOCK_OFFSET_MIN) <= TOLERANCE_MIN) votes = "shifted"
    }
    if (votes === "same") same++
    else if (votes === "shifted") shifted++
  }
  if (shifted >= MIN_VOTES && shifted > same * 2) {
    return { frame: "LOCAL_BASE", evidence: `${shifted} flights already in the logbook are exactly 8 hours from it.` }
  }
  return { frame: "UTC", evidence: "" }
}

/** A row's date and times in UTC: the date is that of its OUT, which can be the day before. */
export function rowToUtc(
  row: { date: string; outT: string; inT: string },
  frame: ReportFrame,
  offsets: { dep: number; arr: number },
): { date: string; outT: string; inT: string } {
  if (frame === "UTC") return { date: row.date, outT: row.outT, inT: row.inT }
  const base = COMPANY_CLOCK_OFFSET_MIN / 60
  const [dep, arr] = frame === "LOCAL_BASE" ? [base, base] : [offsets.dep, offsets.arr]
  const out = localToUtc(row.date, row.outT, dep)
  return { date: out.date, outT: out.time, inT: localToUtc(row.date, row.inT, arr).time }
}
