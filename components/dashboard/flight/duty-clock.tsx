"use client"

/**
 * The DUTY & FDP tile (the owner, Dec 2026: "duty start, plan and max FDP,
 * plan and max IN" — the timeline over the page draws the duty). The state,
 * one line, and the figures as a small table, each against its maximum:
 *
 * | | State | Line | Figures |
 * |---|---|---|---|
 * | on duty | On Duty | "2:35 FDP left" (a live delay into the maximum first) | Start · FDP plan / max · IN / latest |
 * | off duty, a duty ahead | Off Duty | "Legal from …", "Rest short by …" | the next duty's Start · FDP · IN |
 * | a duty chosen on the timeline | Flown / Planned · its day | how far inside its maximum it runs, or the rest short | Start · FDP · IN — flown for a past one |
 * | a standby | On / Next SBY | "Not called", the rest before it | From · Left / Length · Until |
 * | off duty, nothing ahead | Off Duty | "Legal now" | Rest · Legal |
 *
 * The card reads the same numbers (`dutyCore`) and the figures fly into its
 * rows. Dark cockpit: nominal is ink; an FDP past its maximum is red.
 */

import { cn } from "@/lib/utils"
import { dutyWindow, formatDutyClock, formatRestSpan, restMinimumText } from "@/lib/utils/dashboard/duty-status"
import { fdpMinutesOf } from "@/lib/utils/roster/fdp-calculator"
import * as React from "react"
import { DutyBand, RAMP, TONE, type Ramp } from "./instruments"
import type { FlightBrief } from "./model"
import type { RequirementState } from "@/lib/utils/dashboard/legality"

const MIN = 60_000
/** "Wed, 18 Nov" → "18 Nov": a caption has no room for the weekday. */
const shortDayOf = (d: string) => d.replace(/^\w+,?\s*/, "")

/**
 * What the duty asks of the body (round 51 — the research's first finding:
 * the strongest predictors of fatigue are the sleep before a duty and how far
 * it runs into the window of circadian low): para 4's three terms off the
 * duty period, in ACCLIMATED time — an early start, a late finish, a take-off
 * or landing in the WOCL. Words for a tile ("Early"), and for the card.
 */
export function circadianWords(brief: FlightBrief, long = false): string[] {
  const c = brief.duty.standby ? undefined : brief.duty.period?.circadian
  if (!c?.disruptive) return []
  const out: string[] = []
  if (c.earlyStart) out.push(long ? "Early start" : "Early")
  if (c.lateFinish) out.push(long ? "Late finish" : "Late")
  if (c.woclOperation) out.push(long ? "Through the WOCL" : "WOCL")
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
    const k = past ? null : known()
    const inMs = k?.ms ?? schedInMs
    return {
      startMs,
      fdpStartMs,
      fdpMin: Math.max(0, Math.round((inMs - fdpStartMs) / MIN)),
      fdpHelper: past ? "Flown" : "Plan",
      maxMin,
      inMs,
      inHelper: past ? "In" : (k?.helper ?? "Sch"),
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
    if (active.maxFdpMinutes <= 0) return null
    const fdpOpen = active.startMs - (active.fdpElapsedMinutes - active.elapsedMinutes) * MIN
    return make(active.startMs, fdpOpen, lastArrive ?? active.endMs, active.maxFdpMinutes)
  }
  if (next && next.plannedFdpMinutes > 0) return make(next.reportMs, next.reportMs, next.reportMs + next.plannedFdpMinutes * MIN, next.maxFdpMinutes)
  return null
}

/** The three figures of a flight duty: its start, the FDP and the IN, each against its maximum. */
function coreFigures(brief: FlightBrief, c: DutyCore): DutyFigure[] {
  const over = c.maxMin > 0 && c.fdpMin > c.maxMin
  return [
    { key: "start", label: "Start", value: brief.clock(c.startMs), morph: "duty-start" },
    {
      key: "fdp",
      label: "FDP",
      value: formatDutyClock(c.fdpMin),
      max: c.maxMin > 0 ? formatDutyClock(c.maxMin) : undefined,
      tone: over ? "fail" : undefined,
      morph: "duty-fdp",
      maxMorph: "duty-fdp-max",
    },
    {
      key: "in",
      label: "IN",
      value: brief.clock(c.inMs),
      max: c.latestMs !== null ? brief.clock(c.latestMs) : undefined,
      tone: over ? "fail" : undefined,
      live: true,
      morph: "duty-in",
      maxMorph: "duty-in-max",
    },
  ]
}

/** How far the FDP sits inside (or past) its maximum, as a line: "2:35 under max FDP". */
function marginHeadline(c: DutyCore): { headline: string; over: boolean } | null {
  if (c.maxMin <= 0) return null
  const m = c.maxMin - c.fdpMin
  return m < 0 ? { headline: `${formatDutyClock(-m)} over max FDP`, over: true } : { headline: `${formatDutyClock(m)} under max FDP`, over: false }
}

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
  if (room < 0) return { headline: `Est. IN ${formatDutyClock(-room)} past max`, tone: "fail" }
  if (room < 60) return { headline: `Est. IN ${formatDutyClock(room)} to max`, tone: "caution" }
  return null
}

/**
 * What the tile says (the owner, Dec 2026: "past duty title doesn't make
 * sense … the report date and time not that important … duty start, plan and
 * max FDP, plan and max IN"): the state, ONE line — the rest before the
 * duty, the FDP left, how far inside its maximum a chosen duty runs — then
 * the figures. Null where the duty band says it better (nothing known).
 */
export function dutyClockView(brief: FlightBrief): DutyClockView | null {
  const { status, duty, now, clock, day } = brief
  const { phase, active, next, rest, standby } = status.duty
  const stateTone = status.dutyState
  const dayOf = (ms: number) => shortDayOf(day(ms))

  /* A STANDBY, in progress or ahead: its window — no FDP (para 14 never
     applied to it), the rest before it where it has one. */
  if (duty.standby) {
    const sb = duty.standby
    const len = Math.round((sb.endMs - sb.startMs) / MIN)
    const r = duty.period?.restBefore ?? null
    const short = !sb.current && r ? !r.compliant : false
    const left = Math.max(0, Math.round((sb.endMs - now) / MIN))
    return {
      state: sb.current ? `On ${sb.code}` : duty.index === 0 ? `Next ${sb.code}` : `${sb.code} · ${dayOf(sb.startMs)}`,
      stateTone: short ? "action_required" : "current",
      headline: short
        ? `Rest short by ${formatDutyClock(r!.requiredRestMinutes - r!.restMinutes)}`
        : sb.current
          ? "Not called"
          : r
            ? `Rest ${formatRestSpan(r.restMinutes)} before it`
            : `${formatDutyClock(len)} standby`,
      figures: [
        { key: "from", label: "From", value: clock(sb.startMs), morph: "duty-from" },
        sb.current
          ? { key: "left", label: "Left", value: formatDutyClock(left), live: true, morph: "duty-left" }
          : { key: "length", label: "Length", value: formatDutyClock(len), morph: "duty-left" },
        { key: "until", label: "Until", value: clock(sb.endMs), morph: "duty-until" },
      ],
      tone: short ? "fail" : null,
    }
  }

  const core = dutyCore(brief)

  /* A later duty, or one already flown, chosen on the timeline: what it
     was (or will be) — flown or planned, on its day — and how far inside
     its maximum it ran. */
  if (duty.index !== 0 && duty.period && core) {
    const r = duty.period.restBefore
    const short = r ? !r.compliant : false
    const margin = marginHeadline(core)
    return {
      state: `${duty.index < 0 ? "Flown" : "Planned"} · ${dayOf(core.startMs)}`,
      stateTone: short || margin?.over ? "action_required" : "current",
      headline: short ? `Rest short by ${formatDutyClock(r!.requiredRestMinutes - r!.restMinutes)}` : (margin?.headline ?? "No FDP limit"),
      figures: coreFigures(brief, core),
      tone: short || margin?.over ? "fail" : null,
    }
  }

  const tone = stateTone === "action_required" ? "fail" : stateTone === "warning" ? "caution" : null
  /* On duty: the FDP left, against the maximum. */
  if (phase === "on_duty" && active && core) {
    const left = active.maxFdpMinutes - active.fdpElapsedMinutes
    const late = core.latestMs !== null ? estimateConcern(brief, core.latestMs) : null
    return {
      state: "On Duty",
      stateTone: late && stateTone === "current" ? (late.tone === "fail" ? "action_required" : "warning") : stateTone,
      headline:
        late && stateTone === "current"
          ? late.headline
          : active.exceeded
            ? status.dutyAction.headline
            : `${formatDutyClock(Math.max(0, left))} FDP left`,
      figures: coreFigures(brief, core),
      tone: tone ?? late?.tone ?? null,
    }
  }

  if (standby) return null

  /* Off duty, the next duty ahead: the rest before it is the line. */
  if (next && core) {
    const over = core.maxMin > 0 && core.fdpMin > core.maxMin
    const late = core.latestMs !== null && duty.index === 0 ? estimateConcern(brief, core.latestMs) : null
    const quiet = stateTone === "current" && !over
    return {
      state: phase === "post_duty" ? "Duty Complete" : "Off Duty",
      stateTone: late && quiet ? (late.tone === "fail" ? "action_required" : "warning") : stateTone,
      headline: late && quiet ? late.headline : status.dutyAction.headline,
      figures: coreFigures(brief, core),
      tone: tone ?? (over ? "fail" : null) ?? late?.tone ?? null,
    }
  }

  /* Off duty, nothing ahead: the rest to legal. */
  if (rest) {
    const legal = Date.parse(rest.legalAtUtc)
    return {
      state: phase === "post_duty" ? "Duty Complete" : "Off Duty",
      stateTone,
      headline: status.dutyAction.headline,
      figures: [
        { key: "rest", label: "Rest", value: formatRestSpan(rest.elapsedMinutes), max: `min ${restMinimumText(rest)}`, live: true, morph: "duty-rest" },
        ...(rest.isLegalNow || !Number.isFinite(legal) ? [] : [{ key: "legal", label: "Legal", value: clock(legal), morph: "duty-legal" }]),
      ],
      tone,
    }
  }
  return null
}

/**
 * The figures as a small table: what each is on the left, the value, and its
 * maximum on the right — "FDP 9:40 max 12:15". A tile narrower than half a
 * phone's row puts the maximum under its own line where it would be cut, and
 * leaves the start out; one short row keeps the FDP alone.
 */
function DutyFigures({ figures, cols, rows }: { figures: DutyFigure[]; cols: number; rows: number }) {
  const narrow = cols < 1.25
  let shown = figures
  if (narrow) {
    // Each maximum on a short row of its own under its figure: beside it the
    // pair ran past a 2 × 2 tile on a 360px phone.
    shown = figures.flatMap((f): DutyFigure[] => {
      if (f.key === "start") return []
      if (f.max && (f.key === "fdp" || f.key === "in"))
        return [
          { ...f, max: undefined },
          { key: `${f.key}-max`, label: "Max", value: f.max, morph: f.maxMorph ?? "", tone: f.tone },
        ]
      return [f]
    })
  }
  // A narrow tile one cell short of square holds three of them: the latest IN
  // gives way (the card has it) — four ran past a 2 × 2 tile on a 360px phone.
  if (narrow && rows < 1) shown = shown.filter((f) => f.key !== "in-max")
  if (rows < 0.75) shown = shown.filter((f) => f.key === "fdp" || f.key === "fdp-max" || f.key === "from" || f.key === "left" || f.key === "rest").slice(0, narrow ? 2 : 1)
  // The maximum's column is headed in the Start row's empty cell — no height
  // of its own; a lone FDP row (one short row) says "Max" inline where it fits.
  const header = !narrow && shown.length > 1 && !shown[0].max && shown.some((f) => f.max)
  const word = !header && cols >= 2
  return (
    // A tile with room keeps the maximum beside its figure, not at the far edge.
    <dl className={cn("mt-1 grid items-baseline gap-x-2", narrow ? "grid-cols-[auto_1fr]" : "grid-cols-[auto_1fr_auto]", cols >= 2.5 && "w-fit gap-x-5")}>
      {shown.map((f) => (
        <React.Fragment key={f.key}>
          <dt className={cn("text-[9px] font-medium uppercase tracking-wider text-muted-foreground", narrow ? "leading-[13px]" : "leading-[15px]")}>{f.label}</dt>
          <dd
            className={cn("min-w-0 truncate font-semibold tabular-nums", narrow ? "text-[12px] leading-[13px]" : "text-[13px] leading-[15px]", f.tone ? RAMP[f.tone].text : "text-foreground", !narrow && !f.max && !(header && f === shown[0]) && "col-span-2")}
            suppressHydrationWarning={f.live}
          >
            <span data-morph={f.morph || undefined}>{f.value}</span>
            {narrow && f.max && <span className="text-[11px] font-medium text-muted-foreground"> {f.max}</span>}
          </dd>
          {header && f === shown[0] && (
            <dd aria-hidden className="text-right text-[9px] font-medium uppercase leading-[15px] tracking-wider text-muted-foreground">
              Max
            </dd>
          )}
          {!narrow && f.max && (
            <dd className="whitespace-nowrap text-right text-[12px] font-medium leading-[15px] tabular-nums text-foreground" suppressHydrationWarning>
              {word && !f.max.startsWith("min") && <span className="mr-1 text-[9px] font-medium uppercase tracking-wider text-muted-foreground">Max</span>}
              <span data-morph={f.maxMorph}>{f.max}</span>
            </dd>
          )}
        </React.Fragment>
      ))}
    </dl>
  )
}

/**
 * The tile: the state, its line, and the figures (the timeline over the page
 * draws the strip). It fits its SIZE (a face's — columns in thirds of a
 * phone's row, rows in the old grid's): narrower than half a phone's row the
 * maximum goes under or beside its figure, one short row keeps the FDP.
 */
export function DutyClockFace({ brief, inCard = false, size }: { brief: FlightBrief; inCard?: boolean; size?: { cols: number; rows: number } }) {
  const view = dutyClockView(brief)
  if (!view) return <DutyBand status={brief.status} now={brief.now} display={brief.display} />
  const t = TONE[view.stateTone]
  const lit = view.stateTone === "action_required" ? "text-destructive" : view.stateTone === "warning" ? "text-status-warning" : "text-foreground"
  const cols = inCard ? 3 : (size?.cols ?? 3)
  const rows = inCard ? 2 : (size?.rows ?? 1)
  const fatigue = circadianWords(brief)
  return (
    <section aria-label="Duty and FDP">
      <div className="flex min-w-0 items-baseline gap-2">
        <p className={cn("flex min-w-0 items-center gap-1.5 truncate text-[10px] font-bold uppercase tracking-[0.14em]", t.text)} data-morph="duty-state" suppressHydrationWarning>
          {view.state}
        </p>
        {/* What the duty asks of the body: an early start, a late finish, the
            WOCL — a fact to plan sleep by, not a fault, so muted. */}
        {fatigue.length > 0 && cols >= 1.25 && (
          <span className="ml-auto shrink-0 truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground" data-morph="duty-circadian">
            {fatigue.join(" · ")}
          </span>
        )}
      </div>
      {/* The reason, in its colour (dark cockpit: ink when all is well). */}
      <p
        className={cn(
          "truncate font-semibold tracking-tight",
          cols < 2.5 ? "mt-0.5 text-[15px] leading-[1.15]" : "mt-0.5 text-[18px] leading-[1.15]",
          cols < 1.25 && "text-[13px]",
          lit,
        )}
        suppressHydrationWarning
        data-morph="duty-headline"
      >
        {cols < 2.5 ? compactHeadline(view.headline) : view.headline}
      </p>
      {/* In the card the figures are rows of its table, and fly there. */}
      {!inCard && view.figures.length > 0 && <DutyFigures figures={view.figures} cols={cols} rows={rows} />}
    </section>
  )
}

/** The duty's line in fewer words, for a narrow tile: "Legal from 22:00Z" → "Legal 22:00Z". */
export function compactHeadline(text: string): string {
  return text
    .replace(/^Legal from /, "Legal ")
    .replace(/^Rest short by /, "Short ")
    .replace(/^Rest until /, "Rest ")
    .replace(/ max FDP$/, " max")
    .replace(/ FDP left$/, " left")
    .replace(/ before it$/, "")
}

/** The tile's edge: what its figures flag. */
export function dutyTone(brief: FlightBrief): RequirementState | null {
  const v = dutyClockView(brief)
  if (v) return v.tone
  const s = brief.status.dutyState
  return s === "action_required" ? "fail" : s === "warning" ? "caution" : null
}

