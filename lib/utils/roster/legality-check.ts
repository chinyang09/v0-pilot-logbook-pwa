/**
 * The Legality Check — "they want me to report at five on Saturday; can I?"
 *
 * It takes the roster as it stands, puts the duty asked for on it (in place of
 * one already there, where it is a swap) and reads the WHOLE roster that
 * leaves against the Fifth Schedule: the duty itself, the rest either side of
 * it, every later day its hours reach, the days off it takes, and the
 * documents it would be flown on.
 *
 * It used to look at the added day and the one after it alone, with para 3 and
 * the hour limits: nine days on in a row came back "All Changes Legal", and so
 * did 110 hours of duty in fourteen days, because the ninetieth fell four days
 * after the duty that caused it (Dec 2026).
 *
 * What it reports is what the change makes WORSE: a problem the roster already
 * had is not the change's doing (`before`), and a call-out from a standby cuts
 * the standby short as the pipeline does (para 6(6)).
 */

import type { Currency, DutyPeriod, FTLLimits, ScheduleEntry } from "@/types/entities/roster.types"
import type { FlightLog } from "@/types/entities/flight.types"
import { DEFAULT_FTL_LIMITS } from "@/types/entities/roster.types"
import { hhmmToMinutes } from "@/lib/utils/time"
import { utcMidnightMs } from "@/lib/utils/date"
import { regulationCheckTimes, type CheckTimesOn } from "@/lib/utils/roster/duty-times"
import { analyseDaysOff, MAX_CONSECUTIVE_WORK_DAYS, type DaysOffFinding } from "@/lib/utils/roster/days-off"
import { buildDutyTimeline, type DutyBlock, type RestBefore } from "@/lib/utils/roster/duty-timeline"
import { groundDutyPeriods, joinGroundDuties } from "@/lib/utils/roster/ground-duty"
import { lapseOf } from "@/lib/utils/roster/currency-lapses"
import {
  applyAcclimatisation,
  calculateAllRestPeriods,
  calculateRollingStats,
  deriveMaxFDP,
  getDutyPeriodsFromSchedule,
  MAX_STANDBY_HOURS_FLIGHT_CREW,
  SCENARIO_DUTY_PREFIX,
  truncateActivatedStandby,
} from "@/lib/utils/roster/fdp-calculator"

const MIN = 60_000
const DAY = 86_400_000
/** Home base (SGT), where a duty starts unless the one before it ended elsewhere. */
const BASE_OFFSET_HOURS = 8
/** A turn at the gate, for the first guess of the flight time. */
const TURN_MIN = 50

export type AskedKind = "flight" | "standby" | "ground"

/** A duty as crewing put it: when to report, when it is over. */
export interface AskedDuty {
  id: string
  kind: AskedKind
  reportMs: number
  /** A flight duty's last IN; a standby's or ground duty's end. */
  endMs: number
  /** Flight duties only. */
  sectors: number
  /** Block time, minutes — `estimatedFlightMinutes` until the pilot says. */
  flightMinutes: number
  /** The rostered duty it takes the place of. */
  insteadOf?: string
}

export type LegalityRule = "fdp" | "standby" | "rest" | "overlap" | "limit" | "daysOff" | "document"

export interface LegalityProblem {
  key: string
  rule: LegalityRule
  severity: "violation" | "caution"
  atMs: number
  /** What is wrong: "Rest before TR274", "Duty 14d". */
  text: string
  /** Used and allowed, in minutes, where the rule is one of hours. */
  used?: number
  limit?: number
  /** The first report at which this rest would be enough. */
  legalFromMs?: number
  /** Where the rule is written. */
  source?: string
}

/** What a pilot reads back to crewing about one duty asked for. */
export interface AskedResult {
  id: string
  block: DutyBlock
  rest: RestBefore | null
  /** The duty after it, and the rest this one leaves before it. */
  next: DutyBlock | null
  /** Days on in a row, this one's stretch. */
  daysOn: number
}

export interface TightestLimit {
  label: string
  used: number
  limit: number
  atMs: number
}

export interface LegalityResult {
  legal: boolean
  problems: LegalityProblem[]
  duties: AskedResult[]
  /** The hour limit with the fewest hours left on any day the change reaches. */
  tightest: TightestLimit | null
  /** The roster as it leaves it, for the duty timeline. */
  blocks: DutyBlock[]
  removed: DutyBlock[]
  /** The same, as the duty periods the forecast is read from. */
  roster: DutyPeriod[]
}

const pad = (n: number) => String(n).padStart(2, "0")
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const clockOf = (ms: number) => {
  const d = new Date(ms)
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}
const startOf = (dp: DutyPeriod) => utcMidnightMs(dp.date) + hhmmToMinutes(dp.reportTime) * MIN
const inOrder = (dps: DutyPeriod[]) => dps.sort((a, b) => startOf(a) - startOf(b))

/** Report to last IN, less the checks and a turn between sectors. */
export function estimatedFlightMinutes(
  duty: Pick<AskedDuty, "reportMs" | "endMs" | "sectors">,
  timesOn: CheckTimesOn = regulationCheckTimes,
): number {
  const pre = timesOn(dayOf(duty.reportMs)).report
  const span = Math.round((duty.endMs - duty.reportMs) / MIN) - pre - Math.max(0, duty.sectors - 1) * TURN_MIN
  return Math.max(0, span)
}

/** What a duty is called on the roster: its flights, else its code, else its route. */
export function dutyName(b: DutyBlock): string {
  if (b.scenario) return "This Duty"
  const flights = b.sectors.map((s) => s.flightNumber).filter(Boolean)
  if (flights.length > 1) return `${flights[0]}–${flights[flights.length - 1].replace(/^\D+/, "")}`
  return flights[0] || b.code || b.route || "Duty"
}

function askedPeriod(asked: AskedDuty, startOffsetHours: number, timesOn: CheckTimesOn): DutyPeriod | null {
  if (!(asked.endMs > asked.reportMs)) return null
  const id = `${SCENARIO_DUTY_PREFIX}${asked.id}__`
  const date = dayOf(asked.reportMs)
  const reportTime = clockOf(asked.reportMs)
  if (asked.kind !== "flight") {
    const entry = {
      id,
      date,
      timeReference: "UTC",
      dutyType: asked.kind,
      dutyCode: asked.kind === "standby" ? "SBY" : "Ground",
      reportTime,
      debriefTime: clockOf(asked.endMs),
      sectors: [],
      crew: [],
    } as unknown as ScheduleEntry
    const built = asked.kind === "standby" ? getDutyPeriodsFromSchedule([entry])[0] : groundDutyPeriods([entry], [])[0]
    return built ? { ...built, isFuture: true } : null
  }

  const times = timesOn(date)
  const sectors = Math.max(1, asked.sectors)
  const outMs = asked.reportMs + times.report * MIN
  const debriefMs = asked.endMs + times.debrief * MIN
  const base = {
    reportTime,
    // Nothing is late yet: the report asked for is the one the table is entered on.
    fdpStartLocal: clockOf(asked.reportMs + startOffsetHours * 60 * MIN),
    sectorCount: sectors,
    sectorMinutes: Array.from({ length: sectors }, () => Math.round(asked.flightMinutes / sectors)),
    departureTimezoneOffset: startOffsetHours,
  }
  const max = deriveMaxFDP(base)
  return {
    id,
    date,
    ...base,
    debriefTime: clockOf(debriefMs),
    dutyMinutes: Math.round((debriefMs - asked.reportMs) / MIN),
    preFlightMin: times.report,
    postFlightMin: times.debrief,
    flightMinutes: asked.flightMinutes,
    maxFdpMinutes: max.maxFdpMinutes,
    fdpTableUsed: max.tableUsed,
    effectiveSectors: max.effectiveSectors,
    fdpExtensionUsed: false,
    fdpEndTime: clockOf(asked.endMs),
    // The three instants para 4 is read from: an early start, a late finish and
    // the window of circadian low — only the first and last are known here.
    departureMs: outMs,
    arrivalMs: asked.endMs,
    takeoffLandingMs: [outMs, asked.endMs],
    source: "schedule",
    isFuture: true,
    scheduleEntryIds: [],
    flightIds: [],
  }
}

const LIMITS = [
  { label: "Duty 14d", days: 14, measure: "dutyHours", max: "maxDuty14Days" },
  { label: "Duty 28d", days: 28, measure: "dutyHours", max: "maxDuty28Days" },
  { label: "Flight 28d", days: 28, measure: "flightHours", max: "maxFlight28Days" },
  { label: "Flight 12m", days: 365, measure: "flightHours", max: "maxFlight365Days" },
] as const

/** A finding the roster already had, as bad or worse, at or before this one. */
function alreadyThere(finding: DaysOffFinding, before: readonly DaysOffFinding[]): boolean {
  const reach = (finding.rule === "5(4)(c)" ? 28 : finding.rule === "5(4)(b)" ? 14 : MAX_CONSECUTIVE_WORK_DAYS) * DAY
  return before.some(
    (b) =>
      b.rule === finding.rule &&
      b.excess >= finding.excess &&
      (b.severity === finding.severity || b.severity === "violation") &&
      b.atMs <= finding.atMs &&
      finding.atMs - b.atMs < reach,
  )
}

export function checkLegality({
  duties,
  asked,
  flightsById,
  currencies = [],
  limits = DEFAULT_FTL_LIMITS,
  timesOn = regulationCheckTimes,
}: {
  /** The FDP pipeline's whole timeline. */
  duties: DutyPeriod[]
  asked: readonly AskedDuty[]
  flightsById: ReadonlyMap<string, FlightLog>
  currencies?: readonly Currency[]
  limits?: FTLLimits
  timesOn?: CheckTimesOn
}): LegalityResult {
  const removedIds = new Set(asked.map((a) => a.insteadOf).filter((id): id is string => !!id))
  const kept = duties.filter((dp) => !removedIds.has(dp.id))

  const added: DutyPeriod[] = []
  for (const a of asked) {
    // On a layover the duty starts where the last one ended, in that clock.
    const last = inOrder(kept.filter((dp) => startOf(dp) < a.reportMs)).at(-1)
    const dp = askedPeriod(a, last?.arrivalTimezoneOffset ?? BASE_OFFSET_HOURS, timesOn)
    if (dp) added.push(dp)
  }

  const roster = calculateAllRestPeriods(
    applyAcclimatisation(truncateActivatedStandby(inOrder(joinGroundDuties(inOrder([...kept, ...added]))))),
  )
  const before = buildDutyTimeline(duties, flightsById)
  const blocks = buildDutyTimeline(roster, flightsById)
  const beforeById = new Map(before.map((b) => [b.id, b]))
  const problems: LegalityProblem[] = []

  const mine = asked.flatMap((a) => {
    const id = `${SCENARIO_DUTY_PREFIX}${a.id}__`
    // A ground duty run into a flight is that flight's duty now.
    const block = blocks.find((b) => b.id === id) ?? blocks.find((b) => b.startMs <= a.reportMs && b.endMs >= a.endMs)
    return block ? [{ asked: a, block }] : []
  })
  const mineIds = new Set(mine.map((m) => m.block.id))

  // The duty itself, and one already rostered it would sit on top of.
  const overlapped = new Set<string>()
  for (const { block } of mine) {
    if (block.maxFdpMinutes > 0 && block.fdpMinutes > block.maxFdpMinutes) {
      problems.push({ key: `fdp-${block.id}`, rule: "fdp", severity: "violation", atMs: block.startMs, text: "FDP", used: block.fdpMinutes, limit: block.maxFdpMinutes, source: "Para 14" })
    } else if (block.isStandby && block.limit === "over") {
      problems.push({ key: `duty-${block.id}`, rule: "standby", severity: "violation", atMs: block.startMs, text: "Standby", used: block.dutyMinutes, limit: MAX_STANDBY_HOURS_FLIGHT_CREW * 60, source: "Para 6(2)" })
    }
    for (const b of blocks) {
      if (b.id === block.id || b.startMs >= block.endMs || b.endMs <= block.startMs) continue
      overlapped.add(block.id).add(b.id)
      if (mineIds.has(b.id) && b.startMs > block.startMs) continue
      problems.push({ key: `over-${block.id}-${b.id}`, rule: "overlap", severity: "violation", atMs: Math.max(b.startMs, block.startMs), text: `Overlaps ${b.scenario ? "the other duty" : dutyName(b)}` })
    }
  }

  // Rest anywhere it has become short, or shorter: before this duty, before the
  // next, and wherever para 4 now asks for more.
  for (const b of blocks) {
    const rest = b.restBefore
    if (!rest || rest.compliant !== false) continue
    if (overlapped.has(b.id) && overlapped.has(rest.previousId)) continue
    const was = beforeById.get(b.id)?.restBefore
    if (was?.compliant === false && was.minutes <= rest.minutes && (was.requiredMinutes ?? 0) >= (rest.requiredMinutes ?? 0)) continue
    problems.push({
      key: `rest-${b.id}`,
      rule: "rest",
      severity: "violation",
      atMs: b.startMs,
      text: `Rest before ${b.scenario ? "it" : dutyName(b)}`,
      used: Math.max(0, rest.minutes),
      limit: rest.requiredMinutes ?? undefined,
      legalFromMs: b.scenario && rest.minimumEndMs !== null ? rest.minimumEndMs : undefined,
      source: rest.rule?.startsWith("4") ? "Para 4" : "Para 3",
    })
  }

  // The hours, on every day the change reaches.
  let tightest: TightestLimit | null = null
  if (added.length > 0) {
    const from = added.reduce((d, dp) => (dp.date < d ? dp.date : d), added[0].date)
    const days = [...new Set(roster.filter((dp) => dp.date >= from).map((dp) => dp.date))].sort()
    const said = new Set<string>()
    for (const day of days) {
      const asOf = new Date(`${day}T23:59:59Z`)
      for (const l of LIMITS) {
        const limit = limits[l.max]
        const used = calculateRollingStats(roster, asOf, l.days, limits)[l.measure]
        // Only while the duty asked for is still inside the window.
        const inside = utcMidnightMs(day) - utcMidnightMs(from) < l.days * DAY
        if (inside && (!tightest || limit - used < (tightest.limit - tightest.used) / 60)) {
          tightest = { label: l.label, used: Math.round(used * 60), limit: limit * 60, atMs: utcMidnightMs(day) + DAY / 2 }
        }
        if (used <= limit || said.has(l.label)) continue
        if (calculateRollingStats(duties, asOf, l.days, limits)[l.measure] >= used) continue
        said.add(l.label)
        problems.push({
          key: `limit-${l.label}`,
          rule: "limit",
          severity: "violation",
          atMs: utcMidnightMs(day) + DAY / 2,
          text: l.label,
          used: Math.round(used * 60),
          limit: limit * 60,
          source: l.measure === "dutyHours" ? "Para 12" : "Reg 107",
        })
      }
    }
  }

  // Days off, read off the same blocks the timeline draws.
  const wasOff = analyseDaysOff(before)
  const isOff = analyseDaysOff(blocks)
  for (const f of isOff.findings) {
    if (alreadyThere(f, wasOff.findings)) continue
    problems.push({ key: `off-${f.rule}-${f.atMs}`, rule: "daysOff", severity: f.severity, atMs: f.atMs, text: f.label, source: `Para ${f.rule}` })
  }

  // One that falls in a stretch already too long, and makes it no longer: not
  // its doing, but "Legal" alone over a run of ten would be read as an answer.
  const runOf = (block: DutyBlock) => isOff.runs.find((r) => r.startMs <= block.startMs && r.endMs >= block.endMs)
  if (!problems.some((p) => p.text.includes("in a row"))) {
    const run = mine.map((m) => runOf(m.block)).find((r) => r && r.days > MAX_CONSECUTIVE_WORK_DAYS)
    if (run) problems.push({ key: "off-already", rule: "daysOff", severity: "caution", atMs: run.startMs, text: `${run.days} days on in a row, already so without it`, source: "Para 5(4)(a)" })
  }

  // A document gone by the time it is flown. A standby counts: it is a promise to fly.
  for (const { block } of mine) {
    if (block.kind === "ground") continue
    for (const c of currencies) {
      if (c.deletedAt != null) continue
      const lapse = lapseOf(c.expiryDate)
      if (lapse === null || block.startMs < lapse) continue
      problems.push({ key: `doc-${block.id}-${c.id}`, rule: "document", severity: "violation", atMs: block.startMs, text: `${(c.description || c.code || "A document").trim()} expired by then` })
    }
  }

  const working = blocks.filter((b) => b.kind !== "standby")
  return {
    legal: !problems.some((p) => p.severity === "violation"),
    problems: problems.sort((a, b) => (a.severity === b.severity ? a.atMs - b.atMs : a.severity === "violation" ? -1 : 1)),
    duties: mine.map(({ asked: a, block }) => ({
      id: a.id,
      block,
      rest: block.restBefore,
      next: working.find((b) => b.restBefore?.previousId === block.id) ?? null,
      daysOn: runOf(block)?.days ?? 1,
    })),
    tightest,
    blocks,
    roster,
    removed: before.filter((b) => removedIds.has(b.id)),
  }
}
