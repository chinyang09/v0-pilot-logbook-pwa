/**
 * Roster Reconciler
 *
 * Given parsed-and-normalized CSV/PDF sectors and the current set of flights
 * in IndexedDB, classify each into an operation:
 *
 *   - create            → no DB match; insert
 *   - skip_identical    → match found, all relevant fields already agree
 *   - skip_stale_report → existing flight was imported from a NEWER report
 *                         than this one — refuse to overwrite
 *   - update_safe       → match found, only safe-bucket fields differ OR
 *                         it's a future flight (auto-applied)
 *   - update_consult    → match found, ≥1 critical-bucket field differs and
 *                         the flight is a past flight without edits
 *                         (user opts in per-row in the review modal)
 *   - edited_conflict   → match found, fields differ, flight has user edits
 *                         (signature / remarks / manual overrides)
 *   - delete_missing    → DB flight inside report range with no match
 *   - skip_non_airline  → DB flight inside range but not a TR-prefixed flight
 *
 *   - update_conflict   → DEPRECATED alias kept for the existing modal/tests
 *                         until the v2 UI ships. Behaves identically to
 *                         update_consult.
 *
 * The reconciler performs NO DB writes. It only classifies. The executor
 * applies the user-approved subset.
 */

import { normalizeFlightNumber, sameFlightNumber } from "@/lib/utils/roster/flight-number"
import { pilotRemarks } from "@/lib/utils/remarks";
import type { AdditionalCrew, CabinCrewMember, FlightLog } from "../../../types/entities/flight.types";
import type { ScheduledCrewMember } from "@/types/entities/roster.types";
import { saysNoMore } from "@/lib/utils/parsers/shared/aircraft-type-map";
import { normalizeRegistration } from "@/lib/utils/string";
import { classifyChanges, fillsBlank, isSafeChange } from "./classification";
import { newestStamp, type ReportSource } from "./report-tracking";
import { pfRoleOn, reconcilePilotRole, settledRole } from "./pilot-role";
import { liveDecisions } from "./import-decisions";
import {
  assignByCost,
  endpointDelta,
  type ScoredPair,
} from "./match-assign";
import type { ImportDefaults } from "@/types/db/stores.types";
import { isSamePersonName } from "@/lib/utils/parsers/shared/name-normalize";
import { inferPilotFlying } from "@/lib/utils/flight-evidence";
import { isPositioningEntry } from "@/lib/utils/entry-type";
import { importedFlightNumber } from "@/lib/utils/flight-seed";
import { categoryState, isBlockFollowingField, isLandingAtNight, isReturnToRamp, isTakeoffAtNight, wheelsTimes } from "@/lib/utils/flight-calculations";
import { suggestToLdg } from "@/lib/utils/parsers/shared/to-ldg-suggestion";
import { scheduledOutMs } from "@/lib/utils/flight-day";
import { flightInstantMs } from "@/lib/airports/code-changes";

// ============================================================
// Public types
// ============================================================

export interface ParsedSector {
  /** UTC date of the OUT time in YYYY-MM-DD (post-normalization). */
  date: string;
  /** Flight number as written in CSV ("638" or "TR638"). */
  flightNumber: string;
  /** Aircraft type code (e.g., "32N", "32Q"). */
  aircraftType: string;
  departureIata: string;
  arrivalIata: string;
  /**
   * Optional ICAO codes resolved during sector normalization. The schedule
   * parser populates these from the airport DB lookup it already does for
   * timezone resolution, so the review modal can render airport codes
   * according to the user's display preference (ICAO / IATA / both).
   */
  departureIcao?: string;
  arrivalIcao?: string;
  /** UTC HH:MM. Present when CSV has scheduled times. */
  scheduledOut?: string;
  scheduledIn?: string;
  /** UTC HH:MM. Present when CSV row uses 'A' prefix (actuals). */
  actualOut?: string;
  actualIn?: string;
  /**
   * UTC HH:MM — the duty's REPORT as the company recorded it (the schedule
   * report's "Report times" column), on the duty's FIRST sector only. It
   * moves when a delay is notified before the crew leave their rest, so it is
   * what the duty actually began at (`FlightLog.reportTime`). Before midnight
   * UTC of the sector's date when it reads later than the OUT.
   */
  reportTime?: string;
  /** Line number in source CSV — for error reporting. */
  sourceLine: number;
  /**
   * The times on this sector could not be converted to UTC with confidence —
   * a Local Station report whose airport the lookup chain could not resolve,
   * so the offset fell back to zero.
   *
   * Set by the parser, read by `applyDefaultAcceptance`: an op built from an
   * uncertain sector is never auto-accepted, however safe its fields look. A
   * time that is silently a whole timezone out is precisely the change nobody
   * would think to review.
   */
  timesUncertain?: boolean;
  /** Still ahead on an older roster, on a day a newer one has spoken for (`markSuperseded`): never added unasked. */
  superseded?: boolean;
  /** Crew from the CSV row — CPT/PIC and FO. */
  crew?: ScheduledCrewMember[];
  /** The cabin crew the same row lists — onto the flight's `cabinCrew`, never a seat. */
  cabinCrew?: CabinCrewMember[];

  // ------------------------------------------------------------
  // Optional fields populated by the logbook parser / cross-hydration.
  // The executor reads these when present; the schedule-only path leaves
  // them undefined and the executor falls back to the original behavior.
  // ------------------------------------------------------------
  aircraftReg?: string;
  dayTakeoffs?: number;
  nightTakeoffs?: number;
  dayLandings?: number;
  nightLandings?: number;
  blockTime?: string;
  picRawName?: string;
  isUserPic?: boolean;
  picPersonnelId?: string;
  picResolvedName?: string;
  /** Logbook-derived: true when user logged any TO or LDG for this leg. */
  isPilotFlying?: boolean;
  remarks?: string;
  // Sun-position-derived suggestion for day/night TO/LDG classification.
  // Only populated when the parser computed a value that DIFFERS from the
  // PDF/CSV. The reconciler surfaces this in the diff note so the user
  // sees "logbook says day, sun says night — which is right?".
  suggestedDayTakeoffs?: number;
  suggestedNightTakeoffs?: number;
  suggestedDayLandings?: number;
  suggestedNightLandings?: number;
  /**
   * Pre-computed day/night context for the TO/LDG diff note. Carries the
   * out/in times in both UTC and local form plus the sun classification
   * at the dep + arr airports so the review modal can show the user WHY
   * the import value looks wrong (without each consumer having to redo
   * the airport + sun lookup itself).
   */
  toLdgContext?: {
    outUtc: string;
    inUtc: string;
    /** When the wheels left and met the ground, as the sun was asked (`wheelsTimes`): what the review marks. */
    offUtc?: string;
    onUtc?: string;
    dep?: { latitude: number; longitude: number };
    arr?: { latitude: number; longitude: number };
    depLocal?: string;       // e.g. "15:24"
    depTzOffset?: number;    // e.g. 7  (UTC+7)
    depSunStatus?: "day" | "night";
    /** UTC HH:MM of civil twilight crossings at the dep airport on `date`. */
    depSunriseUtc?: string | null;
    depSunsetUtc?: string | null;
    arrLocal?: string;
    arrTzOffset?: number;
    arrSunStatus?: "day" | "night";
    arrSunriseUtc?: string | null;
    arrSunsetUtc?: string | null;
  };
}

export interface FieldDiff {
  field: string;
  from: string;
  to: string;
  /**
   * Optional human-readable annotation rendered alongside the from→to
   * arrow in the review modal. Used to surface a sun-position-derived
   * suggestion next to a hand-entered TO/LDG value, etc.
   */
  note?: string;
  /**
   * For day/night takeoff + landing fields only: the value the COMPANY
   * recorded, when it disagrees with our own sun-position calculation.
   *
   * We trust our calculator (`to` carries the computed value); this field
   * exists purely so the review UI can flag "the company logged something
   * different" without burying the user in prose.
   */
  companyValue?: string;
  /**
   * The structured value to WRITE, for a field whose `to` is only its display
   * form — a crew list reads "Joe Chin Jia Hao (Relief Pilot)" in the review,
   * and is written as the list itself.
   */
  value?: unknown;
}

/**
 * A field change the user could apply now to reverse a decision they made on
 * an earlier import.
 *
 * - `take_report` — they declined this value before; taking it now follows the
 *   company after all.
 * - `restore_yours` — they accepted a change that overwrote their own entry;
 *   taking this puts their value back.
 */
export interface RevertOption extends FieldDiff {
  direction: "take_report" | "restore_yours";
  /** When the original decision was made, so the UI can say how long ago. */
  decidedAt: number;
}

/**
 * Remarks marker appended by the executor when the user has been asked
 * about (and made a decision on) TO/LDG values for a flight. The
 * reconciler treats this as "user already decided; do not re-flag" so
 * subsequent imports don't keep raising the same diff.
 */
export const TOLDG_DECISION_MARKER = "[TO/LDG decision recorded]";

function hasToLdgDecisionMarker(flight: FlightLog): boolean {
  // Structured field first; fall back to the legacy remarks marker so flights
  // imported before the field existed keep their recorded decision.
  if (flight.toLdgDecidedAt !== undefined) return true;
  return (flight.remarks || "").includes(TOLDG_DECISION_MARKER);
}

export type ReconcilerOperation =
  /**
   * `binned`: the pilot deleted this very flight (it is still in the Bin), so
   * adding it back is a question, never automatic — a sector binned because it
   * was cancelled used to come back with the next upload, unsaid.
   */
  | { kind: "create"; sector: ParsedSector; binned?: { id: string; deletedAt: number } }
  | { kind: "skip_identical"; flight: FlightLog; sector: ParsedSector }
  | {
      kind: "skip_stale_report";
      flight: FlightLog;
      sector: ParsedSector;
      existingGeneratedAt: number;
      reportGeneratedAt: number;
    }
  | {
      kind: "update_safe";
      flight: FlightLog;
      sector: ParsedSector;
      changes: FieldDiff[];
    }
  | {
      kind: "update_consult";
      flight: FlightLog;
      sector: ParsedSector;
      changes: FieldDiff[];
    }
  /**
   * @deprecated kept for the legacy review modal — same semantics as
   *             update_consult. New code should prefer update_consult.
   */
  | {
      kind: "update_conflict";
      flight: FlightLog;
      sector: ParsedSector;
      changes: FieldDiff[];
    }
  | {
      kind: "edited_conflict";
      flight: FlightLog;
      sector: ParsedSector;
      changes: FieldDiff[];
      editReasons: EditReason[];
    }
  /**
   * Nothing left to ask about — every difference on this flight is one the
   * user already answered. Carries those answers back as reversible options
   * so they can deliberately change their mind (the report's value was right
   * after all, or the value it overwrote should come back).
   *
   * Applied only if the user ticks it; ignoring it keeps the earlier decision.
   */
  | {
      kind: "skip_decided";
      flight: FlightLog;
      sector: ParsedSector;
      reverts: RevertOption[];
    }
  | {
      kind: "delete_missing";
      flight: FlightLog;
      reason: "missing_from_roster";
    }
  | { kind: "skip_non_airline"; flight: FlightLog };

export type EditReason =
  | "has_signature"
  | "is_locked"
  | "user_modified_after_sync"
  | "has_remarks"
  | "has_manual_overrides";

export interface ReconcileInput {
  /**
   * The pilot's airline designator ("TR"), which a bare report number ("288")
   * takes (`importedFlightNumber`). Omitted, a bare number stays bare.
   */
  airline?: string | null;
  sectors: ParsedSector[];
  existingFlights: FlightLog[];
  /** Flights in the Bin over the same dates — never matched, only recognised (`binnedCopyOf`). */
  binnedFlights?: readonly FlightLog[];
  csvDateRange: { start: string; end: string };
  /**
   * "Generated on..." footer of the report being imported (epoch ms).
   * When provided, the reconciler refuses to update flights already carrying a
   * strictly newer report of the SAME source.
   */
  reportGeneratedAt?: number | null;
  /**
   * Which stream this import came from. Schedule and logbook reports are
   * tracked independently, so a Jul-24 schedule is not "stale" merely because
   * a Jul-25 logbook was imported earlier.
   */
  reportSource?: ReportSource;
  /**
   * The newest schedule report read here, for a schedule import. A flight it
   * repeated unchanged keeps the stamp of the report that last changed it, so
   * one made in between passed for newer and put back what had been undone.
   */
  heard?: { generatedAt: number | null; range: { start: string; end: string } } | null;
  /** Per-stream stamps — set both for a cross-hydrated import. */
  scheduleGeneratedAt?: number | null;
  logbookGeneratedAt?: number | null;
  /**
   * Today's UTC date in YYYY-MM-DD. Defaulted from `new Date()`. Exposed
   * for tests so they can pin "today".
   */
  todayUtc?: string;
  /**
   * Logged-in user — used to resolve "Self" crew seats and to diff the
   * FULL crew (PIC + SIC) on updates, not just the logbook-derived PIC.
   * When omitted, crew diffing falls back to the logbook-resolved PIC only
   * (the legacy behavior the reconciler unit tests exercise).
   */
  currentUser?: CurrentUserCrew;
  /**
   * The user's convention for a non-PIC leg they flew (PICUS vs SIC), from
   * import settings. Used to keep `pilotRole` consistent when PF/PM flips.
   */
  nonPicPfRole?: ImportDefaults["nonPicPfRole"];
  /**
   * The pilot's PICUS check-out date (`Personnel.pfRoleFrom`). A leg flown
   * before it is SIC whatever `nonPicPfRole` says.
   */
  pfRoleFrom?: string | null;
  /**
   * Use legacy `update_conflict` op kind instead of the new
   * `update_safe` / `update_consult` split. Defaults to `true` so existing
   * callers (schedule import handler, v1 review modal, existing tests) keep
   * working without modification. The unified import flow explicitly sets
   * this to `false`.
   */
  useLegacyUpdateConflict?: boolean;
}

// ============================================================
// Constants
// ============================================================

const AIRLINE_FLIGHT_NUMBER_RE = /^TR\d+R?$/i;
const EDIT_DETECTION_BUFFER_MS = 60_000;

// ============================================================
// Crew assignment (shared between create-hydration and update-diff)
// ============================================================

/** Minimal current-user shape needed to resolve "Self" crew seats. */
export interface CurrentUserCrew {
  id: string;
  crewId?: string;
}

export interface SectorCrewAssignment {
  picId: string;
  picName: string;
  sicId: string;
  sicName: string;
  /** True when the logged-in user is the captain on this sector. */
  isSelfCPT: boolean;
  /** True when the logged-in user is the first officer on this sector. */
  isSelfFO: boolean;
  /**
   * Pilots beyond the two seats — an augmented crew's relief captain or
   * first officer — as "Relief Pilot" crew. Written on a CREATE; an update
   * does not diff the list yet.
   */
  additionalCrew: AdditionalCrew[];
}

/** "Joe Chin Jia Hao (Relief Pilot), …" — a crew list as the review reads it. */
export function describeCrewList(list: readonly AdditionalCrew[]): string {
  return list.map((c) => `${c.name} (${c.role})`).join(", ");
}

/** Two cabin lists the same people in the same roles, in order. */
export function sameCabinCrew(a: readonly CabinCrewMember[] | undefined, b: readonly CabinCrewMember[]): boolean {
  const x = a ?? []
  return x.length === b.length && x.every((m, i) => m.crewId === b[i].crewId && m.role === b[i].role && m.name === b[i].name)
}

/** "Tan Shi Yun (CL), …" — how the review reads a cabin crew list. */
function describeCabinCrew(list: readonly CabinCrewMember[]): string {
  return list.map((m) => `${m.name} (${m.role})`).join(", ")
}

/**
 * The flight's additional crew as this report has it, or null when nothing
 * differs. Every relief pilot it lists that the flight lacks is added; and
 * where it lists the whole flight crew (`complete`), a relief pilot it does
 * NOT list comes off (29 Dec 2026: a training pilot dropped from the owner's
 * TR134 stayed on it through every later report, unsaid). A member is the same
 * person by crew-card id, else by name; one in a SEAT is not added again. A
 * check airman, an observer and the like are the pilot's own: never touched.
 */
export function mergeReliefCrew(
  flight: Pick<FlightLog, "additionalCrew" | "picId" | "picName" | "sicId" | "sicName">,
  incoming: readonly AdditionalCrew[],
  complete = false
): AdditionalCrew[] | null {
  const existing = flight.additionalCrew ?? [];
  const same = (a: AdditionalCrew, c: AdditionalCrew) =>
    Boolean((c.id && a.id && c.id === a.id) || (a.name && c.name && isSamePersonName(a.name, c.name)));
  const kept = complete
    ? existing.filter((a) => a.role !== "Relief Pilot" || incoming.some((c) => same(a, c)))
    : existing;
  const aboard: AdditionalCrew[] = [
    ...existing,
    { id: flight.picId || undefined, name: flight.picName || "", role: "Other" },
    { id: flight.sicId || undefined, name: flight.sicName || "", role: "Other" },
  ];
  const added = incoming.filter((c) => c.name && !aboard.some((a) => same(a, c)));
  return added.length > 0 || kept.length < existing.length ? [...kept, ...added] : null;
}

/**
 * Resolve the PIC + SIC seats for a sector against the current user.
 *
 * This is the SINGLE source of truth for how a parsed sector's crew maps
 * onto a FlightLog's picId/picName/sicId/sicName. Both the executor
 * (create hydration) and the reconciler (update diff) call it so a freshly
 * created flight and a re-imported update resolve crew identically — that
 * idempotency is what stops the "crew only sticks if I delete the flight
 * first" bug (schedule re-imports never diffed SIC / non-PIC crew before).
 *
 * Schedule sectors carry `crew` (CPT/FO with full names + crewIds);
 * logbook-only sectors carry `picResolvedName` / `picPersonnelId` /
 * `isUserPic`. Either shape resolves here.
 */
export function deriveSectorCrew(
  sector: ParsedSector,
  currentUser: CurrentUserCrew
): SectorCrewAssignment {
  // An augmented crew lists more than one captain or first officer. The PIC
  // seat is the COMMANDER ("CPT - PIC - …"), else the first captain; the SIC
  // seat is this pilot when they are one of the first officers, else the
  // first. Taking the first of each blindly dropped a second-listed pilot
  // from their own flight. Every other pilot is a relief pilot.
  const isSelf = (c: { crewId: string }) => Boolean(currentUser.crewId && c.crewId === currentUser.crewId);
  const captains = sector.crew?.filter((c) => c.role === "CPT" || c.role === "PIC") ?? [];
  const fos = sector.crew?.filter((c) => c.role === "FO") ?? [];
  // A second officer is a cruise relief pilot: on the flight, never in a seat.
  const sos = sector.crew?.filter((c) => c.role === "SO") ?? [];
  const captain = captains.find((c) => c.commander) ?? captains[0];
  const fo = fos.find(isSelf) ?? fos[0];
  const additionalCrew: AdditionalCrew[] = [...captains, ...fos, ...sos]
    .filter((c) => c !== captain && c !== fo)
    .map((c) => ({
      id: isSelf(c) ? currentUser.id : c.personnelId || undefined,
      name: isSelf(c) ? "Self" : c.name,
      role: "Relief Pilot" as const,
      byReport: true as const,
    }));
  const isSelfCPT = Boolean(
    captain && currentUser.crewId && captain.crewId === currentUser.crewId
  );
  const isSelfFO = Boolean(
    fo && currentUser.crewId && fo.crewId === currentUser.crewId
  );

  let picId = captain?.personnelId || sector.picPersonnelId || "";
  let picName = captain?.name || sector.picResolvedName || "";
  let sicId = fo?.personnelId || "";
  let sicName = fo?.name || "";

  if (isSelfCPT) {
    picId = currentUser.id;
    picName = "Self";
  } else if (sector.isUserPic && !captain) {
    // Logbook-only sector where we know the user is PIC.
    picId = currentUser.id;
    picName = "Self";
  }
  if (isSelfFO) {
    sicId = currentUser.id;
    sicName = "Self";
  } else if (sector.isUserPic === false && !fo) {
    // Logbook says someone else was PIC — the current user is SIC.
    sicId = currentUser.id;
    sicName = "Self";
  }

  return { picId, picName, sicId, sicName, isSelfCPT, isSelfFO, additionalCrew };
}

/**
 * Diff one crew seat (name + id). Emits an upgrade-only, never-downgrade
 * change:
 *   - different person (or existing seat empty) → replace name + id
 *   - same person, incoming is the fuller (un-truncated) form → upgrade
 *   - same person, incoming shorter/equal → keep existing (no downgrade)
 * The id is only rewritten when the name is rewritten (blank where another
 * person has no card), so a truncated
 * re-import never re-points a flight at a stale/duplicate Personnel row.
 */
function diffCrewSeat(
  nameField: keyof FlightLog,
  idField: keyof FlightLog,
  existingName: string,
  existingId: string,
  incomingName: string,
  incomingId: string,
  changes: FieldDiff[]
): void {
  if (!incomingName) return;
  if (incomingName === existingName) return;

  const same = isSamePersonName(incomingName, existingName);
  let nameChanged = false;

  if (!same) {
    changes.push({ field: nameField as string, from: existingName, to: incomingName });
    nameChanged = true;
  } else if (incomingName.length > existingName.length) {
    changes.push({ field: nameField as string, from: existingName, to: incomingName });
    nameChanged = true;
  }

  // Another person never keeps the card of the one before, one with no card included.
  if (nameChanged && (incomingId || !same) && incomingId !== existingId) {
    changes.push({ field: idField as string, from: existingId, to: incomingId });
  }
}

// ============================================================
// Matching helpers
// ============================================================

/**
 * A flight of the pilot's airline — one a roster lists, so its absence from
 * the roster means something. Legacy TR when no airline is passed (the
 * schedule report's own format).
 */
function isAirlineFlight(flightNumber: string, airline?: string | null): boolean {
  const code = airline?.trim().toUpperCase();
  if (code && code !== "TR") return new RegExp(`^${code.replace(/[^A-Z0-9]/g, "")}\\d+R?$`, "i").test(flightNumber.trim());
  return AIRLINE_FLIGHT_NUMBER_RE.test(flightNumber.trim());
}

function dateInRange(
  date: string,
  range: { start: string; end: string }
): boolean {
  return date >= range.start && date <= range.end;
}

/**
 * How strongly a sector and a flight are the same leg, ignoring time.
 * Lower is stronger; `null` means they cannot be the same leg at all.
 *
 *   0. Date + flight number (only when the report carries one — the crew
 *      logbook report has no flight-number column at all).
 *   1. Date + departure + arrival.
 *   2. Date + arrival + aircraft — covers a stored flight whose departure
 *      airport is stale (e.g. "XSP" instead of "SIN").
 *   3. Date + departure + aircraft — same idea for arrival drift.
 *   4. The day before or after, the same number and route, scheduled within
 *      hours: one leg either side of midnight UTC (`acrossMidnight`).
 *
 * There is deliberately no "date + aircraft" tier: a turnaround flies one
 * airframe over several legs, so that would make every leg of the day a
 * candidate for every other.
 */
function matchTier(sector: ParsedSector, flight: FlightLog): number | null {
  if (flight.date !== sector.date) return acrossMidnight(sector, flight) ? 4 : null;

  if (sameFlightNumber(sector.flightNumber || "", flight.flightNumber || "")) {
    return 0;
  }

  if (
    sector.departureIata &&
    sector.arrivalIata &&
    flight.departureIata === sector.departureIata &&
    flight.arrivalIata === sector.arrivalIata
  ) {
    return 1;
  }

  const reg = normalizeRegistration(sector.aircraftReg || "");
  if (reg && normalizeRegistration(flight.aircraftReg || "") === reg) {
    if (sector.arrivalIata && flight.arrivalIata === sector.arrivalIata) return 2;
    if (sector.departureIata && flight.departureIata === sector.departureIata) {
      return 3;
    }
  }

  return null;
}

/** A leg retimed further than this is another flight. */
const RETIME_MS = 6 * 3_600_000;

/**
 * One leg dated either side of midnight UTC — 0800 in Singapore, so not a rare
 * one. Two ways there: the company retimed it (22:50 to 00:10), or it left
 * after midnight and only one side knows (a 23:55 red-eye off blocks at 00:28
 * is dated by its OUT in the report and by its schedule in the logbook until
 * the pilot logs it). Matched by date alone, each came in as a second copy,
 * and the first stayed as a flight never logged, with the pilot's changes on
 * it. Strict where the same date is loose: number, route and schedule all have
 * to agree, and the next day's flight of the same number is a day away.
 */
function acrossMidnight(sector: ParsedSector, flight: FlightLog): boolean {
  // The crew logbook report prints no numbers: then the route, closer in time —
  // nobody leaves on the same one twice in three hours.
  const numbered = !!sector.flightNumber && !!flight.flightNumber;
  if (numbered && !sameFlightNumber(sector.flightNumber || "", flight.flightNumber)) return false;
  if (!sector.departureIata || !sector.arrivalIata) return false;
  if (sector.departureIata !== flight.departureIata || sector.arrivalIata !== flight.arrivalIata) return false;
  const theirs = { date: sector.date, outTime: sector.actualOut, scheduledOut: sector.scheduledOut };
  // A row for a leg already flown prints its actual times ALONE, and an eight
  // o'clock departure off blocks at 07:56 is the day before in UTC: with no
  // schedule to compare it came in as a second copy. When it left, then.
  const bySchedule = !!theirs.scheduledOut && !!flight.scheduledOut;
  const at = (f: Pick<FlightLog, "date" | "scheduledOut"> & { outTime?: string }) => (bySchedule || !f.outTime ? scheduledOutMs(f as never) : outMs(f.date, f.outTime));
  const a = at(theirs as never);
  const b = at(flight);
  return a !== null && b !== null && Math.abs(a - b) <= (numbered ? RETIME_MS : RETIME_MS / 2);
}

const outMs = (date: string, hhmm: string): number | null => {
  const ms = Date.parse(`${date}T${hhmm}:00Z`);
  return Number.isFinite(ms) ? ms : null;
};

/**
 * The binned flight this sector IS, for a sector no live flight matched: the
 * same date, the same number where both carry one, and the same route. Strict,
 * where pairing with a live flight is loose — it only decides whether to ask.
 * Of two (one deleted twice), the one deleted last.
 */
export function binnedCopyOf(sector: ParsedSector, binned: readonly FlightLog[]): FlightLog | null {
  let hit: FlightLog | null = null;
  for (const f of binned) {
    if (f.deletedAt == null || (f.date !== sector.date && !acrossMidnight(sector, f))) continue;
    if (sector.flightNumber && f.flightNumber && !sameFlightNumber(sector.flightNumber, f.flightNumber)) continue;
    if (f.departureIata !== sector.departureIata || f.arrivalIata !== sector.arrivalIata) continue;
    if (!hit || f.deletedAt > (hit.deletedAt ?? 0)) hit = f;
  }
  return hit;
}

/**
 * Collapse sectors that describe the same leg.
 *
 * The identity is the same one `matchTier` reasons about — date, flight
 * number, route — plus the out time, so a genuine repeated-route day (SIN→PEN
 * →SIN→PEN) keeps all of its legs while a row the extractor emitted twice does
 * not. The FIRST copy wins: later copies of a PDF row come from page-break
 * repetition and carry no more information.
 *
 * Without this the second copy finds its flight already claimed by the first
 * (`assignByCost` uses each side once), falls through to `create`, and is
 * auto-accepted — a duplicate of the flight that was matched a line earlier.
 */
export function dedupeSectors(sectors: ParsedSector[]): ParsedSector[] {
  const seen = new Set<string>();
  const out: ParsedSector[] = [];
  for (const sector of sectors) {
    const key = [
      sector.date,
      normalizeFlightNumber(sector.flightNumber || ""),
      sector.departureIata,
      sector.arrivalIata,
      sector.actualOut || sector.scheduledOut || "",
    ].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(sector);
  }
  return out;
}

/** A tier is always worth more than any possible time distance (2 × 720). */
const TIER_WEIGHT = 10_000;

/**
 * Charged per endpoint when neither side offers a comparable time. High
 * enough that a pair whose times actually agree always wins, low enough that
 * a timeless pair still beats no pair at all.
 */
const NO_TIME_PENALTY = 300;

/**
 * Pair every sector with the flight it actually is, deciding globally rather
 * than sector by sector.
 *
 * Time is part of the key, not a tiebreaker applied after the fact: on a day
 * that repeats a route, the departure and arrival times ARE what tells the
 * legs apart, and the crew logbook report has no flight number to fall back
 * on. Scheduled times count too, so a leg that has not flown yet still pairs
 * with the right row.
 *
 * Returns sector index → flight. Sectors with no plausible flight are absent.
 */
function assignSectorsToFlights(
  sectors: ParsedSector[],
  flights: FlightLog[]
): Map<number, FlightLog> {
  const pairs: ScoredPair[] = [];

  sectors.forEach((sector, left) => {
    flights.forEach((flight, right) => {
      const tier = matchTier(sector, flight);
      if (tier === null) return;

      const outDelta = endpointDelta(
        sector.actualOut,
        sector.scheduledOut,
        flight.outTime,
        flight.scheduledOut
      );
      const inDelta = endpointDelta(
        sector.actualIn,
        sector.scheduledIn,
        flight.inTime,
        flight.scheduledIn
      );

      pairs.push({
        left,
        right,
        cost:
          tier * TIER_WEIGHT +
          (outDelta ?? NO_TIME_PENALTY) +
          (inDelta ?? NO_TIME_PENALTY),
      });
    });
  });

  const assignment = assignByCost(pairs);
  const matches = new Map<number, FlightLog>();
  for (const [left, right] of assignment) matches.set(left, flights[right]);
  return matches;
}

// ============================================================
// Edit detection
// ============================================================

function detectEditReasons(flight: FlightLog): EditReason[] {
  const reasons: EditReason[] = [];

  if (flight.signature) {
    reasons.push("has_signature");
  }

  // Locked by the pilot: closed, exactly as a signed entry is. It was not
  // asked about, so a report rewrote a locked flight like any other.
  if (flight.isLocked) {
    reasons.push("is_locked");
  }

  if (
    flight.lastSyncedAt &&
    flight.updatedAt &&
    flight.updatedAt - flight.lastSyncedAt > EDIT_DETECTION_BUFFER_MS
  ) {
    reasons.push("user_modified_after_sync");
  }

  // The pilot's own words: an early build's bookkeeping in the remarks read as
  // an edit, and a flight nobody had touched was held back from its report.
  if (pilotRemarks(flight.remarks)) {
    reasons.push("has_remarks");
  }

  // A category set to the block ("USE") is not a pin — it follows the block
  // the report is about to correct — so only a figure of the pilot's own counts.
  const overrides = flight.manualOverrides ?? {};
  const pinned = Object.entries(overrides).some(
    ([field, on]) => on && !(isBlockFollowingField(field) && categoryState(flight, field, overrides) === "block")
  );
  if (pinned) {
    reasons.push("has_manual_overrides");
  }

  return reasons;
}

/**
 * Turn a flight's live decision memory into things the user could undo.
 *
 * `suppressed` are diffs this very report raised again and we withheld —
 * offering them is "actually, follow the company after all". `replaced` values
 * in the flight's memory are the user's own entries that an accepted change
 * overwrote — offering them is "put mine back".
 *
 * Only reachable when the flight has no other pending change; a flight that
 * also has live diffs shows those first and its reverts wait for the next
 * import, which keeps one card to one decision.
 */
function buildRevertOptions(
  flight: FlightLog,
  suppressed: FieldDiff[]
): RevertOption[] {
  const decisions = liveDecisions(flight);
  if (!decisions) return [];

  const out: RevertOption[] = [];
  const seen = new Set<string>();

  for (const diff of suppressed) {
    const decision = decisions[diff.field];
    if (!decision) continue;
    out.push({ ...diff, direction: "take_report", decidedAt: decision.at });
    seen.add(diff.field);
  }

  for (const [field, decision] of Object.entries(decisions)) {
    if (seen.has(field) || decision.replaced === undefined) continue;
    const currentValue = String(
      (flight as unknown as Record<string, unknown>)[field] ?? ""
    );
    // Already back to their value (edited by hand since) — nothing to undo.
    if (currentValue === decision.replaced) continue;
    out.push({
      field,
      from: currentValue,
      to: decision.replaced,
      direction: "restore_yours",
      decidedAt: decision.at,
    });
  }

  return out;
}

// ============================================================
// Field comparison
// ============================================================

interface SectorDiff {
  /** Changes to raise with the user. */
  changes: FieldDiff[];
  /** Changes withheld because the user already turned this exact value down. */
  suppressed: FieldDiff[];
}

/** What a report can say about the pilot's own flying — moot on a positioning sector. */
const NOT_FOR_POSITIONING = new Set<string>([
  "pilotFlying",
  "pilotRole",
  "dayTakeoffs",
  "nightTakeoffs",
  "dayLandings",
  "nightLandings",
  "picTime",
  "sicTime",
  "picusTime",
  "dualTime",
  "instructorTime",
  "blockTime",
  "flightTime",
]);

/**
 * The crew logbook report has the gate times alone, so its sector was judged by
 * a usual taxi. A flight that holds its own OFF or ON is judged by those.
 */
function judgedAtTheWheels(sector: ParsedSector, flight: FlightLog): ParsedSector {
  const ctx = sector.toLdgContext;
  if (!ctx?.dep || !ctx.arr || !(flight.offTime || flight.onTime) || !sector.actualOut || !sector.actualIn) return sector;
  const wheels = wheelsTimes({ outTime: sector.actualOut, inTime: sector.actualIn, offTime: flight.offTime, onTime: flight.onTime });
  if (!wheels) return sector;
  const night = {
    off: isTakeoffAtNight(sector.date, wheels.off, ctx.dep as never, sector.actualOut),
    on: isLandingAtNight(sector.date, wheels.off, wheels.on, ctx.arr as never, sector.actualOut),
  };
  const reported = {
    dayTakeoffs: sector.dayTakeoffs ?? 0,
    nightTakeoffs: sector.nightTakeoffs ?? 0,
    dayLandings: sector.dayLandings ?? 0,
    nightLandings: sector.nightLandings ?? 0,
  };
  return {
    ...sector,
    suggestedDayTakeoffs: undefined,
    suggestedNightTakeoffs: undefined,
    suggestedDayLandings: undefined,
    suggestedNightLandings: undefined,
    ...suggestToLdg(reported, sector.isPilotFlying === true, night.off, night.on),
    toLdgContext: { ...ctx, offUtc: wheels.off, onUtc: wheels.on, depSunStatus: night.off ? "night" : "day", arrSunStatus: night.on ? "night" : "day" },
  };
}

/** A push-back and return is numbered off the flight that then went ("627R"), hours at most after it. */
const WENT_AFTER_MS = 6 * 3_600_000;

/**
 * The crew logbook report lists a return to ramp as a flight with no number
 * from an airport to itself. Numbered as the company does, it is told from a
 * flight everywhere, and is the schedule report's own row for it.
 */
function nameReturnsToRamp(sectors: readonly ParsedSector[], flights: readonly FlightLog[]): ParsedSector[] {
  return sectors.map((s) => {
    if (s.flightNumber || !isReturnToRamp({ ...s, importSource: "logbook" })) return s;
    const back = flightInstantMs(s.date, s.actualIn, s.actualOut);
    if (back === null) return s;
    const went = [
      ...flights.map((f) => ({ number: f.flightNumber, from: f.departureIata, at: flightInstantMs(f.date, f.outTime || f.scheduledOut) })),
      ...sectors.map((o) => ({ number: o.flightNumber, from: o.departureIata, at: flightInstantMs(o.date, o.actualOut || o.scheduledOut) })),
    ]
      .filter((f) => f.from === s.departureIata && /\d$/.test(f.number || "") && f.at !== null && f.at >= back && f.at - back <= WENT_AFTER_MS)
      .sort((a, b) => a.at! - b.at!)[0];
    return went ? { ...s, flightNumber: `${went.number}R` } : s;
  });
}

function diffSectorVsFlight(
  sector: ParsedSector,
  flight: FlightLog,
  currentUser?: CurrentUserCrew,
  nonPicPfRole?: ImportDefaults["nonPicPfRole"],
  pfRoleFrom?: string | null,
  airline?: string | null
): SectorDiff {
  const changes: FieldDiff[] = [];
  const convention = nonPicPfRole ?? "SIC";
  const conventionOnDate = pfRoleOn(convention, pfRoleFrom, flight.date || sector.date);

  const csvFullFlightNum = importedFlightNumber(sector.flightNumber, airline);

  if (
    csvFullFlightNum &&
    normalizeFlightNumber(flight.flightNumber) !==
      normalizeFlightNumber(sector.flightNumber || "")
  ) {
    changes.push({
      field: "flightNumber",
      from: flight.flightNumber,
      to: csvFullFlightNum,
    });
  }

  // The same leg on the other side of midnight UTC (`acrossMidnight`): dated by
  // the report's OUT, or its new schedule — never off a day the pilot's own OUT
  // already gave it.
  if (sector.date !== flight.date && (sector.actualOut || !flight.outTime)) {
    changes.push({ field: "date", from: flight.date, to: sector.date });
  }

  if (sector.scheduledOut && sector.scheduledOut !== flight.scheduledOut) {
    changes.push({
      field: "scheduledOut",
      from: flight.scheduledOut || "",
      to: sector.scheduledOut,
    });
  }
  if (sector.scheduledIn && sector.scheduledIn !== flight.scheduledIn) {
    changes.push({
      field: "scheduledIn",
      from: flight.scheduledIn || "",
      to: sector.scheduledIn,
    });
  }

  // The company's record of when the duty began — theirs, like the OOOI.
  if (sector.reportTime && sector.reportTime !== flight.reportTime) {
    changes.push({
      field: "reportTime",
      from: flight.reportTime || "",
      to: sector.reportTime,
    });
  }

  if (sector.actualOut && sector.actualOut !== flight.outTime) {
    changes.push({
      field: "outTime",
      from: flight.outTime || "",
      to: sector.actualOut,
    });
  }
  if (sector.actualIn && sector.actualIn !== flight.inTime) {
    changes.push({
      field: "inTime",
      from: flight.inTime || "",
      to: sector.actualIn,
    });
  }

  if (
    sector.aircraftType &&
    sector.aircraftType !== flight.aircraftType &&
    flight.aircraftType &&
    !(saysNoMore(sector.aircraftType, flight.aircraftType) && (!sector.aircraftReg || normalizeRegistration(sector.aircraftReg) === normalizeRegistration(flight.aircraftReg || "")))
  ) {
    changes.push({
      field: "aircraftType",
      from: flight.aircraftType,
      to: sector.aircraftType,
    });
  }

  if (
    sector.aircraftReg &&
    // As an aeroplane, not as spelled: "9VNCM" is no change to 9V-NCM.
    normalizeRegistration(sector.aircraftReg) !== normalizeRegistration(flight.aircraftReg || "")
  ) {
    changes.push({
      field: "aircraftReg",
      from: flight.aircraftReg || "",
      to: sector.aircraftReg.toUpperCase(),
    });
  }

  if (
    sector.departureIata &&
    sector.departureIata !== flight.departureIata
  ) {
    changes.push({
      field: "departureIata",
      from: flight.departureIata || "",
      to: sector.departureIata,
    });
  }

  // A flight the pilot recorded as DIVERTED: a report still carrying where it
  // was GOING says nothing against where it landed. Without this the next
  // roster upload put the planned destination back.
  const reportsThePlan =
    !!flight.diversion &&
    (sector.arrivalIata === flight.diversion.iata ||
      (!!sector.arrivalIcao && sector.arrivalIcao === flight.diversion.icao));

  if (
    sector.arrivalIata &&
    sector.arrivalIata !== flight.arrivalIata &&
    !reportsThePlan
  ) {
    changes.push({
      field: "arrivalIata",
      from: flight.arrivalIata || "",
      to: sector.arrivalIata,
    });
  }

  // ICAO is only ever FILLED here, never changed. A flight written while its
  // airport could not be resolved carries the IATA code alone (and offset 0),
  // and reads in the user's ICAO display as a bare "CSX" beside a "WSSS"; the
  // next report that does resolve it repairs the row.
  if (sector.departureIcao && !flight.departureIcao) {
    changes.push({
      field: "departureIcao",
      from: "",
      to: sector.departureIcao,
    });
  }
  if (sector.arrivalIcao && !flight.arrivalIcao) {
    changes.push({
      field: "arrivalIcao",
      from: "",
      to: sector.arrivalIcao,
    });
  }

  if (
    sector.isPilotFlying !== undefined &&
    sector.isPilotFlying !== flight.pilotFlying
  ) {
    changes.push({
      field: "pilotFlying",
      from: String(flight.pilotFlying ?? inferPilotFlying(flight)),
      to: String(sector.isPilotFlying),
    });

    // Keep the logged role consistent with who was flying: PICUS can't survive
    // a switch to Pilot Monitoring, and a plain SIC leg the user actually flew
    // becomes whatever they log such legs as (`nonPicPfRole`).
    const nextRole = settledRole({
      currentRole: reconcilePilotRole({
        currentRole: flight.pilotRole,
        pilotFlying: sector.isPilotFlying,
        nonPicPfRole: conventionOnDate,
      }),
      pilotFlying: sector.isPilotFlying,
      convention,
      onDate: conventionOnDate,
    });
    if (nextRole !== flight.pilotRole) {
      changes.push({
        field: "pilotRole",
        from: flight.pilotRole,
        to: nextRole,
      });
    }
  } else if (sector.isPilotFlying !== undefined && flight.pilotRole) {
    // Pilot-flying agrees, but the role beside it may not: PM + PICUS, a flown
    // leg logged SIC by a pilot who logs PICUS, or PICUS before the check-out.
    // An earlier build could leave any of those, and nothing else revisits a
    // flight whose PF/PM already matches the report.
    const nextRole = settledRole({
      currentRole: flight.pilotRole,
      pilotFlying: sector.isPilotFlying,
      convention,
      onDate: conventionOnDate,
    });
    if (nextRole !== flight.pilotRole) {
      changes.push({ field: "pilotRole", from: flight.pilotRole, to: nextRole });
    }
  } else if (sector.isPilotFlying === undefined && flight.pilotRole && typeof flight.pilotFlying === "boolean") {
    // A SCHEDULE report says nothing about who flew, so judge the role against
    // the PF the flight already holds. Imports used to create every schedule
    // leg as PF + SIC whatever the pilot's convention, and with no PF in the
    // report nothing ever came back to put those right.
    const nextRole = settledRole({
      currentRole: flight.pilotRole,
      pilotFlying: flight.pilotFlying,
      convention,
      onDate: conventionOnDate,
    });
    if (nextRole !== flight.pilotRole) {
      changes.push({ field: "pilotRole", from: flight.pilotRole, to: nextRole });
    }
  }

  // Logbook fields — only flag when sector carries a non-zero value AND the
  // existing flight differs.
  //
  // When the user has already decided on TO/LDG values for this flight in a
  // previous import (marked in remarks by the executor), we skip these
  // diffs entirely so the same imported row doesn't keep raising the same
  // question every time. The user can still edit the flight manually.
  const skipToLdg = hasToLdgDecisionMarker(flight);
  const numericPairs: Array<
    [keyof FlightLog, keyof ParsedSector, keyof ParsedSector | undefined]
  > = [
    ["dayTakeoffs", "dayTakeoffs", "suggestedDayTakeoffs"],
    ["nightTakeoffs", "nightTakeoffs", "suggestedNightTakeoffs"],
    ["dayLandings", "dayLandings", "suggestedDayLandings"],
    ["nightLandings", "nightLandings", "suggestedNightLandings"],
  ];
  {
    // Day/night classification: OUR sun-position calculator is authoritative.
    //
    // The company's day/night columns are hand-filled in eCrew and are the
    // most common manual-entry error we see, so when our calculator produced
    // a value we apply THAT (`to`) and record the company's figure in
    // `companyValue` purely so the review UI can flag the disagreement. The
    // sunrise/sunset evidence travels separately on `sector.toLdgContext`,
    // which the UI renders as times rather than prose.
    for (const [flightField, sectorField, suggestedField] of numericPairs) {
      const reported = sector[sectorField] as number | undefined;
      if (reported === undefined) continue;
      const existing = (flight[flightField] as number | undefined) ?? 0;
      const calculated =
        suggestedField !== undefined
          ? (sector[suggestedField] as number | undefined)
          : undefined;

      // Answered before, or the pilot's own figure. What was answered was the
      // sun against the company, though: where the two now AGREE (judged at the
      // wheels since) it is another question, and is asked.
      const agree = !!sector.toLdgContext && (calculated === undefined || calculated === reported);
      if (skipToLdg && (!agree || flight.manualOverrides?.[flightField as "dayTakeoffs"])) continue;

      // Trust our calculator when it ran; otherwise fall back to the report.
      const applied = calculated ?? reported;
      if (applied === existing) continue;

      const change: FieldDiff = {
        field: flightField as string,
        from: String(existing),
        to: String(applied),
      };
      if (calculated !== undefined && calculated !== reported) {
        change.companyValue = String(reported);
      }
      changes.push(change);
    }
  }

  if (
    sector.blockTime &&
    sector.blockTime !== "00:00" &&
    sector.blockTime !== flight.blockTime
  ) {
    changes.push({
      field: "blockTime",
      from: flight.blockTime || "",
      to: sector.blockTime,
    });
  }

  // Crew (PIC + SIC) — the logbook→schedule truncation handshake.
  //
  // The Crew Logbook Report truncates names to 20 chars, while the Schedule
  // Report carries the full form. `deriveSectorCrew` resolves both the
  // captain and first-officer seats identically to the create path, so a
  // schedule re-import now UPDATES crew on an existing flight (previously
  // only PIC was ever diffed, so SIC / cabin never stuck unless the user
  // deleted the flight and let it re-create). `diffCrewSeat` upgrades a
  // truncated name to the full form but never downgrades, and never
  // re-points the id unless the name itself changed.
  const incomingCrew = currentUser
    ? deriveSectorCrew(sector, currentUser)
    : {
        // Legacy path (no current user): logbook-resolved PIC only.
        picId: sector.picPersonnelId || "",
        picName: sector.picResolvedName || "",
        sicId: "",
        sicName: "",
      };

  diffCrewSeat(
    "picName",
    "picId",
    flight.picName || "",
    flight.picId || "",
    incomingCrew.picName || "",
    incomingCrew.picId || "",
    changes
  );
  diffCrewSeat(
    "sicName",
    "sicId",
    flight.sicName || "",
    flight.sicId || "",
    incomingCrew.sicName || "",
    incomingCrew.sicId || "",
    changes
  );

  // The pilots beyond the two seats — an SO, a second first officer. The seats
  // alone were diffed once, so a relief pilot never reached a flight already
  // held (18 Nov TR696), and then one was only ever added.
  if ("additionalCrew" in incomingCrew) {
    const listed = (role: string) => sector.crew?.some((c) => c.role === role);
    const complete = Boolean((listed("CPT") || listed("PIC")) && listed("FO"));
    const merged = mergeReliefCrew(flight, incomingCrew.additionalCrew, complete)
    if (merged) {
      changes.push({
        field: "additionalCrew",
        from: describeCrewList(flight.additionalCrew ?? []),
        to: describeCrewList(merged),
        value: merged,
      })
    }
  }

  // The CABIN crew the report lists, for the Flight Deck: the company's word,
  // replaced whole when it differs (a cabin roster changes; it is no record of
  // the pilot's). Never a seat, never a discrepancy.
  if (sector.cabinCrew && sector.cabinCrew.length > 0 && !sameCabinCrew(flight.cabinCrew, sector.cabinCrew)) {
    changes.push({
      field: "cabinCrew",
      from: describeCabinCrew(flight.cabinCrew ?? []),
      to: describeCabinCrew(sector.cabinCrew),
      value: sector.cabinCrew,
    })
  }

  // A sector the pilot logged as POSITIONING was not flown by them: nothing
  // the report says about who flew it, the role or the landings applies (a
  // schedule-only sector reads as pilot flying by default), and raising it
  // would file a tracked discrepancy against a flight they were carried on.
  // The company's times, route and crew still update it — they are the duty.
  if (isPositioningEntry(flight)) {
    for (let i = changes.length - 1; i >= 0; i--) {
      if (NOT_FOR_POSITIONING.has(changes[i].field)) changes.splice(i, 1);
    }
  }

  // Anything the user has already turned down — with this exact value, inside
  // the retention window — is not raised again. A different value for the same
  // field still surfaces, and the withheld ones are handed back so the caller
  // can offer them as a deliberate revert.
  const decisions = liveDecisions(flight);
  if (!decisions) return { changes, suppressed: [] };

  const suppressed: FieldDiff[] = [];
  const visible: FieldDiff[] = [];
  for (const change of changes) {
    // The company's own figure for a blank is no question (`takenAnyway`), so
    // one an earlier build remembered as turned down is offered again.
    const owed = !flight.signature && !flight.isLocked && fillsBlank(change, changes) && isSafeChange(change, flight);
    if (!owed && decisions[change.field]?.declined === change.to) suppressed.push(change);
    else visible.push(change);
  }
  // The pilot's own OUT or IN kept: the report's block is not theirs either.
  if (suppressed.some((c) => c.field === "outTime" || c.field === "inTime")) {
    const block = visible.findIndex((c) => c.field === "blockTime");
    if (block !== -1) suppressed.push(...visible.splice(block, 1));
  }
  // The role a PF/PM change carries is HALF of that change. With the PF half
  // withheld, the role half on its own is the role for a flight that is not
  // happening — a PM leg logged PICUS, which is what an earlier import left on
  // flights where the pilot kept their PF/PM and the role went through anyway.
  // The flight keeps its own PF/PM, so the role is judged against THAT.
  if (suppressed.some((c) => c.field === "pilotFlying")) {
    const role = visible.findIndex((c) => c.field === "pilotRole");
    if (role !== -1) suppressed.push(...visible.splice(role, 1));
    // The takeoff and landing go with whoever flew: "not yours" was answered too.
    for (let i = visible.length - 1; i >= 0; i--) {
      if (numericPairs.some(([field]) => field === visible[i].field)) suppressed.push(...visible.splice(i, 1));
    }
    const kept = settledRole({
      currentRole: flight.pilotRole,
      pilotFlying: flight.pilotFlying ?? inferPilotFlying(flight),
      convention,
      onDate: conventionOnDate,
    });
    if (kept !== flight.pilotRole && decisions.pilotRole?.declined !== kept) {
      visible.push({ field: "pilotRole", from: flight.pilotRole, to: kept });
    }
  }
  return { changes: visible, suppressed };
}

// ============================================================
// Stale-report gate (per source)
// ============================================================

/**
 * Decide whether `flight` already reflects a NEWER company report than the one
 * being imported. Schedule and Crew Logbook reports come from the same system,
 * so their stamps are compared together: the newest report a flight has seen —
 * of either kind — is the bar a new import has to clear.
 *
 * An import contributing several streams uses its newest stamp, so pairing a
 * fresh logbook with an older schedule is judged on the fresh one.
 */
function staleAgainst(
  flight: FlightLog,
  input: ReconcileInput
): { existing: number; incoming: number } | null {
  const incoming = Math.max(
    input.reportGeneratedAt ?? 0,
    input.scheduleGeneratedAt ?? 0,
    input.logbookGeneratedAt ?? 0
  );
  if (!incoming) return null;

  const heard = input.reportSource === "schedule" && input.heard?.range && dateInRange(flight.date, input.heard.range) ? (input.heard.generatedAt ?? 0) : 0;
  const existing = Math.max(newestStamp(flight) ?? 0, heard);
  if (!existing) return null;

  return existing > incoming ? { existing, incoming } : null;
}

// ============================================================
// Today helper
// ============================================================

function todayUtcDate(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate()
  ).padStart(2, "0")}`;
}

// ============================================================
// Main entry point
// ============================================================

export function reconcileRoster(
  input: ReconcileInput
): ReconcilerOperation[] {
  const {
    sectors: rawSectors,
    existingFlights,
    csvDateRange,
    useLegacyUpdateConflict = true,
    currentUser,
  } = input;
  const todayUtc = input.todayUtc || todayUtcDate();
  const operations: ReconcilerOperation[] = [];

  // One leg cannot be two sectors. A PDF whose page break repeats a row, or a
  // report that lists the same duty twice, would otherwise pair the first copy
  // with the stored flight and turn every other copy into a `create` — an
  // auto-accepted duplicate of a flight that was matched a moment earlier.
  const sectors = dedupeSectors(nameReturnsToRamp(rawSectors, existingFlights));

  // Decide every pairing up front, cheapest-first across the whole import, so
  // two same-route legs on one day bind by their times instead of by whichever
  // list happened to be ordered which way.
  const matches = assignSectorsToFlights(sectors, existingFlights);
  const matchedFlightIds = new Set<string>();

  for (let index = 0; index < sectors.length; index++) {
    const match = matches.get(index);
    const sector = match ? judgedAtTheWheels(sectors[index], match) : sectors[index];

    if (!match) {
      const gone = binnedCopyOf(sector, input.binnedFlights ?? []);
      operations.push({
        kind: "create",
        sector,
        ...(gone ? { binned: { id: gone.id, deletedAt: gone.deletedAt! } } : {}),
      });
      continue;
    }

    matchedFlightIds.add(match.id);

    // Stale-report gate, evaluated PER SOURCE: refuse to update a flight that
    // already carries a newer report of the same stream. A cross-hydrated
    // import contributes two streams and is only skipped when BOTH are stale —
    // otherwise the fresher half would be thrown away with the older one.
    const stale = staleAgainst(match, input);
    if (stale) {
      operations.push({
        kind: "skip_stale_report",
        flight: match,
        sector,
        existingGeneratedAt: stale.existing,
        reportGeneratedAt: stale.incoming,
      });
      continue;
    }

    const { changes, suppressed } = diffSectorVsFlight(
      sector,
      match,
      currentUser,
      input.nonPicPfRole,
      input.pfRoleFrom,
      input.airline
    );
    if (changes.length === 0) {
      // Nothing to ask — but if the silence is because of earlier decisions,
      // offer them back so the user can deliberately reverse one.
      const reverts = buildRevertOptions(match, suppressed);
      if (reverts.length > 0) {
        operations.push({ kind: "skip_decided", flight: match, sector, reverts });
      } else {
        operations.push({ kind: "skip_identical", flight: match, sector });
      }
      continue;
    }

    const editReasons = detectEditReasons(match);

    if (useLegacyUpdateConflict) {
      // Legacy two-bucket mode used by the existing schedule import handler
      // until the v2 UI ships.
      if (editReasons.length > 0) {
        operations.push({
          kind: "edited_conflict",
          flight: match,
          sector,
          changes,
          editReasons,
        });
      } else {
        operations.push({
          kind: "update_conflict",
          flight: match,
          sector,
          changes,
        });
      }
      continue;
    }

    const classification = classifyChanges(match, changes, editReasons, todayUtc);
    switch (classification) {
      case "edited_conflict":
        operations.push({
          kind: "edited_conflict",
          flight: match,
          sector,
          changes,
          editReasons,
        });
        break;
      case "update_consult":
        operations.push({
          kind: "update_consult",
          flight: match,
          sector,
          changes,
        });
        break;
      case "update_safe":
      default:
        operations.push({
          kind: "update_safe",
          flight: match,
          sector,
          changes,
        });
        break;
    }
  }

  // The leg flown on after a diversion is the pilot's own record of the day: a
  // report made before it simply does not have it yet, and proposing to delete
  // it there would end a duty still being flown.
  const onwardIds = new Set(existingFlights.flatMap((f) => f.diversion?.onwardId ?? []));

  for (const flight of existingFlights) {
    if (matchedFlightIds.has(flight.id) || onwardIds.has(flight.id)) continue;
    if (!dateInRange(flight.date, csvDateRange)) continue;
    // Read from a NEWER report than this one: it was rostered after this one
    // was printed, so its absence here says nothing.
    if (staleAgainst(flight, input)) continue;

    if (isAirlineFlight(flight.flightNumber, input.airline)) {
      operations.push({
        kind: "delete_missing",
        flight,
        reason: "missing_from_roster",
      });
    } else {
      operations.push({ kind: "skip_non_airline", flight });
    }
  }

  return operations;
}
