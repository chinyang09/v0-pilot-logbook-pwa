/**
 * The Flight Deck's TIMELINE (the owner, Nov 2026: "a working timeline,
 * similar to that of FDP, but … the look of the timeline we have now. So we
 * can scroll and select a duty. And the widgets all work around the
 * scrollable timeline … Limits also change as we scroll").
 *
 * Pure, on instants, so what the pointer selects and what the limits read at
 * it are tested without the page (`deck-timeline.test.ts`).
 *
 * | | Rule |
 * |---|---|
 * | the duty selected | the one the pointer is INSIDE (the later-starting where two overlap), else the next to start after it — between duties the pilot is resting FOR the next one — else the last. A duty whose end is not known (begun, no IN, no landing — `open`) reaches to the next duty's report (`choosableOf`): what follows its bar is not a rest yet |
 * | the limits | the four rolling limits at the pointer's instant, the REGULATION's whole UTC days counted up to it (`rollingDaysAt`): a duty counts by the part of it done, so the figures climb minute by minute as the timeline is scrolled, and the oldest day's hours are freed at 00:00Z when it leaves the window — a limit the continuous window would show exceeded, that the day rule has already freed, is not (the owner, Dec 2026). Ahead of now they are the roster's forecast |
 * | the range drawn | 90 days back to 120 ahead of now, at most — a career's logbook is not a strip to scroll through |
 */

import { doneBetween, ROLLING_WINDOWS, rollingDaysAt, type RollingIndex, type RollingKind } from "@/lib/utils/roster/rolling-at"
import type { DutyBlock } from "@/lib/utils/roster/duty-timeline"
import { REST_STARTS_AFTER_DUTY_MIN } from "@/lib/utils/roster/regulation-definitions"
import { LIMIT_WINDOWS, type LimitId } from "@/lib/utils/dashboard/limit-detail"
import { DEFAULT_FTL_LIMITS, type FTLLimits } from "@/types/entities/roster.types"

const H = 3_600_000
const DAY = 24 * H

export interface Selectable {
  id: string
  startMs: number
  endMs: number
}

/** How long after its sign-off a flight duty is still what the deck is about: until the rest from it commences. */
export const FLOWN_LINGERS_MS = REST_STARTS_AFTER_DUTY_MIN * 60_000

/**
 * What the pointer can select, from the timeline's blocks in time order. A
 * block whose end is not KNOWN (`open`: begun, a sector not on blocks, no
 * landing reported) reaches to the next one's start — the gap after its bar
 * is not a rest until the IN is logged or a source has it down, so the
 * pointer there still selects it rather than the duty after (the owner, Nov
 * 2026: "decouple rest from duty … we can only safely go to next flight with
 * in time logged or … landed and gate in").
 *
 * A FLIGHT duty keeps it an hour past its sign-off, until the rest from it
 * commences: as the aeroplane parks the pilot asks who takes it on and puts the
 * leg in order, and the deck was on tomorrow's flight by then (27 Dec 2026).
 */
export function choosableOf(blocks: readonly (Selectable & { open?: boolean; kind?: string })[]): Selectable[] {
  const out: Selectable[] = blocks.map((b) => ({ id: b.id, startMs: b.startMs, endMs: b.endMs }))
  for (let i = 0; i < out.length; i++) {
    if (!blocks[i].open && blocks[i].kind !== "flight") continue
    let next = Infinity
    for (let j = i + 1; j < out.length; j++) {
      if (out[j].startMs > out[i].startMs) {
        next = out[j].startMs
        break
      }
    }
    out[i].endMs = blocks[i].open ? Math.max(out[i].endMs, next) : Math.max(out[i].endMs, Math.min(next, out[i].endMs + FLOWN_LINGERS_MS))
  }
  return out
}

/**
 * The duty the pointer at `t` selects, from `blocks` in time order: the one it
 * is inside (the later-starting wins, as the FDP pipeline's active duty
 * does), else the next to start, else the last. Null with none.
 */
export function selectAt(blocks: readonly Selectable[], t: number): string | null {
  let inside: Selectable | null = null
  let next: Selectable | null = null
  for (const b of blocks) {
    if (b.startMs <= t) {
      if (t < b.endMs) inside = b
    } else if (!next || b.startMs < next.startMs) next = b
  }
  if (inside) return inside.id
  if (next) return next.id
  return blocks.length ? blocks[blocks.length - 1].id : null
}

/** A limit as the pointer reads it. */
export interface LimitAt {
  id: LimitId
  label: string
  /** The tile's ticker: "Duty 14d", "Flt 12m". */
  short: string
  days: number
  limitMinutes: number
  usedMinutes: number
  remainingMinutes: number
  fraction: number
  /** Dark cockpit: nothing while there is room, amber from `LIMIT_CAUTION_SHARE`, red at the limit. */
  state: "ok" | "caution" | "fail"
}

/** The share of a limit that turns it amber — the legality model's. */
export const LIMIT_CAUTION_SHARE = 0.8

export const KIND_OF: Record<LimitId, RollingKind> = {
  "duty-14": "duty14",
  "duty-28": "duty28",
  "flight-28": "flight28",
  "flight-365": "flight365",
}

/** The next change in a limit's hours after an instant. */
export interface LimitChange {
  /** 00:00Z of the UTC day it happens on. */
  dayMs: number
  /** Whether it is the rest of the instant's own day (a duty still adding to it). */
  today: boolean
  /** Minutes the day ADDS — the duties on it, logged or rostered. */
  added: number
  /** Minutes the day TAKES AWAY — the oldest day leaving the window at its 00:00Z. */
  removed: number
}

/**
 * The NEXT CHANGE in a limit's hours after `t` (the owner, Dec 2026: "the +5:40
 * is misleading … that is not the 'next' change in hours. There is also a
 * possible reduction … it could be a situation where there is a -5:10 with a
 * +4:50 on the same day"). The window is whole UTC days ending on the day read
 * (`rollingDaysAt`), so its total moves in two ways only: a duty adds to it
 * as it is flown, and at each 00:00Z the oldest day leaves it. First what is
 * still to be added on `t`'s own day; else the first day ahead, within
 * `horizonDays`, that adds or takes anything away — both said, so a day that
 * drops one duty and adds another reads "−5:10 +4:50". Null when nothing
 * moves within the horizon.
 */
export function nextLimitChange(index: RollingIndex, id: LimitId, t: number, horizonDays = 60): LimitChange | null {
  const { days, measure } = ROLLING_WINDOWS[KIND_OF[id]]
  const dayStart = Math.floor(t / DAY) * DAY
  const rest = Math.round(doneBetween(index, measure, t, dayStart + DAY))
  if (rest > 0) return { dayMs: dayStart, today: true, added: rest, removed: 0 }
  for (let d = dayStart + DAY; d <= dayStart + horizonDays * DAY; d += DAY) {
    const added = Math.round(doneBetween(index, measure, d, d + DAY))
    const removed = Math.round(doneBetween(index, measure, d - days * DAY, d - (days - 1) * DAY))
    if (added > 0 || removed > 0) return { dayMs: d, today: false, added, removed }
  }
  return null
}

/**
 * The limit the Flight Deck's tile shows: the one with the FEWEST HOURS LEFT
 * at the instant — the window the combined chart names as binding (the owner,
 * Dec 2026: "limits not by % but by absolute numbers … 12mth is 1000hrs while
 * 14days is 90hrs. By % would give a wrong indication of how much closer we
 * are to the limits"). A limit already exceeded has hours below zero, so it
 * leads by the same rule.
 */
export function tightestLimit(rows: readonly LimitAt[]): LimitAt | null {
  return [...rows].sort((a, b) => a.remainingMinutes - b.remainingMinutes)[0] ?? null
}

/** The four rolling limits at `t`, in the regulation's order. */
export function limitsAt(index: RollingIndex, t: number, limits: FTLLimits = DEFAULT_FTL_LIMITS): LimitAt[] {
  return LIMIT_WINDOWS.map((w) => {
    const limitMinutes = Math.round(w.limitHours(limits) * 60)
    const usedMinutes = Math.round(rollingDaysAt(index, KIND_OF[w.id], t))
    const fraction = limitMinutes > 0 ? usedMinutes / limitMinutes : 0
    return {
      id: w.id,
      label: w.label,
      short: w.short,
      days: w.days,
      limitMinutes,
      usedMinutes,
      remainingMinutes: limitMinutes - usedMinutes,
      fraction,
      state: fraction >= 1 ? "fail" : fraction >= LIMIT_CAUTION_SHARE ? "caution" : "ok",
    }
  })
}

/** A limit at its closest, and when. */
export interface LimitPeak {
  limit: LimitAt
  atMs: number
}

/**
 * How close each limit comes on ONE duty: at its last minute, and for one
 * flown through 00:00Z also just before it, when the oldest day is still in
 * the window. A total only grows while on duty, so there is nowhere else to
 * look. The Flight Deck's Tightest Ahead, the month ahead and the Legality
 * Check all read this: counted three ways, January's closest was 22:30 left on
 * the 26th on one page and 20:10 on the 27th on another (Jan 2027).
 */
export function limitPeaks(index: RollingIndex, block: Pick<DutyBlock, "startMs" | "endMs">, limits: FTLLimits = DEFAULT_FTL_LIMITS): LimitPeak[] {
  const midnight = Math.floor(block.endMs / DAY) * DAY
  const ats = midnight > block.startMs ? [midnight - 1, block.endMs] : [block.endMs]
  const all = ats.map((t) => limitsAt(index, t, limits))
  return LIMIT_WINDOWS.map((_, i) => {
    let k = 0
    for (let j = 1; j < ats.length; j++) if (all[j][i].usedMinutes > all[k][i].usedMinutes) k = j
    return { limit: all[k][i], atMs: ats[k] }
  })
}

/** The fewest hours any limit has left on any of these duties. */
export function tightestOn(index: RollingIndex, blocks: readonly Pick<DutyBlock, "startMs" | "endMs">[], limits: FTLLimits = DEFAULT_FTL_LIMITS): LimitPeak | null {
  let best: LimitPeak | null = null
  for (const b of blocks) {
    for (const p of limitPeaks(index, b, limits)) if (!best || p.limit.remainingMinutes < best.limit.remainingMinutes) best = p
  }
  return best
}

/** The limits the duties ahead go over, each where it first does. */
export function limitBreaches(index: RollingIndex, blocks: readonly Pick<DutyBlock, "startMs" | "endMs">[], nowMs = Date.now(), limits: FTLLimits = DEFAULT_FTL_LIMITS): LimitPeak[] {
  const first = new Map<LimitId, LimitPeak>()
  for (const b of blocks) {
    if (b.endMs <= nowMs) continue
    for (const p of limitPeaks(index, b, limits)) {
      const was = first.get(p.limit.id)
      if (p.limit.remainingMinutes < 0 && (!was || p.atMs < was.atMs)) first.set(p.limit.id, p)
    }
  }
  return [...first.values()].sort((a, b) => a.atMs - b.atMs)
}

/** A limit's SPARKLINE: its hours USED through its own window up to the pointer, and a little way on. */
export interface LimitSpark {
  /** Instants and minutes USED then, oldest first. */
  points: { t: number; used: number }[]
  fromMs: number
  toMs: number
  limitMinutes: number
}

/** How many steps a sparkline is drawn in — a line, not a chart. */
export const SPARK_STEPS = 48

/** The span a limit's sparkline looks back (its own window) and ahead (a quarter of it, at least two days). */
function sparkSpan(id: LimitId): { back: number; ahead: number } {
  const w = LIMIT_WINDOWS.find((x) => x.id === id)!
  const back = w.days * DAY
  return { back, ahead: Math.max(2 * DAY, back / 4) }
}

/** A sparkline's step — a whole number of hours, so the grid sits on the clock. */
export function sparkStep(id: LimitId, steps = SPARK_STEPS): number {
  const { back, ahead } = sparkSpan(id)
  return Math.max(H, Math.round((back + ahead) / steps / H) * H)
}

/**
 * The sparkline of one limit (the owner, Dec 2026: "a modern sparkline with
 * limit line", then "flip our widget … I want it as a top limit"): the hours
 * USED read the regulation's way
 * (`rollingDaysAt`, as the figure beside it) at evenly spaced instants from
 * one whole window before `atMs` to a quarter of a window after it (at least
 * two days) — where it has been and where the roster takes it. The instants
 * sit on clock multiples of the step (`sparkStep`), so the line is the SAME
 * for every `atMs` inside one step: a scroll rebuilds it a step at a time,
 * not every minute. The caller lays the instant itself onto it.
 */
export function limitSpark(
  index: RollingIndex,
  id: LimitId,
  atMs: number,
  limits: FTLLimits = DEFAULT_FTL_LIMITS,
  steps = SPARK_STEPS,
): LimitSpark {
  const w = LIMIT_WINDOWS.find((x) => x.id === id)!
  const limitMinutes = Math.round(w.limitHours(limits) * 60)
  const { back, ahead } = sparkSpan(id)
  const step = sparkStep(id, steps)
  const at = Math.floor(atMs / step) * step
  const first = at - Math.ceil(back / step) * step
  const last = at + Math.ceil(ahead / step) * step + step
  const points: { t: number; used: number }[] = []
  for (let t = first; t <= last; t += step) points.push({ t, used: rollingDaysAt(index, KIND_OF[id], t) })
  return { points, fromMs: first, toMs: last, limitMinutes }
}

/**
 * ALL FOUR LIMITS IN ONE LINE (the owner, Dec 2026: "instead of jumping from
 * one chart to another, we track them in one new chart, so it can at all
 * times [show] how much allowance we have to limits … 1 chart tells the full
 * story, with indication of which one is the limiting one"). At each instant
 * the HOURS LEFT of the window with the fewest left — in hours, not as a
 * share: 10% of 1000h is 100h, 10% of 90h is 9h, and a share called those
 * equally close (the owner). The line never jumps when the binding window
 * changes (at a change two windows have the same hours left, by definition),
 * and it can never read more than the smallest limit (90h). `binding` names
 * the window; `share` is how full that window is, for its state's colour.
 */
export interface HeadroomPoint {
  t: number
  /** Minutes left in the window with the fewest left; below 0 past a limit. */
  left: number
  /** Used ÷ limit of that window, for its state (amber from 80%, red at 1). */
  share: number
  binding: LimitId
}

export interface Headroom {
  points: HeadroomPoint[]
  fromMs: number
  toMs: number
}

/** The combined chart's span: three weeks back, two ahead (where the roster takes it). */
export const HEADROOM_BACK_MS = 21 * DAY
export const HEADROOM_AHEAD_MS = 14 * DAY
/** Its step: three hours — a duty's climb shows; the line is the same for every instant inside one step. */
export const HEADROOM_STEP_MS = 3 * H

/** The smallest of the four limits, in minutes — the most the combined line can read. */
export function headroomCeiling(limits: FTLLimits = DEFAULT_FTL_LIMITS): number {
  return Math.min(...LIMIT_WINDOWS.map((w) => w.limitHours(limits) * 60).filter((m) => m > 0))
}

/** The window with the fewest hours left at `t`. */
export function headroomAt(index: RollingIndex, t: number, limits: FTLLimits = DEFAULT_FTL_LIMITS): HeadroomPoint {
  let best: HeadroomPoint | null = null
  for (const w of LIMIT_WINDOWS) {
    const limit = w.limitHours(limits) * 60
    if (limit <= 0) continue
    const used = rollingDaysAt(index, KIND_OF[w.id], t)
    const left = limit - used
    if (!best || left < best.left) best = { t, left, share: used / limit, binding: w.id }
  }
  return best ?? { t, left: 0, share: 0, binding: "duty-14" }
}

/** The combined line round `atMs`, on a clock-fixed grid (`HEADROOM_STEP_MS`). */
export function headroomSeries(index: RollingIndex, atMs: number, limits: FTLLimits = DEFAULT_FTL_LIMITS): Headroom {
  const step = HEADROOM_STEP_MS
  const at = Math.floor(atMs / step) * step
  const first = at - Math.ceil(HEADROOM_BACK_MS / step) * step
  const last = at + Math.ceil(HEADROOM_AHEAD_MS / step) * step + step
  const points: HeadroomPoint[] = []
  for (let t = first; t <= last; t += step) points.push(headroomAt(index, t, limits))
  return { points, fromMs: first, toMs: last }
}

/** The stretches of the line each limit binds — the band under the chart. */
export function bindingRuns(points: readonly HeadroomPoint[]): { binding: LimitId; fromMs: number; toMs: number }[] {
  const out: { binding: LimitId; fromMs: number; toMs: number }[] = []
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    const end = points[i + 1]?.t ?? p.t
    const last = out[out.length - 1]
    if (last && last.binding === p.binding) last.toMs = end
    else out.push({ binding: p.binding, fromMs: p.t, toMs: end })
  }
  return out
}

/**
 * Where the limits card's chart writes its dates (`fromMs`–`toMs`, UTC): each
 * Monday for a window of weeks, the first of every third month for a year —
 * five or so, the Boeing chart's years (the owner's reference, Dec 2026).
 */
export function limitTicks(id: LimitId, fromMs: number, toMs: number): number[] {
  const w = LIMIT_WINDOWS.find((x) => x.id === id)!
  const out: number[] = []
  if (w.days <= 60) {
    // The first Monday 00:00Z on or after the start (1 Jan 1970 was a Thursday).
    const day0 = Math.ceil(fromMs / DAY) * DAY
    const dow = (Math.floor(day0 / DAY) + 3) % 7 // 0 = Monday
    for (let t = day0 + ((7 - dow) % 7) * DAY; t <= toMs; t += 7 * DAY) out.push(t)
    return out
  }
  const d = new Date(fromMs)
  let y = d.getUTCFullYear()
  let m = Math.ceil((d.getUTCMonth() + (d.getUTCDate() > 1 || d.getUTCHours() > 0 ? 1 : 0)) / 3) * 3
  for (;;) {
    if (m >= 12) {
      y += Math.floor(m / 12)
      m %= 12
    }
    const t = Date.UTC(y, m, 1)
    if (t > toMs) break
    if (t >= fromMs) out.push(t)
    m += 3
  }
  return out
}

/** The worst of the limits — the limits tile's edge. */
export function limitsTone(rows: readonly LimitAt[]): "fail" | "caution" | null {
  if (rows.some((r) => r.state === "fail")) return "fail"
  if (rows.some((r) => r.state === "caution")) return "caution"
  return null
}

/**
 * The stretch of time the strip lays out — a WINDOW that slides, so the
 * timeline has no end (the owner, Nov 2026: "an infinite scroll to past and
 * future. I don't want an end per se"). It is `spanMs` round `anchorMs`, each
 * end on a midnight of the display clock (`midnight`: the start of the day an
 * instant falls on); the page moves the anchor to the pointer whenever the
 * pointer comes to rest near an edge (`needsRecentre`), or a jump lands
 * outside it. The span is what a browser can lay out at the scale — at the
 * default scale eighty years, at the finest eleven — so a fling never meets
 * the edge in practice, and a rest re-centres it before the next one.
 */
export function deckWindow(
  anchorMs: number,
  spanMs: number,
  midnight: (ms: number) => number,
): { fromMs: number; toMs: number } {
  return { fromMs: midnight(anchorMs - spanMs / 2), toMs: midnight(anchorMs + spanMs / 2) + DAY }
}

/** The share of the window at either end where a pointer at rest moves the window on. */
export const RECENTRE_SHARE = 0.2

/** Is the instant outside the window, or inside the outer `RECENTRE_SHARE` of either end of it? */
export function needsRecentre(atMs: number, win: { fromMs: number; toMs: number }, share = RECENTRE_SHARE): boolean {
  const margin = (win.toMs - win.fromMs) * share
  return atMs < win.fromMs + margin || atMs > win.toMs - margin
}

/**
 * The marks on the strip between two instants: every `stepMin` minutes of the
 * display clock, midnights marked. A mark is placed only where the clock reads
 * a whole multiple of the step (`minuteOfDay`), so a zoom never shifts where a
 * mark falls — 06:00 is always on 06:00.
 *
 * Each DAY is counted from its OWN midnight (`midnight`: the start of the day
 * an instant falls on), never from one far-off anchor: a zone's offset is not
 * fixed for all time. The window reaches decades back, and Singapore was
 * UTC+7:30 until 1982 — counted from that midnight every mark of today fell on
 * :30, none passed the multiple, and the local-time strip drew no marks at all
 * once zoomed out (the owner, Dec 2026: "switching display option to local
 * time breaks timeline interval"). A clock change inside a day (summer time)
 * is caught the same way: the count re-aligns to the next whole multiple.
 */
export function clockMarks(
  fromMs: number,
  toMs: number,
  midnight: (ms: number) => number,
  minuteOfDay: (ms: number) => number,
  stepMin: number,
): Array<{ ms: number; minute: number; midnight: boolean }> {
  const out: Array<{ ms: number; minute: number; midnight: boolean }> = []
  if (!(toMs >= fromMs) || !(stepMin > 0)) return out
  const step = stepMin * 60_000
  for (let day = midnight(fromMs); day <= toMs; ) {
    // The next day's midnight: 26 hours on always lands inside the next day
    // (a day is 23 to 25 hours).
    const next = midnight(day + 26 * 3_600_000)
    if (!(next > day)) break
    let prev = -Infinity
    for (let ms = day; ms < next; ) {
      let minute = minuteOfDay(ms)
      const off = minute % stepMin
      if (off !== 0) {
        // The clock jumped since the last mark: back to the multiple it now
        // reads past (the clocks went forward), else on to the next one.
        const down = ms - off * 60_000
        if (down > prev && minuteOfDay(down) % stepMin === 0) ms = down
        else ms += (stepMin - off) * 60_000
        if (ms >= next) break
        minute = minuteOfDay(ms)
        if (minute % stepMin !== 0) break
      }
      if (ms >= fromMs && ms <= toMs) out.push({ ms, minute, midnight: minute === 0 })
      prev = ms
      ms += step
    }
    day = next
  }
  return out
}

/**
 * The duty before or after the POINTER (the owner, round 52: "rest is not
 * part of duty … it should jump to immediate available duty"): next is the
 * first to report after the instant, previous the last to finish before it.
 * Read from the instant, never from the duty chosen — in a rest the chosen
 * duty is already the next one, and stepping from it skipped a duty.
 */
export function neighbourDuty(blocks: readonly Selectable[], atMs: number, dir: -1 | 1): Selectable | null {
  let best: Selectable | null = null
  for (const b of blocks) {
    if (dir > 0) {
      if (b.startMs > atMs && (!best || b.startMs < best.startMs)) best = b
    } else if (b.endMs < atMs && (!best || b.endMs > best.endMs)) best = b
  }
  return best
}

/**
 * Where a jump to a duty (< / >) puts the pointer (the owner, Dec 2026: "move
 * to start of flight duty instead of middle … for completed duty, it can move
 * to the end"): its REPORT for a duty still to come or in progress — what a
 * pilot looks ahead to — and the end of its FDP, its last on-blocks, for one
 * already over, where the duty tile reads how it ran against its maximum.
 * Kept inside the duty — a second past the report (an open duty before it
 * reaches TO the report, and at the instant itself the two touch), a minute
 * short of the end (a non-flight duty's FDP is none, and its end is the next
 * duty's ground) — so the pointer selects the duty it was sent to.
 */
export function jumpTargetOf(
  b: { startMs: number; endMs: number; fdpEndMs?: number; open?: boolean },
  nowMs: number,
): number {
  const done = !b.open && b.endMs <= nowMs
  if (!done) return b.startMs + 1_000
  const end = b.fdpEndMs !== undefined && b.fdpEndMs > b.startMs ? b.fdpEndMs : b.endMs
  return Math.max(b.startMs, Math.min(end, b.endMs - 60_000))
}

/** The fewest and most pixels an hour takes when the timeline is zoomed (the owner: "expanded and contract"). */
export const DECK_PX_PER_HOUR_MIN = 2
export const DECK_PX_PER_HOUR_MAX = 120

/** The intervals a mark can be put at, minutes — each divides a day, so every mark sits on a clock multiple. */
export const TICK_LADDER_MIN = [15, 30, 60, 180, 360, 720, 1440] as const
/** The intervals a mark can be LABELLED at — never under an hour (the owner, Nov 2026: no 15m / 30m figures; the lines stay). */
const LABEL_LADDER_MIN = [60, 180, 360, 720, 1440] as const
/** A label's width at the strip's 9px type: "08". */
const HOUR_LABEL_PX = 12
/** The clear space kept between two labels — wide, so the hours read as a ruler, not a row of figures. */
const LABEL_GAP_PX = 28
/** A minor line closer than this to the next is noise, and none is drawn (the owner, Nov 2026: "still far too many ticks" at 12). */
const MINOR_MIN_PX = 20
/** No more than this many minor intervals inside a major one. */
const MINOR_MAX_SPLIT = 3

/**
 * The strip's two levels of mark at a scale (the owner, round 52: "adaptive
 * and reactive … never allow overlapping time labels … minor ticks are
 * expendable"): the MAJOR interval, labelled, the shortest on the ladder
 * whose labels keep `LABEL_GAP_PX` clear of each other; the MINOR one, an
 * unlabelled line, the shortest that divides it at least `MINOR_MIN_PX` apart
 * — or none. Midnights are marked whatever the scale (both divide a day).
 */
export function deckTicks(pxPerHour: number): { majorMin: number; minorMin: number | null } {
  const px = (m: number) => (m / 60) * pxPerHour
  const majorMin = LABEL_LADDER_MIN.find((m) => px(m) >= HOUR_LABEL_PX + LABEL_GAP_PX) ?? 1440
  const minorMin =
    TICK_LADDER_MIN.find((m) => m < majorMin && majorMin % m === 0 && px(m) >= MINOR_MIN_PX && majorMin / m <= MINOR_MAX_SPLIT) ?? null
  return { majorMin, minorMin }
}

/** A day label's width — "28 Nov 27", the year written outside the current one — and the clear space either side. */
export const DAY_LABEL_PX = 54
/** Every how many days a date is written: each day while the days have room, else every second, else weekly. */
export function dayLabelEvery(pxPerHour: number): 1 | 2 | 7 {
  const day = 24 * pxPerHour
  return day >= DAY_LABEL_PX + LABEL_GAP_PX ? 1 : 2 * day >= DAY_LABEL_PX + LABEL_GAP_PX ? 2 : 7
}
