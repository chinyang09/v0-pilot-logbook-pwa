/**
 * Canonical YYYY-MM-DD calendar-date helpers.
 *
 * Every date stored on flights/schedule entries is a plain "YYYY-MM-DD"
 * calendar date. Parse it as a LOCAL date via `parseYMDLocal` (never
 * `new Date("YYYY-MM-DD")`, which parses as UTC midnight and shifts a day in
 * western timezones) and format it via the helpers below — don't re-implement
 * per-file copies (the audit found 7+ drifting variants, some UTC, some local).
 */

/** Parse "YYYY-MM-DD" (2- or 4-digit year) as a local calendar date. */
export function parseYMDLocal(dateStr: string): Date {
  if (!dateStr || typeof dateStr !== "string") {
    return new Date()
  }

  const parts = dateStr.split("-")
  if (parts.length !== 3) {
    return new Date()
  }

  let year = Number(parts[0])
  const month = Number(parts[1])
  const day = Number(parts[2])

  // Handle 2-digit year (YY format) - assume 2000s
  if (year < 100) {
    year = 2000 + year
  }

  if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(day)) {
    return new Date()
  }

  return new Date(year, month - 1, day)
}

/**
 * Format a Date as a "YYYY-MM-DD" key using its LOCAL calendar fields.
 *
 * Never use `date.toISOString().split("T")[0]` for this — that converts to UTC
 * and rolls the date back a day for any positive-offset timezone (e.g. a locally
 * constructed midnight in SGT/UTC+8 becomes the previous day), which silently
 * files calendar entries under the wrong cell.
 */
export function formatLocalYMD(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

/**
 * THE way the app writes a day: `Fri, 27 Nov 26` — weekday, day, month, two-
 * digit year (the owner's choice, Nov 2026). Every date a pilot reads goes
 * through here, so the flight form, the roster, the FDP page and the dashboard
 * cannot drift apart again (they did: half the app read "Nov 27", half
 * "27 Nov"). Where a context makes a part redundant or there is no room for
 * it — a chart axis, a range inside one period — a part is DROPPED, never
 * reordered: `27 Nov`, `Fri, 27 Nov`, `27 Nov 26`.
 *
 * Built from the parts by hand rather than through an Intl locale: `en-GB`
 * and `en-US` disagree on order and comma, and Node's ICU and a browser's can
 * disagree with each other, which is a hydration mismatch.
 */
export interface DayFormat {
  /** "Fri, " — default true */
  weekday?: boolean
  /**
   * " 26" — default true. `"other"`: only where it is not this year's, for a
   * short date that may be of any age ("Last there 22 Jan", read on 30 Jan,
   * was a year and a week ago).
   */
  year?: boolean | "other"
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

/** Year, month (0–11) and day of a CALENDAR date, written the app's way. */
export function formatDayParts(year: number, month0: number, day: number, opts: DayFormat = {}): string {
  const { weekday = true, year: wanted = true } = opts
  const withYear = wanted === "other" ? year !== new Date().getFullYear() : wanted
  const body = `${day} ${MON[month0]}${withYear ? ` ${String(((year % 100) + 100) % 100).padStart(2, "0")}` : ""}`
  if (!weekday) return body
  return `${WD[new Date(Date.UTC(year, month0, day)).getUTCDay()]}, ${body}`
}

/** A stored "YYYY-MM-DD" date — a calendar date, no zone. */
export function formatDay(ymd: string, opts?: DayFormat): string {
  if (!ymd) return ""
  const y = Number(ymd.slice(0, 4))
  const m = Number(ymd.slice(5, 7))
  const d = Number(ymd.slice(8, 10))
  if (!y || !m || !d) return ymd
  return formatDayParts(y, m - 1, d, opts)
}

/**
 * A span of stored dates: `16 Oct – 6 Nov 26` inside one year, `28 Dec 26 –
 * 3 Jan 27` across two (each end carries its own year). No weekdays — a range
 * is read as a span, not as two days.
 */
export function formatDayRange(start: string, end: string): string {
  if (!start || !end) return formatDay(start || end, { weekday: false })
  if (start === end) return formatDay(start, { weekday: false })
  const sameYear = start.slice(0, 4) === end.slice(0, 4)
  return `${formatDay(start, { weekday: false, year: !sameYear })} – ${formatDay(end, { weekday: false })}`
}

/**
 * The day an INSTANT falls on in `timeZone` ("UTC", an IANA zone), or on the
 * device's own calendar when omitted.
 */
export function formatDayAt(at: number | Date, timeZone?: string, opts?: DayFormat): string {
  const date = typeof at === "number" ? new Date(at) : at
  if (!Number.isFinite(date.getTime())) return ""
  if (!timeZone) return formatDayParts(date.getFullYear(), date.getMonth(), date.getDate(), opts)
  if (timeZone === "UTC") return formatDayParts(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), opts)
  let fmt = zoneDay.get(timeZone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" })
    zoneDay.set(timeZone, fmt)
  }
  let y = 0, m = 0, d = 0
  for (const p of fmt.formatToParts(date)) {
    if (p.type === "year") y = Number(p.value)
    else if (p.type === "month") m = Number(p.value)
    else if (p.type === "day") d = Number(p.value)
  }
  return formatDayParts(y, m - 1, d, opts)
}
const zoneDay = new Map<string, Intl.DateTimeFormat>()

const CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })

/** A moment something HAPPENED on this device — signed, deleted, noted:
 *  `Fri, 27 Nov 26 14:05`, in the device's own clock. */
export function formatStamp(at: number | string | Date): string {
  const date = at instanceof Date ? at : new Date(at)
  if (!Number.isFinite(date.getTime())) return ""
  return `${formatDayAt(date)} ${CLOCK.format(date)}`
}

/** "16 Apr", "16 Apr 25" where it is not this year's. */
export function formatYMDShort(ymd: string): string {
  return formatDay(ymd, { weekday: false, year: "other" })
}

/** "Thu, 16 Apr 26" */
export function formatYMDMedium(ymd: string): string {
  return formatDay(ymd)
}

/**
 * `useDayKey()`'s key at an instant: "YYYY-MM-DD|YYYY-MM-DD", the device's
 * local date then the UTC date, ZERO-PADDED. Every reader compares the halves
 * as strings against a stored "YYYY-MM-DD", so an unpadded "2026-12-3" sorted
 * after "2026-12-22": for the first nine days of every month the 10th–29th
 * read as past, and the logbook called a whole roster "not logged".
 */
export function dayKeyOfDate(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0")
  const local = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
  const utc = `${now.getUTCFullYear()}-${p(now.getUTCMonth() + 1)}-${p(now.getUTCDate())}`
  return `${local}|${utc}`
}

/**
 * The UTC midnight of a "YYYY-MM-DD", in ms — `Date.parse(\`${ymd}T00:00:00Z\`)`
 * without the string parse. The duty pipeline turns every duty's date into a
 * day number inside loops over the whole roster (each rolling window, each
 * day ahead), and parsing an ISO string there was ~130ms of a cold start at a
 * 4× throttle. Anything not in that exact form goes through `Date.parse`, so
 * the answer (NaN included) is always the same as before.
 */
export function utcMidnightMs(ymd: string): number {
  if (ymd.length === 10 && ymd.charCodeAt(4) === 45 && ymd.charCodeAt(7) === 45) {
    let y = 0, m = 0, d = 0, ok = true
    for (let i = 0; i < 10; i++) {
      if (i === 4 || i === 7) continue
      const c = ymd.charCodeAt(i) - 48
      if (c < 0 || c > 9) { ok = false; break }
      if (i < 4) y = y * 10 + c
      else if (i < 7) m = m * 10 + c
      else d = d * 10 + c
    }
    // Date.UTC rolls an impossible date over (Feb 30) where the string parse
    // answers NaN; leave those to the parse.
    if (ok && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m)) return Date.UTC(y, m - 1, d)
  }
  return Date.parse(`${ymd}T00:00:00Z`)
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31
}

/** The UTC "YYYY-MM-DD" half of a `useDayKey()` key ("" before it is known). */
export function utcDayOfKey(dayKey: string): string {
  return dayKey.split("|")[1] ?? ""
}

/**
 * Is a stored "YYYY-MM-DD" (UTC) date today, or a day either side of it?
 *
 * `dayKey` is `useDayKey()`'s "local|utc" key, so a caller re-renders when the
 * date turns without reading the clock in render. An unreadable date or key
 * answers true: the caller is deciding whether to OFFER something, and a blank
 * new flight must not lose the offer.
 */
export function isWithinADayOfToday(ymd: string | undefined, dayKey: string): boolean {
  const utc = dayKey.split("|")[1]
  if (!ymd || !utc) return true
  const [y, m, d] = utc.split("-").map(Number)
  const [fy, fm, fd] = ymd.split("-").map(Number)
  if (![y, m, d, fy, fm, fd].every(Number.isFinite)) return true
  return Math.abs(Date.UTC(fy, fm - 1, fd) - Date.UTC(y, m - 1, d)) <= 86_400_000
}
