/**
 * Roster Import Executor
 *
 * Applies a reviewed-and-approved PlannedImport to IndexedDB. Each approved
 * flight operation goes through the standard flights.store.ts helpers, which
 * means EVERY change enters the sync queue and propagates to MongoDB.
 *
 * v2 additions:
 *   - update_safe / update_consult / skip_stale_report op kinds
 *   - reportGeneratedAt + importSource stamping on every create / update
 *   - Sim sessions written into scheduleEntries as `dutyType: "training"`
 *   - Final pass: recalculateFlightFields() for each touched flight,
 *     honoring manualOverrides natively
 */

import { importedSectorRole, nonPicPfRoleOf, seatOf } from "@/lib/utils/roster/pilot-role";
import { flightChange, type FlightChange } from "./flight-changes";
import type {
  PlannedImport,
  AcceptableOperation,
} from "@/lib/utils/parsers/schedule-parser";
import type { ParsedSimSession } from "@/lib/utils/parsers/logbook-parser-v2";
import type { FlightLog, FlightLogCreate } from "@/types/entities/flight.types";
import type { Personnel } from "@/types/entities/crew.types";
import type { Aircraft } from "@/types/entities/aircraft.types";
import type {
  Currency,
  Discrepancy,
} from "@/types/entities/roster.types";
import {
  addFlight,
  updateFlight,
  deleteFlight,
  isLiveFlight,
  getAirportByIata,
  getAirportByIcao,
  getAirportTimeInfo,
  getLoggingProfile,
  getUserPreferences,
  bulkUpsertScheduleEntries,
  updateScheduleEntry,
  deleteScheduleEntry,
  addAircraft,
  updateAircraft,
  getAircraftType,
  userDb,
  DEFAULT_IMPORT_DEFAULTS,
} from "@/lib/db";
import { putManyWithSync } from "@/lib/db/stores/user/crud-helpers";
import {
  toEngineType,
  toDashboardCategory,
} from "@/lib/utils/parsers/shared/aircraft-classify";
import {
  getReportWatermarks,
  recordReportImport,
  recordRosterRead,
  stampsFor,
  type ReportSource,
} from "@/lib/utils/roster/report-tracking";
import {
  flightDay,
  newestScheduleReport,
  planRosterDuties,
  rosterByDay,
  rosterChanges,
  speaksFor,
  type ReportDays,
  type RosterChange,
} from "@/lib/utils/roster/roster-diff";
import type { AutoFillPreferences, ImportDefaults } from "@/types/db/stores.types";
import { currencyFromReport, currencyOfCode, documentChange, type DocumentChange } from "@/lib/utils/roster/currency-import";
import { normalizeRegistration } from "@/lib/utils/string";
import { isReturnToRamp, recalculateFlightFields } from "@/lib/utils/flight-calculations";
import { simulatorDeviceType } from "@/lib/utils/parsers/shared/aircraft-type-map";
import { hhmmToMinutes } from "@/lib/utils/time";
import { flightInstantMs } from "@/lib/airports/code-changes";
import type { Airport } from "@/types/entities/airport.types";
import {
  deriveSectorCrew,
  type ParsedSector,
  type FieldDiff,
} from "@/lib/utils/roster/reconciler";
import {
  clearDecisions,
  mergeDecisions,
  type ImportDecisions,
} from "@/lib/utils/roster/import-decisions";
import { isBlankCount, takenAnyway, TRACKED_FIELDS } from "@/lib/utils/roster/classification";
import { importedFlightNumber } from "@/lib/utils/flight-seed";
import { REPORT_FORMAT_AIRLINE, resolvePilotAirline } from "@/lib/airlines/pilot-airline";
import { entryTypePatch, isSimulatorEntry } from "@/lib/utils/entry-type";
import {
  pairSimSessions,
  looksLikeSimulator,
} from "@/lib/utils/roster/sim-sessions";

const TOLDG_FIELDS = new Set([
  "dayTakeoffs",
  "nightTakeoffs",
  "dayLandings",
  "nightLandings",
]);

// The TO/LDG decision is recorded in `FlightLog.toLdgDecidedAt`, not appended
// to `remarks` — remarks belong to the user. The legacy `TOLDG_DECISION_MARKER`
// is still honoured when READING an old row, but that lives in the reconciler;
// nothing here needs it.

// ============================================================
// Result type
// ============================================================

export interface ExecutionResult {
  created: number;
  updated: number;
  deleted: number;
  identical: number;
  ignored: number;
  staleSkipped: number;
  simSessionsCreated: number;
  /** Duplicate sim rows an earlier build created, cleaned up on this import. */
  simDuplicatesRemoved: number;
  /** Standby / leave / off / ground duties written to the roster table. */
  groundDutiesCreated: number;
  groundDutiesUpdated: number;
  /** Roster duties a newer report no longer carries, binned. */
  groundDutiesWithdrawn: number;
  /** The days whose roster this report changed, each with what stood there and what does now. */
  rosterChanges: RosterChange[];
  /** What it changed on flights already held (`flight-changes.ts`). */
  flightChanges: FlightChange[];
  personnelCreated: number;
  personnelUpdated: number;
  aircraftCreated: number;
  aircraftUpdated: number;
  currenciesSaved: number;
  /** Each document whose expiry the report moved, added, or was held back from. */
  documentChanges: DocumentChange[];
  discrepancies: Discrepancy[];
  errors: Array<{ operation: string; message: string }>;
  /** Every flight the import created or changed — for checks run after it. */
  touchedFlightIds: string[];
}

export interface ExecuteOptions {
  /** Sim sessions extracted from a logbook import. */
  simSessions?: ParsedSimSession[];
  /** Source of this import — written into every created/updated FlightLog. */
  importSource?: FlightLog["importSource"];
  /**
   * Per-stream "Generated on" stamps. Written onto every touched flight as
   * `scheduleReportAt` / `logbookReportAt` so we can tell which report version
   * a flight reflects — and, for the logbook stamp, whether it has ever been
   * tallied against the company logbook at all.
   */
  scheduleGeneratedAt?: number | null;
  logbookGeneratedAt?: number | null;
}

// ============================================================
// Sector → FlightLog hydration
// ============================================================

/** An airport by its ICAO, else by its IATA code as the code stood at `at`. */
async function resolveFlightAirport(
  icao: string | undefined,
  iata: string | undefined,
  at: number | null
): Promise<Airport | undefined> {
  const byIcao = icao ? await getAirportByIcao(icao) : undefined;
  if (byIcao) return byIcao;
  return iata ? getAirportByIata(iata, at ?? undefined) : undefined;
}

async function hydrateFlightFromSector(
  sector: ParsedSector,
  currentUser: Personnel,
  reportGeneratedAt: number | null | undefined,
  importSource: FlightLog["importSource"],
  importDefaults: ImportDefaults,
  airline: string
): Promise<FlightLogCreate> {
  // The parsers resolved each code to the airport it meant when the sector
  // flew (a code can move — VTZ, VOVZ → VOVI); the IATA lookup is the fallback,
  // at the same instants. Offsets are taken at those instants too.
  const out = sector.actualOut || sector.scheduledOut;
  const depAt = flightInstantMs(sector.date, out);
  const arrAt = flightInstantMs(sector.date, sector.actualIn || sector.scheduledIn || out, out);
  const [depAirport, arrAirport] = await Promise.all([
    resolveFlightAirport(sector.departureIcao, sector.departureIata, depAt),
    resolveFlightAirport(sector.arrivalIcao, sector.arrivalIata, arrAt),
  ]);

  const depOffset = depAirport ? getAirportTimeInfo(depAirport.tz, new Date(depAt ?? Date.now())).offset : 0;
  const arrOffset = arrAirport ? getAirportTimeInfo(arrAirport.tz, new Date(arrAt ?? Date.now())).offset : 0;

  // Crew: schedule provides full crew with crewIds; logbook-only path uses
  // the resolved truncation. `deriveSectorCrew` is the shared resolver the
  // reconciler's update-diff also uses, so create and re-import agree.
  const { picId, picName, sicId, sicName, isSelfCPT, isSelfFO, additionalCrew } = deriveSectorCrew(
    sector,
    currentUser
  );
  const isUserPic = isSelfCPT || sector.isUserPic === true;

  // PF inference: prefer the explicit logbook signal (TO/LDG-derived);
  // schedule-only imports default to true (no actuals to infer from).
  const pilotFlying = sector.isPilotFlying ?? true;

  const pilotRole: FlightLog["pilotRole"] = importedSectorRole({
    reportSaysPic: isUserPic,
    // Listed as the first officer: a captain since brings in an older report,
    // and those sectors were not theirs to command.
    reportSaysNotPic: sector.isUserPic === false || isSelfFO,
    pilotFlying,
    seat: seatOf(currentUser),
    nonPicPfRole: nonPicPfRoleOf(currentUser, importDefaults.nonPicPfRole, sector.date),
  });

  // Remarks belong to the user. We only carry through what the source report
  // actually said (the logbook's remarks column); we no longer synthesise
  // "Imported from roster: TRxxx", which was redundant with importSource and —
  // because any non-empty remarks count as a user edit — made every re-import
  // of a previously-imported flight look like an edited conflict.
  const remarks = sector.remarks ?? "";

  // A return to ramp never left the ground: block time, nothing else.
  const rtr = isReturnToRamp({ ...sector, importSource });

  const create: FlightLogCreate = {
    date: sector.date,
    flightNumber: importedFlightNumber(sector.flightNumber, airline),
    aircraftReg: (sector.aircraftReg || "").toUpperCase(),
    aircraftType: sector.aircraftType,
    departureIcao: depAirport?.icao || "",
    departureIata: sector.departureIata,
    arrivalIcao: arrAirport?.icao || "",
    arrivalIata: sector.arrivalIata,
    departureTimezone: depOffset,
    arrivalTimezone: arrOffset,
    scheduledOut: sector.scheduledOut || "",
    scheduledIn: sector.scheduledIn || "",
    ...(sector.reportTime ? { reportTime: sector.reportTime } : {}),
    outTime: sector.actualOut || "",
    offTime: "",
    onTime: "",
    inTime: sector.actualIn || "",
    blockTime: sector.blockTime || "00:00",
    flightTime: "00:00",
    nightTime: "00:00",
    dayTime: "00:00",
    picId,
    picName,
    sicId,
    sicName,
    additionalCrew,
    ...(sector.cabinCrew?.length ? { cabinCrew: sector.cabinCrew } : {}),
    pilotFlying,
    pilotRole,
    picTime: "00:00",
    sicTime: "00:00",
    picusTime: "00:00",
    dualTime: "00:00",
    instructorTime: "00:00",
    // The sun's answer, not the report's: eCrew's day/night columns are hand
    // filled and disagree with the sun on about a third of real sectors. The
    // reconciler already applies the calculated split to an UPDATE; a create
    // wrote the report's, and with no OFF/ON on a logbook row the recalculation
    // afterwards never revisits it.
    dayTakeoffs: rtr ? 0 : (sector.suggestedDayTakeoffs ?? sector.dayTakeoffs ?? 0),
    dayLandings: rtr ? 0 : (sector.suggestedDayLandings ?? sector.dayLandings ?? 0),
    nightTakeoffs: rtr ? 0 : (sector.suggestedNightTakeoffs ?? sector.nightTakeoffs ?? 0),
    nightLandings: rtr ? 0 : (sector.suggestedNightLandings ?? sector.nightLandings ?? 0),
    autolands: 0,
    remarks,
    endorsements: "",
    manualOverrides: {},
    ifrTime: "00:00",
    actualInstrumentTime: "00:00",
    simulatedInstrumentTime: "00:00",
    crossCountryTime: "00:00",
    multiPilotTime: "00:00",
    soloTime: "00:00",
    approaches: [],
    holds: 0,
    ipcIcc: false,
    reportGeneratedAt: reportGeneratedAt ?? undefined,
    importSource,
  };

  return create;
}

/**
 * Record what the user decided about a set of field changes.
 *
 * `declined` are values they turned down — the reconciler withholds a future
 * diff proposing that same value, so re-uploading the same report stops
 * re-asking. `applied` are changes they took: the value each one overwrote is
 * kept so it can be restored later if they change their mind.
 *
 * Only changes that overwrite something the user actually had are worth
 * remembering — filling a blank field leaves nothing to restore.
 */
/**
 * Turn user-vs-company differences on the TRACKED fields into discrepancy
 * rows for the licence record.
 *
 * Unlike the times (which the company simply owns now), PF/PM and the day/
 * night takeoff-landing split are the pilot's own account of the sector. A
 * difference there is worth keeping visible whichever way it was decided —
 * that is what a licence submission gets checked against — so it is written
 * as a `Discrepancy` rather than resolved and forgotten.
 *
 * The id is DETERMINISTIC (`mismatch:<flight>:<field>`) so re-importing the
 * same report refreshes the row in place instead of stacking duplicates.
 *
 * Exported for `tracked-mismatch.test.ts`: `acceptedAt` decides whether the
 * pilot's original value is deleted in 90 days, so it is worth testing without
 * standing up the whole import.
 */
export function trackedMismatches(
  flight: FlightLog,
  changes: readonly FieldDiff[],
  accepted: boolean
): Discrepancy[] {
  const now = Date.now();
  const out: Discrepancy[] = [];

  for (const change of changes) {
    if (!TRACKED_FIELDS.has(change.field) || isBlankCount(change, flight)) continue;
    // For day/night the applied value is OUR sun calculation; `companyValue`
    // carries what the company logged. Everywhere else `to` is the company's.
    const companyValue = change.companyValue ?? change.to;
    const pilotValue = change.from;
    if (companyValue === pilotValue) continue;

    const appliedValue = accepted ? change.to : pilotValue;
    const tookCompanyValue = appliedValue === companyValue;
    out.push({
      id: `mismatch:${flight.id}:${change.field}`,
      type: TOLDG_FIELDS.has(change.field)
        ? "day_night_mismatch"
        : "pilot_flying_mismatch",
      severity: "info",
      flightLogId: flight.id,
      field: change.field,
      scheduleValue: companyValue,
      logbookValue: pilotValue,
      holding: tookCompanyValue ? "schedule" : "logbook",
      // Accepting here and accepting later on the discrepancies page are the
      // same act, so they start the same 90-day undo clock. Rows still holding
      // the pilot's value have no clock — nothing was overwritten, and a
      // standing difference is kept for as long as it stands.
      acceptedAt: tookCompanyValue ? now : undefined,
      resolved: false,
      createdAt: now,
      updatedAt: now,
    });
  }

  return out;
}

function recordDecisions(
  flight: FlightLog,
  {
    declined = [],
    applied = [],
  }: { declined?: readonly FieldDiff[]; applied?: readonly FieldDiff[] }
): ImportDecisions | null {
  const updates = [
    ...declined.map((d) => ({ field: d.field, declined: d.to })),
    // Only the TRACKED fields keep what they overwrote. The company's OOOI
    // times are the record now, so there is nothing to preserve or restore
    // there — and filling a blank field leaves nothing to restore either.
    ...applied
      .filter(
        (d) => TRACKED_FIELDS.has(d.field) && d.from !== "" && d.from !== d.to && !isBlankCount(d, flight)
      )
      .map((d) => ({ field: d.field, replaced: d.from })),
  ];
  if (updates.length === 0) return null;
  return mergeDecisions(flight, updates);
}

const NUMERIC_FIELDS = new Set([
  "dayTakeoffs",
  "nightTakeoffs",
  "dayLandings",
  "nightLandings",
  "departureTimezone",
  "arrivalTimezone",
]);

/**
 * Write one field onto a patch, coercing back from the string form a
 * `FieldDiff` carries. Shared by the normal update path and the revert path.
 */
function assignFieldValue(
  patch: Partial<FlightLog>,
  field: string,
  value: string
): void {
  const target = patch as Record<string, unknown>;
  if (NUMERIC_FIELDS.has(field)) target[field] = Number(value) || 0;
  else if (field === "pilotFlying") target[field] = value === "true";
  else target[field] = value;
}

function buildUpdatePatch(op: AcceptableOperation): Partial<FlightLog> {
  if (
    op.kind !== "update_conflict" &&
    op.kind !== "edited_conflict" &&
    op.kind !== "update_safe" &&
    op.kind !== "update_consult"
  ) {
    return {};
  }
  const patch: Partial<FlightLog> = {};
  for (const change of op.changes) {
    if (change.value !== undefined) (patch as Record<string, unknown>)[change.field] = change.value;
    else assignFieldValue(patch, change.field, change.to);
  }
  return patch;
}

/**
 * An airport the patch names comes WHOLE: its ICAO code and its offset on the
 * day flown. The reconciler compares IATA codes and only ever FILLS a blank
 * ICAO, so a report that landed the flight somewhere else changed "SIN" and
 * left "WSSS" — which the Flight Deck, the weather, the brief and the night
 * time all go by. One nobody can look up is left blank, for the next report
 * that can to fill; never the airport it is not.
 */
async function settleAirports(flight: FlightLog, sector: ParsedSector, patch: Partial<FlightLog>): Promise<void> {
  const f = { ...flight, ...patch };
  const out = f.outTime || f.scheduledOut;
  const settle = async (side: "departure" | "arrival", at: number | null) => {
    const [iata, icao, zone] = [`${side}Iata`, `${side}Icao`, `${side}Timezone`] as const;
    const moved = patch[iata] !== undefined && patch[iata] !== flight[iata] && !!(flight[iata] || !flight[icao]);
    if (!moved && !patch[icao]) return;
    const airport = moved
      ? await resolveFlightAirport(patch[iata] === sector[iata] ? sector[icao] : undefined, patch[iata], at)
      : await getAirportByIcao(patch[icao]!);
    if (moved) patch[icao] = airport?.icao ?? "";
    if (airport?.tz) patch[zone] = getAirportTimeInfo(airport.tz, new Date(at ?? Date.now())).offset;
    else if (moved) patch[zone] = 0;
  };
  await settle("departure", flightInstantMs(f.date, out));
  await settle("arrival", flightInstantMs(f.date, f.inTime || f.scheduledIn || out, out));
}

async function postWriteRecalculate(
  flightId: string,
  /** The pilot's Auto-fill switches: with none passed every category was filled, the ones turned off included. */
  autoFill: AutoFillPreferences | undefined
): Promise<void> {
  const flight = await userDb.flights.get(flightId);
  if (!flight) return;
  // The flight's own ICAO is the airport; its IATA only when it has none, and
  // then as the code stood when the flight flew.
  const out = flight.outTime || flight.scheduledOut;
  const [depAp, arrAp] = await Promise.all([
    resolveFlightAirport(flight.departureIcao, flight.departureIata, flightInstantMs(flight.date, out)),
    resolveFlightAirport(
      flight.arrivalIcao,
      flight.arrivalIata,
      flightInstantMs(flight.date, flight.inTime || flight.scheduledIn || out, out)
    ),
  ]);
  const updates = recalculateFlightFields(
    flight,
    depAp ?? null,
    arrAp ?? null,
    autoFill
  );
  if (Object.keys(updates).length > 0) {
    await updateFlight(flightId, updates);
  }
}

/**
 * Ensure a user `Aircraft` record exists for every registration given,
 * deriving engine group + category from the ICAO type so the dashboard's
 * by-engine / by-category rings populate. New records are created; existing
 * records are only BACKFILLED where a field is blank — user-entered values are
 * never clobbered. A registration whose record is in Recently Deleted is left
 * alone: it was binned by hand, and a second record beside it would be a
 * duplicate the moment it was restored.
 */
async function ensureAircraftForFlights(
  pairs: Array<{ reg: string; type: string }>,
  result: ExecutionResult
): Promise<void> {
  const wanted = new Map<string, string>(); // REG → type designator
  for (const { reg, type } of pairs) {
    const spelledAs = (reg || "").toUpperCase().trim();
    if (!spelledAs) continue;
    // As an aeroplane, not as spelled: "9VTNL" is the 9V-TNL already there.
    const R = [...wanted.keys()].find((k) => normalizeRegistration(k) === normalizeRegistration(spelledAs)) ?? spelledAs;
    if (!wanted.has(R) || (!wanted.get(R) && type)) wanted.set(R, type || "");
  }
  if (wanted.size === 0) return;

  let existing: Aircraft[] = [];
  try {
    existing = await userDb.aircraft.toArray();
  } catch {
    return;
  }
  const byReg = new Map(
    existing
      .filter((a) => a.deletedAt == null)
      .map((a) => [normalizeRegistration(a.registration), a])
  );
  const binned = new Set(
    existing
      .filter((a) => a.deletedAt != null)
      .map((a) => normalizeRegistration(a.registration))
  );

  for (const [reg, type] of wanted) {
    const key = normalizeRegistration(reg);
    if (!byReg.has(key) && binned.has(key)) continue;
    try {
      const doc = type ? await getAircraftType(type).catch(() => null) : null;
      const engineType = doc
        ? toEngineType(doc.engineType, doc.engineCount)
        : undefined;
      const category = doc ? toDashboardCategory(doc.category) : undefined;
      const model = doc ? `${doc.manufacturer} ${doc.designator}`.trim() : "";

      const ex = byReg.get(key);
      if (!ex) {
        await addAircraft({
          registration: reg,
          type: type || "",
          typeDesignator: type || "",
          model,
          category: category || "Airplane",
          // From DOC 8643 when the designator resolves; otherwise left
          // unknown rather than assumed.
          engineType,
          isComplex: false,
          isHighPerformance: false,
        });
        result.aircraftCreated++;
      } else {
        const patch: Partial<Aircraft> = {};
        if (!ex.typeDesignator && type) patch.typeDesignator = type;
        if (!ex.type && type) patch.type = type;
        if (!ex.category && category) patch.category = category;
        if (!ex.model && model) patch.model = model;
        if (Object.keys(patch).length > 0) {
          await updateAircraft(ex.id, patch);
          result.aircraftUpdated++;
        }
      }
    } catch (error) {
      result.errors.push({
        operation: `ensure aircraft ${reg}`,
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }
}

/**
 * Build a FlightLog for a simulator session. Sims are logged as flight
 * entries (no aircraftReg / airports) so they surface in the logbook and
 * count toward the dashboard's simulator-instrument totals. The session time
 * populates simulatedInstrumentTime; block/flight time stay zero so a sim
 * never inflates flight-hour totals.
 */

/**
 * Write the report's simulator sessions, skipping any already logged and
 * clearing duplicates a previous build left behind.
 */
async function applySimSessions(
  simSessions: ParsedSimSession[],
  ctx: {
    currentUser: Personnel;
    reportGeneratedAt: number | null | undefined;
    importSource: FlightLog["importSource"];
    reportStamps: Partial<FlightLog>;
    rosterDays: ReportDays | null;
    result: ExecutionResult;
  }
): Promise<void> {
  const { currentUser, reportGeneratedAt, importSource, reportStamps, rosterDays, result } =
    ctx;

  let existingSims: FlightLog[] = [];
  try {
    const allFlights = await userDb.flights.toArray();
    // A binned sim is not one to match against or dedupe into.
    existingSims = allFlights.filter(
      (f) => isLiveFlight(f) && looksLikeSimulator(f)
    );
  } catch {
    // Can't read what's there — fall through and create (rare).
  }

  const today = new Date().toISOString().slice(0, 10);
  // A session still ahead is the company's plan, unless it is closed or a
  // newer report than this one has already spoken for it.
  const isPlan = (f: FlightLog) =>
    f.date >= today &&
    !f.signature &&
    !f.isLocked &&
    !(f.scheduleReportAt && reportGeneratedAt && f.scheduleReportAt > reportGeneratedAt);

  const pairs = pairSimSessions(
    existingSims,
    simSessions.map((sim) => ({
      sim,
      date: sim.date,
      code: (sim.sessionCode || sim.component || "SIM").toUpperCase(),
      outUtc: sim.outUtc,
    }))
  );
  for (const { session, keep, extras } of pairs) {
    const { sim, code } = session;
    try {
      if (keep) {
        // Collapse what an earlier build duplicated.
        for (const extra of extras) {
          await deleteFlight(extra.id);
          result.simDuplicatesRemoved++;
        }
        const patch: Partial<FlightLog> = {};
        // Backfill the identity fields on the survivor so the next import
        // recognises it without needing the structural fallback.
        if (!isSimulatorEntry(keep) || !keep.simSessionCode) {
          Object.assign(patch, entryTypePatch("simulator"), { simSessionCode: keep.simSessionCode || code });
        }
        // Moved while still ahead: the logbook held the old hour, and the
        // Flight Deck told the pilot to be there then.
        if (isPlan(keep) && sim.outUtc && sim.inUtc && (keep.date !== sim.date || keep.outTime !== sim.outUtc || keep.inTime !== sim.inUtc)) {
          const next = buildSimFlight(sim, currentUser, reportGeneratedAt, importSource);
          Object.assign(patch, reportStamps, {
            date: next.date,
            outTime: next.outTime,
            inTime: next.inTime,
            simulatedInstrumentTime: next.simulatedInstrumentTime,
          });
          result.updated++;
        }
        if (Object.keys(patch).length > 0) await updateFlight(keep.id, patch);
        continue;
      }
      const payload = buildSimFlight(sim, currentUser, reportGeneratedAt, importSource);
      await addFlight({ ...payload, ...reportStamps });
      result.simSessionsCreated++;
    } catch (error) {
      result.errors.push({
        operation: `sim session ${sim.date}`,
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  // Sessions still ahead that the company has taken off.
  const claimed = new Set(pairs.flatMap((p) => [p.keep?.id, ...p.extras.map((f) => f.id)]));
  for (const f of existingSims) {
    if (claimed.has(f.id) || !rosterDays || !f.scheduleReportAt || !isPlan(f)) continue;
    if (!speaksFor(rosterDays, flightDay(f, rosterDays.offsetMin))) continue;
    await deleteFlight(f.id);
    result.deleted++;
  }
}

function buildSimFlight(
  sim: ParsedSimSession,
  currentUser: Personnel,
  reportGeneratedAt: number | null | undefined,
  importSource: FlightLog["importSource"]
): FlightLogCreate {
  const duration =
    sim.duration && sim.duration !== "00:00"
      ? sim.duration
      : sim.outUtc && sim.inUtc
        ? (() => {
            let d = hhmmToMinutes(sim.inUtc) - hhmmToMinutes(sim.outUtc);
            if (d < 0) d += 1440;
            return `${String(Math.floor(d / 60)).padStart(2, "0")}:${String(
              d % 60
            ).padStart(2, "0")}`;
          })()
        : "00:00";

  const deviceType = simulatorDeviceType(sim.deviceType);
  const sessionCode = sim.sessionCode || sim.component || "SIM";

  const remarkParts: string[] = [];
  remarkParts.push(`Simulator: ${sim.sessionCode || sim.component || "session"}`);
  if (sim.courseName) remarkParts.push(sim.courseName);
  if (sim.component && sim.component !== sim.sessionCode)
    remarkParts.push(sim.component);
  if (sim.facility) remarkParts.push(`@ ${sim.facility}`);
  if (sim.instructorName) remarkParts.push(`Instructor: ${sim.instructorName}`);
  if (sim.remarks && sim.remarks !== sim.sessionCode)
    remarkParts.push(sim.remarks);
  const remarks = remarkParts.filter(Boolean).join(" — ");

  return {
    date: sim.date,
    flightNumber: "",
    aircraftReg: "",
    aircraftType: deviceType,
    departureIcao: "",
    departureIata: "",
    arrivalIcao: "",
    arrivalIata: "",
    departureTimezone: 0,
    arrivalTimezone: 0,
    scheduledOut: "",
    scheduledIn: "",
    outTime: sim.outUtc || "",
    offTime: "",
    onTime: "",
    inTime: sim.inUtc || "",
    blockTime: "00:00",
    flightTime: "00:00",
    nightTime: "00:00",
    dayTime: "00:00",
    picId: "",
    picName: sim.instructorName || "",
    sicId: currentUser.id,
    sicName: "Self",
    additionalCrew: [],
    pilotFlying: false,
    pilotRole: "Dual",
    picTime: "00:00",
    sicTime: "00:00",
    picusTime: "00:00",
    dualTime: "00:00",
    instructorTime: "00:00",
    dayTakeoffs: 0,
    dayLandings: 0,
    nightTakeoffs: 0,
    nightLandings: 0,
    autolands: 0,
    remarks,
    endorsements: "",
    // Protect the sim-specific fields from recalculation (empty airports).
    manualOverrides: {
      simulatedInstrumentTime: true,
      nightTime: true,
    },
    ifrTime: "00:00",
    actualInstrumentTime: "00:00",
    simulatedInstrumentTime: duration,
    crossCountryTime: "00:00",
    multiPilotTime: "00:00",
    soloTime: "00:00",
    approaches: [],
    holds: 0,
    ipcIcc: false,
    reportGeneratedAt: reportGeneratedAt ?? undefined,
    importSource,
    ...entryTypePatch("simulator"),
    simSessionCode: sessionCode.toUpperCase(),
  };
}

// ============================================================
// Main executor
// ============================================================

export async function executeRosterImport(
  plan: PlannedImport,
  options: ExecuteOptions = {}
): Promise<ExecutionResult> {
  const result: ExecutionResult = {
    created: 0,
    updated: 0,
    deleted: 0,
    identical: 0,
    ignored: 0,
    staleSkipped: 0,
    simSessionsCreated: 0,
    groundDutiesCreated: 0,
    groundDutiesUpdated: 0,
    groundDutiesWithdrawn: 0,
    rosterChanges: [],
    flightChanges: [],
    simDuplicatesRemoved: 0,
    personnelCreated: 0,
    personnelUpdated: 0,
    aircraftCreated: 0,
    aircraftUpdated: 0,
    currenciesSaved: 0,
    documentChanges: [],
    discrepancies: [],
    errors: [],
    touchedFlightIds: [],
  };

  const currentUser = await getLoggingProfile();
  if (!currentUser) {
    result.errors.push({
      operation: "prelude",
      message: "No current user profile — cannot import.",
    });
    return result;
  }

  const reportGeneratedAt = plan.generatedAt ?? null;
  const importSource: FlightLog["importSource"] =
    options.importSource ?? "schedule";

  // Per-stream stamps written onto every touched flight. Defaulted from the
  // plan so a schedule-only / logbook-only import stamps the right stream even
  // when the caller doesn't pass them explicitly.
  const trackingSource: ReportSource =
    importSource === "logbook"
      ? "logbook"
      : importSource === "cross_hydrated"
        ? "cross_hydrated"
        : "schedule";
  const scheduleGeneratedAt =
    options.scheduleGeneratedAt ??
    (trackingSource === "schedule" ? reportGeneratedAt : null);
  const logbookGeneratedAt =
    options.logbookGeneratedAt ??
    (trackingSource === "logbook" ? reportGeneratedAt : null);
  const reportStamps = stampsFor(
    trackingSource,
    scheduleGeneratedAt,
    logbookGeneratedAt
  );

  // Fetch user import preferences once — reused across every create op.
  const storedPrefs = await getUserPreferences().catch(() => null);
  const importDefaults: ImportDefaults = {
    ...DEFAULT_IMPORT_DEFAULTS,
    ...(storedPrefs?.importDefaults ?? {}),
  };
  // The airline a bare report number takes: the pilot's own.
  const airline =
    (await resolvePilotAirline(storedPrefs?.logging?.airline, currentUser.organization)) ?? REPORT_FORMAT_AIRLINE;

  // The roster as it stood, for saying what this report changed.
  const rosterNow = async () =>
    plan.rosterDays
      ? rosterByDay(await userDb.flights.toArray(), await userDb.scheduleEntries.toArray(), plan.rosterDays)
      : null;
  const rosterBefore = await rosterNow();

  // ----- 1. Personnel (always applied; not part of user-reviewed diff) -----
  //
  // Through `putManyWithSync`, NOT a raw `table.put`: the plan's rows already
  // carry the ids the flight rows point at, so `addPersonnel` can't be used —
  // but a bare put leaves nothing on the sync queue, and imported crew then
  // existed only on the device that ran the import.
  try {
    const created = await putManyWithSync(
      userDb.personnel,
      "personnel",
      plan.personnelToCreate,
      "create"
    );
    result.personnelCreated += created.length;
  } catch (error) {
    result.errors.push({
      operation: "create personnel",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }

  try {
    const merged: Personnel[] = [];
    for (const { id, data } of plan.personnelToUpdate) {
      const existing = await userDb.personnel.get(id);
      if (existing) merged.push({ ...existing, ...data });
    }
    const updated = await putManyWithSync(
      userDb.personnel,
      "personnel",
      merged,
      "update"
    );
    result.personnelUpdated += updated.length;
  } catch (error) {
    result.errors.push({
      operation: "update personnel",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }

  // ----- 2. Flight operations -----
  const touchedFlightIds: string[] = [];
  /** Touched only to remember that the pilot turned the report's values down. */
  const keptAsIs = new Set<string>();

  for (const asked of plan.operations) {
    // Turned down: what was a question is, the company's own times and crew are not.
    const anyway = asked.accepted ? [] : takenAnyway(asked);
    const op: AcceptableOperation =
      anyway.length > 0 && "changes" in asked
        ? { ...asked, accepted: true, changes: anyway, declinedChanges: asked.changes.filter((c) => !anyway.includes(c)) }
        : asked;
    // For any update op, work out whether the user was shown a TO/LDG diff
    // (regardless of accept/reject). If so we must persist the decision in
    // remarks so the next import doesn't ask the same question.
    const opChanges =
      op.kind === "update_conflict" ||
      op.kind === "edited_conflict" ||
      op.kind === "update_safe" ||
      op.kind === "update_consult"
        ? [...op.changes, ...(op.declinedChanges ?? [])]
        : [];
    const hasToLdgDiff = opChanges.some((c) => TOLDG_FIELDS.has(c.field));

    if (!op.accepted) {
      // Keep the pilot-vs-company differences on the record. A declined row
      // keeps the pilot's values, which is exactly the case worth being able
      // to show later.
      if ("flight" in op) {
        result.discrepancies.push(
          ...trackedMismatches(op.flight, opChanges, false)
        );
      }

      // Even when rejected, persist the decision so subsequent imports don't
      // keep raising the same question: the TO/LDG call as a timestamp, and
      // every turned-down field as `field -> rejected value`. Both are stored
      // as fields — remarks stay the user's.
      if ("flight" in op && (hasToLdgDiff || opChanges.length > 0)) {
        try {
          const fresh = await userDb.flights.get(op.flight.id);
          if (fresh) {
            const patch: Partial<FlightLog> = {};
            if (hasToLdgDiff && fresh.toLdgDecidedAt === undefined) {
              patch.toLdgDecidedAt = Date.now();
            }
            const decisions = recordDecisions(fresh, { declined: opChanges });
            if (decisions) patch.importDecisions = decisions;
            if (Object.keys(patch).length > 0) {
              await updateFlight(op.flight.id, patch);
              touchedFlightIds.push(op.flight.id);
              // Nothing it states changed, so nothing is worked out again:
              // turning a change down used to recompute the flight anyway.
              keptAsIs.add(op.flight.id);
            }
          }
        } catch (error) {
          result.errors.push({
            operation: `record declined changes on ${op.flight.flightNumber}`,
            message:
              error instanceof Error ? error.message : "Unknown error",
          });
        }
      }

      continue;
    }

    try {
      switch (op.kind) {
        case "create": {
          const payload = await hydrateFlightFromSector(
            op.sector,
            currentUser,
            reportGeneratedAt,
            importSource,
            importDefaults,
            airline
          );
          const created = await addFlight({ ...payload, ...reportStamps });
          touchedFlightIds.push(created.id);
          result.created++;
          break;
        }
        case "update_conflict":
        case "edited_conflict":
        case "update_safe":
        case "update_consult": {
          const patch = buildUpdatePatch(op);
          // The report's own date with its times: left out, the store works
          // one out from the clock times alone (`dateForOut`).
          if (!patch.date && op.sector.date === op.flight.date) patch.date = op.sector.date;
          await settleAirports(op.flight, op.sector, patch);
          if (reportGeneratedAt) patch.reportGeneratedAt = reportGeneratedAt;
          patch.importSource = importSource;
          Object.assign(patch, reportStamps);
          // Record the user's TO/LDG decision so subsequent imports skip the
          // re-flag (see the reconciler's hasToLdgDecisionMarker gate).
          if (hasToLdgDiff && op.flight.toLdgDecidedAt === undefined) {
            patch.toLdgDecidedAt = Date.now();
          }
          // Both halves of the decision are remembered: the parts the user
          // turned down (e.g. keeping their recorded PF/PM) so they aren't
          // re-asked, and the values the accepted changes overwrote so they
          // can be restored later.
          const decisions = recordDecisions(op.flight, {
            declined: op.declinedChanges ?? [],
            applied: op.changes,
          });
          if (decisions) patch.importDecisions = decisions;
          // Same record for an accepted row — the difference happened either
          // way, and the row notes which side the flight now holds.
          result.discrepancies.push(
            ...trackedMismatches(op.flight, op.changes, true),
            ...trackedMismatches(op.flight, op.declinedChanges ?? [], false)
          );
          const updated = await updateFlight(op.flight.id, patch);
          if (!updated) {
            // Row vanished between plan build and execute — surface so the
            // user knows their accepted edit didn't actually take effect.
            result.errors.push({
              operation: `${op.kind} ${op.flight.flightNumber || op.flight.id}`,
              message:
                "Flight no longer exists in IndexedDB — accepted edit was not applied.",
            });
            break;
          }
          console.log(
            `[Import] ${op.kind} applied to ${op.flight.flightNumber || op.flight.id}:`,
            Object.keys(patch).filter(
              (k) => k !== "reportGeneratedAt" && k !== "importSource"
            )
          );
          touchedFlightIds.push(op.flight.id);
          result.updated++;
          const said = flightChange(op.flight, op.changes);
          if (said) result.flightChanges.push(said);
          break;
        }
        case "skip_decided": {
          // The user deliberately reversed an earlier decision. Apply the
          // reverted values and drop the memory for those fields, so the
          // flight goes back to being driven by the report (or by their own
          // restored entry) with a clean slate.
          const patch: Partial<FlightLog> = {};
          for (const revert of op.reverts) {
            // A crew list's `to` is only its words.
            if (revert.value !== undefined) (patch as Record<string, unknown>)[revert.field] = revert.value;
            else assignFieldValue(patch, revert.field, revert.to);
          }
          await settleAirports(op.flight, op.sector, patch);
          const cleared = clearDecisions(
            op.flight,
            op.reverts.map((r) => r.field)
          );
          if (cleared) patch.importDecisions = cleared;
          Object.assign(patch, reportStamps);
          const reverted = await updateFlight(op.flight.id, patch);
          if (!reverted) {
            result.errors.push({
              operation: `revert ${op.flight.flightNumber || op.flight.id}`,
              message:
                "Flight no longer exists in IndexedDB — revert was not applied.",
            });
            break;
          }
          touchedFlightIds.push(op.flight.id);
          result.updated++;
          break;
        }
        case "skip_stale_report": {
          // Counted in the summary, no more: a note on every flight an older
          // file left alone was a month of them To Check, with nothing to do.
          result.staleSkipped++;
          break;
        }
        case "delete_missing": {
          await deleteFlight(op.flight.id);
          result.deleted++;
          break;
        }
        case "skip_identical":
          result.identical++;
          break;
        case "skip_non_airline":
          result.ignored++;
          break;
      }
    } catch (error) {
      result.errors.push({
        operation: `${op.kind} ${JSON.stringify(op).slice(0, 120)}`,
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  // ----- 3. Sim sessions → logbook flight entries (deduped on re-import) ----
  const simSessions = options.simSessions ?? [];
  if (simSessions.length > 0 || plan.rosterDays) {
    await applySimSessions(simSessions, {
      currentUser,
      reportGeneratedAt,
      importSource,
      reportStamps,
      rosterDays: plan.rosterDays,
      result,
    });
  }

  // ----- 3b. Standby / ground duties → the roster table -----
  //
  // The only rows the app keeps a roster for. They have no logbook
  // counterpart, so unlike the old roster there is nothing to reconcile
  // against the flight record — and without them standby is invisible, so
  // neither the rest before a standby nor its contribution to the cumulative
  // duty limits could be checked.
  //
  // `bulkUpsertScheduleEntries` keys on date + dutyCode and enqueues for sync,
  // so re-importing the same report updates rather than duplicates.
  //
  // And what the report no longer carries is withdrawn (`roster-diff.ts`).
  const reported = plan.groundDuties ?? [];
  if (reported.length > 0 || plan.rosterDays) {
    try {
      const { write: groundDuties, withdraw } = planRosterDuties({
        report: plan.rosterDays,
        generatedAt: scheduleGeneratedAt,
        duties: reported,
        entries: await userDb.scheduleEntries.toArray(),
        flights: await userDb.flights.toArray(),
      });
      for (const entry of withdraw) {
        await updateScheduleEntry(entry.id, { reportAt: scheduleGeneratedAt ?? undefined });
        await deleteScheduleEntry(entry.id);
        result.groundDutiesWithdrawn++;
      }
      const { created, updated } = await bulkUpsertScheduleEntries(
        groundDuties.map((duty) => ({
          date: duty.date,
          timeReference: "UTC" as const,
          reportTime: duty.startTime,
          debriefTime: duty.endTime,
          dutyType: duty.dutyType,
          dutyCode: duty.dutyCode,
          dutyDescription: duty.description,
          sectors: [],
          crew: [],
          importedAt: Date.now(),
          ...(scheduleGeneratedAt ? { reportAt: scheduleGeneratedAt } : {}),
        }))
      );
      result.groundDutiesCreated += created;
      result.groundDutiesUpdated += updated;
    } catch (error) {
      result.errors.push({
        operation: "ground duties",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  // ----- 4. Currencies (`currency-import.ts` — what a report may write) -----
  // Batched through the sync queue for the same reason as personnel above.
  try {
    const toWrite: Currency[] = [];
    // The watermark is this device's; what the flights and duties came from is every device's.
    const newest = Math.max((await getReportWatermarks()).schedule ?? 0, newestScheduleReport(await userDb.scheduleEntries.toArray(), await userDb.flights.toArray()));
    const older = !!newest && !!scheduleGeneratedAt && scheduleGeneratedAt < newest;
    const held = plan.currencies.length ? await userDb.currencies.toArray() : [];
    for (const currency of plan.currencies) {
      const existing = currencyOfCode(held, currency.code);
      const said = documentChange(existing, currency, older);
      // A first import adds them all: that is the list itself, not a change to it.
      if (said && held.length > 0) result.documentChanges.push(said);
      if (existing) {
        const next = currencyFromReport(existing, currency, older);
        if (next) toWrite.push(next);
      } else {
        toWrite.push({ ...currency, id: crypto.randomUUID(), createdAt: Date.now() } as Currency);
      }
    }
    const written = await putManyWithSync(
      userDb.currencies,
      "currencies",
      toWrite,
      "update"
    );
    result.currenciesSaved += written.length;
  } catch (error) {
    result.errors.push({
      operation: "currencies",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }

  // ----- 5. Persist discrepancies as DB rows so /discrepancies surfaces them -----
  try {
    const toWrite: Discrepancy[] = [];
    for (const d of result.discrepancies) {
      // Mismatch ids are deterministic so a re-import refreshes the row in
      // place. Carry the original timestamps across: the undo window runs from
      // when the user first accepted, not from the last time they happened to
      // re-upload the same report.
      const existing = await userDb.discrepancies.get(d.id);
      toWrite.push(
        existing
          ? {
              ...d,
              createdAt: existing.createdAt || d.createdAt,
              acceptedAt:
                d.acceptedAt !== undefined
                  ? (existing.acceptedAt ?? d.acceptedAt)
                  : undefined,
            }
          : d
      );
    }
    await putManyWithSync(
      userDb.discrepancies,
      "discrepancies",
      toWrite,
      "update"
    );
  } catch (error) {
    result.errors.push({
      operation: "discrepancies",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }

  // ----- 6. Recompute derived fields on every touched flight, and gather
  //          (reg, type) pairs so we can populate the user Aircraft store. --
  const aircraftPairs: Array<{ reg: string; type: string }> = [];
  for (const id of touchedFlightIds) {
    try {
      const flight = await userDb.flights.get(id);
      if (flight?.isSimulator) continue; // sim fields are set explicitly
      if (flight?.aircraftReg) {
        aircraftPairs.push({
          reg: flight.aircraftReg,
          type: flight.aircraftType || "",
        });
      }
      if (!keptAsIs.has(id)) await postWriteRecalculate(id, storedPrefs?.autoFill);
    } catch {
      // Recompute failures aren't fatal — leave the flight as-is.
    }
  }

  // ----- 7. Correlate flights with aircraft records (engine/category) so
  //          the dashboard reflects 2-engine / jet totals correctly. --------
  //          Every flight the report COVERS, not only those it touched: a
  //          sector the report repeated unchanged is never touched, so its
  //          aircraft used to be left without a record for good.
  for (const op of plan.operations) {
    if (
      (op.kind === "skip_identical" ||
        op.kind === "skip_decided" ||
        op.kind === "skip_stale_report") &&
      op.flight.aircraftReg &&
      !isSimulatorEntry(op.flight)
    ) {
      aircraftPairs.push({
        reg: op.flight.aircraftReg,
        type: op.flight.aircraftType || "",
      });
    }
  }
  try {
    await ensureAircraftForFlights(aircraftPairs, result);
  } catch {
    // Non-fatal — flights are already written.
  }

  // ----- 8. Advance the device-level report watermarks so a later upload of
  //          an OLDER file can be recognised as such. Never moves backwards. --
  try {
    await recordReportImport(trackingSource, reportGeneratedAt);
    if (trackingSource === "cross_hydrated") {
      await recordReportImport("schedule", scheduleGeneratedAt);
      await recordReportImport("logbook", logbookGeneratedAt);
    }
  } catch {
    // Watermarks are advisory — never fail an import over them.
  }

  const rosterAfter = await rosterNow();
  if (rosterBefore && rosterAfter) {
    result.rosterChanges = rosterChanges(rosterBefore, rosterAfter);
    await recordRosterRead({
      generatedAt: scheduleGeneratedAt ?? null,
      importedAt: Date.now(),
      range: plan.rosterDays!.range,
      changes: result.rosterChanges,
      flights: result.flightChanges,
      documents: result.documentChanges,
    }).catch(() => {});
  }
  result.touchedFlightIds = touchedFlightIds;
  return result;
}
