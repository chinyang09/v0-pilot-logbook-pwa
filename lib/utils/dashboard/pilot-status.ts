/**
 * The legal dashboard's one derived model.
 *
 * The dashboard does not query or calculate anything itself: Dexie is the
 * source of truth, and this is a fast projection of it. Joining the standing
 * requirements (`legality.ts`) with where the pilot is in their duty day
 * (`duty-status.ts`) here — rather than in the component — is what lets the
 * panel be a dumb renderer, and what lets the whole answer be tested without a
 * browser.
 *
 * Pure: no React, no Dexie, no clock beyond the `now` handed in.
 */

import type { LegalityModel, Requirement, RequirementState } from "./legality"
import type { DutyStatus } from "./duty-status"
import { PIC_FDP_DISCRETION_MIN } from "@/lib/utils/roster/regulation-definitions"
import { tzFormatter } from "@/lib/utils/tz-format"

/**
 * The master annunciator, in the EFB sense: a pilot glancing at a phone in a
 * bright cockpit or a dark crew bus needs the state before they need any
 * number.
 *
 * Three states, not four — an "unknown" requirement is something the app cannot
 * answer for, which is a caution, not its own colour on a warning panel.
 */
export type AnnunciatorState = "current" | "warning" | "action_required" | "getting_started"

export interface NextAction {
  tone: AnnunciatorState
  /** The imperative — "2 landings required", "Rest until 06:42". */
  headline: string
  /** One qualifier at most. */
  detail?: string
  href: string
}

export interface PilotStatus {
  state: AnnunciatorState
  /**
   * The tightest constraint — what a pilot actually wants when they are told
   * everything is current. "12 / 12 current" is noise; "Ldg 90d, 14 days" is
   * the thing that will bite first.
   */
  governing: Requirement | null
  /**
   * The OTHER flagged requirements, most pressing first, when the headline is
   * already the governing one's own remedy.
   *
   * The second line then has nothing left to say about it — "3 takeoffs
   * required" over "Tightest 90-Day Recency 0/3" over a cell reading 0/3 is one
   * fact three times — while a second problem (an expired document) showed only
   * as a cell the reader had to find. Empty when the headline is about
   * something else (rest, the duty), where the governing line is new information.
   */
  also: Requirement[]
  nextAction: NextAction
  /**
   * The DUTY AND REST card's own verdict and line — about duty and rest only.
   * The dashboard gives each section one card (the owner, Nov 2026: no fact in
   * two places), so a lapsed currency is the currency card's to say and is not
   * this card's headline: "Rest until 22:00Z" stays here whatever else is due.
   */
  dutyState: AnnunciatorState
  dutyAction: NextAction
  duty: DutyStatus
  legality: LegalityModel
  /** Live countdown target while rest is outstanding. Read off the duty state,
   *  which is where rest now lives. */
  legalAtUtc: string | null
}

const VERDICT_TO_STATE: Record<RequirementState, AnnunciatorState> = {
  ok: "current",
  unknown: "warning",
  caution: "warning",
  fail: "action_required",
}

/** "1:20" — a duration, for a shortfall the reader has to act on. */
function hoursMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes))
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`
}

let localZone: string | undefined
/** The device's zone, resolved once (resolving it builds a formatter). */
function deviceZone(): string {
  return (localZone ??= Intl.DateTimeFormat().resolvedOptions().timeZone)
}

function clock(ms: number, tz?: string): string {
  const d = new Date(ms)
  try {
    // One cached formatter per zone (`tz-format`): this runs for every
    // headline the model builds, once a minute.
    return tzFormatter(tz ?? deviceZone(), {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }, "hh:mm-h23").format(d)
  } catch {
    return d.toISOString().slice(11, 16)
  }
}

export function buildPilotStatus({
  legality,
  duty,
  timeZone,
  formatClock,
  logbookEmpty = false,
  now = new Date(),
}: {
  legality: LegalityModel
  duty: DutyStatus
  /** IANA zone for any time the action line names. Defaults to the device's. */
  timeZone?: string
  /**
   * How to write a point in time.
   *
   * The action line names clocks ("Rest until 04:36", "Report 21:50"), and the
   * app's display settings govern every one of them — Zulu or local, 12 or 24
   * hour, colon or bare. This module is pure, so the formatter is INJECTED
   * rather than the settings being read here; `usePilotStatus` builds it from
   * `formatInstant`, the same function the panel formats its own clocks with,
   * so the annunciator cannot disagree with the band beneath it.
   */
  formatClock?: (ms: number) => string
  /**
   * Nothing logged yet. A clear verdict then says nothing — the requirements
   * that would have failed were never assessed (see `logbookEmpty` in
   * legality.ts) — so the annunciator goes NEUTRAL rather than green, and the
   * action is the first step. Anything that CAN be judged still is: an expired
   * medical on a fresh install is still ACTION REQUIRED.
   */
  logbookEmpty?: boolean
  now?: Date
}): PilotStatus {
  // An exceeded FDP outranks every standing requirement: it is the only thing
  // here that is happening RIGHT NOW rather than being true today.
  const fdpExceeded = duty.phase === "on_duty" && duty.active?.exceeded === true && !duty.active.extended

  const verdictState: AnnunciatorState = fdpExceeded
    ? "action_required"
    : VERDICT_TO_STATE[legality.verdict]
  const state: AnnunciatorState =
    logbookEmpty && verdictState === "current" ? "getting_started" : verdictState

  const governing = legality.binding
  // ON DUTY the rest clock is the rest AFTER the duty in progress — nothing to
  // do about it yet. It used to lead the panel mid-duty: "Rest until 20:05Z"
  // over a duty with a sector still to fly.
  const restOutstanding = duty.phase !== "on_duty" && duty.rest !== null && !duty.rest.isLegalNow

  // A next duty the rest requirement does not reach. This is the pilot's to
  // catch — a roster can be wrong, and nothing else on the screen would say so
  // — and it is an ACTION because the fix is to tell the company, now, while
  // there is still time to move the duty.
  const nextDutyIllegal = duty.next?.legalAtReport === false && !duty.next.restReduced

  const nextAction = deriveNextAction({
    legality,
    duty,
    state,
    fdpExceeded,
    clock: formatClock ?? ((ms: number) => clock(ms, timeZone)),
    now,
  })
  const headlineIsGoverning = governing?.action !== undefined && nextAction.headline === governing.action
  const also = headlineIsGoverning
    ? legality.requirements
        .filter((r) => r.urgency !== undefined && r.id !== governing.id)
        .sort((a, b) => (b.urgency ?? 0) - (a.urgency ?? 0))
    : []

  const dutyAction = deriveDutyAction({
    duty,
    fdpExceeded,
    logbookEmpty,
    clock: formatClock ?? ((ms: number) => clock(ms, timeZone)),
  })

  return {
    dutyState: dutyAction.tone,
    dutyAction,
    state: nextDutyIllegal
      ? "action_required"
      : restOutstanding && state === "current"
        ? "warning"
        : state,
    governing,
    also,
    nextAction,
    duty,
    legality,
    legalAtUtc: restOutstanding ? (duty.rest?.legalAtUtc ?? null) : null,
  }
}

/**
 * The duty and rest card's line: where the pilot stands in duty or rest, and
 * what that asks of them — never a currency remedy (that card says its own).
 *
 * | | Line | Tone |
 * |---|---|---|
 * | FDP over its maximum | FDP exceeded | action |
 * | past it, on the commander's discretion | On discretion · 2:48 left | caution |
 * | next duty inside the rest owed | Rest short by 1:20 | action |
 * | rest still running | Rest until 22:00Z | caution |
 * | on duty | Sector 2 of 3 | current |
 * | on standby | SBYC · Not called | current |
 * | rested | Legal now | current |
 */
function deriveDutyAction({
  duty,
  fdpExceeded,
  logbookEmpty,
  clock,
}: {
  duty: DutyStatus
  fdpExceeded: boolean
  logbookEmpty: boolean
  clock: (ms: number) => string
}): NextAction {
  if (fdpExceeded && duty.active) {
    return { tone: "action_required", headline: "FDP exceeded", detail: "Notify company", href: "/fdp" }
  }
  if (duty.phase === "on_duty" && duty.active?.extended) {
    const used = duty.active.fdpElapsedMinutes - duty.active.maxFdpMinutes
    return { tone: "warning", headline: `On discretion · ${hoursMinutes(PIC_FDP_DISCRETION_MIN - used)} left`, href: "/fdp" }
  }
  if (duty.next?.legalAtReport === false && !duty.next.restReduced && duty.rest) {
    return {
      tone: "action_required",
      headline: `Rest short by ${hoursMinutes(duty.next.restShortfallMinutes)}`,
      detail: "Notify company",
      href: "/fdp",
    }
  }
  if (duty.phase === "on_duty" && duty.active) {
    const flown = duty.active.legs.filter((l) => l.status === "complete").length
    const total = duty.active.legs.length || duty.active.sectorCount
    return {
      tone: "current",
      headline: duty.active.notFdp ? duty.active.notFdp : total > 0 ? `Sector ${Math.min(flown + 1, total)} of ${total}` : "On duty",
      href: "/fdp",
    }
  }
  if (duty.standby) {
    return {
      tone: "current",
      headline: `${duty.standby.code} · ${duty.standby.activated ? "Called out" : "Not called"}`,
      href: "/fdp",
    }
  }
  // Still resting, with the rest done before the next report (a short one is
  // above): nothing is wrong, so nothing lights (dark cockpit). The headline
  // is the instant the rest is done — when the next duty, or any addition
  // the company asks for, may start (the owner's "earliest I can accept").
  if (duty.rest && !duty.rest.isLegalNow) {
    return { tone: "current", headline: `Legal from ${clock(Date.parse(duty.rest.legalAtUtc))}`, href: "/fdp" }
  }
  if (duty.rest || duty.next || duty.lastDuty) return { tone: "current", headline: "Legal now", href: "/fdp" }
  return logbookEmpty
    ? { tone: "getting_started", headline: "Add your first flights", href: "/logbook" }
    : { tone: "getting_started", headline: "No duty logged", href: "/logbook" }
}

/**
 * What to do next — the single most valuable line on the screen, and the one
 * thing a data-oriented dashboard never says.
 *
 * The order is the order a pilot would triage in: something wrong with the duty
 * in progress, then rest, then whatever requirement is binding, then nothing.
 */
function deriveNextAction({
  legality,
  duty,
  state,
  fdpExceeded,
  clock,
  now,
}: {
  legality: LegalityModel
  duty: DutyStatus
  state: AnnunciatorState
  fdpExceeded: boolean
  /** How to write a point in time — the app's display settings, injected. */
  clock: (ms: number) => string
  now: Date
}): NextAction {
  if (fdpExceeded && duty.active) {
    return {
      tone: "action_required",
      headline: "FDP exceeded",
      detail: `${duty.active.route || "Current duty"} — notify company`,
      href: "/fdp",
    }
  }

  // Ahead of rest itself, because it is the one thing here with an external
  // remedy and a deadline: the duty is rostered inside the rest period, and
  // the company is the only party who can move it.
  if (duty.next?.legalAtReport === false && !duty.next.restReduced && duty.rest) {
    return {
      tone: "action_required",
      headline: `Rest short by ${hoursMinutes(duty.next.restShortfallMinutes)}`,
      detail: `${duty.next.route || "Next duty"} reports before ${clock(
        Date.parse(duty.rest.legalAtUtc),
      )} — notify company`,
      href: "/fdp",
    }
  }

  if (duty.phase !== "on_duty" && duty.rest && !duty.rest.isLegalNow) {
    const at = Date.parse(duty.rest.legalAtUtc)
    return {
      tone: "action_required",
      headline: `Rest until ${clock(at)}`,
      detail: duty.next
        ? "Legal for the next duty"
        : "Earliest a duty may be planned",
      href: "/fdp",
    }
  }

  const binding = legality.binding
  if (binding?.action) {
    return {
      tone: binding.state === "fail" ? "action_required" : "warning",
      headline: binding.action,
      detail: binding.label,
      href: binding.href,
    }
  }

  // Nothing outstanding, but a duty IS in progress — so the useful line is
  // where the pilot is in it. "Nothing required" is true and useless while
  // sitting at the gate between sectors; the sector position is the thing they
  // would otherwise have to count off the chain themselves.
  if (duty.phase === "on_duty" && duty.active) {
    const flown = duty.active.legs.filter((l) => l.status === "complete").length
    const total = duty.active.legs.length || duty.active.sectorCount
    return {
      tone: "current",
      headline: total > 0 ? `Sector ${Math.min(flown + 1, total)} of ${total}` : "On duty",
      detail: duty.active.route || undefined,
      href: "/logbook?duties=1",
    }
  }

  // On standby with nothing flagged. "Nothing required" is wrong in the way
  // that matters: the crew member is committed and contactable, and the useful
  // line is how long that lasts.
  if (duty.standby) {
    return {
      tone: "current",
      headline: `On standby to ${clock(duty.standby.endMs)}`,
      detail: duty.standby.activated ? "Activated" : "Not called",
      href: "/logbook?duties=1",
    }
  }

  // Nothing outstanding. The useful answer is then how long that lasts, and the
  // binding requirement already IS "what runs out first".
  if (duty.next) {
    return {
      tone: "current",
      headline: `Report ${clock(duty.next.reportMs)}`,
      detail: duty.next.route || `${duty.next.sectorCount} sectors`,
      href: "/logbook?duties=1",
    }
  }

  if (state === "getting_started") {
    return {
      tone: state,
      headline: "Add your first flights",
      detail: "Recency is worked out from your logbook",
      href: "/logbook",
    }
  }

  return {
    tone: state,
    headline: "Nothing required",
    detail: binding ? `${binding.label} ${binding.value}` : undefined,
    href: "/fdp",
  }
}
