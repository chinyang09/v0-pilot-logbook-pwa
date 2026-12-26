/**
 * OUT, OFF, ON and IN stamped NOW from the Flight Deck (the owner, Dec 2026,
 * after the first-time-pilot audit: "the now buttons"). On the day the deck is
 * where the pilot is when the doors close, and logging a time meant opening
 * the full form. PURE: which times a leg can take, and the patch a tap writes.
 *
 * The rules are the tracked times' (`tracked-times.ts`), for the same reason:
 * a time the pilot entered is never written over, and a signed or locked
 * flight, a simulator session and a binned flight take nothing. A filled time
 * is corrected in the form, not by a second tap.
 */
import type { FlightLog } from "@/types/entities/flight.types"
import { isPositioningEntry, isSimulatorEntry } from "./entry-type"

export const OOOI_FIELDS = ["outTime", "offTime", "onTime", "inTime"] as const
export type OooiField = (typeof OOOI_FIELDS)[number]
export const OOOI_LABEL: Record<OooiField, string> = { outTime: "OUT", offTime: "OFF", onTime: "ON", inTime: "IN" }

type Stampable = Pick<FlightLog, OooiField | "date" | "deletedAt" | "isLocked" | "signature" | "entryType" | "isSimulator">

const blank = (v: string | undefined) => !v || !v.trim()

/** The UTC clock time of `ms`, as the logbook keeps a time ("04:35"). */
export function utcHHMM(ms: number): string {
  return new Date(ms).toISOString().slice(11, 16)
}

/** The leg can be stamped at all: live, not signed or locked, not a simulator. */
export function canStampNow(f: Stampable): boolean {
  return f.deletedAt == null && !f.isLocked && !f.signature && !isSimulatorEntry(f)
}

/** The times this leg shows: all four, or OUT and IN for a positioning sector (no wheels times). */
export function oooiFieldsFor(f: Stampable): readonly OooiField[] {
  return isPositioningEntry(f) ? (["outTime", "inTime"] as const) : OOOI_FIELDS
}

/** The time a tap would most likely mean: the first blank one, in order, that a source does not have already (`past`). */
export function nextOooi(f: Stampable, past: (k: OooiField) => boolean = () => false): OooiField | null {
  return oooiFieldsFor(f).find((k) => blank(f[k]) && !past(k)) ?? null
}

/** What a tap on `field` at `nowMs` writes, or null where it may write nothing. */
export function nowStampPatch(f: Stampable, field: OooiField, nowMs: number): Partial<FlightLog> | null {
  if (!canStampNow(f) || !oooiFieldsFor(f).includes(field) || !blank(f[field])) return null
  // An OUT stamped now IS now: the flight is keyed on today's UTC date. Left to
  // the store's rule (`dateForOut`, which has only a clock time and the
  // schedule to go on) a return leg with no schedule stayed on the day before,
  // and one off blocks a day late stayed on the day it was planned for.
  if (field === "outTime") return { outTime: utcHHMM(nowMs), date: new Date(nowMs).toISOString().slice(0, 10) }
  return { [field]: utcHHMM(nowMs) }
}

/**
 * What puts the leg back as it was before a stamp: the time blank again, and
 * its date — an OUT moves a flight to the UTC date of its OUT, and naming the
 * date keeps the store's rule (`outDatePatch`) from running on the way back.
 */
export function undoStampPatch(before: Stampable, field: OooiField): Partial<FlightLog> {
  return { [field]: before[field] ?? "", date: before.date }
}
