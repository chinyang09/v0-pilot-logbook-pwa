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
import type { RollingKind } from "@/lib/utils/roster/rolling-at"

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

export interface ForecastBreach {
  date: string
  limitName: string
  projected: number
  limit: number
}

/** The four limits as the forecast names them and as a pilot does. */
export const LIMIT_NAMES: readonly { key: RollingKind; label: string; limitName: string }[] = [
  { key: "duty14", label: "Duty 14d", limitName: "14-day duty" },
  { key: "duty28", label: "Duty 28d", limitName: "28-day duty" },
  { key: "flight28", label: "Flight 28d", limitName: "28-day flight" },
  { key: "flight365", label: "Flight 12m", limitName: "12-month flight" },
]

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
  exceedances: readonly ForecastBreach[]
  currencies: readonly Currency[]
  nowMs: number
  duration: (min: number) => string
  /** Home dates a standby holds with no hours (`FDPPipelineResult.heldDates`). */
  held?: ReadonlySet<string>
}): RosterFinding[] {
  const { blocks, exceedances, currencies, nowMs, duration } = input
  // Four weeks back: what is still to be flown, and the month a pilot is
  // about to account for.
  const from = nowMs - 28 * DAY
  const rows: RosterFinding[] = []

  // The first date per limit: a breach runs on day after day, and three rows
  // of the same one said nothing more.
  for (const e of [...exceedances].sort((a, b) => a.date.localeCompare(b.date))) {
    const limit = LIMIT_NAMES.find((x) => e.limitName.startsWith(x.limitName))
    if (!limit || rows.some((r) => r.series === limit.key)) continue
    rows.push({
      key: limit.key,
      atMs: Date.parse(`${e.date}T12:00:00Z`),
      severity: "violation",
      text: `${limit.label} ${duration(e.projected * 60)}/${duration(e.limit * 60)}`,
      source: e.limitName.match(/\((Reg [^)]+)\)/)?.[1] ?? "",
      series: limit.key,
    })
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
