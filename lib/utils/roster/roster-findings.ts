/**
 * What is wrong with a roster, in date order: a limit it goes over, a stretch
 * without days off, an FDP past its maximum, a rest too short, a duty flown on
 * an expired document. ONE list, read by the FDP page's chart and by the Month
 * Ahead on the Import page, so a month cannot be clear on one and not on the
 * other. PURE.
 */

import type { Currency } from "@/types/entities/roster.types"
import { analyseDaysOff } from "@/lib/utils/roster/days-off"
import { currencyFindings } from "@/lib/utils/roster/currency-lapses"
import { restMinimumText } from "@/lib/utils/dashboard/duty-status"
import type { DutyBlock, RestBefore } from "@/lib/utils/roster/duty-timeline"
import { createRollingIndex, type RollingKind } from "@/lib/utils/roster/rolling-at"
import { KIND_OF, limitBreaches } from "@/lib/utils/dashboard/deck-timeline"
import type { LimitId } from "@/lib/utils/dashboard/limit-detail"

const DAY = 86_400_000

export interface RosterFinding {
  key: string
  atMs: number
  severity: "violation" | "caution"
  text: string
  source: string
  /** The rolling limit it is about, for the chart's tab. */
  series?: RollingKind
  /** The duty or rest it is about. */
  open?: { kind: "duty" | "rest"; id: string }
}

const LIMIT_SOURCE: Record<LimitId, string> = { "duty-14": "Reg 12a", "duty-28": "Reg 12b", "flight-28": "Reg 107a", "flight-365": "Reg 107b" }

/**
 * A rest's minimum as its RULE ("10:00 + night", "12:00"), never the span to
 * the night's completion ("11:56"), which read as a miscount.
 */
export function minimumOf(
  r: Pick<RestBefore, "requiredMinutes" | "minimumMinutes" | "withNight">,
  duration: (min: number) => string,
  short = false,
): string {
  if (r.requiredMinutes == null) return ""
  if (r.minimumMinutes === undefined) return duration(r.requiredMinutes)
  return short ? duration(r.minimumMinutes) : restMinimumText({ requiredMinutes: r.requiredMinutes, minimumMinutes: r.minimumMinutes, withNight: r.withNight }, duration)
}

export function rosterFindings(input: {
  blocks: readonly DutyBlock[]
  currencies: readonly Currency[]
  nowMs: number
  duration: (min: number) => string
  /** Home dates of Backup days ahead (`FDPPipelineResult.heldDates`). */
  held?: ReadonlySet<string>
}): RosterFinding[] {
  const { blocks, currencies, nowMs, duration } = input
  // Four weeks back: what is still to be flown, and the month a pilot is
  // about to account for.
  const from = nowMs - 28 * DAY
  const rows: RosterFinding[] = []

  // Where each limit is first gone over: a breach runs on day after day, and
  // three rows of the same one said nothing more.
  for (const { limit: l, atMs } of limitBreaches(createRollingIndex(blocks), blocks, nowMs)) {
    const series = KIND_OF[l.id]
    rows.push({ key: series, atMs, severity: "violation", text: `${l.label} ${duration(l.usedMinutes)}/${duration(l.limitMinutes)}`, source: LIMIT_SOURCE[l.id], series })
  }

  for (const f of analyseDaysOff(blocks, { held: input.held }).findings) {
    if (f.atMs < from) continue
    rows.push({ key: `${f.rule}${f.atMs}`, atMs: f.atMs, severity: f.severity, text: f.label, source: `Para ${f.rule}` })
  }

  // An FDP that ran past its maximum and a rest that fell short, until the
  // commander's discretion is recorded for them — or, ahead, a schedule that
  // is not legal as it stands. A short rest was red on the chart and in no
  // list (Dec 2026).
  for (const b of blocks) {
    if (b.startMs < from || b.kind !== "flight" || b.unlogged) continue
    if (b.maxFdpMinutes > 0 && b.fdpMinutes > b.maxFdpMinutes && !b.extended) {
      rows.push({ key: `fdp${b.id}`, atMs: b.startMs, severity: "violation", text: `FDP ${duration(b.fdpMinutes)}/${duration(b.maxFdpMinutes)}`, source: "Para 14", open: { kind: "duty", id: b.id } })
    }
    const r = b.restBefore
    if (r?.status === "short" && !r.reduced && r.requiredMinutes != null) {
      rows.push({ key: `rest${b.id}`, atMs: b.startMs, severity: "violation", text: `Rest ${duration(r.minutes)}, minimum ${minimumOf(r, duration)}`, source: r.rule?.startsWith("4") ? "Para 4" : "Para 3", open: { kind: "rest", id: b.id } })
    }
  }

  // The documents: a duty that flies on an expired one, else one about to lapse.
  rows.push(...currencyFindings(currencies, blocks, nowMs))
  return rows.sort((a, b) => a.atMs - b.atMs)
}
