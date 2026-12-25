/**
 * Classify roster-vs-logbook field changes as safe (auto-apply) or critical
 * (consult the user). Used by the reconciler to split past-flight updates
 * into `update_safe` vs `update_consult` operations.
 */

import type { FlightLog } from "../../../types/entities/flight.types";
import type { FieldDiff, EditReason } from "./reconciler";
import { normalize } from "../parsers/shared/name-normalize";

export type UpdateClassification =
  | "update_safe"
  | "update_consult"
  | "edited_conflict";

const SAFE_FIELDS = new Set<keyof FlightLog>([
  "picName",
  "picId",
  "sicName",
  "sicId",
  "additionalCrew",
  "cabinCrew",
  "flightNumber",
  "departureIcao",
  "arrivalIcao",
  "departureTimezone",
  "arrivalTimezone",
  // OOOI + the times derived from them. The company's ACARS-recorded out/off/
  // on/in IS the record of when the aircraft moved — it is not a matter of
  // opinion, so a report that disagrees is simply more accurate than what is
  // stored and applies without asking. (Anything the user typed themselves is
  // still protected: `detectEditReasons` routes those to `edited_conflict`
  // before this classification runs.)
  "outTime",
  "inTime",
  "offTime",
  "onTime",
  "scheduledOut",
  "scheduledIn",
  // The UTC date of that OUT: moves with it across midnight.
  "date",
  // The duty's report as the company recorded it (a delay notified at the
  // place of rest moves it) — the record of when the duty began.
  "reportTime",
  "blockTime",
  "flightTime",
]);

const CRITICAL_FIELDS = new Set<keyof FlightLog>([
  "departureIata",
  "arrivalIata",
  "aircraftReg",
  "aircraftType",
  // The pilot's own account of the sector. The company's figure is a claim to
  // compare against, not a correction — every difference on these is recorded
  // as a discrepancy for the licence record, whichever way the user decides.
  "pilotRole",
  "pilotFlying",
  "dayTakeoffs",
  "nightTakeoffs",
  "dayLandings",
  "nightLandings",
  "nightTime",
  "dayTime",
  "picTime",
  "sicTime",
  "picusTime",
]);

/**
 * Fields whose user-vs-company difference is kept on the record permanently
 * (as a `Discrepancy`) rather than resolved and forgotten — they are what a
 * licence submission is checked against.
 */
export const TRACKED_FIELDS = new Set<string>([
  "pilotFlying",
  "pilotRole",
  "dayTakeoffs",
  "nightTakeoffs",
  "dayLandings",
  "nightLandings",
]);

const TODAY_UTC_FN = () => {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
};

/**
 * A single field-change is "safe" when:
 *   - it's in SAFE_FIELDS, OR
 *   - it's a critical field where the existing value is empty (enrichment), OR
 *   - it's a PIC name where the existing is the 20-char truncated form and the
 *     incoming full name's normalized prefix matches.
 */
export function isSafeChange(
  change: FieldDiff,
  flight: FlightLog
): boolean {
  const field = change.field as keyof FlightLog;

  if (SAFE_FIELDS.has(field)) return true;

  // Critical field but the existing slot is empty — this is enrichment, not
  // a conflict.
  if (CRITICAL_FIELDS.has(field) && (!change.from || change.from === "")) {
    return true;
  }

  // Logbook PIC truncation upgrade: existing = "Muhammad Farhan Bin "
  // (length 20), incoming = "Muhammad Farhan Bin Abdul Latiff".
  if (field === "picName") {
    const fromTrimmed = change.from?.trim() ?? "";
    const toTrimmed = change.to?.trim() ?? "";
    const fromNorm = normalize(fromTrimmed);
    const toNorm = normalize(toTrimmed);
    if (
      fromTrimmed.length <= 20 &&
      toNorm.length > fromNorm.length &&
      toNorm.startsWith(fromNorm)
    ) {
      return true;
    }
  }

  return false;
}

/** A blank taking a value; and the date, where it follows an OUT that was blank. */
function fillsBlank(change: FieldDiff, all: readonly FieldDiff[]): boolean {
  if (change.field === "date") return all.some((c) => c.field === "outTime" && !c.from);
  return !change.from || change.from === "00:00";
}

export function classifyChanges(
  flight: FlightLog,
  changes: FieldDiff[],
  editReasons: EditReason[],
  todayUtc: string = TODAY_UTC_FN()
): UpdateClassification {
  // A signed or locked entry is closed, whatever its date.
  if (editReasons.includes("has_signature") || editReasons.includes("is_locked")) {
    return "edited_conflict";
  }

  // Not FLOWN yet: the plan is the company's, so its changes are safe — all but
  // the aeroplane. One already named is never replaced unasked, whoever put it
  // there (the owner, 23 Dec 2026). "Not flown" is the record's own times, not
  // the date alone: a sector flown and logged TODAY took every field of a
  // report without asking, the pilot's PF/PM and landings included.
  if (flight.date >= todayUtc && !flight.outTime && !flight.inTime) {
    return changes.some((c) => c.field === "aircraftReg" && !!c.from) ? "update_consult" : "update_safe";
  }


  // Only what the record has NOT got: a flight the pilot wrote a remark on
  // before logging its times is no conflict with a report that brings them.
  // It waited in the review, unticked, and went unlogged if nobody looked.
  if (changes.every((c) => fillsBlank(c, changes) && isSafeChange(c, flight))) {
    return "update_safe";
  }

  // Flown, and the pilot has worked on it (remarks, their own figures).
  if (editReasons.length > 0) {
    return "edited_conflict";
  }

  // Flown, untouched since the import: split by field bucket.
  const hasCritical = changes.some((c) => !isSafeChange(c, flight));
  return hasCritical ? "update_consult" : "update_safe";
}
