/**
 * The currency tile's DOT CALENDAR (the owner, Nov 2026, after a "days of the
 * year" widget): one dot a day, seven to a column (a week, Monday at the top),
 * running AHEAD from today — and each currency's expiry is one dot lit on it.
 *
 * How far it looks depends on the tile's width: a third of the row looks 90
 * days ahead (13 weeks — 90-day recency is the one most likely to bind), half
 * or two thirds six months, the whole row a year. The ends are CALENDAR dates,
 * so a year ahead is 365 or 366 days as the calendar has it (a 29 February in
 * range is one more dot).
 *
 * Pure, on "YYYY-MM-DD" day keys, so it is tested without the page.
 */

const DAY = 86_400_000

const toUtc = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number)
  return Date.UTC(y, m - 1, d)
}
const ymdOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Whole days from `a` to `b` (both day keys). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY)
}

/** The day `n` days after `ymd`. */
export function addDays(ymd: string, n: number): string {
  return ymdOf(toUtc(ymd) + n * DAY)
}

/** The same calendar date `months` later (31 Jan + 1 month is 3 Mar, as Date has it; 29 Feb + 12 is 1 Mar). */
export function addMonths(ymd: string, months: number): string {
  const [y, m, d] = ymd.split("-").map(Number)
  return ymdOf(Date.UTC(y, m - 1 + months, d))
}

/**
 * The look-ahead a tile of `cols` (of three) shows: 90 days, or six months
 * from two thirds of the row. Never a year on the Flight Deck (the owner, Dec
 * 2026: "up to 6 months instead of 1 year" — a year of dots was too fine to
 * read, and nothing renewed that far out needs a glance today).
 */
export type LookAhead = "90d" | "6m" | "1y"
export const lookAheadFor = (cols: number): LookAhead => (cols >= 2 ? "6m" : "90d")

/** The month-name row under the dots, px. */
export const DOT_LABEL_PX = 14
/** One currency row beside or under the dots, px. */
export const DOT_ROW_PX = 18
/** The smallest dot pitch worth drawing, and the largest (a big tile does not get balloons). */
export const DOT_MIN_PITCH = 6.5
export const DOT_MAX_PITCH = 13
/** The narrowest list beside the dots: a name and its figure. */
const BESIDE_MIN_PX = 140
const GAP_PX = 12

/**
 * How the currency TILE lays itself out in the room its face has (`w` × `h`,
 * px, under its label) — measured, so every size from a phone's 2 × 2 up is
 * worked out rather than guessed from the grid (the owner, Dec 2026: "rework
 * on widget from 2x2 to bigger").
 *
 * | mode | when |
 * |---|---|
 * | `dots`, list `below` | the dots fill the width, the closest currencies under them |
 * | `dots`, list `beside` | the dots fill the height, the list in the room on their right |
 * | `figures` | no room for dots at `DOT_MIN_PITCH` with even one name: the closest as figures |
 *
 * Six months is preferred wherever it fits, then the arrangement naming more
 * currencies (up to three count toward the choice), then bigger dots. A tall
 * tile then names as many as its room holds (`rows`, up to `items`) — the
 * dots stop growing at `DOT_MAX_PITCH`, and an iPad's 4 × 4 left an empty
 * band over them with two of five named (Dec 2026 audit); the "+N" says the
 * rest.
 */
export type CurrencyFacePlan =
  | { mode: "dots"; ahead: LookAhead; pitch: number; list: "below" | "beside"; rows: number }
  | { mode: "figures"; n: number }

export function currencyFacePlan(w: number, h: number, items: number): CurrencyFacePlan {
  const want = Math.max(1, items)
  let best: (CurrencyFacePlan & { mode: "dots" }) | null = null
  let bestScore = -1
  for (const ahead of ["6m", "90d"] as const) {
    const weeks = weeksFor(ahead)
    // Under: as wide as the tile, short enough to leave a row.
    const below = Math.min(w / weeks, DOT_MAX_PITCH, (h - DOT_LABEL_PX - 4 - DOT_ROW_PX) / 7)
    if (below >= DOT_MIN_PITCH) {
      const rows = Math.floor((h - (7 * below + DOT_LABEL_PX) - 4) / DOT_ROW_PX)
      if (rows >= 1) consider({ mode: "dots", ahead, pitch: below, list: "below", rows: Math.min(rows, want) })
    }
    // Beside: as tall as the tile, narrow enough to leave the list its room.
    const beside = Math.min((h - DOT_LABEL_PX) / 7, DOT_MAX_PITCH, (w - BESIDE_MIN_PX - GAP_PX) / weeks)
    if (beside >= DOT_MIN_PITCH) {
      const rows = Math.floor(h / DOT_ROW_PX)
      if (rows >= 1) consider({ mode: "dots", ahead, pitch: beside, list: "beside", rows: Math.min(rows, want) })
    }
  }
  function consider(p: CurrencyFacePlan & { mode: "dots" }) {
    // Six months first, then more names, then bigger dots.
    const score = (p.ahead === "6m" ? 100 : 0) + Math.min(p.rows, 3) * 10 + p.pitch / 10
    if (score > bestScore) {
      best = p
      bestScore = score
    }
  }
  if (best) return { ...(best as CurrencyFacePlan & { mode: "dots" }), pitch: Math.floor((best as { pitch: number }).pitch * 10) / 10 }
  return { mode: "figures", n: w >= 300 ? 3 : w >= 140 ? 2 : 1 }
}

/** How many days, today included, a look-ahead covers from `today`. */
export function lookAheadDays(today: string, ahead: LookAhead): number {
  if (ahead === "90d") return 91 // 13 whole weeks: today and the 90 days after it
  return daysBetween(today, addMonths(today, ahead === "6m" ? 6 : 12))
}

export interface DotLayout {
  today: string
  /** Days drawn, today first. */
  days: number
  /** Today's row: Monday 0 … Sunday 6. The first column's earlier rows are empty. */
  offset: number
  /**
   * Columns (weeks) — the MOST the look-ahead can take whatever day it starts
   * on (`weeksFor`), so the grid keeps its size as the timeline's pointer
   * moves the start: from a Sunday 91 days took 14 columns, from a Monday 13,
   * and the dots and everything round them changed size (the owner, Dec 2026).
   */
  weeks: number
  /** The first of each month in range: its column, and the month's short name. */
  months: Array<{ week: number; label: string }>
}

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** The columns a look-ahead can need at most: started on a Sunday, through its longest span (a leap year's 366 days). */
export function weeksFor(ahead: LookAhead): number {
  const most = ahead === "90d" ? 91 : ahead === "6m" ? 184 : 366
  return Math.ceil((6 + most) / 7)
}

export function dotLayout(today: string, ahead: LookAhead): DotLayout {
  const days = lookAheadDays(today, ahead)
  const offset = (new Date(toUtc(today)).getUTCDay() + 6) % 7
  const weeks = weeksFor(ahead)
  const months: DotLayout["months"] = []
  for (let i = 0; i < days; i++) {
    const ymd = addDays(today, i)
    if (ymd.endsWith("-01")) months.push({ week: Math.floor((offset + i) / 7), label: MONTH[Number(ymd.slice(5, 7)) - 1] })
  }
  return { today, days, offset, weeks, months }
}

/** Where a day falls: its column and row, or null outside the range. A day already past is today. */
export function dotAt(layout: DotLayout, ymd: string): { week: number; row: number; index: number } | null {
  const index = Math.max(0, daysBetween(layout.today, ymd))
  if (index >= layout.days) return null
  const n = layout.offset + index
  return { week: Math.floor(n / 7), row: n % 7, index }
}

/**
 * The day an instant falls on as the pilot reads the clock — UTC under Zulu,
 * the device's zone otherwise — "YYYY-MM-DD". The timeline's labels and the
 * limits tile write days this way, so the currency tile does too.
 */
export function displayDayKey(ms: number, zulu: boolean): string {
  if (!zulu) return localDayKey(ms)
  return new Date(ms).toISOString().slice(0, 10)
}

/** Noon of a "YYYY-MM-DD" on that clock — an instant safely inside the day, whichever zone reads it next. */
export function dayNoon(key: string, zulu: boolean): number {
  const [y, m, d] = key.split("-").map(Number)
  return zulu ? Date.UTC(y, m - 1, d, 12) : new Date(y, m - 1, d, 12).getTime()
}

/** The device's calendar day at `ms`, as a key. */
export function localDayKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
