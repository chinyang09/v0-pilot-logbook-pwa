/**
 * A flight's TRACKED times, held back until the pilot confirms them (the
 * owner, 22 Dec 2026: "fr24 timings should not be automatically keyed in or
 * rather it can be but 'muted' … only after confirmation or change will the
 * timings official enter the flight form").
 *
 * They used to be WRITTEN into the flight's blank OUT, OFF, ON and IN once the
 * flight had arrived (Nov 2026), so the duty closed and rest counted. That
 * also put a source's times into the logbook as if logged: the hours, the
 * night, every export took them, and the form's photo row never showed
 * because nothing was missing. Now:
 *
 * | | Rule |
 * |---|---|
 * | asked | a live flight or positioning sector with a flight number, no IN, no tracked IN yet, not signed or locked, due in (its scheduled IN) and no more than `TRACKED_REACH_MS` ago |
 * | stored | `trackedTimes` ONLY — all four times the page gives (the pilot's own included, for the check below), the UTC date of the OUT, which were ESTIMATES. The flight's own OUT / OFF / ON / IN are never touched (the aeroplane's registration still fills a blank) |
 * | in force | the Flight Deck and the FDP see a flight with tracked times as CLOSED: `withProvisionalTimes` lays them into its blank times (and its block and flight time) for those two only — the logbook, totals and exports read the record as logged |
 * | official | a photo read the pilot confirms, the form's Confirm (`confirmTrackedPatch`), or times typed in. Confirming stamps `confirmedAt`, which ends every mark |
 * | the check | a time the pilot logged `TRACKED_AUDIT_MIN` or more from the tracked one is said on its row — a wrong photo read, a day out, a slip of the thumb |
 */

import type { FlightLog } from "@/types/entities/flight.types"
import { hasArrived, type FlightTimesRecord } from "@/lib/lookup/flightstats"
import { scheduledInMs, scheduledOutMs } from "@/lib/utils/flight-day"
import { isSimulatorEntry } from "@/lib/utils/entry-type"

/**
 * How far back a flight is asked about: the tracking page's log reaches about
 * twelve days (the status page three, `flight/times` asks whichever reaches).
 */
export const TRACKED_REACH_MS = 12 * 86_400_000
/** Not asked before the flight is due in, less this. */
export const TRACKED_EARLIEST_BEFORE_IN_MS = 30 * 60_000
/** A page's OUT earlier than this before the schedule is another flight. */
const TRACKED_EARLY_OUT_MIN = 120
const MAX_BLOCK_MS = 20 * 3600_000

export type TrackedField = "outTime" | "offTime" | "onTime" | "inTime"
export const TRACKED_FIELDS: readonly TrackedField[] = ["outTime", "offTime", "onTime", "inTime"]

/** What tracking wrote onto a flight: the times, as written, and when; `estimated` the ones that were estimates. */
export interface TrackedTimes {
  at: number
  outTime?: string
  offTime?: string
  onTime?: string
  inTime?: string
  estimated?: TrackedField[]
  /** The UTC date of the tracked OUT — the date the flight is keyed on once confirmed. */
  date?: string
  /** When the pilot confirmed them (photo, Confirm, or their own times): no more marks. */
  confirmedAt?: number
}

/** A logged time this far (minutes) from the tracked one is said on its row. */
export const TRACKED_AUDIT_MIN = 60

const blank = (t?: string | null) => !t || !/^\d{1,2}:\d{2}$/.test(t)
const hhmm = (iso: string) => iso.slice(11, 16)

/** The flight's scheduled OUT instant — its schedule, else its own OUT. */
function plannedOutMs(f: FlightLog): number | null {
  return scheduledOutMs(f) ?? (blank(f.outTime) ? null : Date.parse(`${f.date}T${f.outTime}:00Z`))
}

/**
 * Should this flight's times be asked for at `nowMs`? A flight or positioning
 * sector (not a simulator), with a flight number, a schedule, no IN and no
 * tracked IN, not signed or locked, due in, and inside the page's reach.
 */
export function wantsTrackedTimes(f: FlightLog, nowMs: number): boolean {
  if (f.deletedAt || isSimulatorEntry(f) || f.signature || f.isLocked) return false
  if (!blank(f.inTime) || !(f.flightNumber || "").trim()) return false
  // Its arrival is already held (muted): nothing more to ask.
  if (!blank(f.trackedTimes?.inTime)) return false
  const out = plannedOutMs(f)
  if (out === null) return false
  const due = scheduledInMs(f) ?? out + 30 * 60_000
  return nowMs >= due - TRACKED_EARLIEST_BEFORE_IN_MS && nowMs - out <= TRACKED_REACH_MS
}

/**
 * The question the door is asked for this flight: its UTC date and scheduled
 * OUT, its departure, that airport's offset, and its airline's ICAO
 * designator (`icao`, the tracking page's callsign) where known.
 */
export function trackedTimesQuery(
  f: FlightLog,
  icao?: string,
): { number: string; date: string; out: string; dep: string; tz?: number; icao?: string } | null {
  const out = plannedOutMs(f)
  if (out === null) return null
  const iso = new Date(out).toISOString()
  const tz = Number.isFinite(f.departureTimezone) && f.departureTimezone !== 0 ? Math.round(f.departureTimezone * 60) : undefined
  return { number: f.flightNumber.trim(), date: iso.slice(0, 10), out: hhmm(iso), dep: f.departureIata || f.departureIcao || "", tz, icao: icao || undefined }
}

const sameEnd = (mine: { iata?: string; icao?: string }, iata: string, icao: string) => {
  const a = (mine.iata || "").toUpperCase()
  const b = (mine.icao || "").toUpperCase()
  if (!a && !b) return true
  return (!!a && a === iata.toUpperCase()) || (!!b && !!icao && b === icao.toUpperCase())
}

/**
 * What to store on `f` from the page's record — null when nothing may be:
 * the flight has not arrived, it is another leg, or the times are not
 * plausibly this flight's. The times go into `trackedTimes` only (muted);
 * the flight's own OUT / OFF / ON / IN are left as the pilot has them.
 */
export function trackedTimesPatch(f: FlightLog, r: FlightTimesRecord, nowMs: number): Partial<FlightLog> | null {
  if (!hasArrived(r) || !r.out || !r.in) return null
  if (!sameEnd({ iata: f.departureIata, icao: f.departureIcao }, r.departure, r.departureIcao)) return null
  if (!sameEnd({ iata: f.arrivalIata, icao: f.arrivalIcao }, r.arrival, r.arrivalIcao)) return null
  const outMs = Date.parse(r.out)
  const inMs = Date.parse(r.in)
  if (!(inMs > outMs) || inMs - outMs > MAX_BLOCK_MS) return null
  const planned = plannedOutMs(f)
  if (planned !== null && (outMs < planned - TRACKED_EARLY_OUT_MIN * 60_000 || outMs > planned + 22 * 3600_000)) return null

  const instants: Record<TrackedField, string | null> = { outTime: r.out, offTime: r.off, onTime: r.on, inTime: r.in }
  // OFF and ON only where they lie between OUT and IN.
  for (const k of ["offTime", "onTime"] as const) {
    const at = instants[k] ? Date.parse(instants[k]!) : NaN
    if (!(at >= outMs && at <= inMs)) instants[k] = null
  }
  const tracked: TrackedTimes = { at: nowMs, date: r.out.slice(0, 10) }
  const estimated: TrackedField[] = []
  const estimate: Partial<Record<TrackedField, boolean>> = { outTime: r.derived.includes("out"), inTime: r.derived.includes("in") }
  for (const k of TRACKED_FIELDS) {
    const iso = instants[k]
    if (!iso) continue
    tracked[k] = hhmm(iso)
    if (estimate[k]) estimated.push(k)
  }
  if (estimated.length) tracked.estimated = estimated
  const patch: Partial<FlightLog> = { trackedTimes: tracked }
  if (!(f.aircraftReg || "").trim() && r.registration) patch.aircraftReg = r.registration
  return patch
}

/**
 * How each time stands against tracking, for the form's rows:
 *
 * | | |
 * |---|---|
 * | `pending` | the pilot's time is blank and a tracked one is held — shown muted, in force on the Flight Deck and the FDP, not logged |
 * | `tracked` / `estimated` | the time equals the tracked one and was never confirmed (a flight written before Dec 2026, or typed to match) |
 *
 * Once confirmed (`confirmedAt`), only a time the pilot has since cleared.
 */
export type TrackedState = { state: "pending" | "unconfirmed"; kind: "tracked" | "estimated"; value: string }

export function trackedStateOf(f: Pick<FlightLog, TrackedField | "trackedTimes">): Map<TrackedField, TrackedState> {
  const t = f.trackedTimes as TrackedTimes | undefined
  const out = new Map<TrackedField, TrackedState>()
  if (!t) return out
  for (const k of TRACKED_FIELDS) {
    const v = t[k]
    if (!v || blank(v)) continue
    const kind = t.estimated?.includes(k) ? "estimated" : "tracked"
    // A blank time always shows the held one, confirmed before or not: a time
    // the pilot clears after confirming is in force on the Flight Deck again
    // (`provisionalFlight`), so the form says so too — the two read alike.
    if (blank(f[k])) out.set(k, { state: "pending", kind, value: v })
    else if (!t.confirmedAt && f[k] === v) out.set(k, { state: "unconfirmed", kind, value: v })
  }
  return out
}

/** Back-compat: the times that still equal what tracking wrote, unconfirmed. */
export function trackedFieldsOf(f: Pick<FlightLog, TrackedField | "trackedTimes">): Map<TrackedField, "tracked" | "estimated"> {
  const out = new Map<TrackedField, "tracked" | "estimated">()
  for (const [k, s] of trackedStateOf(f)) if (s.state === "unconfirmed") out.set(k, s.kind)
  return out
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/**
 * How far the pilot's time lies from the tracked one, in minutes, the short
 * way round the clock — null when either is missing or they are within
 * `TRACKED_AUDIT_MIN`. Kept after confirming: it is a check on the times, not
 * a mark on the tracking.
 */
export function trackedGap(f: Pick<FlightLog, TrackedField | "trackedTimes">, k: TrackedField): { minutes: number; tracked: string } | null {
  const v = f[k]
  const t = (f.trackedTimes as TrackedTimes | undefined)?.[k]
  if (blank(v) || !t || blank(t)) return null
  const d = Math.abs(toMin(v!) - toMin(t))
  const minutes = Math.min(d, 1440 - d)
  return minutes >= TRACKED_AUDIT_MIN ? { minutes, tracked: t } : null
}

/**
 * The form's Confirm: every blank time takes its tracked value (the date the
 * tracked OUT's, when the OUT is one of them), and the tracking is marked
 * confirmed. Null when there is nothing to confirm.
 */
export function confirmTrackedPatch(f: Pick<FlightLog, TrackedField | "trackedTimes" | "date">, nowMs: number): Partial<FlightLog> | null {
  const t = f.trackedTimes as TrackedTimes | undefined
  if (!t) return null
  const patch: Partial<FlightLog> = {}
  for (const k of TRACKED_FIELDS) {
    if (blank(f[k]) && t[k] && !blank(t[k])) patch[k] = t[k]
  }
  if (t.confirmedAt && Object.keys(patch).length === 0) return null
  if (patch.outTime && t.date) patch.date = t.date
  patch.trackedTimes = { ...t, confirmedAt: nowMs }
  return patch
}

/** The tracking was confirmed — a confirmed read, by photo or by hand. */
export function markTrackedConfirmed(f: Pick<FlightLog, "trackedTimes">, nowMs: number): Partial<FlightLog> | null {
  const t = f.trackedTimes as TrackedTimes | undefined
  if (!t || t.confirmedAt) return null
  return { trackedTimes: { ...t, confirmedAt: nowMs } }
}

const spanHHMM = (a: string, b: string) => {
  let m = toMin(b) - toMin(a)
  if (m < 0) m += 1440
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
}
const zeroHHMM = (t?: string) => !t || /^0?0:00$/.test(t)

/**
 * The flight as the Flight Deck and the FDP see it: its BLANK times taken
 * from the tracked ones held back (not logged — the logbook reads the record),
 * with the date of the tracked OUT where the OUT is one of them, and a block
 * and flight time worked out where the record has none. `provisional` lists
 * the times laid in. The same flight back when there is nothing to lay in.
 */
export type ProvisionalFlight = FlightLog & { provisional?: TrackedField[] }

export function provisionalFlight(f: FlightLog): ProvisionalFlight {
  const t = f.trackedTimes as TrackedTimes | undefined
  if (!t || blank(t.inTime) || !blank(f.inTime) || f.deletedAt) return f
  const laid: TrackedField[] = []
  const next: ProvisionalFlight = { ...f }
  for (const k of TRACKED_FIELDS) {
    if (blank(f[k]) && t[k] && !blank(t[k])) {
      next[k] = t[k]!
      laid.push(k)
    }
  }
  if (!laid.length) return f
  if (laid.includes("outTime") && t.date) next.date = t.date
  if (zeroHHMM(f.blockTime) && !blank(next.outTime) && !blank(next.inTime)) next.blockTime = spanHHMM(next.outTime, next.inTime)
  if (zeroHHMM(f.flightTime) && !blank(next.offTime) && !blank(next.onTime)) next.flightTime = spanHHMM(next.offTime!, next.onTime!)
  next.provisional = laid
  return next
}

const provisionalCache = new WeakMap<readonly FlightLog[], ProvisionalFlight[]>()

/**
 * `provisionalFlight` over a list, the SAME array back for the same input (so
 * the Flight Deck's and the FDP's memos still key on identity), and the input
 * itself when no flight has anything to lay in.
 */
export function withProvisionalTimes(flights: readonly FlightLog[]): ProvisionalFlight[] {
  const hit = provisionalCache.get(flights)
  if (hit) return hit
  let changed = false
  const out = flights.map((f) => {
    const p = provisionalFlight(f)
    if (p !== f) changed = true
    return p
  })
  const value = changed ? out : (flights as ProvisionalFlight[])
  provisionalCache.set(flights, value)
  return value
}
