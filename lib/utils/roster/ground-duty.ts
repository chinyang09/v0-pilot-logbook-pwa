/**
 * GROUND duties — a course, office duty, a duty whose flight was cancelled
 * after the report — as DUTY periods.
 *
 * They were drawn on the timeline and counted ZERO. The owner's ruling (Dec
 * 2026): a ground course is duty but not FLIGHT duty, and so is the time from
 * reporting to being released when the flight never went. The company counts
 * it the same way: the October 2026 report's 64:48 duty hours are 52:48 of
 * flight duties and the 12:00 of its two training days, in full.
 *
 * So one counts in full toward para 12's 14 and 28 days, the rest before and
 * after it is checked by para 3 like any other duty's, and — with no flight in
 * it — it carries no FDP maximum. It counted as a duty for the days off
 * (para 5) already.
 *
 * One served without a rest between it and a flight is not a duty of its own:
 * the two are ONE duty period (`joinGroundDuties`), the way positioning and a
 * simulator detail are (paras 2(1)(b) and 9(2)). Ahead of the flight, the
 * flight duty period opens at ITS report — the stricter reading; after it, the
 * duty runs on to the release and the FDP still ends at the last on-blocks.
 */

import type { DutyPeriod, ScheduleEntry } from "@/types/entities/roster.types"
import { mergeDiscretion } from "@/lib/utils/roster/discretion"
import { deriveMaxFDP, isFlightDutyPeriod } from "@/lib/utils/roster/fdp-calculator"
import { hhmmToMinutes } from "@/lib/utils/time"
import { utcMidnightMs } from "@/lib/utils/date"

const MIN = 60_000
const DAY_MIN = 1440
/** Para 3(1)(a)'s ten hours: less than this between two duties is no rest. */
const MIN_REST_MIN = 600
/** Ground duties are served at base. */
const BASE_OFFSET_HOURS = 8

/** The roster kinds that are duty with no flying of the pilot's in them. */
const GROUND_KINDS: ReadonlySet<string> = new Set(["ground", "training", "positioning"])

const clock = (min: number) => {
  const m = ((min % DAY_MIN) + DAY_MIN) % DAY_MIN
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
}

interface Window {
  startMs: number
  endMs: number
}

function entryWindow(e: ScheduleEntry): Window | null {
  // One in a local frame is left out rather than counted a timezone wrong: the
  // import and the duty form both write UTC.
  if (e.timeReference !== "UTC" || !e.reportTime || !e.debriefTime) return null
  const startMs = utcMidnightMs(e.date) + hhmmToMinutes(e.reportTime) * MIN
  let length = hhmmToMinutes(e.debriefTime) - hhmmToMinutes(e.reportTime)
  if (length < 0) length += DAY_MIN
  return Number.isFinite(startMs) && length > 0 ? { startMs, endMs: startMs + length * MIN } : null
}

function dutySpan(dp: DutyPeriod): Window | null {
  const startMs = utcMidnightMs(dp.date) + hhmmToMinutes(dp.reportTime) * MIN
  return Number.isFinite(startMs) && dp.dutyMinutes > 0 ? { startMs, endMs: startMs + dp.dutyMinutes * MIN } : null
}

/**
 * The roster's ground duties as duty periods. A whole-day entry with no times
 * says nothing about hours worked and makes none. A training or positioning
 * entry is left out where the logbook already has that duty (`logbook`): a
 * simulator session and a positioning sector are logbook entries, and one
 * duty must not count twice.
 */
export function groundDutyPeriods(entries: readonly ScheduleEntry[], logbook: readonly DutyPeriod[]): DutyPeriod[] {
  const today = new Date().toISOString().slice(0, 10)
  const logged = logbook.map(dutySpan).filter((w): w is Window => w !== null)
  const out: DutyPeriod[] = []
  for (const e of entries) {
    if (e.deletedAt != null || !GROUND_KINDS.has(e.dutyType)) continue
    const w = entryWindow(e)
    if (!w) continue
    if (e.dutyType !== "ground" && logged.some((l) => l.startMs < w.endMs && l.endMs > w.startMs)) continue
    const code = e.dutyCode || (e.dutyType === "training" ? "Training" : e.dutyType === "positioning" ? "Positioning" : "Ground")
    out.push({
      id: e.id,
      date: e.date,
      reportTime: e.reportTime!,
      debriefTime: e.debriefTime!,
      dutyMinutes: Math.round((w.endMs - w.startMs) / MIN),
      flightMinutes: 0,
      sectorCount: 0,
      // Not a flight duty period: no maximum, never a default.
      maxFdpMinutes: 0,
      fdpExtensionUsed: false,
      dutyKind: "ground",
      groundCode: code,
      groundLabel: e.dutyDescription || undefined,
      departureTimezoneOffset: BASE_OFFSET_HOURS,
      arrivalTimezoneOffset: BASE_OFFSET_HOURS,
      source: "schedule",
      isFuture: e.date > today,
      scheduleEntryIds: [e.id],
      flightIds: [],
    })
  }
  return out
}

/** Two duties with no rest between them, one of them on the ground, as the one duty period they are. */
function join(prev: DutyPeriod, curr: DutyPeriod, startMs: number, endMs: number): DutyPeriod {
  const groundFirst = prev.dutyKind === "ground"
  const main = groundFirst ? curr : prev
  const other = groundFirst ? prev : curr
  const joined: DutyPeriod = {
    // The duty with the flying keeps its id, its sectors and what it is.
    ...main,
    date: prev.date,
    reportTime: prev.reportTime,
    debriefTime: clock(Math.round((endMs - utcMidnightMs(prev.date)) / MIN)),
    dutyMinutes: Math.round((endMs - startMs) / MIN),
    scheduleEntryIds: [...prev.scheduleEntryIds, ...curr.scheduleEntryIds],
    flightIds: [...prev.flightIds, ...curr.flightIds],
    groundLabel: main.groundLabel ?? other.groundLabel,
    discretion: mergeDiscretion(prev.discretion, curr.discretion),
  }
  if (!groundFirst || !isFlightDutyPeriod(main)) return joined
  // The FDP opens at the first report of the duty, so the table is entered there.
  const base = {
    ...joined,
    fdpElapsedAtReport: 0,
    fdpStartLocal: clock(hhmmToMinutes(prev.reportTime) + (main.departureTimezoneOffset ?? BASE_OFFSET_HOURS) * 60),
  }
  const max = deriveMaxFDP(base)
  return { ...base, maxFdpMinutes: max.maxFdpMinutes, fdpTableUsed: max.tableUsed, effectiveSectors: max.effectiveSectors }
}

/**
 * The timeline with every ground duty that runs into another duty — less than
 * the minimum rest between them — made one duty with it. A standby is left
 * alone (para 6(6) ends it at the report instead), and so is a pair that
 * would come to a day or more: that is two duties with a rest too short, and
 * the rest check says so.
 */
export function joinGroundDuties(duties: readonly DutyPeriod[]): DutyPeriod[] {
  if (!duties.some((d) => d.dutyKind === "ground")) return [...duties]
  const sorted = duties
    .map((dp) => ({ dp, span: dutySpan(dp) }))
    .sort((a, b) => (a.span?.startMs ?? 0) - (b.span?.startMs ?? 0))
  const out: { dp: DutyPeriod; span: Window | null }[] = []
  let last = -1
  for (const item of sorted) {
    if (!item.span || item.dp.dutyKind === "standby") {
      out.push(item)
      continue
    }
    const prev = last >= 0 ? out[last] : null
    if (prev?.span && (prev.dp.dutyKind === "ground" || item.dp.dutyKind === "ground")) {
      const endMs = Math.max(prev.span.endMs, item.span.endMs)
      if (item.span.startMs - prev.span.endMs < MIN_REST_MIN * MIN && endMs - prev.span.startMs < DAY_MIN * MIN) {
        const startMs = prev.span.startMs
        out[last] = { dp: join(prev.dp, item.dp, startMs, endMs), span: { startMs, endMs } }
        continue
      }
    }
    last = out.length
    out.push(item)
  }
  return out.map((o) => o.dp)
}
