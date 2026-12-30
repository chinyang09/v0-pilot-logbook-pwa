/**
 * Import review — flight card.
 *
 * Renders an import operation using the SAME `FlightCardBody` the logbook list
 * uses, so a pending change looks like the flight it will become. Slots that
 * change show the old value struck through in grey ahead of the new value in
 * the accent colour.
 *
 * Two deliberate departures from the logbook card:
 *   - no PF/PM and no day/night landing chips (the split is decided by our own
 *     sun calculator, so echoing the company's counts would be misleading);
 *   - a day/night flag appears only when our calculation disagrees with the
 *     company's report, carrying the sunrise/sunset evidence and an explicit
 *     opt-in for the rare case the user wants the company's figures instead.
 */

"use client";

import { formatDay } from "@/lib/utils/date";
import { shownClock, shownDay } from "@/lib/utils/shown-time";
import { Trash2, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { SunTimeline, DayNightChoice } from "./sun-timeline";
import { allowedRolesFor } from "@/lib/utils/roster/pilot-role";
import type { PilotRole } from "@/types/entities/flight.types";
import type { FieldDiff } from "@/lib/utils/roster/reconciler";
import { takenAnyway } from "@/lib/utils/roster/classification";
import type { AcceptableOperation } from "@/lib/utils/parsers/schedule-parser";
import type { FlightLog } from "@/types/entities/flight.types";
import type { DisplayPreferences } from "@/types/db/stores.types";
import { FlightCardBody } from "@/components/flight-card-body";
import { OptionPair } from "./option-pair";
import { getAirportDisplayCode } from "@/lib/utils/airport-display";
import { usePreferences } from "@/components/providers/preferences-provider";
import { TIME_CATEGORIES, categoryLabel, roleLabel, type LogbookAuthority } from "@/lib/utils/logbook-rules";
import { flightFieldLabel } from "@/lib/utils/field-labels";

/** Field slots the card body already draws. */
const CHROME_FIELDS = new Set([
  "flightNumber",
  "departureIata",
  "arrivalIata",
  "outTime",
  "inTime",
  "scheduledOut",
  "scheduledIn",
  "blockTime",
  "aircraftReg",
  "aircraftType",
  "picName",
  "sicName",
  // Rendered as PF/PM in the card's bottom-right slot.
  "pilotFlying",
  // Rendered by the RoleChoice picker.
  "pilotRole",
]);

/**
 * Never surfaced as a change chip: internal plumbing, plus the fields the
 * import card intentionally doesn't reflect (pilot flying, and the day/night
 * takeoff & landing counts — those are flagged separately when they differ).
 */
const HIDDEN_FIELDS = new Set([
  "picId",
  "sicId",
  "departureIcao",
  "arrivalIcao",
  "departureTimezone",
  "arrivalTimezone",
  "importSource",
  "reportGeneratedAt",
  "scheduleReportAt",
  "logbookReportAt",
  "remarks",
  "dayTakeoffs",
  "nightTakeoffs",
  "dayLandings",
  "nightLandings",
]);

/** An hour category takes the pilot's logbook rules' name; anything else its own. */
function fieldLabel(field: string, authority: LogbookAuthority): string {
  const category = TIME_CATEGORIES.find((c) => c.field === field);
  return category ? categoryLabel(category, authority).label : flightFieldLabel(field);
}

const CLOCK_FIELDS = new Set(["outTime", "offTime", "onTime", "inTime", "scheduledOut", "scheduledIn", "reportTime"]);

const TOLDG_FIELDS = [
  "dayTakeoffs",
  "nightTakeoffs",
  "dayLandings",
  "nightLandings",
] as const;

export type CardTone = "create" | "safe" | "consult" | "conflict" | "delete";


// ============================================================
// Operation → displayable flight
// ============================================================

const EMPTY_FLIGHT: FlightLog = {
  id: "",
  date: "",
  flightNumber: "",
  aircraftReg: "",
  aircraftType: "",
  departureIcao: "",
  departureIata: "",
  arrivalIcao: "",
  arrivalIata: "",
  departureTimezone: 0,
  arrivalTimezone: 0,
  scheduledOut: "",
  scheduledIn: "",
  outTime: "",
  offTime: "",
  onTime: "",
  inTime: "",
  blockTime: "",
  flightTime: "",
  nightTime: "",
  dayTime: "",
  picId: "",
  picName: "",
  sicId: "",
  sicName: "",
  additionalCrew: [],
  pilotFlying: false,
  pilotRole: "SIC",
  picTime: "",
  sicTime: "",
  picusTime: "",
  dualTime: "",
  instructorTime: "",
  dayTakeoffs: 0,
  dayLandings: 0,
  nightTakeoffs: 0,
  nightLandings: 0,
  autolands: 0,
  remarks: "",
  endorsements: "",
  manualOverrides: {},
  ifrTime: "",
  actualInstrumentTime: "",
  simulatedInstrumentTime: "",
  crossCountryTime: "",
  multiPilotTime: "",
  soloTime: "",
  approaches: [],
  holds: 0,
  ipcIcc: false,
  createdAt: 0,
  syncStatus: "pending",
};

/**
 * The flight to draw. Updates and deletions render the EXISTING flight (the
 * diffs then show what changes); a create has no flight yet, so we project the
 * parsed sector into the same shape.
 */
function displayFlight(op: AcceptableOperation): FlightLog {
  if ("flight" in op && op.flight) return op.flight;
  if (!("sector" in op) || !op.sector) return EMPTY_FLIGHT;

  const s = op.sector;
  const crew = s.crew ?? [];
  // The seats as the import will write them (`deriveSectorCrew`): the
  // COMMANDER in the left seat, a first officer in the right, and every other
  // pilot — a second captain, a second FO, a second officer — on board as a
  // relief pilot.
  const captains = crew.filter((c) => c.role === "CPT" || c.role === "PIC");
  const cpt = captains.find((c) => c.commander) ?? captains[0];
  const fo = crew.find((c) => c.role === "FO");
  const relief = crew.filter((c) => (c.role === "CPT" || c.role === "PIC" || c.role === "FO" || c.role === "SO") && c !== cpt && c !== fo);

  return {
    ...EMPTY_FLIGHT,
    id: `sector-${s.sourceLine}`,
    date: s.date,
    flightNumber: s.flightNumber || "",
    aircraftReg: s.aircraftReg || "",
    aircraftType: s.aircraftType || "",
    departureIata: s.departureIata || "",
    departureIcao: s.departureIcao || "",
    arrivalIata: s.arrivalIata || "",
    arrivalIcao: s.arrivalIcao || "",
    scheduledOut: s.scheduledOut || "",
    scheduledIn: s.scheduledIn || "",
    outTime: s.actualOut || "",
    inTime: s.actualIn || "",
    blockTime: s.blockTime || "",
    picName: cpt?.name || s.picResolvedName || "",
    sicName: fo?.name || "",
    additionalCrew: relief.map((c) => ({ name: c.name, role: "Relief Pilot" as const })),
  };
}

// ============================================================
// Day/night discrepancy flag
// ============================================================

/** "day"/"night" verdict implied by a set of day/night counts. */
function verdictFrom(
  diffs: Map<string, FieldDiff>,
  side: "Takeoffs" | "Landings",
  pick: (d: FieldDiff) => string | undefined
): string {
  const night = Number(pick(diffs.get(`night${side}`) as FieldDiff) ?? 0);
  const day = Number(pick(diffs.get(`day${side}`) as FieldDiff) ?? 0);
  if (night > 0 && day === 0) return "Night";
  if (day > 0 && night === 0) return "Day";
  return night > 0 ? "Night" : "Day";
}

/**
 * Shown ONLY when our sun-position calculation disagrees with the company's
 * day/night split. Instead of asserting "differs from company — NIGHT", it
 * draws the day/night bar with the event marked on it, then offers a
 * two-option choice defaulting to our calculation.
 */
function DayNightFlag({
  op,
  diffs,
  useCompany,
  onUseCompanyChange,
  displayPrefs,
}: {
  op: AcceptableOperation;
  diffs: Map<string, FieldDiff>;
  useCompany: boolean;
  onUseCompanyChange?: (v: boolean) => void;
  displayPrefs?: DisplayPreferences;
}) {
  const disagreements = TOLDG_FIELDS.filter(
    (f) => diffs.get(f)?.companyValue !== undefined
  );
  // The company and the sun agree, and the logbook has the other: nothing to
  // choose between, but a card that asks has to say what it would change.
  const moved = (side: "Takeoffs" | "Landings") => {
    const [day, night] = [diffs.get(`day${side}`), diffs.get(`night${side}`)];
    return !!day && !!night && !diffs.has("pilotFlying") && Number(day.from) + Number(night.from) > 0 && Number(day.to) + Number(night.to) > 0;
  };
  if (disagreements.length === 0 && !moved("Takeoffs") && !moved("Landings")) return null;

  const sector = "sector" in op ? op.sector : undefined;
  const ctx = sector?.toLdgContext;
  const sides: Array<"Takeoffs" | "Landings"> = [];
  for (const side of ["Takeoffs", "Landings"] as const) {
    if (moved(side) || disagreements.some((f) => f.endsWith(side))) sides.push(side);
  }

  const airportPref = displayPrefs?.airportIdentifier ?? "icao";

  return (
    <div className="mt-1.5 rounded-lg bg-muted/40 px-2 py-1.5">
      {sides.map((side) => {
        const isTakeoff = side === "Takeoffs";
        const agreed = !disagreements.some((f) => f.endsWith(side));
        return (
          <div key={side} className={cn(sides.length > 1 && "mb-1.5 last:mb-0")}>
            <SunTimeline
              kind={isTakeoff ? "takeoff" : "landing"}
              airport={getAirportDisplayCode(
                isTakeoff ? sector?.departureIcao : sector?.arrivalIcao,
                isTakeoff ? sector?.departureIata : sector?.arrivalIata,
                airportPref
              )}
              eventUtc={isTakeoff ? (ctx?.offUtc ?? ctx?.outUtc) : (ctx?.onUtc ?? ctx?.inUtc)}
              sunriseUtc={isTakeoff ? ctx?.depSunriseUtc : ctx?.arrSunriseUtc}
              sunsetUtc={isTakeoff ? ctx?.depSunsetUtc : ctx?.arrSunsetUtc}
              clock={(t) => shownClock(sector?.date ?? "", t, displayPrefs)}
              // Sits on the header row, so the control is reachable without
              // scrolling past the graphic on a phone.
              action={agreed ? (
                <span className="flex items-baseline gap-1.5 text-xs">
                  <span className="text-muted-foreground line-through decoration-muted-foreground/60">{verdictFrom(diffs, side, (d) => d?.from)}</span>
                  <span className="font-semibold text-primary">{verdictFrom(diffs, side, (d) => d?.to)}</span>
                </span>
              ) : (
                <DayNightChoice
                  ours={verdictFrom(diffs, side, (d) => d?.to)}
                  company={verdictFrom(diffs, side, (d) => d?.companyValue)}
                  useCompany={useCompany}
                  onChange={onUseCompanyChange}
                />
              )}
            />
          </div>
        );
      })}
    </div>
  );
}

/**
 * Pilot-flying + role.
 *
 * Two decisions, presented as one block: keep the value already in your
 * logbook, or take the company's. Selecting one dims the other, so which side
 * wins is visible rather than inferred. The role picker only comes alive when
 * the company's PF/PM is accepted — keeping your own record means keeping your
 * own role with it.
 */
function PilotFlyingChoice({
  diffs,
  flight,
  useRecorded,
  onUseRecordedChange,
  roleOverride,
  onRoleChange,
}: {
  diffs: Map<string, FieldDiff>;
  flight: FlightLog;
  useRecorded: boolean;
  onUseRecordedChange?: (v: boolean) => void;
  roleOverride?: PilotRole;
  onRoleChange?: (role: PilotRole) => void;
}) {
  const authority = usePreferences().preferences.logging.authority;
  const pfDiff = diffs.get("pilotFlying");
  if (!pfDiff) return null;

  const roleDiff = diffs.get("pilotRole");
  const nowFlying = pfDiff.to === "true";
  const rolesEnabled = !useRecorded && Boolean(roleDiff);
  const selectedRole =
    roleOverride ?? (roleDiff ? (roleDiff.to as PilotRole) : flight.pilotRole);
  const shownRole = useRecorded ? flight.pilotRole : selectedRole;

  return (
    <div className="mt-1.5 rounded-lg bg-muted/40 px-2 py-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="text-[13px] font-medium text-muted-foreground">
          Pilot Flying
        </span>
        <OptionPair
          left={{ caption: "Recorded", value: pfLabel(pfDiff.from) }}
          right={{ caption: "Company", value: pfLabel(pfDiff.to) }}
          rightActive={!useRecorded}
          onChange={
            onUseRecordedChange ? (right) => onUseRecordedChange(!right) : undefined
          }
          size="sm"
        />
      </div>

      {roleDiff && (
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <span className="mr-0.5 text-[13px] text-muted-foreground">
            Role
          </span>
          {allowedRolesFor(nowFlying).map((role) => {
            const active = role === shownRole;
            return (
              <button
                key={role}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={!rolesEnabled || !onRoleChange}
                onClick={(e) => {
                  // The card is a <label>; don't toggle its checkbox.
                  e.preventDefault();
                  e.stopPropagation();
                  onRoleChange?.(role);
                }}
                className={cn(
                  "min-h-8 min-w-9 rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                  active
                    ? "bg-primary/15 text-primary"
                    : rolesEnabled
                      ? "text-muted-foreground"
                      : "text-muted-foreground/60",
                  rolesEnabled && !active && "hover:bg-muted/60 hover:text-muted-foreground",
                  !rolesEnabled && "cursor-default"
                )}
              >
                {roleLabel(role, authority)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Stored pilotFlying is a boolean string; pilots read it as PF / PM. */
function pfLabel(v: string): string {
  return v === "true" ? "PF" : "PM";
}

/** "3 weeks ago" style stamp for an earlier import decision. */
function decidedAgo(at: number): string {
  const days = Math.max(0, Math.round((Date.now() - at) / 86_400_000));
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

// ============================================================
// Card
// ============================================================

export function ImportFlightCard({
  op,
  displayPrefs,
  tone,
  checked,
  onCheckedChange,
  useCompany = false,
  onUseCompanyChange,
  roleOverride,
  onRoleChange,
  useRecordedPf = false,
  onUseRecordedPfChange,
}: {
  op: AcceptableOperation;
  displayPrefs?: DisplayPreferences;
  tone: CardTone;
  /** Present → the card renders a checkbox and is selectable. */
  checked?: boolean;
  onCheckedChange?: (v: boolean) => void;
  /** Deliberate opt-in to take the company's day/night split for this flight. */
  useCompany?: boolean;
  onUseCompanyChange?: (v: boolean) => void;
  /** Role the user picked for a PF/PM-driven role change, if they overrode it. */
  roleOverride?: PilotRole;
  onRoleChange?: (role: PilotRole) => void;
  /** Keep the pilot-flying value already in the logbook instead of the report's. */
  useRecordedPf?: boolean;
  onUseRecordedPfChange?: (v: boolean) => void;
}) {
  // A decided row carries no pending `changes` — its reverts ARE the diff to
  // show, so the user can see what ticking it would do.
  const changes: FieldDiff[] =
    op.kind === "skip_decided"
      ? op.reverts
      : "changes" in op && Array.isArray(op.changes)
        ? op.changes
        : [];

  const diffs = new Map<string, FieldDiff>();
  for (const c of changes) diffs.set(c.field, c);

  const flight = displayFlight(op);

  // A scheduled time the card's slot is not showing (the flight is flown, so
  // the slot is the actual time) is listed as a change of its own.
  const shownInSlot = (field: string) =>
    CHROME_FIELDS.has(field) &&
    !(field === "scheduledOut" && flight.outTime) &&
    !(field === "scheduledIn" && flight.inTime);
  // The day and the clock times as the card itself writes them; a new date that
  // is the same day on the pilot's clock is no change to read.
  const dayWith = (date: string, side: "from" | "to") =>
    shownDay({ date, outTime: diffs.get("outTime")?.[side] || flight.outTime, scheduledOut: diffs.get("scheduledOut")?.[side] || flight.scheduledOut }, displayPrefs?.useZuluTime ?? true);
  const said = (field: string, v: string, side: "from" | "to") =>
    !v ? "" : field === "date" ? formatDay(dayWith(v, side)) : CLOCK_FIELDS.has(field) ? shownClock(flight.date, v, displayPrefs) : v;
  const extraChanges = changes.filter(
    (c) => !shownInSlot(c.field) && !HIDDEN_FIELDS.has(c.field) && !(c.field === "date" && c.from && dayWith(c.from, "from") === dayWith(c.to, "to"))
  );

  const selectable = typeof onCheckedChange === "function";
  const authority = usePreferences().preferences.logging.authority;
  // The tick is for the rest: the company's times and crew are written unticked too.
  const anyway = selectable && !checked ? [...new Set(takenAnyway(op).filter((c) => !HIDDEN_FIELDS.has(c.field)).map((c) => fieldLabel(c.field, authority)))] : [];

  const inner = (
    <>
      {op.kind === "skip_decided" && op.reverts.length > 0 && (
        <div className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
          <Undo2 className="size-3" aria-hidden />
          <span>
            {op.reverts[0].direction === "restore_yours"
              ? "You took the report's value"
              : "You kept yours"}
            {" · "}
            {decidedAgo(op.reverts[0].decidedAt)}
          </span>
        </div>
      )}

      {/* Why this row is asked about rather than added. */}
      {op.kind === "create" && op.binned && (
        <p className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-status-warning">
          <Trash2 className="size-3" aria-hidden />
          You deleted this {decidedAgo(op.binned.deletedAt)}
        </p>
      )}
      {op.kind === "create" && op.sector.superseded && (
        <p className="mb-1.5 text-[13px] font-semibold text-status-warning">
          A newer roster has changed this day
        </p>
      )}
      {"sector" in op && op.sector?.timesUncertain && (
        <p className="mb-1.5 text-[13px] font-semibold text-status-warning">
          Check the times · airport zone unknown
        </p>
      )}

      <FlightCardBody
        flight={flight}
        displayPrefs={displayPrefs}
        diffs={diffs}
        // Day/night landing counts are decided by our sun calculator and are
        // shown on the timeline below. The corner carries PF/PM only when it
        // ISN'T changing — a change is owned by the PilotFlyingChoice block,
        // which states it as a choice rather than a strike-through.
        showLandingChips={false}
        showStatusIcons
        showPilotRole={!diffs.has("pilotFlying")}
      />

      <DayNightFlag
        op={op}
        diffs={diffs}
        useCompany={useCompany}
        onUseCompanyChange={onUseCompanyChange}
        displayPrefs={displayPrefs}
      />

      <PilotFlyingChoice
        diffs={diffs}
        flight={flight}
        useRecorded={useRecordedPf}
        onUseRecordedChange={onUseRecordedPfChange}
        roleOverride={roleOverride}
        onRoleChange={onRoleChange}
      />

      {extraChanges.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {extraChanges.map((c) => (
            <span key={c.field} className="inline-flex items-baseline gap-1">
              <span className="text-[13px] text-muted-foreground">
                {fieldLabel(c.field, authority)}
              </span>
              <span className="text-muted-foreground line-through decoration-muted-foreground/60">
                {said(c.field, c.from, "from") || "—"}
              </span>
              <span className="font-semibold text-primary">{said(c.field, c.to, "to") || "None"}</span>
            </span>
          ))}
        </div>
      )}

      {anyway.length > 0 && <p className="mt-1.5 text-xs text-muted-foreground">Taken either way: {anyway.join(", ")}</p>}
    </>
  );

  const shell = cn(
    // A tile of the list; which kind it is, its tab says.
    "rounded-[var(--tile-corner,1rem)] bg-card px-3 py-2 transition-colors",
    selectable && "cursor-pointer hover:bg-muted/40",
    selectable && checked && "bg-[color-mix(in_oklab,var(--card),var(--primary)_8%)]",
    tone === "delete" && "opacity-90"
  );

  if (!selectable) return <div className={shell}>{inner}</div>;

  return (
    <label className={cn(shell, "flex items-start gap-2")}>
      <Checkbox
        checked={checked}
        onCheckedChange={(v) => onCheckedChange?.(Boolean(v))}
        className="mt-1.5 shrink-0"
      />
      <div className="min-w-0 flex-1">{inner}</div>
    </label>
  );
}
