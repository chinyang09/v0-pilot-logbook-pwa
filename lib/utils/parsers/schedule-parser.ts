/**
 * Scoot Schedule CSV Parser — v2
 *
 * Parses "Personal Crew Schedule Report" exports (UTC, Local Base, or Local
 * Station) and returns a PlannedImport describing what WOULD happen — no DB
 * writes occur here. The caller (roster page) presents the plan to the user,
 * the user accepts/rejects per operation, and then executeRosterImport()
 * applies the approved changes.
 *
 * This parser:
 *   1. Reads the CSV header to determine time reference + date range.
 *   2. Extracts each sector's raw times.
 *   3. Normalizes every time to UTC via time-reference-normalizer.
 *   4. Calls reconcileRoster() to classify operations against existing flights.
 *
 * Currency + personnel handling (which the old parser also did) is kept here
 * so callers can use it for side-effect writes separately from flight
 * reconciliation. Crew/currency writes happen inside executeRosterImport()
 * and always proceed — only flight operations go through the review modal.
 */

import { REPORT_FORMAT_AIRLINE, resolvePilotAirline } from "@/lib/airlines/pilot-airline";
import { isBackupCode, isDateOnlyDuty } from "@/lib/utils/roster/duty-runs";
import { nonPicPfRoleOf } from "@/lib/utils/roster/pilot-role";
import type {
  ScheduledCrewMember,
  Currency,
  CrewRole,
  DutyType,
} from "@/types/entities/roster.types";
import type { Personnel } from "@/types/entities/crew.types";
import type { CabinCrewMember, FlightLog } from "@/types/entities/flight.types";
import {
  userDb,
  isLiveFlight,
  getAirportByIata,
  getAirportTimeInfo,
  getAllPersonnel,
  getLoggingProfile,
  getUserPreferences,
  DEFAULT_IMPORT_DEFAULTS,
} from "@/lib/db";
import type { ImportDefaults } from "@/types/db/stores.types";
import type { ParsedSimSession } from "./logbook-parser-v2";
import { parseTrainingDetails } from "./shared/training-details";
import {
  normalizeTimeToUTC,
  parseTimeToken,
  type TimeReference,
} from "./time-reference-normalizer";
import {
  reconcileRoster,
  type ParsedSector,
  type ReconcilerOperation,
  type FieldDiff,
} from "@/lib/utils/roster/reconciler";
import { parseDDMMYYYY } from "./shared/csv-split";
import type { NormalizedDocument, NormalizedRow } from "./types";
import { normalize } from "./shared/name-normalize";
import { parseGeneratedAt } from "./shared/generated-at";
import {
  applyDefaultAcceptance,
  summarizeOperations,
} from "@/lib/utils/roster/plan-summary";
import { normalizeAircraftType } from "./shared/aircraft-type-map";
import { codeConflictMessage, enrichAirportBatch } from "./shared/airport-enricher";
import { icaoForIataAt, isReassignedIata } from "@/lib/airports/code-changes";
import { isWithdrawnFlight, type ReportDays } from "@/lib/utils/roster/roster-diff";
import { warningDaysFor } from "@/lib/utils/roster/currency-import";
import { readReportTotals, type ReportTotals } from "@/lib/utils/roster/report-totals";
import {
  flightMatchWindow,
  inWindow,
  sectorDates,
} from "@/lib/utils/roster/flight-window";

// ============================================================
// Public types
// ============================================================

/**
 * A non-flight duty, with its window normalised to UTC.
 *
 * The times are UTC because everything downstream is: a schedule report states
 * its frame in a header line and eCrew issues the same report in three of
 * them, so a standby window read in the wrong frame is hours out — the same
 * failure the sector times are normalised to avoid.
 */
export interface ParsedGroundDuty {
  /** UTC date the duty starts on. */
  date: string;
  dutyType: DutyType;
  dutyCode: string;
  description: string;
  /** UTC HH:MM. Absent for a day off or leave, which have no window. */
  startTime?: string;
  endTime?: string;
}

export interface PlannedImport {
  success: boolean;
  timeReference: TimeReference;
  dateRange: { start: string; end: string };
  /**
   * "Generated on..." footer of the source report (epoch ms in UTC).
   * Null when the footer wasn't found — stale-report gating disabled.
   */
  generatedAt: number | null;
  /**
   * The report's own "Total Hours and Statistics" — actual where flown,
   * scheduled where not (`lib/utils/roster/report-totals.ts`). Checked against
   * the logbook's figures once the import is written. Null when absent.
   */
  reportTotals: { figures: ReportTotals; range: { start: string; end: string } } | null;
  crewMember: {
    crewId: string;
    name: string;
    base: string;
    role: string;
    aircraftType: string;
  };
  /** Operations from the reconciler — user opts in per row. */
  operations: AcceptableOperation[];
  /**
   * Simulator / training sessions (EBT etc.) parsed from the schedule. The
   * executor logs these as FlightLog entries so they count toward the
   * dashboard's simulator totals. Applied outside the flight review modal.
   */
  simSessions: ParsedSimSession[];
  /**
   * Standby / leave / days off / ground duties, written to `scheduleEntries`.
   *
   * These are the only rows the app keeps a roster for: they have no logbook
   * counterpart, so there is nothing to reconcile against the flight record.
   * Standby is the one that carries regulatory weight — para 6 gives it its
   * own rules and para 12 counts it toward the cumulative duty limits — and
   * without it neither the rest before a standby nor those limits can be
   * checked. Applied outside the flight review modal.
   */
  groundDuties: ParsedGroundDuty[];
  /**
   * The days the schedule report speaks for (`roster-diff.ts`): what it no
   * longer carries on them is withdrawn. Null for a crew logbook report.
   */
  rosterDays: ReportDays | null;
  /** Currency updates — always executed, not user-reviewed. */
  currencies: Omit<Currency, "id" | "createdAt" | "syncStatus">[];
  /** New pilot crew discovered — always executed. */
  personnelToCreate: Personnel[];
  personnelToUpdate: { id: string; data: Partial<Personnel> }[];
  errors: Array<{ line: number; message: string; raw?: string }>;
  warnings: Array<{ line: number; message: string }>;
  summary: {
    toCreate: number;
    toUpdate: number;
    toDelete: number;
    identical: number;
    ignored: number;
    staleSkipped: number;
  };
}

/**
 * A reconciler op plus an acceptance flag. Defaults vary by kind.
 *
 * `declinedChanges` carries field changes the user explicitly turned down on
 * an otherwise-accepted row (e.g. keeping their recorded pilot-flying value),
 * so the executor can remember the decision and not re-raise it next time.
 */
export type AcceptableOperation = ReconcilerOperation & {
  accepted: boolean;
  declinedChanges?: FieldDiff[];
};

/** Which of a plan's missing flights the company has taken off the roster (`isWithdrawnFlight`). */
export function withdrawnBy(plan: Pick<PlannedImport, "rosterDays" | "generatedAt" | "errors">) {
  const today = new Date().toISOString().slice(0, 10);
  return (flight: FlightLog) =>
    plan.errors.length === 0 && isWithdrawnFlight(flight, plan.rosterDays, plan.generatedAt, today);
}

export interface ParseOptions {
  onProgress?: (percent: number, stage: string, detail?: string) => void;
}

// ============================================================
// Constants
// ============================================================

const CREW_ROLE_MAP: Record<string, CrewRole> = {
  CPT: "CPT",
  PIC: "PIC",
  FO: "FO",
  // A senior first officer sits in the FO seat; a SECOND officer is a cruise
  // relief pilot. Neither was mapped, so an SO on an augmented sector was
  // dropped from the flight altogether (the owner's report).
  SFO: "FO",
  SO: "SO",
};

// ============================================================
// Header parsing
// ============================================================

interface ParsedHeader {
  timeReference: TimeReference;
  /**
   * Whether the report actually SAID which zone its times are in.
   *
   * `timeReference` defaults to UTC, and eCrew issues the same report in three
   * frames that differ only by that one header line. A cover page, a reordered
   * export or a failed text extraction that pushes the line out of reach would
   * therefore be read as UTC in silence — and every time in the file would land
   * hours out, as `update_safe`, applied without review. False here means the
   * default was assumed rather than read, and the caller must say so.
   */
  timeReferenceStated: boolean;
  dateRange: { start: string; end: string };
  crewInfo: PlannedImport["crewMember"];
  columnIndices: {
    date: number;
    duties: number;
    details: number;
    reportTimes: number;
    actualTimes: number;
    debriefTimes: number;
    indicators: number;
    crew: number;
  };
  dataStartIndex: number;
}

/** The header's crew line — e.g. "9766 Lim Chin Yang SIN-FO-32N". */
function readCrewLine(rows: NormalizedRow[]): PlannedImport["crewMember"] {
  for (const { raw: line } of rows.slice(0, 10)) {
    const match = line.match(/^(\d+)\s+(.+?)\s+([A-Z]{3})-(\w+)-(\w+)/);
    if (match) {
      return {
        crewId: match[1],
        name: match[2].trim(),
        base: match[3],
        role: match[4],
        aircraftType: match[5],
      };
    }
  }
  return { crewId: "", name: "", base: "", role: "", aircraftType: "" };
}

/**
 * Whose report this is, as its header states it — or null when it does not.
 * Read before parsing, so an import on an account with no "This is me" card
 * can ask "is this you?" instead of refusing a pilot's very first import.
 */
export function readReportSubject(
  doc: NormalizedDocument
): PlannedImport["crewMember"] | null {
  const subject = readCrewLine(doc.rows);
  return subject.crewId && subject.name ? subject : null;
}

function parseHeader(rows: NormalizedRow[]): ParsedHeader {
  let timeReference: TimeReference = "UTC";
  let timeReferenceStated = false;
  let dateRange = { start: "", end: "" };

  for (const { raw: line } of rows.slice(0, 10)) {
    if (line.includes("All times in")) {
      timeReferenceStated = true;
      if (line.includes("Local Base")) timeReference = "LOCAL_BASE";
      else if (line.includes("Local Station")) timeReference = "LOCAL_STATION";
      else timeReference = "UTC";

      const rangeMatch = line.match(
        /(\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}\/\d{2}\/\d{4})/
      );
      if (rangeMatch) {
        dateRange = {
          start: parseDDMMYYYY(rangeMatch[1]),
          end: parseDDMMYYYY(rangeMatch[2]),
        };
      }
      break;
    }
  }

  const crewInfo = readCrewLine(rows);

  // Column header row
  let headerRowIndex = -1;
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    if (
      rows[i].raw.includes("Date") &&
      rows[i].raw.includes("Duties") &&
      rows[i].raw.includes("Details")
    ) {
      headerRowIndex = i;
      break;
    }
  }
  if (headerRowIndex === -1) {
    throw new Error("Could not locate schedule column header row");
  }

  const headerCols = rows[headerRowIndex].cells.map((c) => c.toLowerCase());
  const idx = (needle: string) =>
    headerCols.findIndex((c) => c.includes(needle));

  const columnIndices = {
    date: idx("date"),
    duties: idx("duties"),
    details: idx("details"),
    reportTimes: idx("report"),
    actualTimes: idx("actual"),
    debriefTimes: idx("debrief"),
    indicators: idx("indicator"),
    crew: idx("crew"),
  };

  return {
    timeReference,
    timeReferenceStated,
    dateRange,
    crewInfo,
    columnIndices,
    dataStartIndex: headerRowIndex + 1,
  };
}

// ============================================================
// PDF row regrouping
// ============================================================
//
// The schedule PDF renders each visual table row across 3 - 10 separate
// Y-buckets (top sector, date row, bottom sector, plus crew lines above and
// below). The PDF extractor preserves the underlying Y-coordinate on each
// NormalizedRow, but only one of those buckets — the date row — carries the
// date in the date column. The plain row iterator below was skipping every
// other bucket, which produced "TR278/TR589/…" as orphan deletions because
// the parser never saw the imported flights in the report.
//
// `mergePdfTableRows` walks the data section in document order, drops page
// header / column header / footer artifacts, and groups consecutive PDF
// rows whose Y-coordinates are within `BLOCK_GAP_PX` into a single merged
// row whose cells are newline-joined. After merging, the downstream
// `extractSectorsFromRow` logic — already designed for the multi-line CSV
// cell format — works unchanged on both CSV and PDF inputs.
//
// Threshold tuning: empirical row spacing on Scoot's schedule export is
// ~4 - 10 px between rows of the same entry (sector/date/sector are spaced
// 4 - 5 px; crew lines 9 - 10 px), and 11 - 18 px between entries. 11.0
// cleanly separates every observed boundary without bisecting any entry.

const BLOCK_GAP_PX = 11.0;

function isPdfArtifactRow(row: NormalizedRow): boolean {
  const r = row.raw;
  if (!r.trim()) return true;
  if (r.includes("Personal Crew Schedule Report")) return true;
  if (r.includes("Scoot Pte Ltd")) return true;
  if (r.includes("Schedule Details")) return true;
  if (r.includes("All times in")) return true;
  if (r.startsWith("Generated on") || r.includes(",Generated on")) return true;
  // Column header repeat on subsequent pages
  if (
    row.cells[0]?.trim() === "Date" &&
    (row.cells[1]?.trim() === "Duties" || row.cells[1]?.trim() === "Time")
  ) {
    return true;
  }
  return false;
}

function isScheduleDateRow(row: NormalizedRow, dateColIdx: number): boolean {
  return /^\d{2}\/\d{2}\/\d{4}/.test((row.cells[dateColIdx] || "").trim());
}

/**
 * Merge consecutive rows whose Y values fall within BLOCK_GAP_PX into a
 * single row with newline-joined cells. CSV input — which has undefined `y`
 * — passes through unchanged. The returned array is the same shape as the
 * input so downstream code reads it identically.
 */
function mergePdfTableRows(
  rows: NormalizedRow[],
  header: ParsedHeader
): NormalizedRow[] {
  // Detect format from the first data row's Y. CSV rows have no Y and
  // already pack multiple sectors into a single cell — no merge needed.
  const firstDataRow = rows[header.dataStartIndex];
  if (!firstDataRow || firstDataRow.y === undefined) return rows;

  const dateColIdx = header.columnIndices.date;
  const dataStart = header.dataStartIndex;

  // Find the end of the schedule section. We stop at the "Total Hours and
  // Statistics" or "Code,,,Description" marker, whichever appears first.
  let dataEnd = rows.length;
  for (let i = dataStart; i < rows.length; i++) {
    const r = rows[i].raw;
    if (
      r.includes("Total Hours and Statistics") ||
      r.startsWith("Total Hours") ||
      r.includes("Code,,,Description") ||
      r.includes("Expiry Dates")
    ) {
      dataEnd = i;
      break;
    }
  }

  const out: NormalizedRow[] = [];
  for (let i = 0; i < dataStart; i++) out.push(rows[i]);

  let block: NormalizedRow[] = [];
  let lastY: number | null = null;

  const flush = () => {
    if (block.length === 0) return;
    if (block.length === 1) {
      out.push(block[0]);
      block = [];
      return;
    }
    const numCols = block.reduce((m, r) => Math.max(m, r.cells.length), 0);
    const merged: string[] = new Array(numCols).fill("");
    let dateRowsSeen = 0;
    for (const r of block) {
      if (isScheduleDateRow(r, dateColIdx)) dateRowsSeen++;
      for (let j = 0; j < r.cells.length; j++) {
        const v = (r.cells[j] || "").trim();
        if (!v) continue;
        merged[j] = merged[j] ? `${merged[j]}\n${v}` : v;
      }
    }
    // Sanity: two date rows merged into one entry means the Y threshold is
    // too lax. We log and split conservatively rather than corrupt the
    // import. Each row is re-emitted standalone so downstream parsing at
    // least picks up the date-bearing rows.
    if (dateRowsSeen > 1) {
      console.warn(
        `[Schedule parser] Y-gap merge produced ${dateRowsSeen} date rows ` +
          `in one block; splitting. Block size=${block.length}, Y range=` +
          `[${block[0].y?.toFixed(1)}..${block[block.length - 1].y?.toFixed(1)}]`
      );
      for (const r of block) out.push(r);
      block = [];
      return;
    }
    out.push({
      index: block[0].index,
      raw: merged.join(","),
      cells: merged,
      y: block[0].y,
    });
    block = [];
  };

  for (let i = dataStart; i < dataEnd; i++) {
    const row = rows[i];

    if (isPdfArtifactRow(row)) {
      flush();
      lastY = null;
      continue;
    }

    const y = row.y;
    if (y === undefined) {
      flush();
      out.push(row);
      lastY = null;
      continue;
    }

    if (lastY !== null && Math.abs(lastY - y) > BLOCK_GAP_PX) {
      flush();
    }
    block.push(row);
    lastY = y;
  }
  flush();

  for (let i = dataEnd; i < rows.length; i++) out.push(rows[i]);

  return out;
}

// ============================================================
// Sector extraction (raw, pre-normalization)
// ============================================================

interface RawSector {
  flightNumber: string;
  aircraftType: string;
  departureIata: string;
  arrivalIata: string;
  /** Raw tokens from CSV — still carrying 'A' prefix and ⁺¹ markers */
  rawSchedOut?: string;
  rawSchedIn?: string;
  rawActualOut?: string;
  rawActualIn?: string;
  /** The duty's "Report times" cell — set on its first sector only. */
  rawReport?: string;
  rowDate: string;
  sourceLine: number;
  crew?: ScheduledCrewMember[];
  cabinCrew?: CabinCrewMember[];
}

function extractSectorsFromRow(
  cols: string[],
  header: ParsedHeader,
  lineNumber: number,
  airline: string = REPORT_FORMAT_AIRLINE
): RawSector[] {
  const rowDate = parseDDMMYYYY(cols[header.columnIndices.date] || "");
  if (!rowDate) return [];

  const dutiesCell = cols[header.columnIndices.duties] || "";
  const detailsCell = cols[header.columnIndices.details] || "";
  const actualsCell = cols[header.columnIndices.actualTimes] || "";
  // One report per date row — the duty's — carried by its first sector.
  const reportCell =
    header.columnIndices.reportTimes >= 0 ? cols[header.columnIndices.reportTimes] || "" : "";
  const rawReport = /\d{2}:\d{2}(?:\s*(?:⁺¹|⁻¹|¹)|\+1|-1)?/.exec(reportCell)?.[0];

  const dutyLines = dutiesCell.split(/\r?\n/).filter(Boolean);
  const detailLines = detailsCell.split(/\r?\n/).filter(Boolean);
  const actualLines = actualsCell.split(/\r?\n/).filter(Boolean);

  const sectors: RawSector[] = [];

  for (let i = 0; i < dutyLines.length; i++) {
    const dutyLine = dutyLines[i].trim();
    const detailLine = detailLines[i]?.trim() || "";
    const actualLine = actualLines[i]?.trim() || "";

    // A trailing letter is part of the flight number: "627R" is a return to
    // ramp, which the company counts in its Block Hours (see `isReturnToRamp`).
    const flightMatch = dutyLine.match(/^(\w*\d+[A-Z]?)\s*\[(\w+)\]$/);
    if (!flightMatch) continue;

    let flightNumber = flightMatch[1];
    const hasPrefix = /^[A-Za-z]/.test(flightNumber);
    // A bare number takes the PILOT's airline (`resolvePilotAirline`).
    if (!hasPrefix) flightNumber = `${airline}${flightNumber}`;

    const routeMatch = detailLine.match(/^(\w{3})\s*-\s*(\w{3})/);
    if (!routeMatch) continue;

    // Parse actual-times line — may be scheduled-only, actual-only, or mixed.
    // Supports both day-shift markers: ⁺¹ rolls forward (late-night dep), ⁻¹
    // rolls back (early-morning arr displayed under the next day's row). The
    // PDF prints the forward marker as a bare, space-separated "¹" — "02:05 ¹
    // - 06:30 ¹" — which has to be accepted on the OUT side too, or the range
    // never matches and the sector is dropped for want of an OUT time.
    const timeMatch = actualLine.match(
      /(A?\d{2}:\d{2}(?:\s*(?:⁺¹|⁻¹|¹)|\+1|-1)?)\s*-\s*(A?\d{2}:\d{2}(?:\s*(?:⁺¹|⁻¹|¹)|\+1|-1)?)/
    );

    const sector: RawSector = {
      flightNumber,
      aircraftType: normalizeAircraftType(flightMatch[2]),
      departureIata: routeMatch[1].toUpperCase(),
      arrivalIata: routeMatch[2].toUpperCase(),
      rowDate,
      sourceLine: lineNumber,
    };

    if (timeMatch) {
      const outParsed = parseTimeToken(timeMatch[1]);
      const inParsed = parseTimeToken(timeMatch[2]);
      if (outParsed) {
        if (outParsed.isActual) sector.rawActualOut = timeMatch[1];
        else sector.rawSchedOut = timeMatch[1];
      }
      if (inParsed) {
        if (inParsed.isActual) sector.rawActualIn = timeMatch[2];
        else sector.rawSchedIn = timeMatch[2];
      }
    }

    if (rawReport && sectors.length === 0) sector.rawReport = rawReport;
    sectors.push(sector);
  }

  return sectors;
}

// ============================================================
// Normalization to ParsedSector (UTC)
// ============================================================

interface AirportLookup {
  /** `atMs`: the instant the airport is wanted for — a code that has moved
   *  between airports (`lib/airports/code-changes.ts`) depends on it. */
  (iata: string, atMs?: number): Promise<{ tz: string; icao?: string } | undefined>;
}

/** The epoch ms of a normalised UTC time, or undefined. */
function instantOf(t: { utcDate: string; utcTime: string } | null): number | undefined {
  if (!t) return undefined;
  const ms = Date.parse(`${t.utcDate}T${t.utcTime}:00Z`);
  return Number.isNaN(ms) ? undefined : ms;
}

async function normalizeSector(
  raw: RawSector,
  header: ParsedHeader,
  lookupAirport: AirportLookup,
  baseTz: string | undefined,
  warnings: PlannedImport["warnings"]
): Promise<ParsedSector | null> {
  const [dep, arr] = await Promise.all([
    lookupAirport(raw.departureIata),
    lookupAirport(raw.arrivalIata),
  ]);

  // An unresolved airport only corrupts the TIMES under LOCAL_STATION, where
  // the offset comes from the airport itself. Falling back to UTC there is not
  // a small inaccuracy — it is the whole of that airport's offset, applied to
  // the times as if they were already UTC, and it lands as an auto-applied
  // `update_safe`. Under a UTC report the fallback costs nothing, and under
  // LOCAL_BASE the offset comes from the base airport instead.
  const timesUncertain =
    header.timeReference === "LOCAL_STATION" && (!dep || !arr);

  if (!dep || !arr) {
    const missing = [!dep ? raw.departureIata : "", !arr ? raw.arrivalIata : ""]
      .filter(Boolean)
      .join(" and ");
    warnings.push({
      line: raw.sourceLine,
      message: timesUncertain
        ? `Unknown airport ${missing} on a Local Station report — ${raw.flightNumber}'s times cannot be converted to UTC and need checking.`
        : `Unknown airport: ${missing} — using UTC offset 0`,
    });
  }

  const depTz = dep?.tz || "Etc/UTC";
  const arrTz = arr?.tz || "Etc/UTC";

  const norm = (rawTime: string | undefined, role: "out" | "in") =>
    rawTime
      ? normalizeTimeToUTC({
          rawTime,
          rowDate: raw.rowDate,
          timeReference: header.timeReference,
          role,
          depTz,
          arrTz,
          baseTz,
        })
      : null;

  const schedOut = norm(raw.rawSchedOut, "out");
  const schedIn = norm(raw.rawSchedIn, "in");
  const actOut = norm(raw.rawActualOut, "out");
  const actIn = norm(raw.rawActualIn, "in");
  const report = norm(raw.rawReport, "out");

  // UTC date of the flight anchors on OUT (preferring actual when present).
  const anchor = actOut || schedOut;
  if (!anchor) {
    warnings.push({
      line: raw.sourceLine,
      message: `Sector ${raw.flightNumber} has no parseable OUT time — skipping`,
    });
    return null;
  }

  // Now that the sector has instants, a code that has MOVED between airports
  // (VTZ: VOVZ until 17 Aug 2026, VOVI from then) names the one it meant when
  // the aeroplane was there. The times above were converted on the first
  // answer, which is safe: both sides of a move share a zone.
  const depAt = isReassignedIata(raw.departureIata) ? await lookupAirport(raw.departureIata, instantOf(anchor)) : dep;
  const arrAt = isReassignedIata(raw.arrivalIata)
    ? await lookupAirport(raw.arrivalIata, instantOf(actIn || schedIn) ?? instantOf(anchor))
    : arr;

  return {
    date: anchor.utcDate,
    flightNumber: raw.flightNumber,
    aircraftType: raw.aircraftType,
    departureIata: raw.departureIata,
    arrivalIata: raw.arrivalIata,
    departureIcao: depAt?.icao,
    arrivalIcao: arrAt?.icao,
    scheduledOut: schedOut?.utcTime,
    scheduledIn: schedIn?.utcTime,
    actualOut: actOut?.utcTime,
    actualIn: actIn?.utcTime,
    ...(report ? { reportTime: report.utcTime } : {}),
    sourceLine: raw.sourceLine,
    crew: raw.crew,
    ...(raw.cabinCrew?.length ? { cabinCrew: raw.cabinCrew } : {}),
    ...(timesUncertain ? { timesUncertain: true } : {}),
  };
}

// ============================================================
// Crew parsing (pilots to the seats; cabin crew apart)
// ============================================================

/**
 * A line that STARTS a crew member: "CPT - PIC - 2644 - Prorok Andriy",
 * "FO - 9766 - Lim Chin Yang", "CC - 9966 - Camelia Shome Binte". The role
 * token is 1-4 uppercase letters; an optional sub-role ("PIC") sits between
 * the role and the crew id.
 */
const CREW_MEMBER_START_RE =
  /^([A-Z]{1,4})\s-\s(?:([A-Z]{1,5})\s-\s)?(\d+)\s-\s(.+)$/;

/**
 * Parse the multi-line Crew column into pilot crew members (CPT, FO and SO).
 *
 * The schedule PDF wraps long names onto a second line, e.g.
 *
 *   CPT - PIC - 6409 - Siah Yang Tek,
 *   Timothy
 *   FO - 9766 - Lim Chin Yang
 *
 * A continuation line ("Timothy") has no "ROLE - id - name" shape, so it is
 * appended to the crew member the previous line started. Without this the
 * captain's full name is truncated to "Siah Yang Tek," — the exact
 * lost-detail the schedule report is supposed to supply (owner: "very
 * important"). Continuation tracking spans NON-pilot rows too (CC/CL wrap as
 * well) so a wrapped cabin-crew name never bleeds onto the previous pilot.
 */
export function parseCrewColumn(crewCell: string): ScheduledCrewMember[] {
  return readCrewCell(crewCell).pilots;
}

/**
 * The CABIN crew the same column lists (CL, CC, CIC …), in the report's
 * order — for the Flight Deck's crew list only (the owner, Nov 2026: "include
 * all crew member. But for logbook we only focus on flight crew"). They never
 * take a seat or a crew card; they ride on the flight as `cabinCrew`.
 */
export function parseCabinCrew(crewCell: string): CabinCrewMember[] {
  return readCrewCell(crewCell).cabin;
}

function readCrewCell(crewCell: string): { pilots: ScheduledCrewMember[]; cabin: CabinCrewMember[] } {
  const crew: ScheduledCrewMember[] = [];
  const cabin: CabinCrewMember[] = [];
  const lines = crewCell.split(/\r?\n/);

  let pending: { role: string; commander: boolean; crewId: string; nameParts: string[] } | null =
    null;

  const flush = () => {
    if (!pending) return;
    const roleKey = pending.role.toUpperCase();
    if (CREW_ROLE_MAP[roleKey]) {
      const name = pending.nameParts.join(" ").replace(/\s+/g, " ").trim();
      crew.push({
        role: CREW_ROLE_MAP[roleKey],
        crewId: pending.crewId,
        name,
        ...(pending.commander ? { commander: true } : {}),
      });
    } else {
      const name = pending.nameParts.join(" ").replace(/\s+/g, " ").trim();
      if (name) cabin.push({ role: roleKey, crewId: pending.crewId, name });
    }
    pending = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(CREW_MEMBER_START_RE);
    if (match) {
      flush();
      pending = {
        role: match[1].trim(),
        commander: match[2] === "PIC",
        crewId: match[3],
        nameParts: [match[4].trim()],
      };
    } else if (pending) {
      // Wrapped continuation of the previous member's name.
      pending.nameParts.push(line);
    }
  }
  flush();

  return { pilots: crew, cabin };
}

// ============================================================
// Simulator / training duty detection
// ============================================================

interface RawSimDuty {
  date: string; // YYYY-MM-DD
  dutyCode: string; // "EBT1"
  description: string; // "EBT Day 1"
  startLocal?: string; // HH:MM (report time reference)
  endLocal?: string; // HH:MM
  sourceLine: number;
}

/** A minute count (which may be negative or past 1440) as a wall clock. */
function minuteOfDayToHHMM(total: number): string {
  const m = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Shift a YYYY-MM-DD by whole days. */
function shiftDate(date: string, days: number): string {
  if (!days) return date;
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * A non-flight duty row is a simulator / training session when its code or
 * description matches a known sim/check pattern. EBT (Evidence-Based
 * Training), OPC/LPC (Operator/Licence Proficiency Check), LOFT, LOE and
 * bare "SIM" all run in the simulator. Standby / leave / off codes (SBY*,
 * LOFF, PSL, WSL, BKUP) are deliberately excluded.
 */
export function isSimulatorDuty(code: string, description: string): boolean {
  const c = (code || "").toUpperCase().trim();
  const d = (description || "").toLowerCase();
  if (/^(EBT|OPC|LPC|LOFT|LOE|LST|SIM|SIC?U|PC|LC)\d*$/.test(c)) return true;
  if (/^EBT/.test(c)) return true;
  if (
    d.includes("ebt") ||
    d.includes("simulator") ||
    d.includes("proficiency") ||
    d.includes(" sim ") ||
    d.includes("loft")
  ) {
    return true;
  }
  return false;
}

/**
 * Try to read a simulator/training session out of a NON-flight schedule row.
 * Returns null for standby / leave / off rows.
 */
function tryExtractSimDuty(
  cols: string[],
  header: ParsedHeader,
  lineNumber: number
): RawSimDuty | null {
  const date = parseDDMMYYYY(cols[header.columnIndices.date] || "");
  if (!date) return null;

  const dutyCell = (cols[header.columnIndices.duties] || "").trim();
  const detailCell = (cols[header.columnIndices.details] || "").trim();
  if (!dutyCell) return null;

  const dutyCode = dutyCell.split(/[\s\n]+/)[0];
  if (!isSimulatorDuty(dutyCode, detailCell)) return null;

  // The duty window ("06:15 - 10:15") can land in the report / actual columns
  // depending on the export — scan the whole row for the first HH:MM range.
  const joined = cols.join(" ");
  const range = joined.match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/);

  return {
    date,
    dutyCode,
    description: detailCell,
    startLocal: range?.[1],
    endLocal: range?.[2],
    sourceLine: lineNumber,
  };
}

// ============================================================
// Ground / standby duty detection
// ============================================================

interface RawGroundDuty {
  date: string; // YYYY-MM-DD
  dutyType: DutyType;
  dutyCode: string; // "SBYG", "BKUP", "LOFF"
  description: string;
  startLocal?: string; // HH:MM, in the report's time reference
  endLocal?: string;
  sourceLine: number;
}

/**
 * What kind of duty a non-flight, non-simulator schedule row is.
 *
 * STANDBY has rules of its own (para 6), and a GROUND duty with a window is
 * duty in full (`ground-duty.ts`): both reach para 12's cumulative limits.
 * Leave and days off are recorded because para 5 is written in terms of days
 * free of all duties, so the day a rest calculation needs to know about is
 * exactly the day this row describes.
 *
 * Returns null for a row that names no recognisable duty, which is left alone
 * rather than filed as "ground" on a guess.
 */
export function classifyGroundDuty(
  code: string,
  description: string
): DutyType | null {
  const c = (code || "").toUpperCase().trim();
  const d = (description || "").toLowerCase();
  if (!c) return null;

  // Backup is NOT a standby (the owner): a free day the company may still put
  // something on. It is a date, never a window.
  if (isBackupCode(c)) return "backup";
  // Standby: the company's codes are SBYG / SBYA / SBY….
  if (/^(SBY|STBY|RES)/.test(c) || d.includes("standby")) return "standby";
  // Days off — LOFF (local day off), OOFF (off away from base).
  if (/^[LO]?OFF$/.test(c) || /^(DO|RDO)$/.test(c) || d.includes("day off")) {
    return "off";
  }
  // Leave — annual, compassionate, sick, parental.
  if (/^(ALL|CCL|CSL|SIC|PTL|UPL|ML|LVE)$/.test(c) || d.includes("leave")) {
    return "leave";
  }
  // Anything else with a duty window is a ground duty (office, meeting,
  // medical, course).
  return "ground";
}

/**
 * Read a standby / leave / off / ground duty out of a NON-flight schedule row.
 *
 * These rows were previously dropped outright — the row fell through
 * `tryExtractSimDuty`, which returns null for anything that is not a
 * simulator, and was skipped. Standby has never been tracked as a result, so
 * neither the rest before it nor its contribution to the cumulative duty
 * limits could be checked.
 */
function tryExtractGroundDuty(
  cols: string[],
  header: ParsedHeader,
  lineNumber: number
): RawGroundDuty | null {
  const date = parseDDMMYYYY(cols[header.columnIndices.date] || "");
  if (!date) return null;

  const dutyCell = (cols[header.columnIndices.duties] || "").trim();
  const detailCell = (cols[header.columnIndices.details] || "").trim();
  if (!dutyCell) return null;

  const dutyCode = dutyCell.split(/[\s\n]+/)[0];
  const dutyType = classifyGroundDuty(dutyCode, detailCell);
  if (!dutyType) return null;

  // The window ("06:15 - 18:15") lands in the report / actual columns
  // depending on the export, so scan the row for the first HH:MM range — the
  // same approach `tryExtractSimDuty` takes. A day off or leave is a DATE,
  // never a window: were one printed ("00:00 - 23:59" at base), converting it
  // to UTC would move the day — a Local Base LOFF on the 12th becomes 16:00Z
  // on the 11th — and the calendar would draw it across two half days.
  const range =
    isDateOnlyDuty(dutyType)
      ? null
      : cols.join(" ").match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/);

  return {
    date,
    dutyType,
    dutyCode,
    // A PDF cell wraps its text ("Temporary Shared Parental\nLeave"); the
    // break is the page's, not the duty's.
    description: detailCell.replace(/\s+/g, " ").trim(),
    startLocal: range?.[1],
    endLocal: range?.[2],
    sourceLine: lineNumber,
  };
}

// ============================================================
// Currency parsing
// ============================================================

function parseCurrencies(
  rows: NormalizedRow[],
  startIndex: number
): Omit<Currency, "id" | "createdAt" | "syncStatus">[] {
  const currencies: Omit<Currency, "id" | "createdAt" | "syncStatus">[] = [];

  for (let i = startIndex; i < rows.length; i++) {
    const line = rows[i].raw.trim();
    if (!line || line.startsWith("Training") || line.startsWith("Memos")) break;

    const cols = rows[i].cells;
    const code = cols.find((c) => c && /^[A-Z]/.test(c));
    if (!code) continue;

    const description =
      cols.find(
        (c, idx) => idx > 0 && c.length > 2 && !/^\d{2}\/\d{2}\/\d{4}$/.test(c)
      ) || "";

    const dateCol = cols.find((c) => /^\d{2}\/\d{2}\/\d{4}$/.test(c));
    if (!dateCol) continue;

    currencies.push({
      code,
      description: description || code,
      expiryDate: parseDDMMYYYY(dateCol),
      warningDays: warningDaysFor(code, description),
      criticalDays: 7,
      autoUpdate: true,
      lastUpdatedFrom: "schedule_csv",
    });
  }

  return currencies;
}

// ============================================================
// Main entry point
// ============================================================

export async function parseScheduleCSV(
  doc: NormalizedDocument,
  options: ParseOptions = {}
): Promise<PlannedImport> {
  const { onProgress } = options;

  const plan: PlannedImport = {
    success: false,
    timeReference: "UTC",
    dateRange: { start: "", end: "" },
    generatedAt: null,
    reportTotals: null,
    crewMember: { crewId: "", name: "", base: "", role: "", aircraftType: "" },
    operations: [],
    simSessions: [],
    groundDuties: [],
    rosterDays: null,
    currencies: [],
    personnelToCreate: [],
    personnelToUpdate: [],
    errors: [],
    warnings: [],
    summary: {
      toCreate: 0,
      toUpdate: 0,
      toDelete: 0,
      identical: 0,
      ignored: 0,
      staleSkipped: 0,
    },
  };

  try {
    onProgress?.(5, "Parsing", "Reading CSV header…");
    plan.generatedAt = parseGeneratedAt(doc.rawText);
    if (plan.generatedAt === null) {
      plan.warnings.push({
        line: 0,
        message:
          "Could not find a 'Generated on' footer — stale-report protection is disabled for this import.",
      });
    }
    const header = parseHeader(doc.rows);
    plan.timeReference = header.timeReference;
    plan.dateRange = header.dateRange;
    // The report's own totals, kept with the range they cover: a
    // cross-hydrated import widens `dateRange` to both reports'.
    const figures = readReportTotals(doc.rows);
    plan.reportTotals = figures ? { figures, range: header.dateRange } : null;
    plan.crewMember = header.crewInfo;

    // The report has to SAY which zone it is in. Defaulting to UTC in silence
    // is a whole-file, hours-wide error applied as `update_safe` — the exact
    // shape of mistake nobody reviews.
    if (!header.timeReferenceStated) {
      plan.errors.push({
        line: 0,
        message:
          "This report does not state its time reference (the \"All times in …\" header). " +
          "Reading it could put every time hours out, so nothing was imported. " +
          "Re-export the report from eCrew.",
      });
      return plan;
    }
    if (!header.dateRange.start || !header.dateRange.end) {
      plan.warnings.push({
        line: 0,
        message:
          "Could not read the report's date range — flights it does not mention will not be offered for deletion.",
      });
    }

    // PDF rows arrive one-per-Y-bucket; regroup them so each table entry is
    // a single row whose multi-line cells match the CSV format. No-op for
    // CSV (rows have no Y).
    const rowsForParse = mergePdfTableRows(doc.rows, header);

    onProgress?.(10, "Validating", "Checking user profile…");
    // The user's PICUS-vs-SIC convention, so a PF/PM change can carry the
    // matching pilotRole correction.
    const storedPrefs = await getUserPreferences().catch(() => null);
    const importDefaults: ImportDefaults = {
      ...DEFAULT_IMPORT_DEFAULTS,
      ...(storedPrefs?.importDefaults ?? {}),
    };
    const currentUser = await getLoggingProfile();
    if (!currentUser) {
      throw new Error(
        "No user profile found. Please create a crew member with 'This is me' enabled."
      );
    }
    // The airline a bare report number takes: the pilot's own, not "TR" for
    // every pilot (Muse audit, Dec 2026).
    const airline =
      (await resolvePilotAirline(storedPrefs?.logging?.airline, currentUser.organization)) ?? REPORT_FORMAT_AIRLINE;

    // Whose roster is this? The report names its subject in the header, and
    // nothing was checking it — importing a colleague's PDF would have written
    // their flights into this pilot's logbook as their own, silently, as
    // ordinary creates.
    //
    // Only refused when BOTH ids are present and disagree. A missing id on
    // either side is an unknown, not a mismatch, and blocking on an unknown
    // would break a legitimate import for a pilot who never set their crew id.
    const reportCrewId = (header.crewInfo.crewId || "").trim();
    const myCrewId = (currentUser.crewId || "").trim();
    if (reportCrewId && myCrewId && reportCrewId !== myCrewId) {
      plan.errors.push({
        line: 0,
        message:
          `This report belongs to crew ${reportCrewId}${
            header.crewInfo.name ? ` (${header.crewInfo.name})` : ""
          }, but you are ${myCrewId}. Nothing was imported.`,
      });
      return plan;
    }


    // Airport lookup with in-import cache. Carries ICAO through so the
    // sector record can render airport codes per the user's display
    // preference without a second lookup downstream.
    const airportCache = new Map<
      string,
      { tz: string; icao?: string } | undefined
    >();
    const lookupAirport = async (
      iata: string,
      atMs?: number
    ): Promise<{ tz: string; icao?: string } | undefined> => {
      // Keyed on the airport the code means at that instant, so a moved code
      // caches each of its airports and an unmoved one caches once.
      const key = `${iata}|${icaoForIataAt(iata, atMs) ?? ""}`;
      if (airportCache.has(key)) return airportCache.get(key);
      const a = await getAirportByIata(iata, atMs);
      const entry = a?.tz ? { tz: a.tz, icao: a.icao } : undefined;
      airportCache.set(key, entry);
      return entry;
    };

    onProgress?.(15, "Loading", "Fetching existing personnel…");
    const existingPersonnel = await getAllPersonnel();
    const crewCache = new Map<string, string>();
    existingPersonnel.forEach((p) => {
      crewCache.set(p.name.toLowerCase(), p.id);
      if (p.crewId) crewCache.set(p.crewId, p.id);
    });

    onProgress?.(20, "Parsing", "Extracting sectors…");

    // Stage A: raw extraction per row
    const rawSectors: RawSector[] = [];
    const rawSimDuties: RawSimDuty[] = [];
    const rawGroundDuties: RawGroundDuty[] = [];
    // The days this report has a row for: read, or not — a day it could not
    // be read on is never taken to have lost its duty.
    const readDays = new Set<string>();
    const unreadDays = new Set<string>();
    const flownDays = new Set<string>();
    const currencyStartMarker = "Code,,,Description";
    let currencyStartIdx = -1;

    for (let i = header.dataStartIndex; i < rowsForParse.length; i++) {
      const { raw, cells } = rowsForParse[i];
      if (raw.includes(currencyStartMarker)) {
        currencyStartIdx = i + 1;
        break;
      }
      if (!raw.trim() || raw.startsWith("Total Hours")) continue;

      const cols = cells;
      const duties = cols[header.columnIndices.duties] || "";
      if (!duties.match(/\d+\s*\[/)) {
        // Not a flight — capture simulator / training duty rows (EBT etc.),
        // then standby / leave / off / ground. Everything that is not a
        // simulator used to fall off the end here, which is why standby has
        // never been tracked.
        const sim = tryExtractSimDuty(cols, header, i + 1);
        if (sim) {
          rawSimDuties.push(sim);
          readDays.add(sim.date);
          continue;
        }
        const ground = tryExtractGroundDuty(cols, header, i + 1);
        if (ground) {
          rawGroundDuties.push(ground);
          readDays.add(ground.date);
        } else {
          const day = parseDDMMYYYY(cols[header.columnIndices.date] || "");
          if (day && duties.trim()) unreadDays.add(day);
        }
        continue;
      }

      try {
        const sectors = extractSectorsFromRow(cols, header, i + 1, airline);

        // Crew → personnel diff
        const crewMembers = parseCrewColumn(
          cols[header.columnIndices.crew] || ""
        );
        for (const member of crewMembers) {
          const normalizedName = normalize(member.name);
          if (crewCache.has(normalizedName) || crewCache.has(member.crewId)) {
            member.personnelId = crewCache.get(normalizedName) || crewCache.get(member.crewId);
            continue;
          }
          const truncatedMatch = existingPersonnel.find(
            (p) =>
              !p.crewId && normalizedName.startsWith(normalize(p.name))
          );
          if (truncatedMatch) {
            plan.personnelToUpdate.push({
              id: truncatedMatch.id,
              data: {
                name: member.name,
                crewId: member.crewId,
                updatedAt: Date.now(),
              },
            });
            crewCache.set(normalizedName, truncatedMatch.id);
            crewCache.set(member.crewId, truncatedMatch.id);
            member.personnelId = truncatedMatch.id;
          } else {
            const newPerson: Personnel = {
              id: crypto.randomUUID(),
              name: member.name,
              crewId: member.crewId,
              // The pilot's own company, as their crew card names it: it is their roster.
              organization: currentUser.organization || "Scoot",
              roles: member.role === "FO" || member.role === "SO" ? ["SIC"] : ["PIC"],
              isMe: false,
              createdAt: Date.now(),
              syncStatus: "pending",
            };
            plan.personnelToCreate.push(newPerson);
            crewCache.set(normalizedName, newPerson.id);
            crewCache.set(member.crewId, newPerson.id);
            member.personnelId = newPerson.id;
          }
        }

        const cabinCrew = parseCabinCrew(cols[header.columnIndices.crew] || "");
        for (const sector of sectors) {
          sector.crew = crewMembers;
          if (cabinCrew.length > 0) sector.cabinCrew = cabinCrew;
        }
        rawSectors.push(...sectors);
        const day = parseDDMMYYYY(cols[header.columnIndices.date] || "");
        if (day && sectors.length > 0) {
          readDays.add(day);
          flownDays.add(day);
        } else if (day) unreadDays.add(day);
      } catch (error) {
        const day = parseDDMMYYYY(cols[header.columnIndices.date] || "");
        if (day) unreadDays.add(day);
        plan.errors.push({
          line: i + 1,
          message:
            error instanceof Error
              ? error.message
              : "Error parsing row",
        });
      }
    }

    // Pre-enrich airports referenced by the parsed sectors so the per-sector
    // `lookupAirport` calls in Stage B hit local IndexedDB. Missing IATAs go
    // through the same chain as logbook imports: MongoDB cache → FR24 →
    // write back. Also hydrates the user's home base airport.
    const uniqueIatasForEnrich = new Set<string>()
    if (header.crewInfo?.base) uniqueIatasForEnrich.add(header.crewInfo.base.toUpperCase())
    for (const s of rawSectors) {
      if (s.departureIata) uniqueIatasForEnrich.add(s.departureIata.toUpperCase())
      if (s.arrivalIata) uniqueIatasForEnrich.add(s.arrivalIata.toUpperCase())
    }
    if (uniqueIatasForEnrich.size > 0) {
      onProgress?.(45, "Resolving airports", `${uniqueIatasForEnrich.size} unique codes…`)
      const airportEnrich = await enrichAirportBatch(
        Array.from(uniqueIatasForEnrich),
        ({ current, total, code }) => {
          const pct = 45 + Math.floor((current / total) * 5)
          onProgress?.(pct, "Resolving airports", `${current}/${total}: ${code}`)
        }
      )
      for (const conflict of airportEnrich?.codeConflicts ?? []) {
        plan.warnings.push({ line: 0, message: codeConflictMessage(conflict) })
      }
      // The in-import airportCache inside lookupAirport will pick up the
      // newly-written records on its next call — no need to invalidate it
      // because it hasn't been populated yet (Stage B hasn't started).
    }

    // Base airport TZ (required for LOCAL_BASE; informational otherwise).
    // Read AFTER the enrichment above, which is what fetches the base when the
    // local table does not have it — reading it first meant a device whose
    // table was missing the base failed on the first import and worked on the
    // second.
    const baseAirport = header.crewInfo.base
      ? await getAirportByIata(header.crewInfo.base)
      : undefined;
    const baseTz = baseAirport?.tz;

    // A Local Base report cannot be read without the base's zone: every time
    // in it converts to nothing. Carrying on dropped every sector one by one
    // as "no parseable OUT time", and the reconciler then offered to DELETE
    // the flights those sectors should have matched — while the sims, which
    // fall back to offset 0, went in eight hours out. Refuse the whole report.
    if (header.timeReference === "LOCAL_BASE" && !baseTz) {
      plan.errors.push({
        line: 0,
        message:
          `Could not find the timezone of your base airport (${
            header.crewInfo.base || "not stated in the report"
          }), which this Local Base report's times are written in. ` +
          "Nothing was imported. Check your connection and try again.",
      });
      return plan;
    }

    onProgress?.(50, "Normalizing", "Converting times to UTC…");

    // Stage B: normalize to UTC — sequential per sector
    const parsedSectors: ParsedSector[] = [];
    for (const raw of rawSectors) {
      const normalized = await normalizeSector(
        raw,
        header,
        lookupAirport,
        baseTz,
        plan.warnings
      );
      if (normalized) parsedSectors.push(normalized);
      else unreadDays.add(raw.rowDate);
    }

    plan.rosterDays = {
      range: header.dateRange,
      offsetMin: header.timeReference === "UTC" || !baseTz ? 0 : Math.round(getAirportTimeInfo(baseTz).offset * 60),
      read: [...readDays],
      unread: [...unreadDays],
      flown: [...flownDays],
    };

    onProgress?.(75, "Reconciling", "Comparing against existing flights…");

    // Stage C: load the flights this report could be talking about.
    //
    // The MATCH window covers the sectors as well as the header's stated
    // range: eCrew includes the trailing leg of a duty that starts on the last
    // day, so a "01/01 - 31/01" report carries a 01/02 row. Filtering to the
    // stated range left that flight out of the pool entirely, and the sector
    // then had nothing to match against and was created afresh on every
    // upload. The DELETE scope is unaffected — the reconciler re-checks
    // `csvDateRange` itself.
    const rangeStart = header.dateRange.start;
    const rangeEnd = header.dateRange.end;
    const matchWindow = flightMatchWindow(
      { start: rangeStart, end: rangeEnd },
      sectorDates(parsedSectors)
    );
    const allFlights = await userDb.flights.toArray();
    // Flights in the recycle bin are not "existing" as far as a report is
    // concerned — matching one would silently update, and so resurrect, a
    // flight the user deleted.
    const flightsInRange = allFlights.filter(
      (f: FlightLog) => isLiveFlight(f) && inWindow(f.date, matchWindow)
    );

    const operations = reconcileRoster({
      sectors: parsedSectors,
      existingFlights: flightsInRange,
      binnedFlights: allFlights.filter((f) => !isLiveFlight(f) && inWindow(f.date, matchWindow)),
      csvDateRange: { start: rangeStart, end: rangeEnd },
      reportGeneratedAt: plan.generatedAt,
      reportSource: "schedule",
      scheduleGeneratedAt: plan.generatedAt,
      currentUser: { id: currentUser.id, crewId: currentUser.crewId },
      airline,
      nonPicPfRole: nonPicPfRoleOf(currentUser, importDefaults.nonPicPfRole),
      pfRoleFrom: currentUser.pfRoleFrom ?? null,
      // Use the v2 safe/consult split so crew-only changes (incl. the
      // truncated→full name upgrade) auto-apply, while time/route changes on
      // already-flown flights still ask for confirmation.
      useLegacyUpdateConflict: false,
    });

    // Apply default acceptance flags + summary counts (shared helpers).
    plan.operations = applyDefaultAcceptance(operations, withdrawnBy(plan));
    plan.summary = summarizeOperations(plan.operations);

    // Simulator / training sessions — duty rows enriched from the report's
    // "Training Details" section (times, course, facility, instructor). Times
    // are converted from the report's Local Base reference to UTC.
    onProgress?.(88, "Parsing", "Reading simulator sessions…");
    if (rawSimDuties.length > 0) {
      // Sims run at the home base facility; Local Base / Local Station times
      // convert to UTC via the base offset. A UTC report needs no shift.
      const baseOffset =
        header.timeReference === "UTC"
          ? 0
          : baseTz
            ? getAirportTimeInfo(baseTz).offset
            : 0;
      const trainingByDate = parseTrainingDetails(doc.rawText);

      const shiftToUtc = (hhmm?: string): string | undefined => {
        if (!hhmm) return undefined;
        const [h, m] = hhmm.split(":").map(Number);
        if (Number.isNaN(h) || Number.isNaN(m)) return undefined;
        let total = h * 60 + m - Math.round(baseOffset * 60);
        total = ((total % 1440) + 1440) % 1440;
        return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(
          total % 60
        ).padStart(2, "0")}`;
      };
      const durationHHMM = (start?: string, end?: string): string => {
        if (!start || !end) return "00:00";
        const [sh, sm] = start.split(":").map(Number);
        const [eh, em] = end.split(":").map(Number);
        if ([sh, sm, eh, em].some(Number.isNaN)) return "00:00";
        let diff = eh * 60 + em - (sh * 60 + sm);
        if (diff < 0) diff += 1440;
        return `${String(Math.floor(diff / 60)).padStart(2, "0")}:${String(
          diff % 60
        ).padStart(2, "0")}`;
      };

      for (const sim of rawSimDuties) {
        const td = trainingByDate.get(sim.date);
        const startLocal = td?.startLocal ?? sim.startLocal;
        const endLocal = td?.endLocal ?? sim.endLocal;
        // The report's day is the base's: an 06:15 start is the evening before in UTC.
        const [startH, startM] = (startLocal ?? "").split(":").map(Number);
        const dayShift = Number.isNaN(startH) || Number.isNaN(startM)
          ? 0
          : Math.floor((startH * 60 + startM - Math.round(baseOffset * 60)) / 1440);
        plan.simSessions.push({
          date: shiftDate(sim.date, dayShift),
          duration: durationHHMM(startLocal, endLocal),
          deviceType:
            td?.deviceType ||
            normalizeAircraftType(header.crewInfo.aircraftType) ||
            "SIM",
          sessionCode: sim.dutyCode || td?.component || "SIM",
          remarks: sim.description || "",
          sourceLine: sim.sourceLine,
          outUtc: shiftToUtc(startLocal),
          inUtc: shiftToUtc(endLocal),
          courseName: td?.courseName,
          component: td?.component,
          facility: td?.facility,
          instructorName: td?.instructorName,
        });
      }
    }

    // Standby / leave / off / ground duties → the roster table.
    onProgress?.(89, "Parsing", "Reading standby and ground duties…");
    if (rawGroundDuties.length > 0) {
      // These sit at or around home base — a standby is served at home or in
      // local accommodation — so Local Base and Local Station both convert
      // through the base offset. A UTC report needs no shift.
      const baseOffsetMin =
        header.timeReference === "UTC"
          ? 0
          : baseTz
            ? Math.round(getAirportTimeInfo(baseTz).offset * 60)
            : 0;

      for (const duty of rawGroundDuties) {
        if (!duty.startLocal || !duty.endLocal) {
          // Leave and days off carry no window — a date, not a duty period.
          plan.groundDuties.push({
            date: duty.date,
            dutyType: duty.dutyType,
            dutyCode: duty.dutyCode,
            description: duty.description,
          });
          continue;
        }

        const [sh, sm] = duty.startLocal.split(":").map(Number);
        const [eh, em] = duty.endLocal.split(":").map(Number);
        if ([sh, sm, eh, em].some(Number.isNaN)) continue;

        const startLocalMin = sh * 60 + sm;
        let endLocalMin = eh * 60 + em;
        if (endLocalMin <= startLocalMin) endLocalMin += 1440; // crosses midnight

        // Converting to UTC can move the DATE — an 06:00 SGT standby is 22:00
        // the previous day in UTC — and the app keys a duty on its UTC date.
        const startUtcTotal = startLocalMin - baseOffsetMin;
        const dayShift = Math.floor(startUtcTotal / 1440);
        const endUtcTotal = endLocalMin - baseOffsetMin;

        plan.groundDuties.push({
          date: shiftDate(duty.date, dayShift),
          dutyType: duty.dutyType,
          dutyCode: duty.dutyCode,
          description: duty.description,
          startTime: minuteOfDayToHHMM(startUtcTotal),
          // End is stated as a wall clock like every other duty boundary; an
          // end earlier than the start means the next day, the same
          // convention `ScheduleEntry.debriefTime` already carries.
          endTime: minuteOfDayToHHMM(endUtcTotal),
        });
      }
    }

    // Currencies
    onProgress?.(90, "Parsing", "Reading currency dates…");
    if (currencyStartIdx > 0) {
      plan.currencies = parseCurrencies(rowsForParse, currencyStartIdx);
    }

    onProgress?.(100, "Complete", "Plan ready for review");
    plan.success = plan.errors.length === 0;
  } catch (error) {
    plan.errors.push({
      line: 0,
      message: error instanceof Error ? error.message : "Unknown error",
    });
    plan.success = false;
  }

  return plan;
}

// ============================================================
// CSV type detector (unchanged from v1)
// ============================================================

