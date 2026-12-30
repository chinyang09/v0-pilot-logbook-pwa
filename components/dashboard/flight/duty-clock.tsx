"use client"

/**
 * The DUTY & FDP tile (the owner, Dec 2026: "duty start, plan and max FDP,
 * plan and max IN"; then "too cluttered … for quick glance attention", and
 * "all widgets take alignment from the timeline"). Read at the TIMELINE's
 * POINTER, to the minute, as it scrolls: the state there, ONE line in large
 * type, and two figures at the foot — the FDP and the IN, each over its
 * maximum.
 *
 * | the pointer is | State | Line |
 * |---|---|---|
 * | before the duty (in the rest) | Off Duty | "Next duty in 5:20" — the rest short, or a live delay into the maximum, instead |
 * | a leg due down over an hour ago, no IN | Not Logged | "Log TR134's IN" (`unloggedLegIndex`) — amber, whatever the FDP clock would say. On a device that has not synced since it was due in, Not Logged Here, "… or sync": it may be on another, or on none |
 * | inside its FDP | On Duty | "2:35 FDP left" at that instant; on duty now, a live delay or an exceeded FDP first |
 * | past its last on-blocks | Duty Complete | "7:15 under max FDP" |
 * | a standby | Off Duty / On SBY | "Standby in 5:20", "Not called" |
 * | a simulator day | Off / On Duty | "Simulator in 5:20", "2:10 left" — no FDP, it has none |
 * | a Backup day still to come | Backup Day | the line for what is ahead |
 * | nothing ahead | Off Duty | the rest to legal |
 *
 * A duty on another day than today names it, muted at the right. The card
 * reads the same numbers (`dutyCore`) and the figures fly into its rows.
 * Dark cockpit: nominal is ink; an FDP past its maximum is red.
 */

import { cn } from "@/lib/utils"
import { isOvernight } from "@/lib/utils/roster/month-ahead"
import { stateLine } from "@/lib/utils/dashboard/state-line"
import { dutyWindow, formatDutyClock, formatRestSpan, restMinimumText } from "@/lib/utils/dashboard/duty-status"
import { fdpMinutesOf } from "@/lib/utils/roster/fdp-calculator"
import { discretionOf, isCovered } from "@/lib/utils/roster/discretion"
import { POST_FLIGHT_CHECK_MIN } from "@/lib/utils/roster/regulation-definitions"
import { scheduledInMs } from "@/lib/utils/flight-day"
import * as React from "react"
import { ClockText } from "./clock-text"
import { DutyBand, RAMP, TONE, type Ramp } from "./instruments"
import { useDeckPointerMinute } from "@/hooks/use-deck-pointer"
import type { FlightBrief } from "./model"
import type { RequirementState } from "@/lib/utils/dashboard/legality"

const MIN = 60_000
/** "Wed, 18 Nov" → "18 Nov": a caption has no room for the weekday. */
const shortDayOf = (d: string) => d.replace(/^\w+,?\s*/, "")

/** Home's calendar, whose dates the roster is written in. */
const HOME_MS = 8 * 60 * MIN

/**
 * What the duty asks of the body (round 51 — the research's first finding:
 * the strongest predictors of fatigue are the sleep before a duty and how far
 * it runs into the window of circadian low): para 4's three terms off the
 * duty period, in ACCLIMATED time — an early start, a late finish, a take-off
 * or landing in the WOCL. Said beside the state, on the tile and the card.
 */
function circadianWords(brief: FlightBrief): string[] {
  const c = brief.duty.standby ? undefined : brief.duty.period?.circadian
  if (!c?.disruptive) {
    // Para 4 asks where the take-offs and landings fall, so a duty worked right
    // through the small hours is none of its three: TR135, 0055 to 0820.
    const w = c && brief.duty.period ? dutyWindow(brief.duty.period) : null
    return w && isOvernight(w.startMs, w.endMs) ? ["Night"] : []
  }
  const out: string[] = []
  if (c.earlyStart) out.push("Early")
  if (c.lateFinish) out.push("Late")
  if (c.woclOperation) out.push("WOCL")
  return out
}

/**
 * A figure of the tile: what it is, the value, and — for the FDP and the IN —
 * the MAXIMUM beside it (the owner, Dec 2026: "duty start, plan and max FDP,
 * plan and max IN"). `morph` is the card row it flies into.
 */
export interface DutyFigure {
  key: string
  label: string
  value: string
  max?: string
  tone?: Ramp
  live?: boolean
  morph: string
  maxMorph?: string
}

interface DutyClockView {
  state: string
  stateTone: "current" | "warning" | "action_required" | "getting_started"
  headline: string
  /** The duty's day, where it is not today's ("3 Dec"). */
  when?: string
  figures: DutyFigure[]
  tone: RequirementState | null
}

/**
 * The chosen duty's FDP as numbers — the tile and the card read the SAME
 * ones, so the figures that fly between them agree: when it starts, the FDP
 * as planned (as FLOWN, for a duty in the past) against its Reg 14 maximum,
 * and the last on-blocks — the schedule, or the IN once it is logged or a
 * source has it down — against the latest the maximum allows.
 */
export interface DutyCore {
  startMs: number
  /** Where the FDP opened — before the report under para 10(b). */
  fdpStartMs: number
  fdpMin: number
  fdpHelper: "Plan" | "Flown"
  maxMin: number
  inMs: number
  inHelper: "Sch" | "In" | "Live"
  latestMs: number | null
  /** The scheduled last on-blocks, whatever the IN reads. */
  schedInMs: number
}

export function dutyCore(brief: FlightBrief): DutyCore | null {
  const { status, duty } = brief
  if (duty.standby) return null
  const { phase, active, next } = status.duty
  const lastArrive = duty.times.reduce<number | null>((m, t) => (t.arriveMs !== null && (m === null || t.arriveMs > m) ? t.arriveMs : m), null)
  // Once the last leg is on blocks — logged, or a live source has it down —
  // the IN is THAT time: "In" logged, "Live" from a source, "Sch" otherwise.
  const known = (): { helper: "In" | "Live"; ms: number } | null => {
    const e = duty.estimate
    if (!e || e.kind !== "actual") return null
    return { helper: duty.legs[duty.legs.length - 1]?.inTime ? "In" : "Live", ms: e.ms }
  }
  const make = (startMs: number, fdpStartMs: number, schedInMs: number, maxMin: number, past = false): DutyCore => {
    // Just landed and not logged yet: the period still ends on its schedule.
    const live = known()
    const k = past && live?.helper !== "Live" ? null : live
    const inMs = k?.ms ?? schedInMs
    return {
      startMs,
      fdpStartMs,
      fdpMin: Math.max(0, Math.round((inMs - fdpStartMs) / MIN)),
      fdpHelper: past ? "Flown" : "Plan",
      maxMin,
      inMs,
      inHelper: k?.helper ?? (past ? "In" : "Sch"),
      latestMs: maxMin > 0 ? fdpStartMs + maxMin * MIN : null,
      schedInMs,
    }
  }
  if (duty.index !== 0 && duty.period) {
    const dp = duty.period
    const w = dutyWindow(dp)
    if (!w) return null
    return make(w.startMs, w.startMs, w.startMs + fdpMinutesOf(dp) * MIN, dp.maxFdpMinutes, duty.index < 0)
  }
  if (phase === "on_duty" && active) {
    if (active.maxFdpMinutes <= 0 && !active.notFdp) return null
    const fdpOpen = active.startMs - (active.fdpElapsedMinutes - active.elapsedMinutes) * MIN
    // "Sch" is the SCHEDULE — the last leg's scheduled IN, the STA the flight
    // tile prints. It read the OUT + the planned block once off blocks, which
    // is an estimate: a leg 30 minutes late said "Sch 11:02Z" beside an STA of
    // 10:32Z (Dec 2026 audit). The estimate is the Estimated IN row's.
    const lastLeg = duty.legs[duty.legs.length - 1]
    const schedLast = lastLeg ? scheduledInMs(lastLeg) : null
    return make(active.startMs, fdpOpen, schedLast ?? lastArrive ?? active.endMs, active.maxFdpMinutes)
  }
  if (next && next.plannedFdpMinutes > 0) return make(next.reportMs, next.reportMs, next.reportMs + next.plannedFdpMinutes * MIN, next.maxFdpMinutes)
  return null
}

/** `min` past the maximum: covered by the commander's discretion recorded for the duty (amber), or a breach (red). */
export function overTone(brief: FlightBrief, min: number): "fail" | "caution" | undefined {
  if (min <= 0) return undefined
  return isCovered(discretionOf(brief.duty.legs)?.fdp, min, "fdp") ? "caution" : "fail"
}

/** The three figures of a flight duty: its start, the FDP and the IN, each against its maximum. */
function coreFigures(brief: FlightBrief, c: DutyCore): DutyFigure[] {
  const over = c.maxMin > 0 ? overTone(brief, c.fdpMin - c.maxMin) : undefined
  return [
    { key: "start", label: "Report", value: brief.clock(c.startMs), morph: "duty-start" },
    {
      key: "fdp",
      // A duty of positioning alone is no flight duty period (para 8).
      label: brief.duty.period?.dutyKind === "positioning" ? "Duty" : "FDP",
      value: formatDutyClock(c.fdpMin),
      max: c.maxMin > 0 ? formatDutyClock(c.maxMin) : undefined,
      tone: over,
      morph: "duty-fdp",
      maxMorph: "duty-fdp-max",
    },
    {
      key: "in",
      // The DUTY's IN, the last leg's — on a turnaround it sat beside the
      // flight card's first-leg IN and read as a contradiction (the audit).
      label: brief.duty.legs.length > 1 ? "Last IN" : "IN",
      value: brief.clock(c.inMs),
      max: c.latestMs !== null ? brief.clock(c.latestMs) : undefined,
      tone: over,
      live: true,
      morph: "duty-in",
      maxMorph: "duty-in-max",
    },
  ]
}

/** How far the FDP sits inside (or past) its maximum, as a line: "2:35 under max FDP". */
function marginHeadline(brief: FlightBrief, c: DutyCore): { headline: string; over: "fail" | "caution" | undefined } | null {
  if (c.maxMin <= 0) return null
  const m = c.maxMin - c.fdpMin
  const over = overTone(brief, -m)
  return { headline: over ? overLine(-m, over) : `${formatDutyClock(m)} under max FDP`, over }
}

/** "0:04 over max FDP", or — recorded — "0:04 on discretion". */
const overLine = (min: number, tone: "fail" | "caution") => `${formatDutyClock(min)} ${tone === "caution" ? "on discretion" : "over max FDP"}`
const stateOf = (tone: "fail" | "caution" | undefined) => (tone === "fail" ? "action_required" : tone === "caution" ? "warning" : "current")

/**
 * A reported delay that eats into the FDP maximum, said as the tile's line
 * (the owner, Nov 2026: react to real-time changes, and grab attention only
 * where it belongs): past the latest IN in red, within the hour of it in
 * amber. Only a LIVE estimate speaks — the schedule alone is the FDP figure's.
 */
export function estimateConcern(brief: FlightBrief, latestMs: number): { headline: string; tone: "fail" | "caution" } | null {
  const e = brief.duty.estimate
  if (!e || e.kind === "scheduled") return null
  const room = Math.round((latestMs - e.ms) / MIN)
  if (room < 0) {
    const tone = overTone(brief, -room) ?? "fail"
    return { headline: tone === "caution" ? `Est. ${formatDutyClock(-room)} discretion` : `Est. IN ${formatDutyClock(-room)} past max`, tone }
  }
  // Tonight's delay is tomorrow's rest: short is said before a maximum that still has room.
  const short = restShortBy(brief)
  if (short) return { headline: restShortText(short), tone: short.reduced ? "caution" : "fail" }
  if (room < 60) return { headline: `Est. IN ${formatDutyClock(room)} to max`, tone: "caution" }
  return null
}

/** How far the rest before the next duty falls short, as this one's last IN is now expected; null when it does not. */
function restShortBy(brief: FlightBrief): { min: number; reduced: boolean } | null {
  const r = brief.duty.restAfter
  if (!r || r.rest.compliant !== false || r.rest.minimumEndMs === null) return null
  return { min: Math.max(1, Math.round((r.rest.minimumEndMs - r.next.startMs) / MIN)), reduced: !!r.rest.reduced }
}

const restShortText = (s: { min: number }) => `Next rest ${formatDutyClock(s.min)} short`

/** "5:20" under 100 hours, "4d 3h" from there — a countdown's length. */
const spanText = (minutes: number) => formatRestSpan(Math.max(0, Math.round(minutes)))

/**
 * What the tile says at instant `at` (the timeline's pointer; null: now). See
 * the table at the top. Null where the duty band says it better (nothing known).
 */
export function dutyClockView(brief: FlightBrief, at: number | null = null): DutyClockView | null {
  const { status, duty, now, clock, day } = brief
  const { phase, active, rest } = status.duty
  const stateTone = status.dutyState
  const t = at ?? now
  const following = at === null
  const dayOf = (ms: number) => shortDayOf(day(ms))
  // A Backup day still to come: no hours to be inside of, and not off either.
  const offDuty = duty.heldDates?.has(new Date(t + HOME_MS).toISOString().slice(0, 10)) ? "Backup Day" : "Off Duty"
  const whenOf = (ms: number) => (dayOf(ms) === dayOf(now) ? undefined : dayOf(ms))

  /* A STANDBY: its window — no FDP (para 14 never applied to it). */
  if (duty.standby) {
    const sb = duty.standby
    const len = Math.round((sb.endMs - sb.startMs) / MIN)
    const r = duty.period?.restBefore ?? null
    const before = t < sb.startMs
    const inside = !before && t < sb.endMs
    const short = before && r ? !r.compliant : false
    if (sb.sessions) {
      return {
        state: inside ? (sb.about ? sb.code : "On Duty") : before ? "Off Duty" : "Duty Complete",
        stateTone: short ? "action_required" : "current",
        headline: short
          ? `Rest short by ${formatDutyClock(r!.requiredRestMinutes - r!.restMinutes)}`
          : before
            ? `${sb.code} in ${spanText((sb.startMs - t) / MIN)}`
            : inside
              ? `${formatDutyClock(Math.round((sb.endMs - t) / MIN))} left${sb.sessions.length ? " in sim" : ""}`
              : `${formatDutyClock(len)} ${sb.sessions.length ? "in sim" : "on duty"}`,
        when: whenOf(sb.startMs),
        figures: [
          { key: "begin", label: "Start", value: clock(sb.startMs), morph: "duty-from" },
          { key: "until", label: "End", value: clock(sb.endMs), morph: "duty-until" },
        ],
        tone: short ? "fail" : null,
      }
    }
    return {
      state: inside ? `On ${sb.code}` : before ? "Off Duty" : `${sb.code} Done`,
      stateTone: short ? "action_required" : "current",
      headline: short
        ? `Rest short by ${formatDutyClock(r!.requiredRestMinutes - r!.restMinutes)}`
        : before
          ? `${sb.code} in ${spanText((sb.startMs - t) / MIN)}`
          : inside
            ? "Not called"
            : `${formatDutyClock(len)} standby`,
      when: whenOf(sb.startMs),
      figures: [
        inside
          ? { key: "left", label: "Left", value: formatDutyClock(Math.round((sb.endMs - t) / MIN)), live: true, morph: "duty-left" }
          : { key: "length", label: "Length", value: formatDutyClock(len), morph: "duty-left" },
        { key: "until", label: "Until", value: clock(sb.endMs), morph: "duty-until" },
      ],
      tone: short ? "fail" : null,
    }
  }

  const core = dutyCore(brief)
  const toneNow = stateTone === "action_required" ? "fail" : stateTone === "warning" ? "caution" : null

  if (core) {
    const figures = coreFigures(brief, core)
    const over = core.maxMin > 0 ? overTone(brief, core.fdpMin - core.maxMin) : undefined
    const late = following && duty.index === 0 && core.latestMs !== null ? estimateConcern(brief, core.latestMs) : null
    const when = whenOf(core.startMs)

    /* On duty NOW, following the clock: the FDP left — a live delay into the
       maximum, or an FDP already past it, first. */
    if (following && duty.unlogged) {
      // This device has not synced since it was due in: it may be logged on another, or not at all. Both are said.
      const here = duty.unheardMs !== null
      return { state: here ? "Not Logged Here" : "Not Logged", stateTone: "warning", headline: `Log ${duty.unlogged.flightNumber || "the leg"}’s IN${here ? " or sync" : ""}`, figures, tone: "caution" }
    }
    if (following && duty.index === 0 && phase === "on_duty" && active) {
      const left = active.maxFdpMinutes - active.fdpElapsedMinutes
      return {
        state: "On Duty",
        stateTone: late && stateTone === "current" ? (late.tone === "fail" ? "action_required" : "warning") : stateTone,
        headline:
          late && stateTone === "current"
            ? late.headline
            : active.exceeded || active.notFdp
              ? status.dutyAction.headline
              : `${formatDutyClock(Math.max(0, left))} FDP left`,
        figures,
        tone: toneNow ?? late?.tone ?? null,
      }
    }

    /* Before it: in the rest — how long until it, unless the rest is short. */
    if (t < core.startMs) {
      const r = duty.index !== 0 ? duty.period?.restBefore : null
      const owed = r && !r.compliant ? r.requiredRestMinutes - r.restMinutes : 0
      const reduced = owed > 0 && isCovered(discretionOf(duty.legs)?.rest, owed, "rest")
      const short = r ? !r.compliant && !reduced : duty.index === 0 && stateTone === "action_required"
      const shortLine = r && !r.compliant ? `Rest short by ${formatDutyClock(owed)}` : status.dutyAction.headline
      return {
        // The duty shown is the one ahead: "Complete · 29 Jul · Next duty in
        // 35:20" was the duty just flown over the next one's day.
        state: offDuty,
        stateTone: short ? "action_required" : late ? (late.tone === "fail" ? "action_required" : "warning") : "current",
        headline: short ? shortLine : late ? late.headline : `Next duty in ${spanText((core.startMs - t) / MIN)}`,
        when,
        figures,
        tone: short ? "fail" : (over ?? late?.tone ?? (duty.index === 0 ? toneNow : null)),
      }
    }

    /* Inside its FDP, at the pointer: what is left of the maximum then. */
    if (t < core.inMs && core.maxMin > 0) {
      const left = core.maxMin - Math.round((t - core.fdpStartMs) / MIN)
      const past = overTone(brief, -left)
      return {
        state: "On Duty",
        stateTone: stateOf(past),
        headline: past ? overLine(-left, past) : `${formatDutyClock(left)} FDP left`,
        when,
        figures,
        tone: over ?? null,
      }
    }

    /* Past its last on-blocks: how it ran against its maximum. */
    const margin = marginHeadline(brief, core)
    // Just flown, what it left of the rest before the next one comes first.
    const short = duty.index < 0 && !margin?.over ? restShortBy(brief) : null
    const said = margin?.over ?? (short ? (short.reduced ? "caution" : "fail") : undefined)
    return {
      state: "Duty Complete",
      stateTone: stateOf(said),
      headline: short ? restShortText(short) : (margin?.headline ?? "No FDP limit"),
      when,
      figures,
      tone: said ?? null,
    }
  }

  /* Off duty, nothing ahead: the rest to legal. */
  if (rest && !status.duty.standby) {
    const legal = Date.parse(rest.legalAtUtc)
    return {
      state: phase === "post_duty" ? "Duty Complete" : offDuty,
      stateTone,
      headline: status.dutyAction.headline,
      figures: [
        { key: "rest", label: "Rest", value: formatRestSpan(rest.elapsedMinutes), max: `min ${restMinimumText(rest)}`, live: true, morph: "duty-rest" },
        ...(rest.isLegalNow || !Number.isFinite(legal) ? [] : [{ key: "legal", label: "Legal", value: clock(legal), morph: "duty-legal" }]),
      ],
      tone: toneNow,
    }
  }
  return null
}

/**
 * The figures at the tile's foot, side by side — the FDP and the IN, each
 * with its maximum under it in small type ("max 12:15"). The duty's start is
 * the card's (the owner: "report date and time not that important"). Narrower
 * than half a phone's row they stack, the maximum beside each; one short row
 * keeps the FDP alone. Narrow, the maxima are the card's.
 */
function DutyFigures({ figures, cols, rows }: { figures: DutyFigure[]; cols: number; rows: number }) {
  const narrow = cols < 1.25
  let shown = figures.filter((f) => f.key !== "start" && f.key !== "from")
  if (rows < 0.75) shown = shown.slice(0, 1)
  else if (narrow && rows < 1) shown = shown.slice(0, 2)
  if (narrow)
    return (
      <dl className="mt-auto grid grid-cols-[auto_1fr] items-baseline gap-x-1.5 pt-1">
        {shown.map((f) => (
          <React.Fragment key={f.key}>
            <dt className="text-[11px] font-medium uppercase leading-[14px] tracking-wider text-muted-foreground">{f.label}</dt>
            <dd className={cn("min-w-0 truncate text-right text-[12px] font-semibold leading-[14px] tabular-nums", f.tone ? RAMP[f.tone].text : "text-foreground")} suppressHydrationWarning={f.live}>
              <span data-morph={f.morph || undefined}><ClockText text={f.value} /></span>
            </dd>
            {/* Each figure's maximum under it, a 2 × 2 too (the owner, Dec
                2026: "in 2x2 I still want max FDP and max in"). */}
            {f.max && rows >= 0.75 && (
              // The whole row's width, under the label too: in the value's
              // column "max 04:31Z" was cut on a 360px phone.
              <dd className="col-span-2 -mt-px truncate text-right text-[11px] font-medium leading-[12px] tabular-nums text-muted-foreground" suppressHydrationWarning>
                {!f.max.startsWith("min") && <span className="text-[11px] font-semibold uppercase tracking-wide">max </span>}
                <span data-morph={f.maxMorph}><ClockText text={f.max} /></span>
              </dd>
            )}
          </React.Fragment>
        ))}
      </dl>
    )
  // Each column its own words' width, the spare shared: in equal halves "max
  // 14:14Z" was cut on a 360px phone beside room "max 13:15" did not use.
  return (
    <dl className={cn("mt-auto grid auto-cols-auto grid-flow-col gap-x-3 pt-1", cols >= 2.5 && "w-fit gap-x-8")}>
      {shown.map((f) => (
        <div key={f.key} className="min-w-0">
          <dt className="text-[11px] font-medium uppercase leading-[12px] tracking-wider text-muted-foreground">{f.label}</dt>
          <dd className={cn("truncate text-[15px] font-semibold leading-[18px] tabular-nums", f.tone ? RAMP[f.tone].text : "text-foreground")} suppressHydrationWarning={f.live}>
            <span data-morph={f.morph || undefined}><ClockText text={f.value} /></span>
          </dd>
          {f.max && rows >= 0.75 && (
            <dd className="truncate text-[11px] font-medium leading-[12px] tabular-nums text-muted-foreground" suppressHydrationWarning>
              {/* "≤" where two columns of "max 12:15" do not fit (large display text). */}
              {!f.max.startsWith("min") && <><span className="max-[350px]:hidden">max </span><span className="hidden max-[350px]:inline" aria-hidden>≤ </span></>}
              <span data-morph={f.maxMorph}><ClockText text={f.max} /></span>
            </dd>
          )}
        </div>
      ))}
    </dl>
  )
}

/**
 * The tile: the state, its line, and the figures — read at the timeline's
 * pointer to the minute (`useDeckPointerMinute`), so it changes AS the strip
 * scrolls, not once it stops. It fits its SIZE (columns in thirds of a
 * phone's row, rows in the old grid's).
 */
export function DutyClockFace({ brief, inCard = false, size }: { brief: FlightBrief; inCard?: boolean; size?: { cols: number; rows: number } }) {
  const at = useDeckPointerMinute()
  const view = dutyClockView(brief, at)
  if (!view) return <DutyBand status={brief.status} now={brief.now} display={brief.display} />
  const t = TONE[view.stateTone]
  const lit = view.stateTone === "action_required" ? "text-destructive" : view.stateTone === "warning" ? "text-status-warning" : "text-foreground"
  const cols = inCard ? 3 : (size?.cols ?? 3)
  const rows = inCard ? 2 : (size?.rows ?? 1)
  const fatigue = cols >= 1.25 ? circadianWords(brief) : []
  const { state, aside } = cols >= 1.25 ? stateLine(view.state, view.when, fatigue, cols) : { state: view.state, aside: "" }
  return (
    <section aria-label="Duty and FDP" className={cn("flex min-h-0 flex-1 flex-col", !inCard && "duty-face")}>
      {/* The state's words give way first where a short tile cannot hold them
          over the figures (`.duty-face`: a 2 × 2 on a 360px phone) — the
          headline under them says it, in the state's colour. */}
      <div className="duty-state flex min-w-0 items-baseline gap-2">
        <p className={cn("flex min-w-0 items-center gap-1.5 truncate text-[11px] font-bold uppercase tracking-[0.14em]", t.text)} data-morph="duty-state" suppressHydrationWarning>
          {state}
        </p>
        {/* Its day where it is not today's, and what the duty asks of the
            body — an early start, a late finish, the WOCL: facts to plan by,
            not faults, so muted. */}
        {aside && (
          <span className="ml-auto shrink-0 truncate text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground" data-morph="duty-circadian" suppressHydrationWarning>
            {aside}
          </span>
        )}
      </div>
      {/* The one thing to read, large, in its colour (dark cockpit: ink when all is well). */}
      <p
        className={cn(
          "duty-headline mt-0.5 shrink-0 truncate font-semibold leading-[1.15] tracking-tight",
          cols < 1.25 ? "text-[14px]" : cols < 2.5 ? "text-[17px]" : "text-[20px]",
          lit,
        )}
        suppressHydrationWarning
        data-morph="duty-headline"
      >
        <DutyWord line={cols < 1.25 ? compactHeadline(view.headline).replace(/^Next duty in /, "Next in ") : cols < 2.5 ? view.headline.replace(/^Log .+ IN or sync$/, "Log IN or sync").replace(ON_DISCRETION, "$1 disc. left").replace(/^Est\. IN (.* past max)$/, "Est. $1") : view.headline} />
      </p>
      {/* A tile with height to spare draws the FDP as a bar between the line
          and the figures, rather than leaving the middle empty (Dec 2026).
          The bar lives in the room LEFT between them (`.fdp-room`, a size
          container) and shows only where that room holds it whole. Centred
          with auto margins under the headline, it ran up into "Next duty in…"
          on every tile the audit tried (21 Dec 2026): a truncated line can
          shrink to nothing in a column, and the pointer reaches past the bar. */}
      {!inCard && rows >= 1.1 && (
        <div className="fdp-room flex min-h-0 flex-1 flex-col justify-center" aria-hidden>
          <FdpBar brief={brief} at={at} axis={rows >= 1.5} className={rows >= 1.5 ? "fdp-bar-axis my-1.5" : "fdp-bar-plain my-1.5"} />
        </div>
      )}
      {/* In the card the figures are rows of its table, and fly there. */}
      {!inCard && view.figures.length > 0 && <DutyFigures figures={view.figures} cols={cols} rows={rows} />}
    </section>
  )
}

/**
 * The duty and its FDP as SOLID tones of the card, the deck timeline's own
 * (`Bars`): the duty a clear step off the strip, the FDP the same step again
 * inside it, so the marks behind stop at their edges.
 */
export const DUTY_FILL = "color-mix(in oklch, var(--foreground) 13%, var(--card))"
export const FDP_FILL = "color-mix(in oklch, var(--foreground) 24%, var(--card))"

/**
 * The duty as the TIMELINE draws it, for a duty tile with height to spare
 * and the duty card (the owner, Dec 2026: "I like the flight bar idea … let's
 * use the bar that is in the timeline as reference"): a faint line an hour
 * behind; the DUTY, report to off duty, a faint box; the Reg 14 MAXIMUM, the
 * FDP's whole allowance to the latest on-blocks, a dashed box the FDP sits
 * in; the FDP, report to the last on-blocks, a firmer box with its own
 * rounded end; each leg inside it — flown in ink, still to fly in the accent;
 * past the maximum, red; the pointer in the accent, reaching past the bars.
 */
export function FdpBar({ brief, at, className, axis = false }: { brief: FlightBrief; at: number | null; className?: string; axis?: boolean }) {
  const c = dutyCore(brief)
  if (!c || c.maxMin <= 0) return null
  const from = Math.min(c.startMs, c.fdpStartMs)
  const max = c.fdpStartMs + c.maxMin * 60_000
  // On the duty in progress, the legs still to land and the FDP are drawn
  // where they are now EXPECTED (`estimateDutyIn` — a source's estimate, a
  // delay carried on, a leg airborne past its plan held at now), as the
  // timeline draws a duty running late; the schedule stays the IN figure's.
  // Not where an IN is merely MISSING: a flight never logged drew a red breach
  // over "Log TR983's IN".
  // Ahead of it too once the report has been moved past the schedule: a leg is
  // never before its own duty.
  const reportMoved = (brief.duty.times[0]?.departMs ?? Infinity) < c.startMs
  const est = (brief.duty.current || reportMoved) && !brief.duty.unlogged && brief.duty.estimate?.kind !== "actual" ? brief.duty.estimate : null
  const fdpEnd = est && est.ms > c.inMs ? est.ms : c.inMs
  const offDuty = fdpEnd + (brief.duty.period?.postFlightMin ?? POST_FLIGHT_CHECK_MIN) * 60_000
  const end = Math.max(max, offDuty)
  const pct = (ms: number) => Math.min(100, Math.max(0, ((ms - from) / (end - from)) * 100))
  const box = (a: number, b: number): React.CSSProperties => ({ left: `${pct(a)}%`, width: `${Math.max(0, pct(b) - pct(a))}%` })
  const now = at ?? brief.now
  const toFly = c.inHelper === "Sch"
  const hours: number[] = []
  for (let h = Math.ceil(from / 3_600_000) * 3_600_000; h < end; h += 3_600_000) hours.push(h)
  // The card's axis: the hour figures under the bar, as the timeline's — every
  // hour, two or three as the duty lengthens, never more than seven.
  const every = [1, 2, 3, 6].find((n) => hours.length / n <= 7) ?? 6
  // The hour on the pilot's clock, 24-hour as the timeline writes its figures
  // whatever the clock format — "02" after "12" read as a 12-hour clock's two
  // in the morning or afternoon (Dec 2026 audit) — and the multiples counted
  // on it, so the figures are the timeline's (06, 09, 12 …) in local time too.
  const hourOf = (ms: number) => (brief.sources?.zulu !== false ? new Date(ms).getUTCHours() : new Date(ms).getHours())
  const figures = axis ? hours.filter((h) => hourOf(h) % every === 0 && pct(h) > 3 && pct(h) < 97) : []
  const bar = (
    <div aria-hidden className={cn("relative h-6 w-full", axis ? undefined : (className ?? "my-auto"))}>
      {/* An hour a faint line, behind everything. */}
      {hours.map((h) => (
        <span key={h} className="absolute -inset-y-0.5 w-px bg-foreground/[0.11]" style={{ left: `${pct(h)}%` }} />
      ))}
      {/* The duty, report to off duty. */}
      <span className="absolute inset-y-0 rounded-[6px] border border-foreground/20" style={{ ...box(c.startMs, offDuty), background: DUTY_FILL }} />
      {/* The maximum: the whole allowance, dashed, on a duty still to fly. */}
      {toFly && max > fdpEnd && <span className="absolute inset-y-0 rounded-[6px] border border-dashed border-foreground/30" style={box(c.fdpStartMs, max)} />}
      {/* The FDP, to the last on-blocks. */}
      <span className="absolute inset-y-0 rounded-[6px] border border-foreground/30" style={{ ...box(c.fdpStartMs, fdpEnd), background: FDP_FILL }} />
      {fdpEnd > max && <span className={cn("absolute inset-y-0 rounded-r-[6px]", overTone(brief, Math.round((fdpEnd - max) / 60_000)) === "caution" ? "bg-status-warning" : "bg-destructive/85")} style={box(max, fdpEnd)} />}
      {/* The flying: flown in ink, still to fly in the accent. */}
      {brief.duty.times.map((t, i) => {
        const flown = !!brief.duty.legs[i]?.inTime
        const e = !flown ? est?.legs[i] : undefined
        const a = e?.outMs ?? t.departMs
        const b = e?.inMs ?? t.arriveMs
        return a !== null && b !== null && b > a ? (
          <span key={i} className={cn("absolute inset-y-[25%] rounded-[3px]", flown ? "bg-foreground/75" : "bg-primary")} style={box(a, b)} />
        ) : null
      })}
      {now > from && now < end && (
        <span className="absolute -inset-y-1.5 w-0.5 -translate-x-1/2 rounded-full bg-primary shadow-[0_0_0_1px_var(--card)]" style={{ left: `${pct(now)}%` }} />
      )}
    </div>
  )
  if (!axis) return bar
  return (
    <div className={className ?? "my-auto"}>
      {bar}
      <div aria-hidden className="relative mt-1 h-3.5 text-[10.5px] leading-[14px] tabular-nums text-muted-foreground">
        {figures.map((h) => (
          <span key={h} className="absolute -translate-x-1/2" style={{ left: `${pct(h)}%` }} suppressHydrationWarning>
            {String(hourOf(h)).padStart(2, "0")}
          </span>
        ))}
      </div>
    </div>
  )
}

/** "Next duty in 4:00", the word given up on the narrowest phone: there it was cut to "4:…". */
function DutyWord({ line }: { line: string }) {
  if (!line.startsWith("Next duty in ")) return line
  return (
    <>
      Next <span className="duty-word">duty </span>
      {line.slice("Next duty ".length)}
    </>
  )
}

/** The one headline too long for half a phone's row: "On discretion · 2:50 left". */
const ON_DISCRETION = /^On discretion · (.+) left$/

/** The duty's line in fewer words, for a narrow tile: "Legal from 22:00Z" → "Legal 22:00Z". */
export function compactHeadline(text: string): string {
  return text
    .replace(/^Legal from /, "Legal ")
    // Which leg is on the tile beside it.
    .replace(/^Log .+ IN or sync$/, "Log IN or sync")
    .replace(/^Rest short by /, "Short ")
    .replace(/^Rest until /, "Rest ")
    .replace(/ max FDP$/, " max")
    .replace(/ FDP left$/, " left")
    .replace(ON_DISCRETION, "$1 disc. left")
    .replace(/ discretion$/, " disc.")
    .replace(/ before it$/, "")
    .replace(/^Est\. IN (.* past max)$/, "Est. $1")
}

/** The tile's edge: what its figures flag. */
export function dutyTone(brief: FlightBrief): RequirementState | null {
  const v = dutyClockView(brief)
  if (v) return v.tone
  const s = brief.status.dutyState
  return s === "action_required" ? "fail" : s === "warning" ? "caution" : null
}

