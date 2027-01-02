/**
 * The duty timeline: a Gantt chart whose axis is time —
 *
 *   DUTY    sign-on → sign-off, every duty (flight, standby, ground), with
 *           each sector's block time (OUT→IN) drawn INSIDE it
 *   REST    decked directly under it: the rest as provided, and the minimum
 *           the regulation required of it
 *
 * — each labelled with its DURATION and judged against its LIMIT: a duty
 * whose FDP runs past its Reg 14 maximum, and a rest short of what para 3/4
 * required, are the two things the chart exists to make obvious.
 *
 * Built from the FDP pipeline's duty periods (flown, and — through
 * `upcomingPlannedDuties` — the ones still rostered) plus the flight rows they
 * name, so a block shows the same duty the limits were computed from, and the
 * rest is the pipeline's own figure. Ground duties (training, office) come from
 * the roster's schedule entries: the pipeline does not count them, but they are
 * duty, and a pilot reading the week needs to see them.
 */

import { inFlownOrder, pushedOn } from "@/lib/utils/leg-order"
import { expectedIn, plannedArrivalMs, scheduledInMs, scheduledOutMs, type FlyingTime } from "@/lib/utils/flight-day"
import { type DutyPeriod, type RestPeriodInfo } from "@/types/entities/roster.types"
import type { DutyDiscretion, FlightLog } from "@/types/entities/flight.types"
import { isCovered } from "@/lib/utils/roster/discretion"
import { isPositioningEntry, isSimulatorEntry } from "@/lib/utils/entry-type"
import { hhmmToMinutes } from "@/lib/utils/time"
import { UNLOGGED_AFTER_MIN, delayHandedOn, runningUntilMs } from "@/lib/utils/roster/running-duty"
import { earliestLegalRestEnd, fdpMinutesOf, governingRest, isDutyExceedingLimits, LOCAL_NIGHT_ZONE_MINUTES, SCENARIO_DUTY_PREFIX, takenMinimum } from "@/lib/utils/roster/fdp-calculator"
import {
  containsLocalNight,
  POST_FLIGHT_CHECK_MIN,
  PRE_FLIGHT_CHECK_MIN,
  REST_STARTS_AFTER_DUTY_MIN,
} from "@/lib/utils/roster/regulation-definitions"

const MIN = 60_000
const DAY = 86_400_000

export interface Span {
  startMs: number
  endMs: number
}

export interface TimelineSector {
  id: string
  flightNumber: string
  from: string
  to: string
  /** What is drawn: actual OUT→IN where recorded, scheduled otherwise. */
  outMs: number
  inMs: number
  /** The scheduled OUT→IN, when the row carries one. */
  scheduled: Span | null
  registration: string
  type: string
  /** Still to fly: no OUT/IN recorded, so these are its SCHEDULED times. */
  planned: boolean
  /** Carried as a passenger — duty, no flight time. */
  positioning: boolean
  /** A session in a flight simulation training device — duty, no flight time (para 9). */
  simulator?: boolean
  /** Off blocks with no IN yet: still being flown (`withRunningDuties`). */
  airborne?: boolean
  /** How long it takes, where better than its block is known (`flying-time.ts`). */
  flying?: FlyingTime
  /** Landed, or landing, somewhere other than its schedule was to: no delay is read off it. */
  diverted?: boolean
}

export type DutyBlockKind = "flight" | "standby" | "ground"

export interface DutyBlock {
  id: string
  kind: DutyBlockKind
  /** The UTC date the duty is keyed on — the rolling limits' day. */
  date: string
  /** Sign-on (the report) and sign-off (free of all duties), UTC ms. */
  startMs: number
  endMs: number
  /**
   * The duty as SCHEDULED: an hour before the first scheduled OUT to half an
   * hour after the last scheduled IN (para 7(2)'s checks). Null when a sector
   * carries no schedule, or for a duty that is not made of sectors.
   */
  planned: Span | null
  dutyMinutes: number
  /** What reaches the rolling duty limits — 20% of a home standby (para 6(7)). */
  countedDutyMinutes: number
  /** Block time of the sectors operated — positioning carries none. */
  flightMinutes: number
  sectors: TimelineSector[]
  /** WSSS-VTBS-WSSS: the stops in order, each said once. */
  route: string
  /** The roster's code for a standby or ground duty ("SBY1", "LET3"). */
  code: string
  /** What a ground duty was — alone, or inside the flight duty it ran into ("Cancelled TR438 WSSS–WADD"). */
  about?: string
  /** Each distinct ICAO type flown, in order. */
  types: string[]
  isFuture: boolean
  isStandby: boolean
  /** Reg 14's maximum for this duty (minutes), 0 when none applies. */
  maxFdpMinutes: number
  /** The FDP as the limits measure it — report to last on-blocks. */
  fdpMinutes: number
  /** FDP already spent at the report (para 10(b)), and when the FDP ends. */
  fdpAtReportMinutes: number
  fdpEndMs: number
  /**
   * Against its limit: `over` when the FDP (or a standby's own 18-hour cap)
   * is exceeded, `near` within the last tenth of the FDP maximum.
   */
  limit: "over" | "near" | null
  /**
   * The latest ON-BLOCKS the FDP maximum allows — where the FDP's own end
   * would reach its maximum (before it when over). It is the FDP that is
   * limited, not the duty: the post-flight half hour after it is duty, so a
   * breach is drawn from here to the last on-blocks, never to the sign-off.
   * Null where no maximum applies.
   */
  fdpLimitMs: number | null
  /**
   * Draw the maximum: a duty still to come (rostered, or a Legality Check
   * what-if). Once a duty has been flown its record is the fact, and the
   * maximum is only said when it was broken.
   */
  showMax: boolean
  /** The commander's discretion recorded for the duty, and whether it covers what ran over: extended, not in breach. */
  discretion?: DutyDiscretion
  extended?: boolean
  /** A duty the Legality Check's scenario added. */
  scenario: boolean
  /** The duty's own post-flight minutes (`DutyPeriod.postFlightMin`). */
  postFlightMin?: number
  /**
   * Still being flown past its planned end — a sector not on blocks
   * (`withRunningDuties`): the FDP is drawn to now, or to the landing a live
   * source has reported.
   */
  running?: boolean
  /**
   * Begun, with a sector not on blocks and no landing reported: its END IS
   * NOT KNOWN (`withRunningDuties`). The timeline keeps it chosen up to the
   * next duty's report — the gap after its bar is not yet a rest (the owner,
   * Nov 2026: "decouple rest from duty … we can only safely go to next flight
   * with in time logged or … landed and gate in").
   */
  open?: boolean
  /**
   * Running because an IN is MISSING, not because anything says it is still
   * flying: a sector should have been down over an hour ago (its OUT and the
   * planned block, else its schedule) and no source has it either. The FDP
   * then is not known, so it is never drawn or said as a breach
   * (`unloggedLegIndex` is the Flight Deck's half).
   */
  unlogged?: boolean
  /** When that leg was due on blocks: past it, nobody knows how long the FDP has run. */
  unloggedFromMs?: number
  /**
   * The rest before this duty — the regulation's figure where the pipeline
   * computed one (it commences an hour after free of all duties), else the
   * plain gap since the last duty ended. Null for the first duty, and for a
   * standby (rest runs through one).
   */
  restBefore: RestBefore | null
  /**
   * The rest AFTER this duty, where no flight duty follows it — the last one
   * on the roster. Open-ended: it commences an hour after sign-off and runs
   * on, with the minimum para 3 asks after this duty marked inside it. Every
   * other rest is the `restBefore` of the duty that ends it, so without this
   * the chart drew nothing at all after the last duty (the owner's report).
   */
  restAfter: OpenRest | null
}

/** A rest no duty has ended yet. */
export interface OpenRest {
  signOffMs: number
  startMs: number
  requiredMinutes: number
  /** The rule's minimum and whether it needs a night — "10:00 + night" (`restMinimumText`). */
  minimumMinutes: number
  withNight: boolean
  /** When the rest becomes enough for any duty para 3 alone governs. */
  minimumEndMs: number
  rule: RestPeriodInfo["rule"]
}

export interface RestBefore {
  /** When the duty before it signed off — the rest counts from an hour after. */
  signOffMs: number
  /** When the rest commenced, and its length to this duty's sign-on. */
  startMs: number
  minutes: number
  requiredMinutes: number | null
  /** The rule's minimum and whether it needs a night, when known. */
  minimumMinutes?: number
  withNight?: boolean
  /** When the required rest would have been complete, null when unknown. */
  minimumEndMs: number | null
  compliant: boolean | null
  /** `short` below the requirement, `tight` within an hour of it. */
  status: "short" | "tight" | "ok" | null
  /** Short, and covered by the commander's discretion recorded for the duty. */
  reduced?: boolean
  /** The duty the rest follows. */
  previousId: string
  /** The sub-rule that set the minimum (para 3 or 4), null when unknown. */
  rule: RestPeriodInfo["rule"] | null
  /** Whether the rest includes a local night (2200–0800 SGT). */
  includesLocalNight: boolean | null
}

/** What each rest sub-rule asks, as a pilot reads it. */
export const REST_RULE_LABEL: Record<RestPeriodInfo["rule"], string> = {
  "3a": "3(1)(a) · 10h, includes a local night",
  "3b": "3(1)(b) · 12h, no local night",
  "3c": "3(1)(c) · the duty before, rounded up",
  "3d": "3(1)(d) · 24h after a duty over 16h",
  "4a": "4(1)(a) · 24h before an early/late/WOCL series",
  "4b": "4(2) · 24h after 2 early/late/WOCL in a row",
}

/** A rest within this much of its requirement is called tight. */
const TIGHT_REST_MIN = 60
/** An FDP within this share of its maximum is called near. */
const NEAR_FDP_SHARE = 0.9

function restStatus(minutes: number, required: number | null, compliant: boolean | null): RestBefore["status"] {
  if (compliant === false) return "short"
  if (required == null) return null
  if (minutes < required) return "short"
  return minutes - required < TIGHT_REST_MIN ? "tight" : "ok"
}

function limitOf(dp: DutyPeriod): DutyBlock["limit"] {
  if (isDutyExceedingLimits(dp).exceeds) return "over"
  if (dp.dutyKind !== "standby" && dp.maxFdpMinutes > 0 && fdpMinutesOf(dp) >= dp.maxFdpMinutes * NEAR_FDP_SHARE) return "near"
  return null
}

function instant(date: string, hhmm: string): number {
  return Date.parse(`${date}T00:00:00Z`) + hhmmToMinutes(hhmm) * MIN
}

/** `to` on or after `from` — a time earlier in the day is the next day. */
function after(from: number, date: string, hhmm: string): number {
  let t = instant(date, hhmm)
  while (t < from) t += DAY
  return t
}

/** A sector's times, actual where recorded, scheduled otherwise. */
function sectorOf(f: FlightLog & { flying?: FlyingTime }): TimelineSector | null {
  const out = f.outTime || f.scheduledOut || ""
  const inn = expectedIn(f)
  if (!f.date || !out || !inn) return null
  // Keyed on OUT's UTC date: anything earlier in the day than OUT is the next day.
  const outMs = instant(f.date, out)
  let inMs = after(outMs, f.date, inn)
  if (inMs === outMs) inMs += DAY

  // Read against the OUT the flight is dated by (`flight-day.ts`): one gone
  // past midnight UTC was scheduled, both ends of it, the evening before.
  const [schedOut, schedIn] = [scheduledOutMs(f), scheduledInMs(f)]
  const scheduled: Span | null = schedOut !== null && schedIn !== null ? { startMs: schedOut, endMs: schedIn } : null

  return {
    id: f.id,
    flightNumber: f.flightNumber || "",
    from: f.departureIcao || f.departureIata || "",
    to: f.arrivalIcao || f.arrivalIata || "",
    outMs,
    inMs,
    scheduled,
    registration: f.aircraftReg || "",
    type: f.aircraftType || "",
    planned: !(f.outTime && f.inTime),
    positioning: isPositioningEntry(f),
    simulator: isSimulatorEntry(f) || undefined,
    airborne: (!!f.outTime && !f.inTime) || undefined,
    diverted: !!f.diversion || undefined,
    ...(f.flying ? { flying: f.flying } : {}),
  }
}

function routeOf(sectors: TimelineSector[], fallback?: string): string {
  if (sectors.length === 0) return (fallback ?? "").split("/")[0] ?? ""
  const stops: string[] = []
  for (const s of sectors) {
    if (stops[stops.length - 1] !== s.from && s.from) stops.push(s.from)
    if (s.to) stops.push(s.to)
  }
  return stops.join("-")
}

/** The duty as rostered — only when every sector carries its schedule. */
function plannedDuty(sectors: TimelineSector[], preMin: number, postMin: number): Span | null {
  if (sectors.length === 0 || sectors.some((s) => !s.scheduled)) return null
  // A simulator session's window is the detail itself — para 7's checks are a
  // flight's, as in the duty builder.
  const first = Math.min(...sectors.map((s) => s.scheduled!.startMs - (s.simulator ? 0 : preMin * MIN)))
  const last = Math.max(...sectors.map((s) => s.scheduled!.endMs + (s.simulator ? 0 : postMin * MIN)))
  return { startMs: first, endMs: last }
}

/**
 * A what-if duty's sectors have no rows: its own (`askedSectors`), else its
 * flight time as one span from the end of the pre-flight checks, so the bar
 * still shows flying inside duty.
 */
function askedSectors(dp: DutyPeriod, startMs: number): TimelineSector[] {
  const outMs = startMs + (dp.preFlightMin ?? PRE_FLIGHT_CHECK_MIN) * MIN
  const spans = dp.askedSectors ?? (dp.flightMinutes > 0 ? [{ outMs, inMs: outMs + dp.flightMinutes * MIN }] : [])
  return spans.map((s, i) => ({
    id: `${dp.id}:flight${i || ""}`,
    flightNumber: "",
    from: "",
    to: "",
    ...s,
    scheduled: null,
    registration: "",
    type: "",
    planned: true,
    positioning: false,
  }))
}

/**
 * Every duty in time order, as blocks. `flightsById` resolves the flight rows a
 * duty names; a duty whose rows are not on hand still draws, from its own
 * figures, with no sectors inside it.
 */
export function buildDutyTimeline(
  dutyPeriods: readonly DutyPeriod[],
  flightsById: ReadonlyMap<string, FlightLog>,
): DutyBlock[] {
  const blocks: DutyBlock[] = []
  for (const dp of dutyPeriods) {
    if (!dp.date || !dp.reportTime || !(dp.dutyMinutes > 0)) continue
    const startMs = instant(dp.date, dp.reportTime)
    const endMs = startMs + dp.dutyMinutes * MIN
    const scenario = dp.id.startsWith(SCENARIO_DUTY_PREFIX)
    const rows = dp.flightIds.map((id) => flightsById.get(id)).filter((f): f is FlightLog => !!f)
    // One that cannot go on its schedule any more is drawn when it can, inside its duty.
    const pushed = pushedOn(rows)
    const fromRows = inFlownOrder(
      rows
        .map((f) => ({ f, s: sectorOf(f) }))
        .filter((x): x is { f: FlightLog; s: TimelineSector } => !!x.s)
        .map(({ f, s }) => ({ f, s: { ...s, ...pushed.get(f.id) } }))
        .sort((a, b) => a.s.outMs - b.s.outMs),
      (x) => x.f,
    ).map((x) => x.s)
    // A what-if run on from a rostered duty has that one's rows as well.
    const sectors = scenario && (fromRows.length === 0 || dp.askedSectors) ? [...fromRows, ...askedSectors(dp, startMs)].sort((a, b) => a.outMs - b.outMs) : fromRows
    const types: string[] = []
    for (const s of sectors) if (s.type && !s.positioning && !s.simulator && !types.includes(s.type)) types.push(s.type)
    const standby = dp.dutyKind === "standby"
    const ground = dp.dutyKind === "ground"
    const max = standby ? 0 : dp.maxFdpMinutes || 0
    const fdp = standby ? 0 : fdpMinutesOf(dp)
    const atReport = standby ? 0 : (dp.fdpElapsedAtReport ?? 0)
    blocks.push({
      id: dp.id,
      kind: standby ? "standby" : ground ? "ground" : "flight",
      date: dp.date,
      startMs,
      endMs,
      planned: standby ? null : plannedDuty(sectors, dp.preFlightMin ?? PRE_FLIGHT_CHECK_MIN, dp.postFlightMin ?? POST_FLIGHT_CHECK_MIN),
      postFlightMin: dp.postFlightMin,
      dutyMinutes: dp.dutyMinutes,
      countedDutyMinutes: dp.countedDutyMinutes ?? dp.dutyMinutes,
      flightMinutes: standby ? 0 : dp.flightMinutes,
      sectors,
      route: routeOf(sectors, dp.route),
      // Not a flight duty period either (no flight on which the pilot is
      // crew): drawn as a duty, named, and given no maximum.
      code: standby ? "SBY" : dp.dutyKind === "training" ? "SIM" : dp.dutyKind === "positioning" ? "POS" : ground ? dp.groundCode || "Ground" : "",
      about: dp.groundLabel,
      types,
      isFuture: dp.isFuture,
      isStandby: standby,
      maxFdpMinutes: dp.maxFdpMinutes || 0,
      fdpMinutes: fdp,
      fdpAtReportMinutes: atReport,
      fdpEndMs: standby ? endMs : startMs + Math.max(0, fdp - atReport) * MIN,
      limit: limitOf(dp),
      fdpLimitMs: max > 0 && !standby ? startMs + Math.max(0, fdp - atReport) * MIN + (max - fdp) * MIN : null,
      showMax: max > 0 && (dp.isFuture || scenario),
      discretion: dp.discretion,
      extended: (max > 0 && !scenario && isCovered(dp.discretion?.fdp, fdp - max, "fdp")) || undefined,
      scenario,
      restBefore: null,
    restAfter: null,
    })
  }

  blocks.sort((a, b) => a.startMs - b.startMs)

  // The rest between duties: the pipeline's own figure where it has one, so
  // the timeline and the limits can never disagree about it. It runs straight
  // through a standby, as the pipeline's does, and is measured from any other
  // duty, one on the ground included.
  const restOf = new Map(dutyPeriods.map((dp) => [dp.id, dp.restBefore]))
  let previous: DutyBlock | null = null
  for (const b of blocks) {
    if (b.kind === "standby") continue
    if (previous) {
      const rp = restOf.get(b.id)
      const gap = Math.max(0, Math.round((b.startMs - previous.endMs) / MIN) - REST_STARTS_AFTER_DUTY_MIN)
      const minutes = rp ? rp.restMinutes : gap
      const compliant = rp ? rp.compliant : null
      const startMs = b.startMs - minutes * MIN
      // The minimum is WHEN the rest became enough, the dashboard's answer
      // (`earliestLegalRestEnd`) — not commencement plus the requirement of
      // the rest as finally provided. A rest commencing at 01:27 SGT after an
      // 11-hour duty needs 11 hours once it holds a night, but has none by its
      // eleventh hour: it was legal at 12, and drawing the minimum at 11 put
      // the bar an hour early and the figure an hour short of the dashboard's.
      // A rest the pipeline gives without its preceding duty's length (an
      // older or hand-built record) keeps the pipeline's own figure.
      const earliest = rp
        ? typeof rp.precedingDutyMinutes === "number"
          ? earliestLegalRestEnd(startMs, rp.precedingDutyMinutes, rp.rule === "4a" || rp.rule === "4b" ? rp.rule : null)
          : {
              legalAtMs: startMs + rp.requiredRestMinutes * MIN,
              requiredRestMinutes: rp.requiredRestMinutes,
              rule: rp.rule ?? null,
              minimumMinutes: undefined,
              withNight: undefined,
            }
        : null
      const requiredMinutes = earliest ? earliest.requiredRestMinutes : null
      const minimum = rp && earliest?.minimumMinutes !== undefined ? ruleOfRest(rp, earliest) : earliest
      b.restBefore = {
        signOffMs: previous.endMs,
        startMs,
        minutes,
        requiredMinutes,
        minimumMinutes: minimum?.minimumMinutes,
        withNight: minimum?.withNight,
        minimumEndMs: earliest ? earliest.legalAtMs : null,
        compliant,
        status: restStatus(minutes, requiredMinutes, compliant),
        reduced: (!b.scenario && requiredMinutes !== null && isCovered(b.discretion?.rest, requiredMinutes - minutes, "rest")) || undefined,
        previousId: previous.id,
        rule: minimum ? minimum.rule : null,
        includesLocalNight: rp ? rp.includesLocalNight : null,
      }
    }
    previous = b
  }
  // After the last duty, the rest it starts — para 3's minimum after
  // that duty. Para 4 asks for more only before a disruptive duty AHEAD, and
  // there is none.
  if (previous) {
    const startMs = previous.endMs + REST_STARTS_AFTER_DUTY_MIN * MIN
    const legal = earliestLegalRestEnd(startMs, Math.round((previous.endMs - previous.startMs) / MIN), null)
    previous.restAfter = {
      signOffMs: previous.endMs,
      startMs,
      requiredMinutes: legal.requiredRestMinutes,
      minimumMinutes: legal.minimumMinutes,
      withNight: legal.withNight,
      minimumEndMs: legal.legalAtMs,
      rule: legal.rule,
    }
  }
  return blocks
}

type RestRule = { minimumMinutes: number; withNight: boolean; rule: RestPeriodInfo["rule"] }

/**
 * The rule a rest is JUDGED by, for its "Min" and its "Rule". One that is
 * enough is judged as it was taken: eleven days with nights in them ask for
 * 10 hours and a night, and "Min 12:00, no local night" beside "Local Night:
 * Included" was the other question's answer (when it FIRST became legal, which
 * is `minimumEndMs`, "Legal From"). One that falls short is judged by what
 * would make it legal soonest.
 */
function ruleOfRest(
  taken: Pick<RestPeriodInfo, "compliant" | "requiredRestMinutes" | "includesLocalNight" | "rule">,
  earliest: { minimumMinutes?: number; withNight?: boolean; rule: RestPeriodInfo["rule"] },
): RestRule {
  if (!taken.compliant) return { minimumMinutes: earliest.minimumMinutes ?? taken.requiredRestMinutes, withNight: earliest.withNight ?? false, rule: earliest.rule }
  return { ...takenMinimum(taken), rule: taken.rule }
}

/**
 * A duty period's rest as the timeline has it, so a screen that reads the
 * period says the same minimum, and the same shortfall, as the FDP page.
 */
export function restInfoOf(was: RestPeriodInfo, rest: RestBefore): RestPeriodInfo {
  if (rest.requiredMinutes === null || rest.compliant === null) return was
  return {
    ...was,
    restMinutes: rest.minutes,
    requiredRestMinutes: rest.compliant ? (rest.minimumMinutes ?? rest.requiredMinutes) : rest.requiredMinutes,
    minimumMinutes: rest.minimumMinutes,
    withNight: rest.withNight,
    compliant: rest.compliant,
  }
}

/**
 * The rest before `next` when the duty ahead of it signs off at `endMs`, not
 * where the roster has it. A late duty costs the rest twice: it starts later,
 * and a duty past ten hours raises the minimum with it (para 3(1)(c)). Para
 * 4's 24 hours stands where the roster already owed it.
 */
export function restWhenReleased(next: DutyBlock, previous: Pick<DutyBlock, "id" | "startMs">, endMs: number): RestBefore | null {
  const was = next.restBefore
  if (!was) return null
  const startMs = endMs + REST_STARTS_AFTER_DUTY_MIN * MIN
  const minutes = Math.round((next.startMs - startMs) / MIN)
  const moved = { ...was, signOffMs: endMs, startMs, minutes: Math.max(0, minutes), previousId: previous.id }
  if (was.requiredMinutes === null) return moved
  const dutyMinutes = Math.round((endMs - previous.startMs) / MIN)
  const owed24 = was.rule === "4a" || was.rule === "4b" ? was.rule : null
  const legal = earliestLegalRestEnd(startMs, dutyMinutes, owed24)
  const compliant = legal.legalAtMs <= next.startMs
  const includesLocalNight = minutes > 0 && containsLocalNight(startMs, next.startMs, LOCAL_NIGHT_ZONE_MINUTES)
  const minimum = ruleOfRest({ compliant, ...governingRest(dutyMinutes, includesLocalNight, owed24), includesLocalNight }, legal)
  return {
    ...moved,
    requiredMinutes: legal.requiredRestMinutes,
    minimumMinutes: minimum.minimumMinutes,
    withNight: minimum.withNight,
    minimumEndMs: legal.legalAtMs,
    compliant,
    status: restStatus(minutes, legal.requiredRestMinutes, compliant),
    reduced: (!next.scenario && isCovered(next.discretion?.rest, legal.requiredRestMinutes - minutes, "rest")) || undefined,
    rule: minimum.rule,
    includesLocalNight,
  }
}

/** What a duty is called on the roster: its flights, else its code, else its route. */
export function dutyName(b: DutyBlock): string {
  if (b.scenario) return "This Duty"
  const flights = b.sectors.map((s) => s.flightNumber).filter(Boolean)
  if (flights.length > 1) return `${flights[0]}–${flights[flights.length - 1].replace(/^\D+/, "")}`
  return flights[0] || b.code || b.route || "Duty"
}

/** What a duty's last IN leaves of the rest before the next one. */
export interface RestToNext {
  next: DutyBlock
  rest: RestBefore
  /** The latest last IN that keeps that rest legal; null when none does. */
  latestInMs: number | null
}

/** Null where nothing is rostered after it, or the rest has no requirement to read. */
export function restToNext(blocks: readonly DutyBlock[], id: string, lastInMs: number): RestToNext | null {
  const b = blocks.find((x) => x.id === id)
  const next = blocks.find((x) => x.kind !== "standby" && x.restBefore?.previousId === id)
  if (!b || !next || next.restBefore?.requiredMinutes == null) return null
  const postMs = (b.postFlightMin ?? POST_FLIGHT_CHECK_MIN) * MIN
  const at = (inMs: number) => restWhenReleased(next, b, inMs + postMs)!
  // Later in is never more legal, so the last minute that is can be halved to.
  let lo = Math.floor(b.startMs / MIN)
  let hi = Math.ceil(next.startMs / MIN)
  if (!at(lo * MIN).compliant) return { next, rest: at(lastInMs), latestInMs: null }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (at(mid * MIN).compliant) lo = mid
    else hi = mid
  }
  return { next, rest: at(lastInMs), latestInMs: lo * MIN }
}

/** What the timeline says about one instant — what the pointer reads. */
export type PointerState =
  | {
      kind: "duty"
      block: DutyBlock
      /** Since sign-on. */
      dutyMinutes: number
      /** As the limits count it: para 10(b)'s spent part, then report to last on-blocks. */
      fdpMinutes: number
      /** Block time flown so far in this duty. */
      flightMinutes: number
    }
  | {
      kind: "rest"
      /** The duty the rest is before — null after the last duty. */
      block: DutyBlock | null
      rest: RestBefore | OpenRest
      /** Rest counted so far — negative in the hour after sign-off, before it commences. */
      minutes: number
    }
  /** Neither on duty nor in a rest the next duty is measured from; `next` is the duty ahead, if any. */
  | { kind: "off"; next: DutyBlock | null }

const minutesBetween = (a: number, b: number) => Math.max(0, Math.floor((b - a) / MIN))

/**
 * The duties still being FLOWN past their planned end (the owner, Nov 2026:
 * "it should only move on to next when actual IN is recorded, or there are
 * other ways to determine that the flight has landed"). A duty whose last
 * sector has no IN keeps running: its FDP is drawn to `nowMs`, the sector
 * still airborne to the same instant and the sign-off half an hour after it
 * — so the pointer following now stays INSIDE it, and a delayed duty is never
 * passed over for the next. A sector off blocks with no IN is drawn to now
 * even with legs still to follow it.
 *
 * `landedMs` is the landing a live source reported, by FLIGHT id — never by
 * the duty chosen: keyed on the selection, the landing ended the duty, the
 * selection moved on to the next duty, the landing went with it and the duty
 * ran on again — the bar flashed (the owner's report). The sector ends at it
 * and the duty half an hour later, early or late.
 *
 * The clock alone never ends a duty (`runningUntilMs`): only the next duty's
 * report, or a day past the plan. The rest drawn after it starts an hour after
 * the new sign-off. A duty begun with no IN and no landing is marked `open`
 * (its end is not known), inside its plan or past it. Returns the same array
 * when nothing is in progress, so a memo on it holds.
 */
export function withRunningDuties(
  blocks: readonly DutyBlock[],
  nowMs: number,
  landedMs?: ReadonlyMap<string, number>,
): readonly DutyBlock[] {
  let out: DutyBlock[] | null = null
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    if (b.kind !== "flight" || b.isStandby || b.scenario || b.startMs > nowMs) continue
    const flying = b.sectors.filter((s) => !s.positioning && !s.simulator)
    if (!flying.some((s) => s.planned)) continue
    let nextStart: number | null = null
    for (let j = i + 1; j < blocks.length; j++) {
      if (blocks[j].scenario || blocks[j].startMs <= b.startMs) continue
      nextStart = blocks[j].startMs
      break
    }
    if (nowMs >= runningUntilMs(b.endMs, nextStart)) continue
    // A sector off blocks with no IN is still being flown — to now, past its
    // scheduled IN — whether or not legs follow it; to its landing once a
    // source has reported one.
    const landing = (id: string) => landedMs?.get(id)
    let sectors = b.sectors
    const stretchTo = (s: TimelineSector) => (s.airborne ? (landing(s.id) ?? (s.inMs < nowMs ? nowMs : null)) : null)
    if (sectors.some((s) => stretchTo(s) !== null)) sectors = sectors.map((s) => { const to = stretchTo(s); return to !== null ? { ...s, inMs: to } : s })
    const last = flying[flying.length - 1]
    const lastLanding = last.planned ? landing(last.id) : undefined
    let fdpEndMs = b.fdpEndMs
    // When a leg off blocks was due down, once that is over an hour ago.
    const overdue = (s: TimelineSector, dueMs: number) => (landing(s.id) === undefined && nowMs > dueMs + UNLOGGED_AFTER_MIN * MIN ? dueMs : undefined)
    // Off blocks it is due by its OUT and the flying (`expectedIn`), as built.
    const dueOf = (s: TimelineSector) => (s.airborne ? s.inMs : (s.scheduled?.endMs ?? s.inMs))
    let unloggedFromMs = flying.filter((s) => s.airborne).map((s) => overdue(s, dueOf(s))).find((d) => d !== undefined)
    // A leg gone late lands late, and the ones after it leave late: each is
    // moved by what the leg before hands on, as `estimateDutyIn` reads it. Not
    // past a leg whose IN is only missing: that delay would be the clock's.
    if (unloggedFromMs === undefined) {
      let carried = 0
      let before: number | null = null
      const moved = sectors.map((s) => {
        if (s.simulator || !s.scheduled) return s
        const late = delayHandedOn(carried, before === null ? null : s.scheduled.startMs - before)
        const at = s.planned && !s.airborne && late > 0 ? { ...s, outMs: s.scheduled.startMs + late, inMs: plannedArrivalMs(s.scheduled.startMs + late, { outMs: s.scheduled.startMs, inMs: s.scheduled.endMs }, s.flying) } : s
        before = s.diverted ? null : s.scheduled.endMs
        carried = s.diverted ? 0 : Math.max(0, at.inMs - s.scheduled.endMs)
        return at
      })
      if (moved.some((s, k) => s !== sectors[k])) sectors = moved
      const lastNow = sectors.find((s) => s.id === last.id)
      if (lastNow?.planned && lastNow.inMs > fdpEndMs) fdpEndMs = lastNow.inMs
      unloggedFromMs = sectors.filter((s) => s.planned && !s.airborne && !s.positioning && !s.simulator).map((s) => overdue(s, s.inMs)).find((d) => d !== undefined)
    }
    const unlogged = unloggedFromMs !== undefined || undefined
    if (lastLanding !== undefined) {
      // The last leg is down: the FDP ends at its on-blocks, early or late.
      fdpEndMs = lastLanding
      sectors = sectors.map((s) => (s.id === last.id ? { ...s, inMs: lastLanding } : s))
    } else if (nowMs > fdpEndMs) {
      // Past the FDP's planned end with a sector not on blocks, the FDP runs
      // on with it: the last leg still to fly runs to now.
      fdpEndMs = nowMs
      if (last.planned) sectors = sectors.map((s) => (s.id === last.id ? { ...s, inMs: Math.max(s.inMs, nowMs) } : s))
    }
    if (sectors === b.sectors && fdpEndMs === b.fdpEndMs) {
      if (lastLanding === undefined) {
        out ??= blocks.slice()
        out[i] = { ...b, open: true, unlogged, unloggedFromMs }
      }
      continue
    }
    const postMs = (b.postFlightMin ?? POST_FLIGHT_CHECK_MIN) * MIN
    const endMs = lastLanding !== undefined ? fdpEndMs + postMs : Math.max(b.endMs, fdpEndMs + postMs)
    const shift = <R extends { signOffMs: number; startMs: number }>(r: R): R =>
      r.signOffMs === endMs ? r : { ...r, signOffMs: endMs, startMs: endMs + REST_STARTS_AFTER_DUTY_MIN * MIN }
    out ??= blocks.slice()
    out[i] = {
      ...b,
      running: (lastLanding === undefined && fdpEndMs > b.fdpEndMs) || undefined,
      open: lastLanding === undefined || undefined,
      unlogged,
      unloggedFromMs,
      endMs,
      fdpEndMs,
      fdpMinutes: b.fdpMinutes + Math.round((fdpEndMs - b.fdpEndMs) / MIN),
      extended: isCovered(b.discretion?.fdp, b.fdpMinutes + Math.round((fdpEndMs - b.fdpEndMs) / MIN) - b.maxFdpMinutes, "fdp") || undefined,
      sectors,
      restAfter: b.restAfter ? shift(b.restAfter) : null,
    }
    // The rest before the next duty starts after this one now ends.
    for (let j = i + 1; j < blocks.length; j++) {
      const n = out[j]
      if (n.kind === "standby") continue
      if (n.restBefore && n.restBefore.previousId === b.id) {
        // Judged again from there: it was only moved, so a rest a delay had
        // made too short was still drawn as enough. Not where an IN is merely
        // missing — nobody knows when that duty ended.
        const r = shift(n.restBefore)
        out[j] =
          r === n.restBefore
            ? n
            : { ...n, restBefore: unlogged ? { ...r, minutes: Math.max(0, Math.round((n.startMs - r.startMs) / MIN)) } : restWhenReleased(n, b, endMs) }
      }
      break
    }
  }
  return out ?? blocks
}

/**
 * The duty periods with the one still being flown ending where it now will
 * (`running`: `withRunningDuties`' blocks), for a question about what follows
 * it: read off the roster, a duty three hours late still left tomorrow's rest
 * whole. One whose IN is only missing stays as rostered — nobody knows.
 */
export function dutiesAsRun(duties: readonly DutyPeriod[], running: readonly DutyBlock[]): DutyPeriod[] {
  const byId = new Map(running.map((b) => [b.id, b]))
  const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16)
  let moved = false
  const out = duties.map((dp) => {
    const b = byId.get(dp.id)
    if (!b || b.kind !== "flight" || b.unlogged) return dp
    const dutyMinutes = Math.round((b.endMs - b.startMs) / MIN)
    if (dutyMinutes === dp.dutyMinutes) return dp
    moved = true
    return { ...dp, dutyMinutes, debriefTime: clock(b.endMs), fdpEndTime: clock(b.fdpEndMs) }
  })
  // The same array while nothing runs late: what reads it is asked again by the minute.
  return moved ? out : (duties as DutyPeriod[])
}

/** Block time a duty's sectors had flown by `t`. */
export function flightElapsed(b: DutyBlock, t: number): number {
  const flown = b.sectors.filter((s) => !s.positioning && !s.simulator)
  const total = flown.reduce((n, s) => n + (s.inMs - s.outMs), 0)
  if (total <= 0) {
    const share = b.endMs > b.startMs ? Math.min(1, Math.max(0, (t - b.startMs) / (b.endMs - b.startMs))) : 0
    return b.flightMinutes * share
  }
  const done = flown.reduce((n, s) => n + Math.min(s.inMs - s.outMs, Math.max(0, t - s.outMs)), 0)
  return (b.flightMinutes * done) / total
}

/**
 * The state at `t`, to the minute: inside a duty, its duty, FDP and flight so
 * far; between flight duties, the rest so far against what the next one
 * needs. `blocks` in time order, as `buildDutyTimeline` returns them.
 */
export function pointerState(blocks: readonly DutyBlock[], t: number): PointerState {
  let duty: DutyBlock | null = null
  for (const b of blocks) {
    if (b.startMs > t) break
    if (t < b.endMs) duty = b // the later-starting one wins (a duty inside another)
  }
  if (duty) {
    const elapsed = Math.min(t, duty.fdpEndMs)
    return {
      kind: "duty",
      block: duty,
      dutyMinutes: minutesBetween(duty.startMs, t),
      fdpMinutes: duty.kind === "flight" ? duty.fdpAtReportMinutes + minutesBetween(duty.startMs, elapsed) : 0,
      flightMinutes: Math.floor(flightElapsed(duty, t)),
    }
  }
  const next = blocks.find((b) => b.startMs > t && b.restBefore && b.restBefore.signOffMs <= t)
  if (next?.restBefore) {
    const rest = next.restBefore
    return { kind: "rest", block: next, rest, minutes: Math.floor((t - rest.startMs) / MIN) }
  }
  // Past the last flight duty, in the rest it started.
  const last = [...blocks].reverse().find((b) => b.restAfter)
  if (last?.restAfter && t >= last.restAfter.signOffMs && !blocks.some((b) => b.startMs > t)) {
    const rest = last.restAfter
    return { kind: "rest", block: null, rest, minutes: Math.floor((t - rest.startMs) / MIN) }
  }
  return { kind: "off", next: blocks.find((b) => b.startMs > t) ?? null }
}
