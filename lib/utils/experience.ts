/**
 * EXPERIENCE — a whole career in the shapes a licence form, an airline
 * application or an insurer asks for it: total time by what the pilot did, the
 * conditions, each type, the last twelve months; takeoffs and landings;
 * PIC-under-supervision hours that still need the captain's signature. PURE.
 *
 * The Summary answers "what did this period come to". This has no period: it
 * is the total carried forward, so it also takes the hours flown BEFORE this
 * logbook (`BroughtForward`), which the pilot enters once per type — the line
 * at the top of a new paper logbook.
 *
 * Every hour is BLOCK time, the clock the rest of the app adds up. A
 * positioning sector is nothing here, and a simulator session only its own
 * line.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import { getEntryType } from "@/lib/utils/entry-type"
import { isFlownFlight } from "@/lib/utils/flight-calculations"
import { TIME_CATEGORIES, type TimeField } from "@/lib/utils/logbook-rules"
import { hhmmToMinutes } from "@/lib/utils/time"

/** Hours held: block, every logbook category, and simulator sessions. */
export type HourField = "block" | "sim" | TimeField
export const COUNT_FIELDS = ["sectors", "dayTakeoffs", "nightTakeoffs", "dayLandings", "nightLandings", "autolands"] as const
export type CountField = (typeof COUNT_FIELDS)[number]

export const HOUR_FIELDS: readonly HourField[] = ["block", ...TIME_CATEGORIES.map((c) => c.field as TimeField), "sim"]

export type Hours = Record<HourField, number>
export type Counts = Record<CountField, number>
export interface Sum {
  hours: Hours
  counts: Counts
}

/**
 * Hours flown before the first flight in this logbook, on one type (or on all
 * of them together, with no type). Stored whole in the synced settings
 * (`experienceBefore`), minutes and counts, only what was entered.
 */
export interface BroughtForward {
  id: string
  /** ICAO designator, "" for every type together. */
  type: string
  /** The last day the figures cover, "" when not said. */
  until: string
  hours: Partial<Hours>
  counts: Partial<Counts>
}

export interface TypeExperience extends Sum {
  type: string
  /** Block in the last twelve months. */
  recentBlock: number
  /** The last day flown on it in this logbook. */
  last: string | null
}

export interface UnsignedGroup {
  /** The captain who certifies them; "" where the flight names nobody. */
  picName: string
  picId: string
  minutes: number
  flights: FlightLog[]
}

export interface PeriodExperience {
  /** "2026", or "2026-12". */
  span: string
  block: number
  sectors: number
  landings: number
}

export interface Experience {
  /** This logbook by calendar year, the newest first, each with the months flown in it. */
  years: (PeriodExperience & { months: PeriodExperience[] })[]
  total: Sum
  /** In this logbook alone; the rest was brought forward. */
  logged: Sum
  before: Sum
  /** The same, over the last twelve months of this logbook. */
  year: Sum
  recent: { label: string; block: number; landings: number }[]
  types: TypeExperience[]
  /** PIC under supervision in this logbook, by whether the captain has signed for it. */
  supervised: { certified: number; unsigned: number; groups: UnsignedGroup[] }
  /** The approaches logged on flights of this logbook, by type, most flown first. */
  approaches: { type: string; total: number; year: number; last: string }[]
  lastAutoland: string | null
  lastLanding: string | null
}

export function emptySum(): Sum {
  return {
    hours: Object.fromEntries(HOUR_FIELDS.map((f) => [f, 0])) as Hours,
    counts: Object.fromEntries(COUNT_FIELDS.map((f) => [f, 0])) as Counts,
  }
}

export function addSum(into: Sum, from: { hours: Partial<Hours>; counts: Partial<Counts> }): void {
  for (const f of HOUR_FIELDS) into.hours[f] += from.hours[f] ?? 0
  for (const f of COUNT_FIELDS) into.counts[f] += from.counts[f] ?? 0
}

export const landingsOf = (c: Partial<Counts>): number => (c.dayLandings ?? 0) + (c.nightLandings ?? 0)

/**
 * Signed by someone who can certify it: the captain, or the instructor or
 * examiner on the flight. The co-pilot's own signature certifies nothing, nor
 * a relief pilot's.
 */
export function isCertified(f: Pick<FlightLog, "signature">): boolean {
  const s = f.signature
  if (!s) return false
  const role = (s.signerRole ?? "").toLowerCase()
  return role !== "sic" && role !== "student" && role !== "relief"
}

/**
 * This captain's sectors still to sign: flown as PIC under supervision with
 * them, no signature on it, not locked — newest first. By their crew card,
 * else by name. One whose times are only tracked is not logged yet.
 */
export function unsignedWith(flights: readonly FlightLog[], captain: { personId: string | null; name: string }): UnsignedGroup | null {
  const name = captain.name.trim().toUpperCase()
  const mine = flights
    .filter(
      (f) =>
        f.deletedAt == null &&
        !f.signature &&
        !f.isLocked &&
        !(f as { provisional?: unknown }).provisional &&
        getEntryType(f) === "flight" &&
        isFlownFlight(f) &&
        hhmmToMinutes(f.picusTime || "") > 0 &&
        (captain.personId && f.picId ? f.picId === captain.personId : !!name && (f.picName || "").trim().toUpperCase() === name),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || (b.outTime || "").localeCompare(a.outTime || ""))
  if (mine.length === 0) return null
  return { picName: captain.name, picId: captain.personId ?? "", minutes: mine.reduce((n, f) => n + hhmmToMinutes(f.picusTime), 0), flights: mine }
}

const shiftDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The day `months` before `day`, on the last of a shorter month: 31 Aug less 6 is 28 Feb. */
export function monthsBefore(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number)
  const first = new Date(Date.UTC(y, m - 1 - months, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`
}

/** What one flown entry adds; null for an entry that adds nothing. */
export function entrySum(f: FlightLog): Sum | null {
  const kind = getEntryType(f)
  const sum = emptySum()
  if (kind === "simulator") {
    sum.hours.sim = hhmmToMinutes(f.simulatedInstrumentTime)
    return sum.hours.sim > 0 ? sum : null
  }
  if (kind !== "flight" || !isFlownFlight(f)) return null
  sum.hours.block = hhmmToMinutes(f.blockTime)
  for (const c of TIME_CATEGORIES) sum.hours[c.field as TimeField] = hhmmToMinutes(f[c.field] as string | undefined)
  sum.counts.sectors = 1
  for (const k of COUNT_FIELDS) if (k !== "sectors") sum.counts[k] = f[k] ?? 0
  return sum
}

/**
 * `typeOf` names a flight's type as the rest of the app does
 * (`aircraftTypeResolver`); `today` is the UTC day the windows end on.
 */
export function experienceOf(
  flights: readonly FlightLog[],
  before: readonly BroughtForward[],
  today: string,
  typeOf: (f: FlightLog) => string,
  /** The day a flight is SAID to be on (`shownDay`); what it counts toward is its UTC date. */
  dayOf: (f: FlightLog) => string = (f) => f.date,
): Experience {
  const logged = emptySum()
  const year = emptySum()
  const brought = emptySum()
  const yearFrom = monthsBefore(today, 12)
  const windows = [
    { label: "28 Days", from: shiftDays(today, -28) },
    { label: "90 Days", from: shiftDays(today, -90) },
    { label: "6 Months", from: monthsBefore(today, 6) },
    { label: "12 Months", from: yearFrom },
  ].map((w) => ({ ...w, block: 0, landings: 0 }))
  const types = new Map<string, TypeExperience>()
  const typeRow = (type: string) => {
    let t = types.get(type)
    if (!t) types.set(type, (t = { type, ...emptySum(), recentBlock: 0, last: null }))
    return t
  }
  // By type however it is spelled ("Visual", LogTen's "VISUAL").
  const approaches = new Map<string, Experience["approaches"][number]>()
  const groups = new Map<string, UnsignedGroup>()
  const spans = new Map<string, PeriodExperience>()
  const addTo = (span: string, block: number, landings: number) => {
    let p = spans.get(span)
    if (!p) spans.set(span, (p = { span, block: 0, sectors: 0, landings: 0 }))
    p.block += block
    p.sectors++
    p.landings += landings
  }
  let certified = 0
  let unsigned = 0
  let lastAutoland: string | null = null
  let lastLanding: string | null = null
  const later = (a: string | null, b: string) => (a === null || b > a ? b : a)

  for (const f of flights) {
    if (f.deletedAt != null || !f.date) continue
    const sum = entrySum(f)
    if (!sum) continue
    addSum(logged, sum)
    const inYear = f.date > yearFrom && f.date <= today
    if (inYear) addSum(year, sum)
    if (sum.counts.sectors === 0) continue
    const landings = landingsOf(sum.counts)
    addTo(f.date.slice(0, 4), sum.hours.block, landings)
    addTo(f.date.slice(0, 7), sum.hours.block, landings)
    for (const w of windows) {
      if (f.date <= w.from || f.date > today) continue
      w.block += sum.hours.block
      w.landings += landings
    }
    for (const { type } of f.approaches ?? []) {
      if (!type) continue
      const key = type.toUpperCase()
      let a = approaches.get(key)
      if (!a) approaches.set(key, (a = { type, total: 0, year: 0, last: dayOf(f) }))
      a.total++
      if (inYear) a.year++
      a.last = later(a.last, dayOf(f))
    }
    if (landings > 0) lastLanding = later(lastLanding, f.date)
    if (sum.counts.autolands > 0) lastAutoland = later(lastAutoland, dayOf(f))
    const type = typeOf(f)
    if (type) {
      const t = typeRow(type)
      addSum(t, sum)
      if (inYear) t.recentBlock += sum.hours.block
      t.last = later(t.last, dayOf(f))
    }
    const picus = sum.hours.picusTime
    if (picus > 0) {
      if (isCertified(f)) certified += picus
      else {
        unsigned += picus
        const named = f.picName && f.picName !== "Self" ? f.picName : ""
        const key = named ? f.picId || named : ""
        let g = groups.get(key)
        if (!g) groups.set(key, (g = { picName: named, picId: named ? f.picId || "" : "", minutes: 0, flights: [] }))
        g.minutes += picus
        g.flights.push(f)
      }
    }
  }
  for (const b of before) {
    addSum(brought, b)
    if (b.type) addSum(typeRow(b.type), b)
  }
  const total = emptySum()
  addSum(total, logged)
  addSum(total, brought)
  for (const g of groups.values()) g.flights.sort((a, b) => b.date.localeCompare(a.date) || (b.outTime || "").localeCompare(a.outTime || ""))
  const newest = [...spans.values()].sort((a, b) => b.span.localeCompare(a.span))
  return {
    years: newest.filter((p) => p.span.length === 4).map((y) => ({ ...y, months: newest.filter((p) => p.span.length === 7 && p.span.startsWith(y.span)) })),
    total,
    logged,
    before: brought,
    year,
    recent: windows.map(({ label, block, landings }) => ({ label, block, landings })),
    types: [...types.values()].sort((a, b) => b.hours.block - a.hours.block || a.type.localeCompare(b.type)),
    supervised: { certified, unsigned, groups: [...groups.values()].sort((a, b) => b.minutes - a.minutes) },
    approaches: [...approaches.values()].sort((a, b) => b.total - a.total || a.type.localeCompare(b.type)),
    lastAutoland,
    lastLanding,
  }
}

/**
 * Flights of this logbook that an entry's own dates already cover: they would
 * be counted twice, once each way. The page says so; which of the two is right
 * is the pilot's to know.
 */
export function overlapOf(entry: Pick<BroughtForward, "type" | "until">, flights: readonly FlightLog[], typeOf: (f: FlightLog) => string): number {
  if (!entry.until) return 0
  let n = 0
  for (const f of flights) {
    if (f.deletedAt != null || !f.date || f.date > entry.until || getEntryType(f) !== "flight" || !isFlownFlight(f)) continue
    if (!entry.type || typeOf(f) === entry.type) n++
  }
  return n
}

/**
 * Hours as a pilot writes them off a paper logbook — "3200", "3,200:30",
 * "3200.5" — as minutes. Null when it is none of those.
 */
export function parseHours(text: string): number | null {
  const t = text.trim().replace(/[,\s]/g, "")
  if (!t) return 0
  const clock = /^(\d+):([0-5]\d)$/.exec(t)
  if (clock) return Number(clock[1]) * 60 + Number(clock[2])
  return /^\d+(\.\d+)?$/.test(t) ? Math.round(Number(t) * 60) : null
}

/** A stored value read back as entries: anything malformed is left out rather than added up. */
export function readBroughtForward(value: unknown): BroughtForward[] {
  if (!Array.isArray(value)) return []
  const numbers = (o: unknown, keys: readonly string[]) =>
    Object.fromEntries(
      keys.flatMap((k) => {
        const v = o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined
        return typeof v === "number" && Number.isFinite(v) && v > 0 ? [[k, v]] : []
      }),
    )
  return value.flatMap((e): BroughtForward[] => {
    if (!e || typeof e !== "object" || typeof (e as BroughtForward).id !== "string") return []
    const b = e as BroughtForward
    return [
      {
        id: b.id,
        type: typeof b.type === "string" ? b.type.toUpperCase() : "",
        until: typeof b.until === "string" ? b.until : "",
        hours: numbers(b.hours, HOUR_FIELDS),
        counts: numbers(b.counts, COUNT_FIELDS),
      },
    ]
  })
}
