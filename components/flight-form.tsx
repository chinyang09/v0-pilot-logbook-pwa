"use client";

import { pilotRemarks } from "@/lib/utils/remarks";
import { CODE_INPUT_PROPS } from "@/lib/utils/input-props";
import { PanelMessage } from "@/components/ui/page-loading";
import type React from "react";
import { ScrollIndicator } from "@/components/ui/scroll-indicator";

import { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef, useId, startTransition, memo, Fragment } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { userDb } from "@/lib/db/user-db";
import { dutySectorsOf } from "@/lib/utils/dashboard/duty-flights";
import { formatDay, formatDayAt, isWithinADayOfToday } from "@/lib/utils/date";
import { haptic } from "@/lib/utils/haptics";
import { useDayKey } from "@/hooks/use-day-key";
import { useCollapsingTitle } from "@/hooks/use-collapsing-title";
import { setNextPageTransition } from "@/lib/layout/page-transition";
import { DETAIL_TITLE_KEY } from "@/lib/layout/header-title";
import {
  ChevronRight,
  ChevronsUpDown,
  Plane,
  PlaneTakeoff,
  PlaneLanding,
  User,
  ArrowLeftRight,
  Plus,
  Minus,
  Trash2,
  PenLine,
  Lock,
  Search,
  Loader2,
} from "lucide-react";
import { mutate } from "swr";
import { CACHE_KEYS } from "@/hooks/data";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { TimePicker } from "@/components/time-picker";
import { nextTimeField, startOf } from "@/lib/utils/time-entry";
import { flightFieldLabel } from "@/lib/utils/field-labels";
import { DatePicker } from "@/components/date-picker";
import type { FlightLog, AdditionalCrew, Approach, FlightSignature } from "@/lib/db";
import { type SignatureCrewMember } from "@/components/signature-canvas";
import { SignatureDialog } from "@/components/signature-dialog";
import { SignedSince } from "@/components/signed-since";
import { figuresToSign } from "@/lib/utils/signed-figures";
import { RunwayChoice } from "@/components/runway-choice";
import {
  updateFlight,
  updatePersonnel,
  getFlightById,
  isLiveFlight,
  getAirportTimeInfo,
} from "@/lib/db";
import { formPatch, rebaseForm, settledBaseline } from "@/lib/utils/form-patch";
import { asLogged } from "@/lib/utils/as-logged";
import { sameValue } from "@/lib/sync/changes";
import { flightInstantMs } from "@/lib/airports/code-changes";
import { recalculateStoredFlight } from "@/lib/utils/recalculate-stored-flight";
import { insertFlightSorted } from "@/lib/utils/flight-sort";
import { pickSelfCard } from "@/lib/utils/self-card";
import { useAirportByIcao, prefetchAirports } from "@/hooks/data";
import {
  createEmptyFlightLog,
  calculateBlockTime,
  calculateFlightTime,
  airborneTimes,
  wheelsTimes,
  calculateDayTime,
  calculateTakeoffsLandings,
  calculateRoleTimes,
  getApproachCategory,
  hasCoordinates,
  autoCategoryTimes,
  categoryState,
  BLOCK_FOLLOWING_FIELDS,
  isBlockFollowingField,
  ROLE_TIME_FIELDS,
  type BlockFollowingField,
  pinsAfterCount,
  pinsOnceBegun,
} from "@/lib/utils/flight-calculations";
import { inferPilotFlying, inferPilotRole, soloConflict } from "@/lib/utils/flight-evidence";
import { useCheckTimes } from "@/hooks/use-check-times";
import { FoldRow } from "@/components/ui/settings-row";
import { PILOT_ROLES, TIME_CATEGORIES, categoryLabel, isWholeFlight, leadsTimeSection, roleLabel, showsCategory } from "@/lib/utils/logbook-rules";
import { calculateNightTimeComplete } from "@/lib/utils/night-time";
import {
  formatClockDisplay,
  formatTimeShort,
  utcToLocal,
  formatTimezoneOffset,
  getCurrentTimeUTC,
  isValidHHMM,
  hhmmToMinutes,
  minutesToHHMM,
} from "@/lib/utils/time";
import { usePersonnel } from "@/hooks/data";
import { nonPicPfRoleOf, reconcilePilotRole, withLoggingPreferences } from "@/lib/utils/roster/pilot-role";
import { usePreferences } from "@/components/providers/preferences-provider";
import { ImageImportButton } from "@/components/image-import-button";
import { PhotoTimesRow, usePhotoReader, type PhotoReadNotes } from "@/components/photo-reader";
import { askPhotoFor, onPhotoIntent, takePhotoIntent, type ReadPhoto } from "@/lib/ocr/photo-intent";
import type { PhotoAbout } from "@/components/photo-review";
import { photoFlight, photoSchedule } from "@/lib/utils/photo-flight";
import { dateForOut, dateForRetime } from "@/lib/utils/flight-day";
import { COMPLETE_EARLY_MS, sectorStartMs } from "@/lib/utils/flight-to-complete";
import { formatScheduledDuration } from "@/components/flight-card-body";
import { checkOooi, type OooiField } from "@/lib/utils/oooi-sequence";
import { showToast, showUndoToast } from "@/lib/utils/undo-toast";
import { HEADER_BUTTON, HeaderControl } from "@/components/ui/header-controls";
import { SwipeableCard } from "@/components/swipeable-card";
import { useRegisterDetailActions } from "@/hooks/use-page-actions";
import { cn } from "@/lib/utils";
import {
  ENTRY_TYPES,
  entryTypeFigures,
  entryTypePatch,
  gateSpan,
  getEntryType,
  hasLoggedFigures,
  positioningPatch,
  withoutSimulatorPins, isSimulatorEntry } from "@/lib/utils/entry-type";
import { ADDITIONAL_CREW_ROLES, additionalCrewField, additionalCrewRoleLabel, requiresTwoPilots } from "@/lib/utils/crew-complement";
import { ChoicePicker, type MenuOption } from "@/components/ui/option-menu";
import type { EntryType } from "@/types/entities/flight.types";
import type { DisplayPreferences } from "@/types/db/stores.types";
import type { ExtractedFlightData } from "@/lib/ocr";
import { normalizeFlightNumber, type FlightSuggestion } from "@/lib/lookup/flight-suggest";
import { afterPrefill, isSeedable, lookupPatch, ownedAfter, withAirlinePrefix, type LookupOwned, type SeedField } from "@/lib/utils/flight-seed";
import { getAirportDisplayCode } from "@/lib/utils/airport-display";
import { canLookUp, useFlightLookup, type FlightLookupState } from "@/hooks/use-flight-suggestion";
import { useAirlineCode } from "@/hooks/use-airline-code";
import { ClashNote } from "@/components/clash-note";
import { FlightCheckBar } from "@/components/flight-checks";
import { AlsoSectorsNote } from "@/components/also-sectors-note";
import { RetimeNote } from "@/components/retime-note";
import { aheadInMs, rememberTimes } from "@/lib/utils/retime";
import { CancelledNote } from "@/components/cancelled-note";
import { DivertNote } from "@/components/divert-note";
import { OfpAircraftNote } from "@/components/ofp-aircraft-note";
import { confirmTrackedPatch, markTrackedConfirmed, trackedGap, trackedStateOf, type TrackedState } from "@/lib/utils/tracked-times";

const EMPTY_OWNED: LookupOwned = {};
/** How long after a sector begins the photo row stays on its form. */
const PHOTO_ROW_DAYS = 14;

/** Hours east of UTC for a zone at an instant (now where the flight has no date yet). */
const offsetOn = (tz: string, atMs: number | null) => getAirportTimeInfo(tz, new Date(atMs ?? Date.now())).offset;

/** Two spellings of one flight number — "288" with the airline, "TR0288", "TR288". */
function sameFlightNumber(a: string | undefined, b: string | undefined, airline: string | null): boolean {
  const norm = (n: string | undefined) => normalizeFlightNumber(withAirlinePrefix(n || "", airline));
  return !!a && !!b && norm(a) === norm(b);
}

/**
 * What a lookup found, in one line: "Scheduled SIN → KIX · 02:25Z–08:55Z ·
 * 9V-TNF", or "Usual times (6 Nov) SIN → KIX · 02:25Z–08:55Z" for a date past
 * the published schedule — the times are that day's, moved onto this one.
 */
function lookupSummary(
  state: FlightLookupState,
  airportPref: DisplayPreferences["airportIdentifier"],
  clockSeparator: DisplayPreferences["clockSeparator"]
): string[] {
  const day = formatDay(state.date);
  if (state.status === "loading") return [`Looking up ${state.number}…`];
  if (state.status === "missing") return [`No ${state.number} found on ${day}`, "it may not operate that day"];
  if (state.status === "failed") return ["The lookup is unavailable right now", "try again later"];
  const s = state.suggestion;
  const code = (a: FlightSuggestion["origin"]) => (a ? getAirportDisplayCode(a.icao, a.iata, airportPref) : "?");
  const clock = (iso: string | null) => (iso ? `${formatClockDisplay(iso.slice(11, 16), clockSeparator)}Z` : "");
  const times = [clock(s.scheduledDeparture), clock(s.scheduledArrival)].filter(Boolean).join("–");
  const route = `${code(s.origin)} → ${code(s.destination)}`;
  if (s.basis === "usual") {
    const based = s.basedOn
      ? formatDay(s.basedOn, { weekday: false, year: false })
      : "";
    return [`Usual times${based ? ` (${based})` : ""}`, route, times].filter(Boolean);
  }
  return [`Scheduled ${route}`, times, s.registration].filter(Boolean);
}

/** The rows a lookup's conflicting fields belong to, named as the form names them. */
const CONFLICT_ROWS: [string, SeedField[]][] = [
  ["Aircraft", ["aircraftReg", "aircraftType"]],
  ["From", ["departureIcao", "departureIata"]],
  ["To", ["arrivalIcao", "arrivalIata"]],
  ["Scheduled Out", ["scheduledOut"]],
  ["Scheduled In", ["scheduledIn"]],
];
function conflictLabels(fields: SeedField[]): string[] {
  return CONFLICT_ROWS.filter(([, of]) => of.some((f) => fields.includes(f))).map(([label]) => label);
}

// Swipeable row — thin wrapper over the shared SwipeableCard primitive so the
// flight form gets the same growing/spring swipe-to-reveal used across the app.
function SwipeableRow({
  children,
  onClear,
}: {
  children: React.ReactNode;
  /** Absent where there is nothing to clear: a plain row. */
  onClear?: () => void;
}) {
  if (!onClear) return <>{children}</>;
  return (
    <SwipeableCard
      variant="row"
      separated
      actions={[{ label: "Clear", onClick: onClear, variant: "destructive" }]}
    >
      {children}
    </SwipeableCard>
  );
}

function SettingsRow({
  label,
  description,
  value,
  placeholder,
  onClick,
  showChevron = false,
  icon,
  children,
  rowRef,
}: {
  label: string;
  /** One short line under the label. */
  description?: string;
  value?: string;
  placeholder?: string;
  onClick?: () => void;
  showChevron?: boolean;
  icon?: React.ReactNode;
  children?: React.ReactNode;
  /** The row's own box, for a caller that measures against it. */
  rowRef?: React.Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={rowRef}
      className={`flex items-center justify-between py-3.5 px-4 row-divider ${
        onClick ? "cursor-pointer active:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2" : ""
      }`}
      {...(onClick ? pressableRow(onClick, `${label}, ${value || placeholder || "not set"}`) : {})}
    >
      <span className="mr-4 shrink-0 text-foreground">
        {label}
        {description && <span className="block text-xs text-muted-foreground">{description}</span>}
      </span>
      <div className="flex min-w-0 items-center gap-2">
        {children || (
          <span className={cn("min-w-0 text-right", value ? "text-foreground" : "text-muted-foreground")}>
            {value || placeholder || "-"}
          </span>
        )}
        {icon && <span className="shrink-0 text-muted-foreground">{icon}</span>}
        {showChevron && (
          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground/50" />
        )}
      </div>
    </div>
  );
}

/**
 * An additional crew member, in the seat rows' structure: the ROLE on the
 * left, where a seat row has its label, and the NAME on the right with the
 * person icon and chevron a seat row's value has. Both are their own targets
 * — the role opens the role menu, the name the crew picker — so the row has
 * no tap of its own.
 */
function AdditionalCrewRow({
  role,
  name,
  onRoleChange,
  onPickCrew,
}: {
  role: AdditionalCrew["role"];
  name?: string;
  onRoleChange: (role: AdditionalCrew["role"]) => void;
  onPickCrew: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-1 row-divider">
      <ChoicePicker
        label="Crew Role"
        value={role}
        options={ADDITIONAL_CREW_ROLES}
        onValueChange={onRoleChange}
        align="start"
        className="-ml-2 flex h-11 min-w-0 shrink-0 items-center gap-1 rounded-lg px-2 text-left text-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring"
      >
        {additionalCrewRoleLabel(role)}
        <ChevronsUpDown className="h-4 w-4 text-muted-foreground" aria-hidden />
      </ChoicePicker>
      <button
        type="button"
        onClick={onPickCrew}
        aria-label={`Crew member: ${name ?? "not set"}`}
        className="-mr-2 flex h-11 min-w-0 items-center justify-end gap-2 rounded-lg px-2 outline-none focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className={cn("truncate", name ? "text-foreground" : "text-muted-foreground")}>{name ?? "Select"}</span>
        <User className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground/50" aria-hidden />
      </button>
    </div>
  );
}

/**
 * A text field that answers the KEY, not the form.
 *
 * Each keystroke used to set the whole form's state, so the field could only
 * show the new character once all ~50 rows had re-rendered — ~140ms of main
 * thread per key at a 4× throttle, i.e. typing that visibly trailed the finger.
 * The field now shows its own draft at once and hands the value to the form
 * inside a TRANSITION, which React renders interruptibly: a quick run of keys
 * is one form render, not one per key.
 *
 * While focused the draft is what is shown; unfocused, the form's value (so a
 * clear, an OCR fill or a pulled edit lands as before). Between the two, the
 * draft holds until the form has caught up with it, or a blur straight after
 * the last key would flash the value from before it. The unmount flush saves
 * the COMMITTED form state, and a transition commits within a frame or two of
 * the key — long before a tap on Back.
 */
function useDraftText(value: string, commit: (next: string) => void, prefill?: string) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  if (awaiting && value === draft) setAwaiting(false);
  return {
    value: focused || awaiting ? draft : value,
    onFocus: () => {
      // An empty field may start with a prefix (the airline) — shown while
      // focused, committed only once something is typed after it.
      if (!awaiting) setDraft(value === "" && prefill ? prefill : value);
      setFocused(true);
    },
    onBlur: () => setFocused(false),
    change: (typed: string) => {
      const next = afterPrefill(draft, typed, prefill);
      setDraft(next);
      setAwaiting(true);
      startTransition(() => commit(next));
    },
  };
}

/** A single-line text input on `useDraftText`. `transform` shapes what is typed (upper case). */
function DraftInput({
  value,
  onCommit,
  transform,
  prefill,
  ref,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onCommit: (next: string) => void;
  transform?: (raw: string) => string;
  /** Shown in an EMPTY field on focus, committed only once more is typed. */
  prefill?: string;
  ref?: React.Ref<HTMLInputElement>;
}) {
  const draft = useDraftText(value, onCommit, prefill);
  return (
    <input
      {...props}
      ref={ref}
      value={draft.value}
      onFocus={draft.onFocus}
      onBlur={draft.onBlur}
      onChange={(e) => draft.change(transform ? transform(e.target.value) : e.target.value)}
    />
  );
}

/**
 * Remarks: multi-line, growing with what is written — and sized by CSS, not
 * by script. A hidden copy of the text shares the textarea's grid cell, so the
 * cell is as tall as the text and the textarea stretches to it. The old
 * `height = auto; height = scrollHeight` fit was a forced layout of the whole
 * app on every keystroke (`field-sizing: content` would do it in one line, but
 * one engine lacks it, and the look must not depend on the engine).
 */
function RemarksField({ value, onCommit }: { value: string; onCommit: (next: string) => void }) {
  const draft = useDraftText(value, onCommit);
  const text = "block w-full text-base leading-snug [grid-area:1/1] whitespace-pre-wrap break-words";
  return (
    <div className="grid">
      {/* The trailing space gives a final empty line its height. */}
      <div aria-hidden className={cn(text, "invisible min-h-[2lh]")}>
        {draft.value + " "}
      </div>
      <textarea
        aria-label="Remarks"
        placeholder="Add"
        rows={2}
        value={draft.value}
        onFocus={draft.onFocus}
        onBlur={draft.onBlur}
        onChange={(e) => draft.change(e.target.value)}
        className={cn(
          text,
          "h-full resize-none overflow-hidden bg-transparent text-foreground outline-none placeholder:text-muted-foreground",
        )}
      />
    </div>
  );
}

const toUpper = (raw: string) => raw.toUpperCase();

/** Fields only ever written straight to the database, by the pickers. */
/** The seat a pilot can log, named by the logbook rules they log under. */
const PILOT_ROLE_OPTIONS = (authority: Parameters<typeof roleLabel>[1]): Array<MenuOption<FlightLog["pilotRole"]>> =>
  PILOT_ROLES.map((role) => ({ value: role, label: roleLabel(role, authority) }));

/** Where a simulator session is taken to be: its record names no place. */
const HOME_ZONE = "Asia/Singapore";

const APPROACH_TYPES = ["ILS", "LOC", "VOR", "NDB", "RNAV", "RNP", "GLS", "Visual", "Circling"];

/**
 * The approach types offered — plus the record's own, when an import wrote one
 * the list does not carry (LogTen writes "VISUAL"). Left out, the picker would
 * show nothing chosen, and the first tap would rewrite the stored type.
 */
function approachTypeOptions(current: string): Array<MenuOption<string>> {
  const types = APPROACH_TYPES.includes(current) || !current ? APPROACH_TYPES : [...APPROACH_TYPES, current];
  return types.map((t) => ({ value: t, label: t }));
}

const PICKER_FIELDS: ReadonlySet<string> = new Set([
  "aircraftReg", "aircraftType",
  "departureIcao", "departureIata", "arrivalIcao", "arrivalIata",
  "picId", "picName", "sicId", "sicName",
]);

// Caches the last-known data for each flight at module scope so the form can
// seed its initial state synchronously when it re-mounts (e.g. when switching
// back to the logbook from another section). Without this, the form mounts with
// empty data while useLiveQuery resolves asynchronously, briefly showing blank
// times before snapping to the real values. Cleared when the PWA is closed.
const flightDataCache = new Map<string, FlightLog>();

/**
 * Fields the form fills in by itself on opening a flight — a difference in one
 * of them is not an edit (`settledBaseline`). An hour the pilot enters by hand
 * is told by its pin (`manualOverrides`), which is not on this list.
 */
const LOGGED_FIGURES = [
  "blockTime", "flightTime", "nightTime", "dayTime",
  "dayTakeoffs", "nightTakeoffs", "dayLandings", "nightLandings",
  ...BLOCK_FOLLOWING_FIELDS,
] as const;
const FORM_DERIVED_FIELDS: ReadonlySet<string> = new Set([
  ...LOGGED_FIGURES,
  "departureIata", "arrivalIata", "departureTimezone", "arrivalTimezone",
]);

/**
 * Two copies of a flight from the same write of its row: the list's copy and
 * the one the form's query reads. Every write moves `updatedAt` (a pull writes
 * the server's), so equal stamps are equal rows.
 */
function sameWrite(a: Partial<FlightLog>, b: Partial<FlightLog>): boolean {
  return (
    a.id === b.id &&
    a.updatedAt === b.updatedAt &&
    a.serverSeq === b.serverSeq &&
    a.syncStatus === b.syncStatus &&
    a.deletedAt === b.deletedAt
  );
}

/** Where a mounting form restores its depth from (see the scroll restore). */
const SCROLL_STORAGE_KEY = "flight-form-scroll";
/**
 * A saved depth the first screen (the FLIGHT section and the screen's height
 * of room under it) can always be restored to without the sections below.
 */
const LOWER_DEFER_MAX_DEPTH_PX = 400;
/** The groups the sections under the first screen mount in: duty, approaches and the signature; crew and time; the rest. */
const LOWER_STAGES = 3;

/**
 * Whether a form mounting now may leave the sections under its first screen
 * for a beat later: only when the depth it will restore is within reach of
 * the first screen — a deeper one needs the whole form to scroll to.
 */
function mayDeferLowerSections(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const saved = sessionStorage.getItem(SCROLL_STORAGE_KEY);
    const depth = saved ? Number(saved.split("|")[1]) : 0;
    return !Number.isFinite(depth) || depth <= LOWER_DEFER_MAX_DEPTH_PX;
  } catch {
    return false;
  }
}

/**
 * Seed the cache before the panel mounts.
 *
 * The form holds its first render until `useLiveQuery` resolves, so opening a
 * flight for the FIRST time showed the empty panel for a beat — the cache was
 * only ever written from inside the form, which is too late to help the open
 * that populates it. A list already has the whole flight object in hand, so it
 * can hand it over on the way in and the panel paints immediately. Re-opening
 * was always instant; this makes the first time match.
 */
export function primeFlightCache(flight: FlightLog): void {
  flightDataCache.set(flight.id, flight);
  // Its two airports too, so the timezones are there on the first render.
  prefetchAirports(flight.departureIcao, flight.arrivalIcao);
}

/**
 * What a tap-to-edit row needs to be a CONTROL rather than a painted div: a
 * button role, a tab stop, Enter/Space, and a name read as "Out, 08:49". They
 * were bare `div onClick`s, so VoiceOver did not announce them and an iPad
 * keyboard could not reach Date, Aircraft, the airports, the crew or any of
 * the OOOI times.
 */
function pressableRow(onActivate: () => void, name: string) {
  return {
    role: "button" as const,
    tabIndex: 0,
    "aria-label": name,
    onClick: onActivate,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onActivate();
      }
    },
  };
}

/**
 * One column of a time row as its own control. The row is the UTC target; a
 * column inside it claims its own taps, and its hit area grows into the row's
 * padding so the target is the full row height without moving anything.
 */
function clockColumn(onActivate: () => void, name: string, open: boolean) {
  return {
    ...pressableRow(onActivate, name),
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      onActivate();
    },
    "data-open": open || undefined,
    className: cn(
      CLOCK_COLUMN,
      "after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-[''] focus-visible:outline-2 focus-visible:outline-ring",
      // The column a tap landed on LIGHTS — on the press and for as long as
      // its picker is open — so a tap on UTC meant for Local (or the other
      // way) is seen before a wheel is turned. Both columns used to look the
      // same whichever had been tapped.
      "transition-colors active:bg-primary/10 data-[open]:bg-primary/12 data-[open]:ring-1 data-[open]:ring-primary/60",
    ),
  };
}

/**
 * The two clock columns share ONE box: a fixed width, so the columns line up
 * down the section whatever they hold, and NOW (which takes the local
 * column's place on an empty row) is exactly the size of what it replaces.
 */
const CLOCK_COLUMN = "relative flex w-[4.25rem] flex-col items-center rounded-lg px-1 py-0.5";

const SESSION_ROW_LABEL: Record<string, string> = { outTime: "Start", inTime: "End" };

/** The picker names the row it was opened from ("Out"), as the row does. */
const TIME_ROW_LABEL: Record<string, string> = {
  reportTime: "Report",
  scheduledOut: "Scheduled Out",
  scheduledIn: "Scheduled In",
  outTime: "Out",
  offTime: "Off",
  onTime: "On",
  inTime: "In",
};

// Time row with UTC and Local display. Either clock can be edited: the UTC
// column (and the rest of the row) opens the picker in UTC, the local column
// opens it in the airport's time — and the picker shows the other clock
// live, so each checks the other.
/**
 * The duty's report, on the sector it was for. A later sector of the same duty
 * has none of its own: an hour before its Scheduled Out read as a time in
 * force ("1505" on a return leg whose crew had reported at 0915), so it says
 * which sector the crew reported for. One entered there is still the duty's.
 * Its own component, so the look-up redraws this row and not the form.
 */
function ReportRow({ flight, derivedValue, showNow, ...row }: Omit<React.ComponentProps<typeof TimeRow>, "label" | "note"> & { flight: Pick<FlightLog, "id" | "date" | "scheduledOut" | "outTime"> }) {
  const first = useLiveQuery(
    async (): Promise<string | null> => {
      const answer = await reportedFor(flight);
      if (flight.id) reportLeads.set(flight.id, answer);
      return answer;
    },
    [flight.id, flight.date, flight.scheduledOut, flight.outTime],
    // Not asked yet: blank, or what it answered last time. Taken as the duty's
    // first sector meanwhile, a return leg opened on a report time it has none
    // of ("0230"), gone a frame later (the owner's recording, 28 Dec 2026).
    flight.id ? reportLeads.get(flight.id) : null,
  );
  const later = !row.utcValue && !!first;
  return <TimeRow label="Report" {...row} derivedValue={later || first === undefined ? "" : derivedValue} showNow={showNow && !later && first !== undefined} note={later ? { text: `Reported for ${first}`, quiet: true } : undefined} />;
}

/** What `ReportRow` last answered for a flight, for the next time it opens. */
const reportLeads = new Map<string, string | null>();

/** The number of the sector this one's duty reported for, or null where it is
 *  the duty's own first. */
async function reportedFor(flight: Pick<FlightLog, "id" | "date" | "scheduledOut" | "outTime">): Promise<string | null> {
  if (!flight.id || !flight.date || !(flight.scheduledOut || flight.outTime)) return null;
  const near = await userDb.flights.where("date").between(utcDay(flight.date, -1), utcDay(flight.date, 1), true, true).toArray();
  const self = near.find((f) => f.id === flight.id);
  if (!self || isSimulatorEntry(self)) return null;
  const lead = dutySectorsOf(near, self)[0];
  return lead.id === self.id ? null : lead.flightNumber || "the first sector";
}

/** The UTC date `n` days from `ymd`. */
const utcDay = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function TimeRow({
  label,
  utcValue,
  timezoneOffset,
  onTap,
  onNow,
  showNow = true,
  nextUp = false,
  clockSeparator = "colon",
  derivedValue,
  zoneKnown = true,
  openFrame = null,
  tracked,
  nextDay = false,
  note,
}: {
  label: string;
  /**
   * The time falls on the UTC day after the flight's OUT — "+1" beside the
   * clock (Muse audit, Dec 2026: In 00:00 under Out 01:00 made a 23-hour
   * block with nothing on screen to say why).
   */
  nextDay?: boolean;
  /**
   * A line under the label that asks for a look: a time out of order
   * ("Before Off · check", a warning) or one a photo read was unsure of
   * ("From photo · check"); `quiet` when it only tells. Takes the place of the tracked line.
   */
  note?: { text: string; warning?: boolean; quiet?: boolean };
  /**
   * Flight tracking's time for this row (`lib/utils/tracked-times.ts`), not
   * yet confirmed: `pending` — the row is blank and the tracked time is shown
   * MUTED in its place (in force on the Flight Deck and the FDP, not logged)
   * until the pilot confirms it, reads a photo or enters their own;
   * `unconfirmed` — the row holds it as written before Dec 2026. Said under
   * the label either way.
   */
  tracked?: TrackedState;
  utcValue: string;
  timezoneOffset: number;
  /**
   * The airport is known. Before it is, the offset is a 0 that means nothing,
   * and the local column would read "UTC" beside the UTC one — two identical
   * columns. It says "Local" instead.
   */
  zoneKnown?: boolean;
  onTap: (frame: "utc" | "local") => void;
  onNow?: () => void;
  showNow?: boolean;
  /**
   * This is the NEXT time to stamp (OUT, then OFF, ON, IN): its NOW is the
   * primary surface, so four identical buttons become one to press and three
   * that wait.
   */
  nextUp?: boolean;
  clockSeparator?: DisplayPreferences["clockSeparator"];
  /**
   * What the row falls back to when nothing has been entered — shown muted, in
   * place of `--:--`, so the value actually in force is visible rather than
   * looking like a blank the pilot has to fill.
   */
  derivedValue?: string;
  /** This row's picker is open, in that clock: its column stays lit. */
  openFrame?: "utc" | "local" | null;
}) {
  const tzLabel = zoneKnown ? formatTimezoneOffset(timezoneOffset) : "Local";
  // A tracked time held back stands in the row, muted, as a derived one does.
  const derived = derivedValue || (tracked?.state === "pending" ? tracked.value : undefined);
  const hasValue = isValidHHMM(utcValue);
  const hasDerived = !hasValue && isValidHHMM(derived || "");
  // A derived value is in force, so its local time is shown beside it (muted,
  // like the UTC) rather than NOW — the Report row read "20:55 UTC | NOW"
  // under rows that each carried both clocks.
  const localValue = utcToLocal(hasValue ? utcValue : hasDerived ? derived! : "", timezoneOffset);
  // NOW sits OVER the local column while the row is empty (the owner's
  // choice): the row keeps its height and its two columns, and the picker's
  // UTC | Local switch is how an empty row is started from local time.
  const nowInPlace = showNow && !hasValue && !hasDerived;
  // A stamp lights both columns for a moment, so it is plain WHICH row took
  // the time — four rows of clocks, and a NOW tapped on the wrong one looked
  // exactly like one tapped on the right one.
  const [stamped, setStamped] = useState(0);

  const shown = hasValue ? utcValue : hasDerived ? derived! : "not set";
  const valueClass = cn("text-lg leading-7 tabular-nums", hasValue ? "text-foreground" : "text-muted-foreground");
  return (
    // The WHOLE row opens the picker — it was only the time column, so a tap
    // on "Out" itself did nothing.
    // A tap anywhere on it — but it is NOT a button to assistive tech: it
    // holds its own (the two clocks, NOW), and a button inside a button is
    // announced and focused twice (axe nested-interactive). The UTC column is
    // the same action from a keyboard.
    <div
      className="flex items-center justify-between py-3 px-4 row-divider cursor-pointer"
      onClick={() => onTap("utc")}
    >
      {note ? (
        <span className="flex flex-col">
          <span className="text-foreground">{label}</span>
          <span
            className={cn("text-xs", note.warning ? "text-destructive" : note.quiet ? "text-muted-foreground" : "text-status-warning")}
            role={note.warning ? "alert" : undefined}
          >
            {note.text}
          </span>
        </span>
      ) : tracked ? (
        <span className="flex flex-col">
          <span className="text-foreground">{label}</span>
          <span className="text-xs text-muted-foreground">
            {tracked.kind === "estimated" ? "Estimated" : "Tracked"}
            {tracked.state === "pending" ? " · not confirmed" : " · check"}
          </span>
        </span>
      ) : (
        <span className="text-foreground">{label}</span>
      )}
      {/* The two clocks sit apart, a rule between them: side by side at a
          12px gap they read as one figure and a thumb meant for one landed on
          the other (the owner). */}
      <div className="flex items-center gap-2.5">
        <div
          key={`u${stamped}`}
          {...clockColumn(() => onTap("utc"), `${label}, ${shown} UTC${hasValue && nextDay ? ", next day" : ""}`, openFrame === "utc")}
          {...(stamped ? { "data-stamped": "" } : {})}
        >
          {hasValue && nextDay && (
            <span aria-hidden className="pointer-events-none absolute -right-1.5 top-0 text-[11px] font-semibold leading-none text-primary">
              +1
            </span>
          )}
          <span className={valueClass}>
            {hasValue
              ? formatClockDisplay(utcValue, clockSeparator)
              : hasDerived
                ? formatClockDisplay(derived!, clockSeparator)
                : formatClockDisplay("--:--", clockSeparator, "--:--")}
          </span>
          <span className="text-xs text-muted-foreground">UTC</span>
        </div>
        <div className="h-8 w-px bg-border" aria-hidden />
        {nowInPlace ? (
          <div className={CLOCK_COLUMN}>
            <Button
              variant={nextUp ? "default" : "outline"}
              size="sm"
              aria-label={nextUp ? `${label} now, next` : `${label} now`}
              className={cn(
                "relative h-7 w-full px-0 text-xs font-semibold control-surface-inset after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-['']",
                !nextUp && "text-primary",
              )}
              onClick={(e) => {
                e.stopPropagation();
                setStamped((n) => n + 1);
                onNow?.();
              }}
              onKeyDown={(e) => e.stopPropagation()}
            >
              NOW
            </Button>
            <span className="text-xs text-muted-foreground">{tzLabel}</span>
          </div>
        ) : (
          <div
            key={`l${stamped}`}
            {...clockColumn(
              () => onTap("local"),
              `${label}, ${hasValue || hasDerived ? localValue : "not set"} ${tzLabel}`,
              openFrame === "local",
            )}
            {...(stamped ? { "data-stamped": "" } : {})}
          >
            <span className={valueClass}>
              {hasValue || hasDerived
                ? formatClockDisplay(localValue, clockSeparator)
                : formatClockDisplay("--:--", clockSeparator, "--:--")}
            </span>
            <span className="text-xs text-muted-foreground">{tzLabel}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// Time display row for calculated values
function TimeDisplayRow({
  label,
  helper,
  warning = false,
  value,
  secondaryLabel,
  secondaryValue,
  onUse,
  useLabel,
  showUseButton = false,
  onEdit,
  locked = false,
  placeholder,
}: {
  label: string;
  /**
   * Shown muted in place of the value: the figure is not in force yet (Total
   * Time on a flight not flown, whose zero read as a zero-hour flight).
   */
  placeholder?: string;
  /** Tapping the row enters a figure of the pilot's own. */
  onEdit?: () => void;
  /** The figure is the pilot's own (`categoryState` "pinned"): no recalculation touches it. */
  locked?: boolean;
  /** Smaller line under the label — what the other logbook rules call it. */
  helper?: string;
  /** The helper is a problem with the figure, not a note about its name. */
  warning?: boolean;
  value: string;
  secondaryLabel?: string;
  secondaryValue?: string;
  onUse?: () => void;
  useLabel?: string;
  showUseButton?: boolean;
}) {
  const hasInnerButton = !(secondaryLabel && secondaryValue) && showUseButton && !!onUse;
  // The label as the keyboard's target when the row itself cannot be one.
  const labelPress =
    onEdit && hasInnerButton
      ? {
          ...pressableRow(onEdit, `${label}: ${formatTimeShort(value)}`),
          onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            onEdit();
          },
          className: "text-foreground rounded-sm focus-visible:outline-2 focus-visible:outline-ring",
        }
      : {};
  return (
    <div
      className={cn("flex items-center justify-between gap-3 py-3.5 px-4 row-divider", onEdit && "cursor-pointer")}
      {...(onEdit
        ? // With USE inside it, the row cannot also be a button (axe
          // nested-interactive): it stays a tap target and its LABEL is the
          // keyboard's way to the picker.
          hasInnerButton
          ? { onClick: onEdit }
          : pressableRow(onEdit, `${label}: ${formatTimeShort(value)}`)
        : {})}
    >
      {helper ? (
        <span className="flex min-w-0 flex-col">
          <span className="text-foreground" {...labelPress}>{label}</span>
          <span className={cn("text-xs", warning ? "text-destructive" : "text-muted-foreground")} role={warning ? "alert" : undefined}>
            {helper}
          </span>
        </span>
      ) : (
        <span className="text-foreground" {...labelPress}>{label}</span>
      )}
      <div className="flex shrink-0 items-center gap-4">
        {secondaryLabel && secondaryValue ? (
          <>
            <span className={placeholder ? "text-muted-foreground" : "text-foreground"}>{placeholder ?? formatTimeShort(value)}</span>
            <div className="h-4 w-px bg-border" />
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground text-sm">
                {secondaryLabel}
              </span>
              <span className={placeholder ? "text-muted-foreground" : "text-foreground"}>
                {placeholder ?? formatTimeShort(secondaryValue)}
              </span>
            </div>
          </>
        ) : showUseButton && onUse ? (
          <Button
            variant="outline"
            size="sm"
            className="h-9 min-w-11 px-2 text-xs text-primary control-surface-inset"
            onClick={(e) => {
              // The row behind it opens the picker; this tap means "the block".
              e.stopPropagation();
              onUse();
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {useLabel || "USE"}
          </Button>
        ) : (
          <span className={cn("flex items-center gap-1.5", placeholder ? "text-muted-foreground" : "text-foreground")}>
            {locked && <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="Entered by hand" />}
            {placeholder ?? formatTimeShort(value)}
          </span>
        )}
      </div>
    </div>
  );
}

// Number row for counts
function NumberRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex items-center justify-between py-3.5 px-4 row-divider">
      <span className="text-foreground">{label}</span>
      <div className="flex items-center gap-3">
        {/* Icons, not "-" and "+" typed as text: a hyphen is a hairline next
            to a plus, so the two buttons looked unequal. 36px, a thumb's
            target in a row that is tapped repeatedly. */}
        <Button
          variant="outline"
          size="icon"
          aria-label={`Decrease ${label}`}
          className="h-9 w-9 control-surface-inset"
          disabled={value <= 0}
          onClick={() => onChange(Math.max(0, value - 1))}
        >
          <Minus className="h-4 w-4" />
        </Button>
        <span className="text-foreground w-6 text-center tabular-nums">{value}</span>
        <Button
          variant="outline"
          size="icon"
          aria-label={`Increase ${label}`}
          className="h-9 w-9 control-surface-inset"
          onClick={() => onChange(value + 1)}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

/** The counts of a flight, in the order they are read. `pins`: worked out by the app until set by hand. */
const COUNT_ROWS = [
  { field: "dayTakeoffs", label: "Day Takeoffs", pins: true },
  { field: "dayLandings", label: "Day Landings", pins: true },
  { field: "nightTakeoffs", label: "Night Takeoffs", pins: true },
  { field: "nightLandings", label: "Night Landings", pins: true },
  { field: "autolands", label: "Autolands", pins: false },
  { field: "holds", label: "Holds", pins: false },
] as const;

// Toggle row
function ToggleRow({
  label,
  checked,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  // The whole row toggles (a <label> for the switch), like Settings' rows.
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center justify-between py-3.5 px-4 row-divider active:bg-secondary/50">
      <span className="text-foreground">{label}</span>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} aria-label={label} />
    </label>
  );
}

/**
 * What a closed entry says, over the rows it keeps from changing: a LOCKED
 * flight (the pilot's own lock) and a SIGNED one. The logbook card would not
 * open a locked flight, but every other way in did — the tablet's first
 * flight, the Flight Deck, the Summary, a note — and there it could be typed
 * and swiped over like any other; a signed one anywhere at all.
 */
function SealBar({ locked, signedBy, onOpen }: { locked: boolean; signedBy?: string; onOpen: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card py-2 pl-4 pr-2" role="status">
      <Lock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-foreground">{locked ? "Locked" : signedBy ? `Signed by ${signedBy}` : "Signed"}</span>
      <Button variant="outline" size="sm" onClick={onOpen}>
        {locked ? "Unlock" : "Edit"}
      </Button>
    </div>
  );
}

/** Stops every way into the rows of a closed entry, and leaves them to be scrolled and read. */
const stopEvent = (e: React.SyntheticEvent) => {
  e.preventDefault();
  e.stopPropagation();
};
const SEALED_PROPS = {
  className: "space-y-4 pointer-events-none",
  "aria-disabled": true,
  onClickCapture: stopEvent,
  onBeforeInputCapture: stopEvent,
  onKeyDownCapture: (e: React.KeyboardEvent) => {
    // Tab and the scroll keys still move through it.
    if (!/^(Tab|Arrow|Page|Home|End|Escape)/.test(e.key)) stopEvent(e);
  },
} as const;

/** A flight created this recently is being filled in, from the top. */
const FRESH_FLIGHT_MS = 60_000;

interface FlightFormProps {
  onFlightAdded: (flight: FlightLog) => void;
  onClose: () => void;
  editingFlight?: FlightLog | null;
  /** When provided, the form loads data from Dexie via useLiveQuery */
  flightId?: string;
  /** If true, picker navigation uses main panel instead of full-page navigation */
  isDesktop?: boolean;
  /** Open this flight's Divert form in the same panel; absent where the panel has no such selection. */
  onDivert?: (flightId: string) => void;
  /** It never went: record the duty it leaves (`CancelledPanel`). */
  onCancelled?: (flightId: string) => void;
}

/**
 * Memoised on what the form actually reads. Every caller hands it inline
 * `onFlightAdded`/`onClose` arrows, which the form does not call, so each
 * re-render of the panel around it — two of them in the first second of every
 * open — re-rendered all ~300 of the form's components for nothing.
 */
export const FlightForm = memo(
  FlightFormImpl,
  (a, b) => a.flightId === b.flightId && a.isDesktop === b.isDesktop && a.editingFlight === b.editingFlight,
);

function FlightFormImpl({
  editingFlight,
  flightId: flightIdProp,
  isDesktop = false,
  onDivert,
  onCancelled,
}: FlightFormProps) {
  const router = useRouter();
  const { personnel } = usePersonnel();
  const { preferences } = usePreferences();
  const clockSeparator = preferences.display.clockSeparator;
  const authority = preferences.logging.authority;
  const [, setIsSubmitting] = useState(false);
  const [activeTimePicker, setActiveTimePicker] = useState<string | null>(null);
  // Which clock the picker edits — the row's UTC column or its local one.
  const [timePickerFrame, setTimePickerFrame] = useState<"utc" | "local">("utc");
  const openTimePicker = useCallback((field: keyof FlightLog, frame: "utc" | "local") => {
    setTimePickerFrame(frame);
    setActiveTimePicker(field);
  }, []);
  const [signatureOpen, setSignatureOpen] = useState(false);

  const [datePickerOpen, setDatePickerOpen] = useState(false);

  const editingFlightInitializedRef = useRef<string | null>(null);

  // Scroll position preservation across picker navigation
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // --- The sections under the first screen mount a beat after it ---
  // Opening a flight mounted all ~50 rows in the task the tap started; on a
  // phone everything under the FLIGHT section is below the screen. They
  // render in a TRANSITION once the first screen is laid out — unless the
  // screen already shows where they start (a tablet's tall panel), when they
  // are rendered before that frame paints, so nothing ever pops in on screen.
  const [lowerStage, setLowerStage] = useState(() => (mayDeferLowerSections() ? 0 : LOWER_STAGES));
  const lowerSentinelRef = useRef<HTMLDivElement>(null);
  const lowerRafRef = useRef(0);
  // After EVERY commit until the sections are in, not once on mount: a form
  // opened on a flight its query has not answered yet renders nothing first
  // (no scroller, no sentinel), and a check made only then never came again —
  // the lower half stayed the placeholders until the form was opened afresh
  // (the owner's iPad recording, Dec 2026). One check in flight at a time,
  // and a re-render does not cancel it.
  useLayoutEffect(() => {
    if (lowerStage !== 0 || lowerRafRef.current) return;
    if (!scrollContainerRef.current || !lowerSentinelRef.current) return;
    // Decided in the first frame's animation callback: it runs before that
    // frame's paint, so a synchronous render from it still lands in the frame
    // and nothing ever pops in on screen. The read is that frame's own
    // layout, taken early, not an extra one.
    lowerRafRef.current = requestAnimationFrame(() => {
      lowerRafRef.current = 0;
      const scroller = scrollContainerRef.current;
      const sentinel = lowerSentinelRef.current;
      const visible = !scroller || !sentinel || sentinel.getBoundingClientRect().top < scroller.getBoundingClientRect().bottom;
      if (visible) flushSync(() => setLowerStage(LOWER_STAGES));
      else startTransition(() => setLowerStage(1));
    });
  });
  useEffect(
    () => () => {
      cancelAnimationFrame(lowerRafRef.current);
      lowerRafRef.current = 0;
    },
    [],
  );
  // The rest a group at a time, a task apart: one commit of all of them was
  // a ~55ms task at a 4× throttle (a commit cannot be sliced).
  useEffect(() => {
    if (lowerStage < 1 || lowerStage >= LOWER_STAGES) return;
    const id = setTimeout(() => startTransition(() => setLowerStage((n) => Math.min(LOWER_STAGES, n + 1))), 0);
    return () => clearTimeout(id);
  }, [lowerStage]);

  // --- useLiveQuery for reactive flight data (both desktop and mobile) ---
  // `undefined` while the query is in flight, `null` once it has answered
  // "no such row" — the two used to read the same, so a flight id that is not
  // on this device left the panel blank forever.
  //
  // It answers with the CACHED copy when the row is that same write (and
  // starts from it): the hook re-renders only when its answer is a different
  // object, and an equal copy re-rendered the whole form on every open — and
  // on every re-run of the query that changed nothing.
  const liveFlight = useLiveQuery(
    async () => {
      if (!flightIdProp) return undefined;
      const row = (await userDb.flights.get(flightIdProp)) ?? null;
      const cached = flightDataCache.get(flightIdProp);
      return row && cached && sameWrite(row, cached) ? cached : row;
    },
    [flightIdProp],
    flightIdProp ? flightDataCache.get(flightIdProp) : undefined
  );

  // Resolve which flight data to use
  const resolvedFlight = editingFlight || liveFlight || null;

  // Synchronous fallback for the first render after a re-mount, before
  // useLiveQuery has resolved. Avoids the blank-then-populate flicker.
  const cachedFlight = flightIdProp ? flightDataCache.get(flightIdProp) ?? null : null;

  // Initialize form data from resolvedFlight (draft or existing flight)
  const [formData, setFormData] = useState<Partial<FlightLog>>(() => {
    if (resolvedFlight) {
      editingFlightInitializedRef.current = resolvedFlight.id;
      return resolvedFlight;
    }
    // Seed from cache for an instant first paint. Leave editingFlightInitializedRef
    // unset so the resolvedFlight effect still reconciles with live data once it loads.
    if (cachedFlight) {
      return cachedFlight;
    }
    return createEmptyFlightLog();
  });
  // An additional-crew row the pilot has added but not yet filled: its role,
  // and how many crew the flight had when it was added. It is DERIVED away
  // once the pick lands (the list has grown), with no effect to clear it.
  const [crewSlot, setCrewSlot] = useState<{ role: AdditionalCrew["role"]; count: number } | null>(null);
  const crewCount = formData.additionalCrew?.length ?? 0;
  const crewSlotRole = crewSlot && crewSlot.count === crewCount ? crewSlot.role : null;
  const setCrewSlotRole = (role: AdditionalCrew["role"] | null) =>
    setCrewSlot(role ? { role, count: crewCount } : null);
  // A closed entry (`SealBar`): locked, or signed — until the pilot opens this
  // one to edit. Signing it here leaves it open: they are still filling it in.
  const [openedSigned, setOpenedSigned] = useState<string | null>(null);
  const sealed = !!formData.isLocked || (!!formData.signature && openedSigned !== formData.id);
  const sealedRef = useRef(sealed);
  useLayoutEffect(() => {
    sealedRef.current = sealed;
  }, [sealed]);
  // The latest form state, for effects that must not re-run on every keystroke.
  const formDataRef = useRef(formData);
  useLayoutEffect(() => {
    formDataRef.current = formData;
  }, [formData]);
  const baselineRef = useRef<Partial<FlightLog> | null>(null);
  const baselineOverridesRef = useRef<FlightLog["manualOverrides"]>(undefined);

  // Track manual overrides state
  const [manualOverrides, setManualOverrides] = useState<
    FlightLog["manualOverrides"]
  >(resolvedFlight?.manualOverrides || cachedFlight?.manualOverrides || {});
  // The flight's first OUT or IN lets go of a pin put on an empty figure before it.
  const begun = !!(formData.outTime || formData.inTime);
  const [begunWas, setBegunWas] = useState({ id: formData.id, begun });
  if (begunWas.id !== formData.id || begunWas.begun !== begun) {
    setBegunWas({ id: formData.id, begun });
    if (begun && begunWas.id === formData.id) {
      setManualOverrides((pins) => pinsOnceBegun({ ...formData, outTime: "", inTime: "" }, pins ?? {}));
    }
  }
  const manualOverridesRef = useRef(manualOverrides);
  useLayoutEffect(() => {
    manualOverridesRef.current = manualOverrides;
  }, [manualOverrides]);

  // Keep the module cache current so the next re-mount can seed synchronously.
  useEffect(() => {
    if (liveFlight) flightDataCache.set(liveFlight.id, liveFlight);
  }, [liveFlight]);

  // Inside FlightForm component...

  // Get airport data
  // The two airports this flight names — looked up by ICAO, not by loading the
  // whole ~29k-row table to find them (see `useAirportByIcao`).
  const depLookup = useAirportByIcao(formData.departureIcao);
  const arrLookup = useAirportByIcao(formData.arrivalIcao);
  const depAirport = depLookup ?? null;
  const arrAirport = arrLookup ?? null;
  // An airport still being LOOKED UP is not a missing one. Computed against the
  // gap, night time and the takeoffs/landings came out as zeros, and if the
  // lookup was slow enough those zeros were what the form saved.
  const airportsPending =
    (!!formData.departureIcao && depLookup === undefined) ||
    (!!formData.arrivalIcao && arrLookup === undefined);

  // An airport's offset ON THE DAY of the flight. It was today's: a flight
  // logged on the other side of a summer-time change (Melbourne in March,
  // opened in May) showed its local times an hour out, and a time entered in
  // LOCAL was stored an hour wrong in UTC.
  const depInstant = flightInstantMs(formData.date || "", formData.outTime || formData.scheduledOut);
  const arrInstant = flightInstantMs(
    formData.date || "",
    formData.inTime || formData.scheduledIn || formData.outTime || formData.scheduledOut,
    formData.outTime || formData.scheduledOut
  );

  // The airport's zone when it is known; until then the offset the flight
  // already carries. Defaulting to 0 while the lookup was pending — every
  // open on a new install, while the airport table seeds — showed the local
  // column as a second copy of UTC, and a local edit made then was stored as
  // if it were UTC.
  // A simulator session names no airport, and its stored offset is the 0 that
  // stands for none: its local column read 02:30 for a 10:30 start, and a time
  // set in local was stored as if it were UTC (Dec 2026). It is at base.
  const atBase = isSimulatorEntry(formData) && !formData.departureIcao && !formData.arrivalIcao;
  const depTimezone = useMemo(
    () => (depAirport?.tz ? offsetOn(depAirport.tz, depInstant) : atBase ? offsetOn(HOME_ZONE, depInstant) : formData.departureTimezone ?? 0),
    [depAirport, depInstant, formData.departureTimezone, atBase]
  );
  // The day it leaves where it leaves from, when that is not the UTC one: a
  // morning departure entered in local time on the local date is a day out, and
  // nothing on the form said so.
  const localDay = useMemo(() => {
    const at = flightInstantMs(formData.date || "", formData.outTime || formData.scheduledOut);
    if (at === null || !formData.departureIcao || !(formData.outTime || formData.scheduledOut)) return undefined;
    const there = at + depTimezone * 3_600_000;
    if (new Date(there).toISOString().slice(0, 10) === formData.date) return undefined;
    return `${formatDayAt(there, "UTC", { year: false })} at ${getAirportDisplayCode(formData.departureIcao, formData.departureIata, preferences.display.airportIdentifier)}`;
  }, [formData.date, formData.outTime, formData.scheduledOut, formData.departureIcao, formData.departureIata, depTimezone, preferences.display.airportIdentifier]);
  const arrTimezone = useMemo(
    () => (arrAirport?.tz ? offsetOn(arrAirport.tz, arrInstant) : atBase ? offsetOn(HOME_ZONE, arrInstant) : formData.arrivalTimezone ?? 0),
    [arrAirport, arrInstant, formData.arrivalTimezone, atBase]
  );
  // For the effect that names a newly chosen airport: it runs on the airport, not on every time typed.
  const depInstantRef = useRef(depInstant);
  const arrInstantRef = useRef(arrInstant);
  useLayoutEffect(() => {
    depInstantRef.current = depInstant;
    arrInstantRef.current = arrInstant;
  }, [depInstant, arrInstant]);
  // Tracks the flight currently loaded into the form. The instant-swap handling
  // when this changes lives in a useLayoutEffect defined after forceSave (below),
  // so it can flush the outgoing flight before swapping.
  const prevFlightIdRef = useRef(flightIdProp);

  // Update form data when resolvedFlight changes (e.g., after refresh or live query)
  useEffect(() => {
    if (!resolvedFlight) return;
    if (editingFlightInitializedRef.current === resolvedFlight.id) return;

    editingFlightInitializedRef.current = resolvedFlight.id;
    // Already showing THIS write of the row — the list's copy, seeded from
    // the cache (`primeFlightCache`). Replacing it with the equal copy the
    // live query read re-rendered the whole form twice on every open (once
    // for the copy, once more as the calculations were laid over it again).
    if (sameWrite(formDataRef.current, resolvedFlight)) return;
    setFormData(resolvedFlight);
    setManualOverrides(resolvedFlight.manualOverrides || {});
    // Re-init only on flight identity change. Depending on the full
    // resolvedFlight would re-run on every reactive useLiveQuery write and
    // clobber the user's in-progress edits (manualOverrides protection).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedFlight?.id]);

  // --- Follow the row underneath the form (picker writes AND sync pulls) ---
  // Every field the database changed is adopted unless the user has changed
  // it here since the baseline (see `lib/utils/form-patch.ts`). Following only
  // the picker fields left the rest of the copy stale after a pull, and the
  // next auto-save sent that stale copy back — reverting another device's
  // OOOI times, signature and lock without anyone touching this form.
  const prevLiveFlightRef = useRef<FlightLog | undefined>(undefined);
  useEffect(() => {
    if (!liveFlight || !flightIdProp) return;

    // First load: already handled by initialization or the effect above
    const previous = prevLiveFlightRef.current;
    prevLiveFlightRef.current = liveFlight;
    if (!previous || previous.id !== liveFlight.id) return;
    // The baseline is taken on the first debounced state; until then the row
    // the form was following is what it last agreed with.
    const baseline = baselineRef.current?.id === liveFlight.id ? baselineRef.current : null;

    const current = formDataRef.current;
    if (current.id !== liveFlight.id) return;
    const next = rebaseForm<FlightLog>({
      form: current,
      baseline: baseline ?? previous,
      previous,
      live: liveFlight,
      alwaysAdopt: PICKER_FIELDS,
    });
    if (next.adopted.length === 0) return;
    if (baseline) baselineRef.current = next.baseline;
    setFormData(next.form);

    // The overrides live in their own state, which is what every
    // recalculation reads — so they have to follow the row too, key by key.
    // Adopted into the form copy alone, another device's pin stayed "auto"
    // here, and the next OUT/IN edit recomputed the figure and sent it back
    // over the pin.
    if (next.adopted.includes("manualOverrides")) {
      const mine = manualOverridesRef.current ?? {};
      const followed = rebaseForm<NonNullable<FlightLog["manualOverrides"]>>({
        form: mine,
        baseline: baselineOverridesRef.current ?? mine,
        previous: previous.manualOverrides ?? {},
        live: liveFlight.manualOverrides ?? {},
      });
      if (followed.adopted.length > 0) {
        if (baselineOverridesRef.current) baselineOverridesRef.current = followed.baseline;
        setManualOverrides(followed.form);
      }
    }
  }, [liveFlight, flightIdProp]);

  useEffect(() => {
    if (!depAirport && !arrAirport) return;

    setFormData((prev) => {
      const updated = { ...prev };
      let changed = false;

      if (prev.departureIcao) {
        const airport =
          depAirport?.icao.toUpperCase() === prev.departureIcao.toUpperCase() ? depAirport : null;
        if (
          airport &&
          (!prev.departureIata || prev.departureTimezone === undefined)
        ) {
          updated.departureIata = airport.iata || "";
          updated.departureTimezone = offsetOn(airport.tz, depInstantRef.current);
          changed = true;
        }
      }

      if (prev.arrivalIcao) {
        const airport =
          arrAirport?.icao.toUpperCase() === prev.arrivalIcao.toUpperCase() ? arrAirport : null;
        if (
          airport &&
          (!prev.arrivalIata || prev.arrivalTimezone === undefined)
        ) {
          updated.arrivalIata = airport.iata || "";
          updated.arrivalTimezone = offsetOn(airport.tz, arrInstantRef.current);
          changed = true;
        }
      }

      return changed ? updated : prev;
    });
  }, [depAirport, arrAirport]);


  useEffect(() => {
    if (resolvedFlight || !personnel.length) return;

    // The card as Settings › Logging says it is (seat, PF convention).
    const selfCrew = withLoggingPreferences(pickSelfCard(personnel), preferences.logging);
    if (selfCrew?.id) {
      if (selfCrew.defaultPIC) {
        setFormData((prev) => ({
          ...prev,
          pilotRole: "PIC",
          picId: selfCrew.id,
          picName: "Self",
        }));
      } else if (selfCrew.defaultSIC) {
        setFormData((prev) => ({
          ...prev,
          pilotRole: "SIC",
          sicId: selfCrew.id,
          sicName: "Self",
        }));
      }
    }
  // Use resolvedFlight?.id (not the full object) so this effect only re-runs when
  // the flight identity changes, not on every useLiveQuery reactive update.
  // Avoids spurious self-crew default applications during sync Dexie writes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedFlight?.id, personnel]);

  // Calculate derived fields
  // A stored flight carries its own PF/PM and role; the evidence fallback only
  // covers a row written without them (`lib/utils/flight-evidence.ts`).
  const formPilotFlying = formData.pilotFlying ?? inferPilotFlying(formData);
  const formPilotRole = formData.pilotRole || inferPilotRole(formData);
  const entryKind = getEntryType(formData);
  // A session's length when OUT/IN are recorded — offered, never assumed.
  const sessionSpan = entryKind === "simulator" ? gateSpan(formData.outTime, formData.inTime) : "";
  const soloWarning = soloConflict({ ...formData, pilotRole: formPilotRole });
  const soloImpossible = requiresTwoPilots(formData.aircraftType);

  const lowerMounted = lowerStage >= 1;
  const calculatedFields = useMemo(() => {
    // Not before the sections under the first screen are mounted: the only
    // figures shown from it (night and day) are in them, and the per-minute
    // night calculation was ~9ms of a first open at a 4× throttle. It runs in
    // the render that mounts them, a beat later, and writes what differs then.
    if (!lowerMounted) return null;
    // A simulator derives nothing from its OUT/IN: its duration is
    // `simulatedInstrumentTime`, and a block time computed here was written
    // back on every open — four hours of block, and four of SIC from it,
    // for every session the pilot looked at.
    // Nor does a positioning sector, which was not flown by this pilot at all:
    // no night, no takeoff or landing either.
    const entryType = getEntryType({ entryType: formData.entryType, isSimulator: formData.isSimulator });
    if (entryType !== "flight") {
      const positioning = entryType === "positioning";
      return {
        blockTime: "00:00",
        flightTime: "00:00",
        nightTime: positioning ? "00:00" : formData.nightTime || "00:00",
        dayTime: "00:00",
        dayTakeoffs: positioning ? 0 : formData.dayTakeoffs ?? 0,
        dayLandings: positioning ? 0 : formData.dayLandings ?? 0,
        nightTakeoffs: positioning ? 0 : formData.nightTakeoffs ?? 0,
        nightLandings: positioning ? 0 : formData.nightLandings ?? 0,
        picTime: "00:00",
        sicTime: "00:00",
        picusTime: "00:00",
        dualTime: "00:00",
        instructorTime: "00:00",
        // A session's simulated instrument time IS its length: not touched.
        filled: { crossCountryTime: "00:00", multiPilotTime: "00:00", soloTime: "00:00" } as ReturnType<typeof autoCategoryTimes>,
        placed: true,
      };
    }

    const blockTime =
      formData.outTime &&
      formData.inTime &&
      isValidHHMM(formData.outTime) &&
      isValidHHMM(formData.inTime)
        ? calculateBlockTime(formData.outTime, formData.inTime)
        : "00:00";

    // Off→on, or out→in when OFF/ON were not recorded (`airborneTimes`).
    const moved = {
      outTime: formData.outTime,
      offTime: formData.offTime,
      onTime: formData.onTime,
      inTime: formData.inTime,
      flightNumber: formData.flightNumber,
      departureIcao: formData.departureIcao,
      departureIata: formData.departureIata,
      arrivalIcao: formData.arrivalIcao,
      arrivalIata: formData.arrivalIata,
      blockTime,
      importSource: formData.importSource,
    };
    const airborne = airborneTimes(moved);
    // The sun's question is asked of the wheels, not the gate.
    const wheels = wheelsTimes(moved);
    const flightTime = airborne ? calculateFlightTime(airborne.off, airborne.on) : "00:00";

    let nightTime = "00:00";
    let dayTime = "00:00";
    const af = preferences.autoFill;


    const unplaced = (!!formData.departureIcao && !depAirport) || (!!formData.arrivalIcao && !arrAirport);
    if (airportsPending || af.night === false || (unplaced && formData.outTime && formData.inTime)) {
      // Hold what the flight already has until both airports are known — or
      // for good, at an airport this device does not have or with the rule off.
      nightTime = formData.nightTime || "00:00";
      dayTime = calculateDayTime(blockTime, nightTime);
    } else if (
      formData.date &&
      formData.outTime &&
      formData.inTime && // We only STRICTLY need Out and In for the calculation to proceed
      depAirport &&
      arrAirport &&
      isValidHHMM(formData.outTime) &&
      isValidHHMM(formData.inTime)
    ) {
      const depLat = depAirport.latitude ?? (depAirport as any).lat;
      const depLon = depAirport.longitude ?? (depAirport as any).lon;
      const arrLat = arrAirport.latitude ?? (arrAirport as any).lat;
      const arrLon = arrAirport.longitude ?? (arrAirport as any).lon;

      if (
        hasCoordinates({ latitude: depLat, longitude: depLon }) &&
        hasCoordinates({ latitude: arrLat, longitude: arrLon })
      ) {
        // Pass the EFFECTIVE times to the calculator
        const nightResult = calculateNightTimeComplete(
          formData.date,
          formData.outTime,
          formData.offTime ?? "", // Pass raw values, helper handles the fallback
          formData.onTime ?? "",
          formData.inTime,
          { lat: depLat, lon: depLon }, // Pass as object
          { lat: arrLat, lon: arrLon } // Pass as object
        );
        nightTime = nightResult.nightTimeHHMM;
        dayTime = nightResult.dayTimeHHMM;

      } else {
        // Airports are present but lack usable coordinates (a custom airport
        // saved blank reads 0°N 0°E): there is no night time to compute, so
        // keep the one the flight has rather than writing 00:00 over it, and
        // split day time from block − that.
        nightTime = formData.nightTime || "00:00";
        dayTime = calculateDayTime(blockTime, nightTime);
      }
    } else {
      // Fallback: calculate day as block - night
      dayTime = calculateDayTime(blockTime, nightTime);
    }

    const toLdg = airportsPending
      ? {
          dayTakeoffs: formData.dayTakeoffs ?? 0,
          dayLandings: formData.dayLandings ?? 0,
          nightTakeoffs: formData.nightTakeoffs ?? 0,
          nightLandings: formData.nightLandings ?? 0,
        }
      : formData.date && wheels
        ? calculateTakeoffsLandings(
            formData.date,
            wheels.off,
            wheels.on,
            depAirport,
            arrAirport,
            formPilotFlying,
            formData.outTime,
            {
              dayTakeoffs: formData.dayTakeoffs,
              nightTakeoffs: formData.nightTakeoffs,
              dayLandings: formData.dayLandings,
              nightLandings: formData.nightLandings,
            }
          )
        : {
            dayTakeoffs: 0,
            dayLandings: 0,
            nightTakeoffs: 0,
            nightLandings: 0,
          };

    const roleTimes = calculateRoleTimes(
      blockTime,
      formPilotRole
    );

    // A role whose switch is off is left as the flight has it.
    const gatedRoleTimes: Partial<typeof roleTimes> = {
      ...(af.pic !== false ? { picTime: roleTimes.picTime } : {}),
      ...(af.sic !== false ? { sicTime: roleTimes.sicTime } : {}),
      ...(af.p1us !== false ? { picusTime: roleTimes.picusTime } : {}),
      ...(af.dualRcvd !== false ? { dualTime: roleTimes.dualTime } : {}),
      ...(af.dualGiven !== false ? { instructorTime: roleTimes.instructorTime } : {}),
    };

    // The other categories, by the rule the store's recalculation has.
    const filled = autoCategoryTimes(
      {
        departureIcao: formData.departureIcao,
        arrivalIcao: formData.arrivalIcao,
        pilotRole: formPilotRole,
        aircraftType: formData.aircraftType,
        picName: formData.picName,
        sicName: formData.sicName,
        additionalCrew: formData.additionalCrew,
      },
      blockTime,
      flightTime,
      af,
    );

    return {
      blockTime,
      flightTime,
      nightTime,
      dayTime,
      ...toLdg,
      ...gatedRoleTimes,
      filled,
      placed: !airportsPending && !unplaced,
    };
  }, [
    formData.date,
    formData.outTime,
    formData.offTime,
    formData.onTime,
    formData.inTime,
    formPilotFlying,
    formPilotRole,
    formData.departureIcao,
    formData.arrivalIcao,
    // A return to ramp is told by its number and its two ends.
    formData.flightNumber,
    formData.departureIata,
    formData.arrivalIata,
    formData.importSource,
    formData.aircraftType,
    formData.picName,
    formData.sicName,
    formData.additionalCrew,
    formData.nightTime,
    formData.dayTakeoffs,
    formData.dayLandings,
    formData.nightTakeoffs,
    formData.nightLandings,
    depAirport,
    arrAirport,
    airportsPending,
    formData.entryType,
    formData.isSimulator,
    preferences.autoFill,
    lowerMounted,
  ]);

  // The row the form stands on, for the effect below: it reads it, and runs on
  // the figures and the pins alone.
  const rowRef = useRef<Partial<FlightLog> | null>(null);
  useLayoutEffect(() => {
    rowRef.current = liveFlight ?? resolvedFlight ?? cachedFlight;
  });
  // A flight worked out with an airport not placed yet (a new phone still
  // writing them): finished once it is, and until the row has what came of it.
  const unfinishedRef = useRef<{ id: string; placed: boolean } | null>(null);

  // Update form with calculated values (respecting manual overrides).
  // Only update fields whose values actually changed — returning prev when nothing
  // changed lets React bail out of the re-render entirely (Object.is short-circuit).
  useEffect(() => {
    if (!calculatedFields) return;
    const form = formDataRef.current;
    const row = rowRef.current;
    const unfinished = unfinishedRef.current;
    if (unfinished && (unfinished.id !== form.id || (unfinished.placed && row && LOGGED_FIGURES.every((k) => sameValue(form[k], row[k]))))) unfinishedRef.current = null;
    // Nothing it is worked out from has changed: the figures are the ones logged.
    if (row && !unfinishedRef.current && asLogged(form, manualOverrides, row, calculatedFields.blockTime)) {
      setFormData((prev) => {
        const held = prev.id === row.id ? LOGGED_FIGURES.filter((k) => !sameValue(prev[k], row[k])) : [];
        return held.length === 0 ? prev : { ...prev, ...Object.fromEntries(held.map((k) => [k, row[k]])) };
      });
      return;
    }
    if (form.id && (!calculatedFields.placed || unfinishedRef.current)) unfinishedRef.current = { id: form.id, placed: calculatedFields.placed };
    setFormData((prev) => {
      const updates: Partial<FlightLog> = {};

      if (prev.blockTime !== calculatedFields.blockTime) updates.blockTime = calculatedFields.blockTime;
      if (prev.flightTime !== calculatedFields.flightTime) updates.flightTime = calculatedFields.flightTime;

      if (!manualOverrides.nightTime) {
        if (prev.nightTime !== calculatedFields.nightTime) updates.nightTime = calculatedFields.nightTime;
        if (prev.dayTime !== calculatedFields.dayTime) updates.dayTime = calculatedFields.dayTime;
      } else {
        // A pinned night time still leaves DAY time derived: it is the rest of
        // the block. Skipping it with the night meant an edited IN changed the
        // block and left day + night no longer adding up to it.
        const day = calculateDayTime(calculatedFields.blockTime, prev.nightTime || "00:00");
        if (prev.dayTime !== day) updates.dayTime = day;
      }

      if (!manualOverrides.dayTakeoffs && !manualOverrides.nightTakeoffs) {
        if (prev.dayTakeoffs !== calculatedFields.dayTakeoffs) updates.dayTakeoffs = calculatedFields.dayTakeoffs;
        if (prev.nightTakeoffs !== calculatedFields.nightTakeoffs) updates.nightTakeoffs = calculatedFields.nightTakeoffs;
      }
      if (!manualOverrides.dayLandings && !manualOverrides.nightLandings) {
        if (prev.dayLandings !== calculatedFields.dayLandings) updates.dayLandings = calculatedFields.dayLandings;
        if (prev.nightLandings !== calculatedFields.nightLandings) updates.nightLandings = calculatedFields.nightLandings;
      }

      // The hour categories, on the rule the store's recalculation uses
      // (`categoryState`): unset → its auto-fill rule; set to the block
      // ("USE") → follows the block as OUT/IN move; any other figure → the
      // pilot's, left alone. A real pin on one role time owns the whole split.
      const stateOf = (f: BlockFollowingField) => categoryState(prev, f, manualOverrides);
      const rolePinned = ROLE_TIME_FIELDS.some((f) => stateOf(f) === "pinned");
      const computed: Partial<Record<BlockFollowingField, string | null>> = { ...calculatedFields.filled };
      for (const f of ROLE_TIME_FIELDS) computed[f] = rolePinned ? null : (calculatedFields[f] ?? null);
      for (const f of BLOCK_FOLLOWING_FIELDS) {
        const state = stateOf(f);
        const next = state === "block" ? calculatedFields.blockTime : state === "pinned" ? null : (computed[f] ?? null);
        if (next !== null && prev[f] !== next) updates[f] = next;
      }

      // Nothing changed — return same reference so React skips the re-render
      if (Object.keys(updates).length === 0) return prev;
      return { ...prev, ...updates };
    });
  }, [calculatedFields, manualOverrides]);

  // Track the last saved state to avoid unnecessary saves
  const lastSavedStateRef = useRef<string | null>(null);
  // The form as it stood when it last agreed with the database: what a save
  // diffs against, so only what the user changed is written.
  // (Declared above with formDataRef so the follow effect can reach it.)
  // Track which flight ID the baseline was captured for
  const baselineFlightIdRef = useRef<string | null>(null);

  /**
   * The ONE write path for this form — the debounced auto-save, the
   * navigate-away flush and the unmount flush all go through here.
   *
   * Two rules it enforces that a bare `updateFlight` does not:
   *
   * 1. The row must still be LIVE, re-read from Dexie at write time. Render-time
   *    state is not good enough for a flush that fires during teardown: the
   *    flight may have been deleted in the very commit that unmounted the form,
   *    and `updateEntity` bumps `updatedAt` and enqueues a push, so a stale save
   *    can last-write-wins over the deletion on another device.
   * 2. `deletedAt` never leaves this form. The form has no business setting bin
   *    state, and a record that carries an explicit `deletedAt: null` (a
   *    restored flight) would otherwise spread that null over a fresh delete
   *    stamp and resurrect the flight.
   */
  const persistFlight = useCallback(
    async (
      data: Partial<FlightLog>,
      overrides: FlightLog["manualOverrides"],
    ): Promise<FlightLog | false | "same"> => {
      if (!data?.id) return false;

      const stored = await getFlightById(data.id);
      if (!stored || !isLiveFlight(stored)) return false;

      // Only what changed since the baseline. With no baseline for THIS flight
      // yet (it was left in its first half-second) it is judged against the
      // stored row, and only an EDIT is written: the figures the form works
      // out on opening used to be, so flicking through flights on a tablet
      // restated their hours, signed ones included.
      const form = { ...data, manualOverrides: overrides };
      const held = baselineRef.current?.id === data.id ? baselineRef.current : null;
      const baseline = held
        ? { ...held, manualOverrides: baselineOverridesRef.current }
        : settledBaseline<FlightLog>(form, stored, FORM_DERIVED_FIELDS).baseline;
      const patch = formPatch<FlightLog>(form, baseline);
      const before = { row: baselineRef.current, overrides: baselineOverridesRef.current };
      baselineRef.current = { ...data };
      baselineOverridesRef.current = overrides;
      if (Object.keys(patch).length === 0) return "same";
      try {
        return (await updateFlight(data.id, patch)) ?? false;
      } catch (error) {
        // Not written, so not agreed: put back, or the next save would find
        // nothing to send and the edit was gone with no more said.
        baselineRef.current = before.row;
        baselineOverridesRef.current = before.overrides;
        throw error;
      }
    },
    []
  );

  /**
   * Put a saved flight into the logbook's cache IN PLACE.
   *
   * Auto-save runs every half-second of typing, and each save used to
   * revalidate the whole list — every flight read back out of IndexedDB,
   * re-sorted, then deep-compared against the cached copy by SWR — to reflect
   * one changed row (~150ms at a 4× CPU throttle on 1,200 flights, per save,
   * while the pilot is typing). `insertFlightSorted` drops the old copy by id
   * and places the new one, so an edit that moves the flight's date or time
   * still lands in the right place.
   */
  const refreshSavedFlight = useCallback((saved: FlightLog | false | "same") => {
    if (saved === false || saved === "same") return;
    if (!isLiveFlight(saved)) {
      mutate(CACHE_KEYS.flights);
      return;
    }
    mutate(
      CACHE_KEYS.flights,
      (prev: FlightLog[] | undefined) => (prev ? insertFlightSorted(prev, saved) : prev),
      { revalidate: false }
    );
  }, []);

  // Auto-save to IndexedDB, 500ms after the form stops changing.
  //
  // A TIMER, not a debounced copy of the form in state (`useDebounce`): that
  // state change re-rendered the whole form — ~300 fibers — half a second after
  // it opened and after every pause in typing, to hand this effect a value it
  // could read off its own closure. The timer is reset by every change, so when
  // it fires the closure IS the latest form.
  useEffect(() => {
    const effectiveId = resolvedFlight?.id || flightIdProp;
    // Only auto-save an existing flight. Guard on the live row too: auto-saving
    // a deleted flight would re-create it via updateFlight, and useLiveQuery
    // would then drive a render/re-save cycle (Error #185).
    const id = formData?.id;
    if (!id || !effectiveId || !resolvedFlight) return;

    const timer = setTimeout(async () => {
      const currentState = JSON.stringify({ ...formData, manualOverrides });

      // A new flight: its baseline is taken from the first SETTLED state —
      // after the form's own calculations have run — and nothing is saved,
      // unless the pilot has edited it already (`settledBaseline`).
      if (baselineFlightIdRef.current !== id) {
        baselineFlightIdRef.current = id;
        const row = prevLiveFlightRef.current?.id === id ? prevLiveFlightRef.current : resolvedFlight;
        const { baseline, edited } = settledBaseline<FlightLog>({ ...formData, manualOverrides }, row, FORM_DERIVED_FIELDS);
        baselineRef.current = baseline;
        baselineOverridesRef.current = baseline.manualOverrides;
        if (!edited) {
          lastSavedStateRef.current = currentState;
          return;
        }
      }

      if (lastSavedStateRef.current === currentState) return;

      try {
        const written = await persistFlight(formData, manualOverrides);
        if (!written) return;
        lastSavedStateRef.current = currentState;
        refreshSavedFlight(written);
      } catch (error) {
        console.error("Auto-save failed:", error);
      }
    }, 500);
    return () => clearTimeout(timer);
    // Keyed on the form + flight identity. Depending on the full resolvedFlight
    // would restart the timer on every reactive DB write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData, resolvedFlight?.id, flightIdProp, manualOverrides]);

  // Update field helper
  const updateField = useCallback(
    <K extends keyof FlightLog>(field: K, value: FlightLog[K]) => {
      setFormData((prev) => ({ ...prev, [field]: value }));
    },
    []
  );

  const commitRemarks = useCallback((v: string) => updateField("remarks", v), [updateField]);
  const commitFlightNumber = useCallback((v: string) => updateField("flightNumber", v), [updateField]);
  // An empty Flight # starts with the pilot's airline when it is focused
  // ("TR", cursor after it). Only typing commits it, so a pilot who clears the
  // field and leaves it has an empty field — and one flying another airline's
  // number just types over it.
  const airline = useAirlineCode();
  const flightNumberRef = useRef<HTMLInputElement>(null);

  // Flight number + date → that flight (lib/lookup/flight-suggest.ts), asked
  // only on the Lookup button or Enter. The answer fills blanks and whatever
  // the previous lookup wrote (lib/utils/flight-seed.ts `lookupPatch`), so
  // 288 then 289 moves the route with the number; what the pilot entered
  // stays, and "Replace" writes over it.
  const [lookupOwned, setLookupOwned] = useState<{ id: string | undefined; owned: LookupOwned }>(() => ({
    id: formData.id,
    owned: {},
  }));
  const applyLookup = useCallback(
    (s: FlightSuggestion, overwrite = false) => {
      const prev = formDataRef.current;
      // An answer that lands after the pilot moved on — another number,
      // another date, another flight open — is not about this record.
      if (prev.date !== s.date || !sameFlightNumber(prev.flightNumber, s.flightNumber, airline)) return;
      const previous = lookupOwned.id === prev.id ? lookupOwned.owned : EMPTY_OWNED;
      const { patch } = lookupPatch(prev, s, previous, { overwrite });
      setLookupOwned({ id: prev.id, owned: ownedAfter(prev, previous, patch) });
      if (Object.keys(patch).length) setFormData((current) => ({ ...current, ...patch }));
    },
    [lookupOwned, airline]
  );
  const flightLookup = useFlightLookup(applyLookup);
  const [lookupFor, setLookupFor] = useState(formData.id);
  if (lookupFor !== formData.id) {
    setLookupFor(formData.id);
    flightLookup.reset();
  }
  const runLookup = useCallback(() => {
    // The input's own text: a keystroke's commit to the form is a transition
    // and may not have landed when the button is pressed.
    const typed = flightNumberRef.current?.value ?? formData.flightNumber ?? "";
    const number = withAirlinePrefix(typed, airline);
    if (number !== typed) updateField("flightNumber", number);
    // The pilot's own scheduled OUT picks between two same-day departures; one
    // the previous lookup wrote belongs to the previous number, not this one.
    const ownOut =
      lookupOwned.id === formData.id && lookupOwned.owned.scheduledOut === formData.scheduledOut ? undefined : formData.scheduledOut;
    void flightLookup.run(number, formData.date || "", ownOut);
  }, [airline, flightLookup, formData.date, formData.flightNumber, formData.id, formData.scheduledOut, lookupOwned, updateField]);
  // The status line speaks for the number and date it was asked about; once
  // either changes it has nothing to say until the pilot asks again.
  const lookupState =
    flightLookup.state &&
    flightLookup.state.date === formData.date &&
    sameFlightNumber(formData.flightNumber, flightLookup.state.number, airline)
      ? flightLookup.state
      : null;
  const lookupEnabled = isSeedable(formData);
  // What the pilot's OWN values say differently from the answer, read off the
  // form as it stands — so an edit after the lookup (agreeing or not) moves
  // the Replace offer with it, rather than a list taken when the answer came.
  const lookupDiffers = useMemo(() => {
    if (lookupState?.status !== "found") return [];
    const owned = lookupOwned.id === formData.id ? lookupOwned.owned : EMPTY_OWNED;
    return conflictLabels(lookupPatch(formData, lookupState.suggestion, owned).conflicts);
  }, [lookupState, lookupOwned, formData]);

  /** False once the form is gone: an Undo then writes the stored flight. */
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // Handle OCR data extraction and populate form
  // What the last photo read wrote, and the times it was unsure of — marked
  // "From photo · check" until the pilot changes them (Muse audit, Dec 2026).
  const [photoRead, setPhotoRead] = useState<{ values: Partial<Record<OooiField, string>>; unsure: OooiField[] } | null>(null);
  /** The flight the photo being checked was put to — a read is never written onto another one opened meanwhile. */
  const photoForRef = useRef<string | null>(null);
  const handleOCRDataExtracted = useCallback((data: ExtractedFlightData, notes: PhotoReadNotes) => {
    const about = formDataRef.current;
    if (photoForRef.current && photoForRef.current !== about.id) {
      showToast("Another flight was opened · no times written");
      return;
    }
    if (sealedRef.current) {
      showToast(`${about.flightNumber || "This flight"} is ${about.isLocked ? "locked" : "signed"} · no times written`);
      return;
    }
    // The fields the read is about to write, as they stood — the toast's Undo
    // puts them back.
    const prev = formDataRef.current;
    const schedule = photoSchedule(data, prev);
    const before: Partial<FlightLog> = {};
    for (const k of ["outTime", "offTime", "onTime", "inTime", "blockTime", "flightTime"] as const) {
      if (data[k]) before[k] = prev[k];
    }
    for (const k of Object.keys(schedule) as (keyof typeof schedule)[]) before[k] = prev[k];
    before.trackedTimes = prev.trackedTimes;
    // The day with them: an OUT past midnight moves it as it is saved.
    before.date = prev.date;
    const timesCount = (["outTime", "offTime", "onTime", "inTime"] as const).filter((k) => data[k]).length;
    setPhotoRead({
      values: { outTime: data.outTime, offTime: data.offTime, onTime: data.onTime, inTime: data.inTime },
      unsure: notes.unsure,
    });
    showUndoToast(
      `${timesCount} ${timesCount === 1 ? "time" : "times"} read from the photo${notes.unsure.length ? ` · ${notes.unsure.length} to check` : ""}`,
      async () => {
        if (aliveRef.current && formDataRef.current.id === prev.id) {
          setFormData((cur) => ({ ...cur, ...before }));
          setPhotoRead(null);
        } else if (prev.id) {
          // Another flight, or none, is on screen: not that one's times.
          await updateFlight(prev.id, before);
          await recalculateStoredFlight(prev.id);
          await mutate(CACHE_KEYS.flights);
        }
      },
    );
    // Update form fields with extracted data
    if (schedule.scheduledOut) {
      updateField("scheduledOut", schedule.scheduledOut);
    }
    if (schedule.scheduledIn) {
      updateField("scheduledIn", schedule.scheduledIn);
    }
    if (data.outTime) {
      updateField("outTime", data.outTime);
    }
    if (data.offTime) {
      updateField("offTime", data.offTime);
    }
    if (data.onTime) {
      updateField("onTime", data.onTime);
    }
    if (data.inTime) {
      updateField("inTime", data.inTime);
    }
    if (data.blockTime) {
      updateField("blockTime", data.blockTime);
    }
    if (data.flightTime) {
      updateField("flightTime", data.flightTime);
    }
    // The pilot has checked these against the photo: what tracking held is
    // settled, and its marks go (its distance check stays).
    if (timesCount > 0) {
      setFormData((cur) => ({ ...cur, ...(markTrackedConfirmed(cur as FlightLog, Date.now()) ?? {}) }));
    }
  }, [updateField]);

  // Mark manual override
  const markManualOverride = useCallback(
    (field: keyof FlightLog["manualOverrides"], value: boolean) => {
      setManualOverrides((prev) => ({ ...prev, [field]: value }));
    },
    []
  );

  // ONE photo reader for the form: the header's camera, the row above the
  // times and a photo asked for from outside all read through it.
  const airportPref = preferences.display.airportIdentifier;
  const photoAbout = useCallback(async (read: ExtractedFlightData): Promise<PhotoAbout> => {
    const f = formDataRef.current as FlightLog;
    photoForRef.current = f.id ?? null;
    const t = f.trackedTimes;
    const title = (x: FlightLog) =>
      [
        x.flightNumber,
        x.departureIcao && x.arrivalIcao
          ? `${getAirportDisplayCode(x.departureIcao, x.departureIata, airportPref)}–${getAirportDisplayCode(x.arrivalIcao, x.arrivalIata, airportPref)}`
          : "",
        x.date ? formatDay(x.date) : "",
      ]
        .filter(Boolean)
        .join(" · ");
    // Its neighbours, two days either way: the photo may be of one of them.
    const day = (n: number) => new Date(Date.parse(`${f.date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const near = f.date
      ? (await userDb.flights.where("date").between(day(-2), day(2), true, true).toArray()).filter(isLiveFlight)
      : [];
    const other = f.date ? photoFlight(read, f, near, Date.now()) : null;
    return {
      name: f.flightNumber || "This flight",
      title: title(f),
      tracked: t ? { outTime: t.outTime, offTime: t.offTime, onTime: t.onTime, inTime: t.inTime } : undefined,
      movesTo: (out) => {
        const d = dateForOut(f, out, read.scheduledOut || f.scheduledOut);
        return d && d !== f.date ? formatDay(d) : null;
      },
      other: other ? { id: other.id, name: other.flightNumber || "another flight", title: title(other) } : undefined,
    };
  }, [airportPref]);
  // The photo is of another flight: handed to that one's form, which the check
  // opens (`photo-review.tsx`), to be checked there.
  const photoToOther = useCallback((flightId: string, read: ReadPhoto) => askPhotoFor(flightId, null, Date.now(), read), []);
  const photo = usePhotoReader(handleOCRDataExtracted, photoAbout, photoToOther);
  const photoRead_ = photo.read;
  const photoCheck = photo.check;
  // A photo asked for from OUTSIDE the form (the Capture Times shortcut, a
  // deck card, a photo shared into the app — `photo-intent.ts`): with the
  // photo, read it now; without, bring the photo row into view, lit, for the
  // tap that opens the camera (only a tap may, on iOS).
  const photoRowRef = useRef<HTMLDivElement>(null);
  const [photoRowLit, setPhotoRowLit] = useState(false);
  const shownFlightId = formData.id;
  useEffect(() => {
    if (!shownFlightId) return;
    const take = () => {
      const intent = takePhotoIntent(shownFlightId);
      if (!intent) return;
      if (intent.done) {
        void photoCheck(intent.done);
        return;
      }
      if (intent.file) {
        void photoRead_(intent.file);
        return;
      }
      setPhotoRowLit(true);
      // After the lower sections may have mounted: the row sits under the
      // schedule, below a phone's first screen on a long form.
      requestAnimationFrame(() =>
        photoRowRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }),
      );
    };
    take();
    return onPhotoIntent(take);
  }, [shownFlightId, photoRead_, photoCheck]);
  useEffect(() => {
    if (!photoRowLit) return;
    const id = window.setTimeout(() => setPhotoRowLit(false), 2400);
    return () => window.clearTimeout(id);
  }, [photoRowLit]);


  /**
   * Switch this record between flight, simulator and positioning.
   *
   * The two carry their duration in different fields on purpose: a flight's is
   * `blockTime` (which feeds every flight-hour total), a simulator's is
   * `simulatedInstrumentTime` (which does not). Switching moves the duration
   * across rather than leaving it in the field the new type ignores, so a
   * mis-typed entry stops inflating flight hours the moment it is corrected.
   */
  const typeWasRef = useRef<{ id?: string; type: EntryType; figures: Partial<FlightLog>; pins: FlightLog["manualOverrides"] } | null>(null);
  const setEntryType = useCallback((type: EntryType) => {
    const prev = formDataRef.current;
    if (getEntryType(prev) === type) return;
    // Tapped back to what it was: its hours, landings and pilot flying come
    // back with it. One stray tap on the row under the title took a flown
    // sector's figures off, and tapping Flight again left it PM (Dec 2026).
    const was = typeWasRef.current;
    if (was && was.id === prev.id && was.type === type) {
      typeWasRef.current = null;
      setFormData({ ...prev, ...was.figures });
      setManualOverrides(was.pins);
      return;
    }
    const kept = { id: prev.id, type: getEntryType(prev), figures: entryTypeFigures(prev), pins: manualOverrides };
    typeWasRef.current = kept;
    if (hasLoggedFigures(prev)) {
      const now = ENTRY_TYPES.find((t) => t.value === type)?.label ?? type;
      showUndoToast(`Type changed to ${now}`, async () => {
        typeWasRef.current = null;
        if (aliveRef.current && formDataRef.current.id === kept.id) {
          setFormData((cur) => ({ ...cur, ...kept.figures }));
          setManualOverrides(kept.pins);
        } else if (kept.id) {
          await updateFlight(kept.id, { ...kept.figures, manualOverrides: kept.pins });
          await recalculateStoredFlight(kept.id);
          await mutate(CACHE_KEYS.flights);
        }
      });
    }
    const patch = entryTypePatch(type);
    // The overrides the save and every recalculation read are the
    // `manualOverrides` STATE, not the copy on the form data. Writing only
    // the copy discarded the switch's pins: a simulator turned into a flight
    // kept its 00:00 night pin, the very thing `withoutSimulatorPins` exists
    // to drop.
    const pins = (mine: FlightLog["manualOverrides"] | undefined): FlightLog["manualOverrides"] =>
      type === "simulator"
        ? { ...(mine ?? {}), simulatedInstrumentTime: true }
        : withoutSimulatorPins(mine ?? {}, prev.nightTime);
    let next: Partial<FlightLog>;
    if (type === "simulator") {
      const duration =
        prev.simulatedInstrumentTime && prev.simulatedInstrumentTime !== "00:00"
          ? prev.simulatedInstrumentTime
          : prev.blockTime || "00:00";
      next = {
        ...prev,
        ...patch,
        simulatedInstrumentTime: duration,
        blockTime: "00:00",
        flightTime: "00:00",
      };
    } else if (type === "positioning") {
      // Every hour goes: the pilot was carried, not flying. The OUT/IN stay —
      // they are the duty. A simulator's pins are dropped as for a flight.
      const carried = { ...prev, ...patch };
      next = { ...carried, ...positioningPatch(carried) };
    } else {
      // To a flight: from a simulator the duration moves across; from
      // positioning there is none, and the block is worked out from OUT/IN.
      const duration =
        prev.blockTime && prev.blockTime !== "00:00"
          ? prev.blockTime
          : getEntryType(prev) === "simulator"
            ? prev.simulatedInstrumentTime || "00:00"
            : "00:00";
      // A simulator pins its session time and its night time (00:00 — a sim
      // has no sky). Carried into a FLIGHT those pins hold night at zero for
      // good, because every recalculation respects a pin.
      next = { ...prev, ...patch, blockTime: duration, simulatedInstrumentTime: "00:00" };
    }
    setFormData(next);
    setManualOverrides(pins);
  }, [manualOverrides]);

  // Clear a field
  const clearField = useCallback(
    (field: keyof FlightLog) => {
      if (
        field === "dayTakeoffs" ||
        field === "nightTakeoffs" ||
        field === "dayLandings" ||
        field === "nightLandings" ||
        field === "autolands" ||
        field === "holds"
      ) {
        updateField(field, 0);
      } else {
        updateField(field, "" as any);
      }
      if (field in (manualOverrides || {})) {
        markManualOverride(field as keyof FlightLog["manualOverrides"], false);
      }
    },
    [updateField, markManualOverride, manualOverrides]
  );

  // Every Clear says what went and gives it back: one tap took a time, a name
  // or a remark off with nothing said (Dec 2026). The flight's date goes back
  // with them — an OUT cleared moves it as it is saved.
  const withUndo = useCallback((label: string, fields: readonly (keyof FlightLog)[], clear: () => void) => {
    const was = formDataRef.current;
    const had = fields.some((k) => {
      const v = was[k];
      return Array.isArray(v) ? v.length > 0 : !!v && v !== "00:00";
    });
    const pins = fields.filter((k) => manualOverrides?.[k as keyof FlightLog["manualOverrides"]]);
    clear();
    if (!had) return;
    const id = was.id;
    const before: Partial<FlightLog> = Object.fromEntries([...fields, "date" as const].map((k) => [k, was[k]]));
    showUndoToast(`${label} cleared`, async () => {
      if (aliveRef.current && formDataRef.current.id === id) {
        setFormData((cur) => ({ ...cur, ...before }));
        for (const k of pins) markManualOverride(k as keyof FlightLog["manualOverrides"], true);
      } else if (id) {
        // Another flight, or none, is on screen: the form saved the blank as it left.
        await updateFlight(id, before);
        await recalculateStoredFlight(id);
        await mutate(CACHE_KEYS.flights);
      }
    });
  }, [manualOverrides, markManualOverride]);

  // Whether scroll has already been restored for the current mount. Restore runs
  // once, then the user scrolls freely. A fresh mount (e.g. switching back into
  // the logbook section, which re-mounts the form) resets this and restores again.
  const didRestoreScrollRef = useRef(false);
  // rAF throttle flag for persisting the scroll position.
  const scrollSaveRafRef = useRef(false);

  // Persist the current scroll position (throttled to once per frame) so it can be
  // restored when the form re-mounts — switching out of the logbook section and
  // back, or returning from a picker on mobile. Kept current on every scroll so the
  // latest position is already saved by the time the form unmounts.
  // The depth CARRIES from one flight to the next (the owner, Nov 2026: "allows
  // easy comparison between flights" — every flight opening at its top meant
  // scrolling back down to the same section each time). Only a flight just
  // CREATED — a new one, a Next Leg, a Return — starts at its top, because the
  // form is filled from the top (`freshFlight`).
  const scrollFlightId = resolvedFlight?.id || flightIdProp || "";
  // Read inside the effects below — "now" is not render-time state.
  const createdAt = resolvedFlight?.createdAt;
  const isFreshFlight = () => !!createdAt && Date.now() - createdAt < FRESH_FLIGHT_MS;
  const writeScroll = useCallback(() => {
    if (scrollContainerRef.current && scrollFlightId) {
      sessionStorage.setItem(
        SCROLL_STORAGE_KEY,
        `${scrollFlightId}|${scrollContainerRef.current.scrollTop}`
      );
    }
  }, [scrollFlightId]);

  const handleScrollSave = useCallback(() => {
    if (scrollSaveRafRef.current) return;
    scrollSaveRafRef.current = true;
    requestAnimationFrame(() => {
      scrollSaveRafRef.current = false;
      writeScroll();
    });
  }, [writeScroll]);

  // Save scroll position immediately (used right before navigating to a picker).
  const saveScrollPosition = writeScroll;

  // Once the rows that say WHICH flight this is (number, route) have scrolled
  // under the header, the header carries them — halfway down the hours and
  // landings nothing on screen named the flight being edited.
  const headerTitle = useMemo(() => {
    if (getEntryType(formData) === "simulator") {
      return [formData.simSessionCode || "Simulator", formData.date ? formatDay(formData.date, { weekday: false }) : ""].filter(Boolean).join(" · ");
    }
    // One code an airport in the bar, whichever the pilot reads: both would not fit.
    const titleCode = (icao?: string, iata?: string) => getAirportDisplayCode(icao, iata, airportPref === "iata" ? "iata" : "icao");
    const route =
      formData.departureIcao && formData.arrivalIcao
        ? `${titleCode(formData.departureIcao, formData.departureIata)}–${titleCode(formData.arrivalIcao, formData.arrivalIata)}`
        : titleCode(formData.departureIcao || formData.arrivalIcao, formData.departureIata || formData.arrivalIata);
    return (
      [formData.flightNumber, route].filter(Boolean).join(" · ") ||
      (formData.date ? formatDay(formData.date, { weekday: false }) : "Flight")
    );
  }, [formData, airportPref]);
  const {
    titleRef: identityEndRef,
    spacerRef: titleSpacerRef,
    onScroll: onScrollTitle,
  } = useCollapsingTitle<HTMLDivElement>(DETAIL_TITLE_KEY, headerTitle, scrollContainerRef, "shown");
  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLElement>) => {
      handleScrollSave();
      onScrollTitle(e);
    },
    [handleScrollSave, onScrollTitle]
  );

  // Restore the saved scroll position synchronously, BEFORE the browser paints,
  // so there is no flash at the top before jumping to the saved offset.
  // useLayoutEffect runs after the DOM is committed (with the flight's content,
  // seeded synchronously from the cache) but before paint, so the set is invisible.
  // Restores once per mount; switching between flights keeps the form mounted, so
  // this does not fire then — the live offset is preserved as-is.
  useLayoutEffect(() => {
    if (didRestoreScrollRef.current) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    // Wait until the content is backed by data (cache or live query) so it has its
    // full height; otherwise the saved offset would clamp to a short page.
    if (!cachedFlight && !liveFlight) return;
    didRestoreScrollRef.current = true;
    if (isFreshFlight()) return;
    const saved = sessionStorage.getItem(SCROLL_STORAGE_KEY);
    if (!saved) return;
    const savedTop = saved.split("|")[1];
    const scrollVal = Number(savedTop);
    if (Number.isFinite(scrollVal) && scrollVal > 0) {
      el.scrollTop = scrollVal;
    }
    // One-shot scroll restore (guarded by didRestoreScrollRef). `cachedFlight`
    // is only read to confirm content is backed by data before restoring.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveFlight]);

  // A different flight under a mounted form (desktop keeps the form up while
  // the list selection moves) stays at the depth the last one was read to —
  // the comparison the owner asked for — unless it was just created.
  const shownFlightIdRef = useRef(scrollFlightId);
  useLayoutEffect(() => {
    if (shownFlightIdRef.current === scrollFlightId) return;
    const switched = shownFlightIdRef.current !== "";
    shownFlightIdRef.current = scrollFlightId;
    if (switched && isFreshFlight() && scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
    // `isFreshFlight` reads the flight being switched TO.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollFlightId]);

  // Force-save current form data before navigating away (bypasses debounce)
  // Skips save if nothing changed from last saved state to avoid sync queue bloat
  // Answers the flight's id when something was written.
  const forceSave = useCallback(async (): Promise<string | null> => {
    const effectiveId = resolvedFlight?.id || flightIdProp;
    if (!formData?.id || !effectiveId) return null;
    const currentState = JSON.stringify({ ...formData, manualOverrides });
    if (lastSavedStateRef.current === currentState) return null;
    try {
      const written = await persistFlight(formData, manualOverrides);
      if (!written) return null;
      lastSavedStateRef.current = currentState;
      // Refresh the list too. A forced save is the LAST write before the form
      // goes away, so if it doesn't update the cache nothing else will — the
      // logbook would keep showing pre-edit values until something refetched.
      refreshSavedFlight(written);
      return written === "same" ? null : written.id;
    } catch (error) {
      console.error("Force save failed:", error);
      return null;
    }
  }, [formData, resolvedFlight?.id, flightIdProp, manualOverrides, persistFlight, refreshSavedFlight]);

  // The latest `forceSave`, held in a ref.
  //
  // The unmount flush below MUST have `[]` deps — that is what makes it fire on
  // unmount and not on every edit — and a `[]` effect closes over the FIRST
  // render's `forceSave`, which sees an empty form. The ref is what lets a
  // teardown reach the current data. Synced in an effect rather than during
  // render so this stays compiler-clean.
  const forceSaveRef = useRef(forceSave);
  useEffect(() => {
    forceSaveRef.current = forceSave;
  }, [forceSave]);

  const lowerMountedRef = useRef(lowerMounted);
  useEffect(() => {
    lowerMountedRef.current = lowerMounted;
  }, [lowerMounted]);
  const flushPendingEdit = useCallback(() => {
    // Before the first auto-save too: a form left within half a second of
    // opening may hold an edit (NOW, then Back). With none, `persistFlight`
    // finds only what the form worked out for itself, and writes nothing.
    // Left before it had worked anything out (its lower sections, and the hours
    // with them, mount a beat later), the row is worked out where it lies.
    const worked = lowerMountedRef.current;
    void forceSaveRef.current().then((id) => {
      if (id && !worked) return recalculateStoredFlight(id);
    });
  }, []);

  // Flush an edit that the 500ms auto-save debounce has not written yet.
  //
  // THIS IS DATA LOSS IF IT IS MISSING, and it was. Auto-save is debounced, and
  // the timer lives inside this component — so tapping a value and leaving
  // within 500ms destroyed the pending write along with the component. On the
  // desktop panel the form survives a flight switch (handled separately, via
  // the `flightIdProp` layout effect), but on a phone the detail panel is
  // conditionally rendered: `setSelectedId(null)` unmounts the form outright.
  //
  // That is the exact shape of "tap USE, tap back, repeat" across a batch of
  // flights: every flight left inside 500ms lost its edit and every one lingered
  // on kept it, so the damage looked random when it was purely a race against
  // the debounce.
  //
  // `forceSave` dedupes against `lastSavedStateRef`, so this is a no-op when the
  // debounce already won the race.
  useEffect(() => {
    return () => {
      flushPendingEdit();
    };
  }, [flushPendingEdit]);

  // The same flush for the app being backgrounded or killed rather than
  // navigated away from. An installed PWA can be swapped out or discarded at any
  // moment, and iOS does not reliably fire `beforeunload`/`unload` — `pagehide`
  // and the visibility transition to `hidden` are the two that can be counted
  // on, so both are wired and the dedupe makes the overlap free.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") flushPendingEdit();
    };
    window.addEventListener("pagehide", flushPendingEdit);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", flushPendingEdit);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [flushPendingEdit]);

  // Instant in-logbook flight switching. When the selected flight changes while
  // the form stays mounted, flush the outgoing flight's edits, then seed the
  // incoming flight from the module cache synchronously BEFORE the browser paints.
  // useLayoutEffect re-renders with the new data before paint, so the user never
  // sees the previous flight's values (or a blank frame) during the switch.
  // The scroll offset is intentionally preserved for side-by-side comparison.
  useLayoutEffect(() => {
    if (flightIdProp === prevFlightIdRef.current) return;
    const outgoingId = prevFlightIdRef.current;
    prevFlightIdRef.current = flightIdProp;

    // Persist any unsaved edits to the flight we're leaving. forceSave reads the
    // outgoing formData synchronously and dedupes against lastSavedStateRef.
    if (outgoingId) void forceSave();

    // Reset transient UI + reconciliation refs for the incoming flight.
    baselineFlightIdRef.current = null;
    setIsSubmitting(false);
    setActiveTimePicker(null);
    setDatePickerOpen(false);
    editingFlightInitializedRef.current = null;
    prevLiveFlightRef.current = undefined;

    // Seed the incoming flight from cache for an instant, correct first paint.
    // If it was never opened this session, fall back to an empty form — the
    // resolvedFlight effect then populates it once useLiveQuery resolves.
    const cached = flightIdProp ? flightDataCache.get(flightIdProp) : null;
    if (cached) {
      setFormData(cached);
      setManualOverrides(cached.manualOverrides ?? {});
    } else {
      setFormData(createEmptyFlightLog());
      setManualOverrides({});
    }
  }, [flightIdProp, forceSave]);

  // Navigate to picker pages for aircraft/airport/crew selection.
  // Both mobile and desktop navigate to the same pages. On desktop, the page
  // shows in the main panel while FlightForm stays in the detail panel.
  // Pickers write directly to Dexie — no URL data params needed.

  const openAirportPicker = async (field: "departureIcao" | "arrivalIcao") => {
    if (!formData.id) return;
    saveScrollPosition();
    await forceSave();
    const params = new URLSearchParams();
    params.set("field", field);
    params.set("flightId", formData.id);
    setNextPageTransition("push");
    router.push(`/airports?${params.toString()}`);
  };

  const openAircraftPicker = async () => {
    if (!formData.id) return;
    saveScrollPosition();
    await forceSave();
    const params = new URLSearchParams();
    params.set("select", "true");
    params.set("field", "aircraftReg");
    params.set("flightId", formData.id);
    setNextPageTransition("push");
    router.push(`/aircraft?${params.toString()}`);
  };

  const openCrewPicker = async (field: string) => {
    if (!formData.id) return;
    saveScrollPosition();
    await forceSave();
    const params = new URLSearchParams();
    params.set("field", field);
    params.set("flightId", formData.id);
    setNextPageTransition("push");
    router.push(`/crew?${params.toString()}`);
  };

  const swapCrew = useCallback(() => {
    setFormData((prev) => ({
      ...prev,
      picId: prev.sicId,
      picName: prev.sicName,
      sicId: prev.picId,
      sicName: prev.picName,
    }));
  }, []);

  // Handle time picker
  const handleTimeSelect = useCallback(
    (time: string, next?: string) => {
      if (activeTimePicker) {
        updateField(activeTimePicker as keyof FlightLog, time);
        // An OUT, or a new schedule, on the other side of midnight UTC takes
        // the flight's date with it — said, as NOW says it.
        const row = formDataRef.current as FlightLog;
        if (activeTimePicker === "scheduledOut" && time !== row.scheduledOut) rememberTimes(row);
        const onDay = (day: string) => {
          if (!day || day === row.date) return;
          updateField("date", day);
          showToast(`Flight date is now ${formatDay(day)}`);
        };
        if (activeTimePicker === "outTime") onDay(dateForOut(row, time));
        // A way back is never retimed to before its way out was in.
        else if (activeTimePicker === "scheduledOut")
          void userDb.flights
            .where("date")
            .between(utcDay(row.date, -1), utcDay(row.date, 1), true, true)
            .toArray()
            .then((near) => aheadInMs([row, ...near.filter((f) => f.id !== row.id && isLiveFlight(f))], row))
            .catch(() => null)
            .then((ahead) => {
              if (formDataRef.current.id === row.id) onDay(dateForRetime(row, time, ahead));
            });
        // An hour category entered by hand is the pilot's. Equal to the block
        // it simply follows the block (as USE does); any other figure is a
        // pin no recalculation touches (`categoryState`).
        if (isBlockFollowingField(activeTimePicker)) markManualOverride(activeTimePicker, true);
        // On to the next blank time, the sheet staying up; else the picker
        // closes itself.
        if (next) setActiveTimePicker(next);
      }
    },
    [activeTimePicker, updateField, markManualOverride]
  );

  // NOW stamps the clock as it reads this minute, so it belongs to a flight
  // happening today (a day either side, for a duty across midnight UTC). On
  // last June's flight it offered to write today's time into a blank OFF.
  // "More Categories" in the TIME section: open for ONE flight, so the next
  // flight shown by a mounted form (the desktop panel) starts folded again.
  const timeDisclosureKey = flightIdProp ?? "new";
  const [moreTimeFor, setMoreTimeFor] = useState<string | null>(null);
  const moreTimeOpen = moreTimeFor === timeDisclosureKey;
  const [moreCountsFor, setMoreCountsFor] = useState<string | null>(null);
  const moreCountsOpen = moreCountsFor === timeDisclosureKey;
  // A count taken down to 0 keeps its row: gone, the next tap landed on the one under it.
  const [touchedCounts, setTouchedCounts] = useState<{ key: string; fields: readonly string[] }>({ key: "", fields: [] });
  const countStays = (field: string) => touchedCounts.key === timeDisclosureKey && touchedCounts.fields.includes(field);
  const dayKey = useDayKey();
  const canStampNow = isWithinADayOfToday(formData.date, dayKey);

  const setNowTime = useCallback(
    (field: keyof FlightLog) => {
      const now = getCurrentTimeUTC();
      haptic("tap");
      updateField(field, now);
      if (field !== "outTime") return;
      // Off blocks NOW is off blocks today: the flight is keyed on that UTC
      // date (`nowStampPatch`, the Flight Deck's own rule), and a day that
      // moves under a tap is said, never silent.
      const today = new Date().toISOString().slice(0, 10);
      const was = formDataRef.current.date;
      if (was === today) return;
      updateField("date", today);
      if (was) showToast(`Flight date is now ${formatDay(today)}`);
    },
    [updateField]
  );
  // The form knows where the flight is in its own sequence: the first of
  // OUT / OFF / ON / IN still blank is the one that happens next.
  // Only OUT and IN outside a flight flown: a passenger is not told when the
  // wheels left, and a simulator has none — the form pointed at Off next.
  const wheels = entryKind === "flight";
  const sim = entryKind === "simulator";
  const nextStamp = canStampNow
    ? (wheels ? (["outTime", "offTime", "onTime", "inTime"] as const) : (["outTime", "inTime"] as const)).find((k) => !formData[k]) ?? null
    : null;
  // Flight tracking's times, as they stand against the form's: held back
  // (shown muted in a blank row) or as written and never confirmed.
  const trackedFields = trackedStateOf(formData as FlightLog);
  const toConfirm = trackedFields.size > 0 && !formData.isLocked && !formData.signature;
  // Confirm: the tracked times into the blank rows, the tracking marked
  // confirmed — the times are then the flight's own, the marks gone (the
  // owner, 22 Dec 2026: there was no way to say "checked, correct").
  const confirmTracked = useCallback(() => {
    const patch = confirmTrackedPatch(formDataRef.current as FlightLog, Date.now());
    if (!patch) return;
    haptic("tap");
    setFormData((prev) => ({ ...prev, ...patch }));
  }, []);
  // How the four times sit against each other: "+1" on a time on the next
  // UTC day, a warning on one out of order, a long block called out on the
  // Total Time row (`checkOooi`). Said, never enforced.
  const oooi = useMemo(
    () => checkOooi({ outTime: formData.outTime, offTime: formData.offTime, onTime: formData.onTime, inTime: formData.inTime }),
    [formData.outTime, formData.offTime, formData.onTime, formData.inTime]
  );
  // A flight not flown yet has no block: its Total Time read "0:00" beside a
  // schedule, a zero-hour flight at a glance (the re-audit, 22 Dec 2026). It
  // says the scheduled span, muted, until Out and In are both in.
  const plannedSpan =
    (formData.blockTime || "00:00").replace(/^0(\d):/, "$1:") === "0:00" &&
    !(isValidHHMM(formData.outTime || "") && isValidHHMM(formData.inTime || "")) &&
    isValidHHMM(formData.scheduledOut || "") &&
    isValidHHMM(formData.scheduledIn || "")
      ? formatScheduledDuration(formData.scheduledOut!, formData.scheduledIn!)
      : null;
  // The photo row: on a FLIGHT (positioning is flown from the cabin, a
  // simulator holds no OOOI) that has begun — or is within the hour of it.
  // Next month's roster has nothing to photograph.
  const sectorStart = sectorStartMs(formData as FlightLog);
  // It STAYS once shown, whatever the times hold: it used to come and go with
  // them, so clearing Out slid it into Out's place under the finger, and the
  // lift of that swipe could land on "choose a photo" (the owner, 22 Dec
  // 2026). A positioning sector has no photo to take, but its tracked times
  // still want confirming: the row then carries Confirm alone.
  // Shown on a flight begun within the last fortnight and not signed or
  // locked — a rule of the clock and the record, never of the times on it.
  const sectorBegun = sectorStart === null || sectorStart <= Date.now() + COMPLETE_EARLY_MS;
  const sectorRecent = sectorStart === null || Date.now() - sectorStart <= PHOTO_ROW_DAYS * 86_400_000;
  const photoRowShown =
    (entryKind === "flight" && sectorBegun && sectorRecent && !formData.isLocked && !formData.signature) ||
    (entryKind === "positioning" && toConfirm);
  const timeNote = (field: OooiField): { text: string; warning?: boolean } | undefined => {
    if (oooi.outOfOrder?.field === field) return { text: oooi.outOfOrder.message, warning: true };
    // The check tracking gives (the owner, 22 Dec 2026: "basic audit of
    // timing in the event timing is totally wrong"): a time an hour or more
    // from the tracked one is said, never changed.
    const gap = trackedGap(formData as FlightLog, field);
    if (gap) return { text: `Tracked ${formatClockDisplay(gap.tracked, clockSeparator)} · ${Math.floor(gap.minutes / 60)}:${String(gap.minutes % 60).padStart(2, "0")} apart` };
    const read = photoRead?.values[field];
    if (read && photoRead?.unsure.includes(field) && formData[field] === read) return { text: "From photo · check" };
    return undefined;
  };


  // Additional crew management, by ROW (members are added through the crew
  // picker). By index, not id: an imported member may carry no crew-card id,
  // and such a row could be neither re-roled nor removed.
  const updateAdditionalCrew = useCallback(
    (at: number, updates: Partial<AdditionalCrew>) => {
      setFormData((prev) => ({
        ...prev,
        additionalCrew: (prev.additionalCrew || []).map((c, i) =>
          i === at ? { ...c, ...updates } : c
        ),
      }));
    },
    []
  );

  const removeAdditionalCrew = useCallback((at: number) => {
    setFormData((prev) => ({
      ...prev,
      additionalCrew: (prev.additionalCrew || []).filter((_, i) => i !== at),
    }));
  }, []);

  // Approaches management
  const addApproach = useCallback((runway = "") => {
    const newApproach: Approach = {
      id: `approach-${Date.now()}`,
      type: "ILS",
      category: "precision",
      runway,
      airport: formData.arrivalIcao || "",
    };
    setFormData((prev) => ({
      ...prev,
      approaches: [...(prev.approaches || []), newApproach],
    }));
  }, [formData.arrivalIcao]);

  const updateApproach = useCallback(
    (id: string, updates: Partial<Approach>) => {
      setFormData((prev) => ({
        ...prev,
        approaches: (prev.approaches || []).map((a) => {
          if (a.id === id) {
            const updated = { ...a, ...updates };
            if (updates.type && !updates.category) {
              updated.category = getApproachCategory(updates.type);
            }
            return updated;
          }
          return a;
        }),
      }));
    },
    []
  );

  const removeApproach = useCallback((id: string) => {
    setFormData((prev) => ({
      ...prev,
      approaches: (prev.approaches || []).filter((a) => a.id !== id),
    }));
  }, []);

  // Where a tapped runway goes: a landing this pilot flew with no approach on
  // it yet, or the last one added with its runway still blank.
  const lastApproach = formData.approaches?.[formData.approaches.length - 1];
  const runwayFor: "new" | string | null =
    entryKind !== "flight" || !formData.arrivalIcao
      ? null
      : lastApproach
        ? lastApproach.runway ? null : lastApproach.id
        : formPilotFlying && formData.outTime ? "new" : null;

  // Build flight crew list for signature selection
  const flightCrew = useMemo((): SignatureCrewMember[] => {
    const crew: SignatureCrewMember[] = [];
    const selfId = pickSelfCard(personnel)?.id;

    // Add PIC if assigned
    if (formData.picId && formData.picName) {
      const picPersonnel = personnel.find((p) => p.id === formData.picId);
      crew.push({
        id: formData.picId,
        name: formData.picName === "Self" ? (picPersonnel?.name || "Self") : formData.picName,
        role: "pic",
        self: formData.picName === "Self" || formData.picId === selfId,
        licenseNumber: picPersonnel?.licenceNumber,
      });
    }

    // Add SIC if assigned
    if (formData.sicId && formData.sicName) {
      const sicPersonnel = personnel.find((p) => p.id === formData.sicId);
      crew.push({
        id: formData.sicId,
        name: formData.sicName === "Self" ? (sicPersonnel?.name || "Self") : formData.sicName,
        role: "sic",
        self: formData.sicName === "Self" || formData.sicId === selfId,
        licenseNumber: sicPersonnel?.licenceNumber,
      });
    }

    // Add additional crew with instructor/examiner roles
    if (formData.additionalCrew) {
      for (const ac of formData.additionalCrew) {
        if (ac.id && ac.name) {
          const acPersonnel = personnel.find((p) => p.id === ac.id);
          // Map additional crew role to signer role
          const signerRole: SignatureCrewMember["role"] =
            ac.role === "Instructor" ? "instructor" : ac.role === "Examiner" ? "examiner" : "relief";
          crew.push({
            id: ac.id,
            name: ac.name,
            role: signerRole,
            licenseNumber: acPersonnel?.licenceNumber,
          });
        }
      }
    }

    return crew;
  }, [formData.picId, formData.picName, formData.sicId, formData.sicName, formData.additionalCrew, personnel]);

  // Signature handling
  const handleSignatureSave = useCallback((signature: FlightSignature) => {
    setOpenedSigned(formDataRef.current.id ?? null);
    setFormData((prev) => ({
      ...prev,
      signature: { ...signature, certified: figuresToSign(prev) },
    }));
  }, []);

  // Handle license update from signature component
  const handleLicenseUpdate = useCallback(
    async (crewId: string, licenseNumber: string) => {
      try {
        await updatePersonnel(crewId, { licenceNumber: licenseNumber });
      } catch (error) {
        console.error("Failed to update personnel license:", error);
      }
    },
    []
  );

  // Get active time picker timezone
  const getTimePickerTimezone = useCallback(() => {
    if (!activeTimePicker) return 0;
    if (
      activeTimePicker === "outTime" ||
      activeTimePicker === "offTime" ||
      activeTimePicker === "scheduledOut" ||
      activeTimePicker === "reportTime"
    ) {
      return depTimezone;
    }
    return arrTimezone;
  }, [activeTimePicker, depTimezone, arrTimezone]);

  const pickerNext = activeTimePicker ? nextTimeField(formData, activeTimePicker, wheels) : null;
  const pickerLabel = (field: string) => (sim ? SESSION_ROW_LABEL[field] : undefined) ?? TIME_ROW_LABEL[field] ?? flightFieldLabel(field);

  // The ROSTERED report — scheduled gate-out less the pilot's report time
  // (Settings › Duty Rules). Shown muted when nothing has been entered, because
  // it is the time actually in force, not a blank waiting to be filled. An
  // entered value only ever means the company MOVED the report (para 10); a
  // late pushback does not.
  const timesOn = useCheckTimes();
  const rosteredReport = useMemo(() => {
    const basis = formData.scheduledOut || formData.outTime;
    if (!isValidHHMM(basis || "")) return "";
    return minutesToHHMM((hhmmToMinutes(basis!) - timesOn(formData.date || "").report + 1440) % 1440);
  }, [formData.scheduledOut, formData.outTime, formData.date, timesOn]);

  // Register detail panel actions for the header: a TOOL, a header control
  // like every other.
  const detailActions = useMemo(() => {
    return (
      <HeaderControl>
        <ImageImportButton
          onFile={photo.read}
          busy={photo.busy}
          variant="ghost"
          size="icon"
          className={cn(HEADER_BUTTON, "w-11 [&_svg]:!size-5")}
        />
      </HeaderControl>
    );
  }, [photo.read, photo.busy]);

  // No camera over a closed entry: it takes no times. Nor on a simulator or a
  // positioning sector: neither has a page of times to photograph.
  useRegisterDetailActions(detailActions, !sealed && entryKind === "flight");

  // A flight that is not on this device, or is in Recently Deleted, says so.
  // Only once the query has ANSWERED (null), and never over a draft.
  const missing = !editingFlight && flightIdProp && liveFlight === null;
  const binned = !editingFlight && liveFlight != null && liveFlight.deletedAt != null;
  if (missing || binned) {
    return (
      <PanelMessage
        title={binned ? "This flight is in the Bin" : "Flight not found"}
        description={
          binned
            ? "Restore it from there."
            : "Deleted, or not synced to this device yet."
        }
      >
        {binned && (
          <Button variant="secondary" className="h-10" onClick={() => router.push("/recently-deleted")}>
            Open Bin
          </Button>
        )}
      </PanelMessage>
    );
  }

  // Wait silently for useLiveQuery to resolve — returning null keeps the
  // previous panel content visible, avoiding a flash/spinner on selection change.
  if (flightIdProp && !resolvedFlight && !formData.id) {
    return null;
  }

  return (
    <div className="h-full relative">
    {photo.dialog}
    <div ref={scrollContainerRef} onScroll={handleScroll} className="h-full overflow-y-auto overscroll-contain bg-background scrollbar-hide">
      <ScrollIndicator />
      <div className="min-h-full pt-chrome pb-chrome">
      {/* Zero height: its edge is the header's lower edge at rest, which is
          what the collapsing title measures the route row against. */}
      <div ref={titleSpacerRef} aria-hidden />

      {/* Form Content — pt only: a pb here would stack under pb-chrome and
          push this panel's rest line 16px above every other panel's */}
      <div className="space-y-4 px-panel pt-4">
        {sealed && (
          <SealBar
            locked={!!formData.isLocked}
            signedBy={formData.signature?.signerName}
            onOpen={() => {
              setOpenedSigned(formData.id ?? null);
              if (formData.isLocked) updateField("isLocked", false);
            }}
          />
        )}
        {!sim && <FlightCheckBar flightId={formData.id} />}
        {/* The rows of a closed entry are read, not changed. */}
        <div {...(sealed ? SEALED_PROPS : { className: "space-y-4" })}>
        {/* FLIGHT Section */}
        <div className="rounded-xl bg-card border border-border overflow-hidden">
          <div className="px-4 py-2 bg-muted/30">
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              {sim ? "SESSION" : "FLIGHT"}
            </h2>
          </div>

          {/* Entry type — first row, above the date, because it decides what
              the rest of the form means. A simulator session is logged here
              like a flight but must never reach flight-hour totals. */}
          <SettingsRow label="Type">
            <div className="flex items-center gap-1">
              {ENTRY_TYPES.map(({ value, label }) => {
                const active = getEntryType(formData) === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setEntryType(value)}
                    className={cn(
                      "relative rounded-full px-3 py-1 text-sm font-medium max-[350px]:px-1.5 max-[350px]:text-[13px] transition-colors after:absolute after:-inset-y-2.5 after:inset-x-0 after:content-['']",
                      active
                        ? "bg-primary/15 text-primary"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </SettingsRow>

          {/* No Clear: a flight always has a day. Without one it fell to the
              foot of the logbook, out of every total by date (Dec 2026). */}
            {/* "Date (UTC)": a UTC logbook dates a flight by its UTC day, which
                between 0000 and 0800 in Singapore is yesterday's — say so
                (the audit, 21 Dec 2026). */}
            <SettingsRow
              label="Date (UTC)"
              description={localDay}
              value={
                formData.date ? formatDay(formData.date) : undefined
              }
              onClick={() => setDatePickerOpen(true)}
            />

          {/* A session is named by its CODE and its device, not by a flight
              number and a tail: the code an import brought in was nowhere on
              this form, and Aircraft read "Select" over a type it held. */}
          {sim && (
            <>
              <SwipeableRow onClear={() => withUndo("Session", ["simSessionCode"], () => clearField("simSessionCode"))}>
                <SettingsRow label="Session">
                  <DraftInput
                    type="text"
                    className="w-40 min-w-0 bg-transparent text-right text-foreground outline-none placeholder:text-muted-foreground"
                    placeholder="EBT, OPC, LOFT…"
                    aria-label="Session"
                    {...CODE_INPUT_PROPS}
                    value={formData.simSessionCode || ""}
                    transform={toUpper}
                    onCommit={(v) => updateField("simSessionCode", v)}
                  />
                </SettingsRow>
              </SwipeableRow>
              <SwipeableRow onClear={() => withUndo("Device", ["aircraftType"], () => clearField("aircraftType"))}>
                <SettingsRow label="Device">
                  <DraftInput
                    type="text"
                    className="w-28 min-w-0 bg-transparent text-right text-foreground outline-none placeholder:text-muted-foreground"
                    placeholder="A320"
                    aria-label="Device type"
                    {...CODE_INPUT_PROPS}
                    value={formData.aircraftType || ""}
                    transform={toUpper}
                    onCommit={(v) => updateField("aircraftType", v)}
                  />
                </SettingsRow>
              </SwipeableRow>
            </>
          )}

          {(!sim || formData.flightNumber) && (
          <SwipeableRow onClear={() => withUndo("Flight number", ["flightNumber"], () => clearField("flightNumber"))}>
            <SettingsRow label="Flight #">
              <DraftInput
                ref={flightNumberRef}
                type="text"
                className="text-right bg-transparent outline-none text-foreground w-28 min-w-0 placeholder:text-muted-foreground"
                placeholder="Optional"
                aria-label="Flight number"
                {...CODE_INPUT_PROPS}
                value={formData.flightNumber || ""}
                prefill={getEntryType(formData) === "simulator" ? undefined : airline ?? undefined}
                transform={toUpper}
                onCommit={commitFlightNumber}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && lookupEnabled) {
                    e.preventDefault();
                    runLookup();
                  }
                }}
              />
              {lookupEnabled && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 w-9 shrink-0 p-0 text-primary"
                  aria-label="Look up this flight"
                  disabled={!canLookUp(formData.flightNumber, formData.date) || lookupState?.status === "loading"}
                  onClick={(e) => {
                    e.stopPropagation();
                    runLookup();
                  }}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  {lookupState?.status === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                </Button>
              )}
            </SettingsRow>
          </SwipeableRow>
          )}

          {!sim && formData.id && <ClashNote flight={formData as FlightLog} />}

          {/* What the lookup found. It has already written the blanks (and
              what the last lookup wrote); a value the pilot entered is kept
              until they replace it. Wraps rather than truncating — it is the
              one line that says what the rows below now hold. */}
          {lookupState && (
            <div className="px-4 py-2.5 row-divider" role="status">
              <p className="text-sm text-muted-foreground">
                {lookupSummary(lookupState, preferences.display.airportIdentifier, clockSeparator).map((part, i) => (
                  // Each part keeps together; the line breaks after a "·", so
                  // a registration or a route never splits across lines.
                  <Fragment key={i}>
                    {i > 0 && "\u00a0· "}
                    <span className="whitespace-nowrap">{part}</span>
                  </Fragment>
                ))}
              </p>
              {lookupDiffers.length > 0 && (
                <div className="mt-2 flex items-center justify-between gap-3">
                  <span className="min-w-0 text-xs text-muted-foreground">Kept yours: {lookupDiffers.join(", ")}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0"
                    onClick={() => lookupState?.status === "found" && applyLookup(lookupState.suggestion, true)}
                  >
                    Replace
                  </Button>
                </div>
              )}
            </div>
          )}

          {(!sim || formData.aircraftReg) && (
          <SwipeableRow
            onClear={() => withUndo("Aircraft", ["aircraftReg", "aircraftType"], () => {
              updateField("aircraftReg", "");
              updateField("aircraftType", "");
            })}
          >
            <SettingsRow
              label="Aircraft"
              value={
                formData.aircraftReg
                  ? formData.aircraftType
                    ? `${formData.aircraftReg} (${formData.aircraftType})`
                    : formData.aircraftReg
                  : undefined
              }
              placeholder="Select"
              onClick={openAircraftPicker}
              showChevron
              icon={<Plane className="h-4 w-4" />}
            />
          </SwipeableRow>
          )}
          {entryKind === "flight" && (
            <OfpAircraftNote
              flight={formData as FlightLog}
              onUse={(reg, type) => {
                updateField("aircraftReg", reg);
                if (type) updateField("aircraftType", type);
              }}
            />
          )}
          {!sim && <AlsoSectorsNote flightId={formData.id} kind="aircraft" />}

          {(!sim || formData.departureIcao || formData.arrivalIcao) && (
          <>
          <SwipeableRow
            onClear={() => withUndo("From", ["departureIcao", "departureIata"], () => {
              updateField("departureIcao", "");
              updateField("departureIata", "");
            })}
          >
            <SettingsRow
              label="From"
              value={getAirportDisplayCode(formData.departureIcao, formData.departureIata, airportPref)}
              placeholder="Select"
              onClick={() => openAirportPicker("departureIcao")}
              showChevron
              icon={<PlaneTakeoff className="h-4 w-4" />}
            />
          </SwipeableRow>

          <SwipeableRow
            onClear={() => withUndo("To", ["arrivalIcao", "arrivalIata"], () => {
              updateField("arrivalIcao", "");
              updateField("arrivalIata", "");
            })}
          >
            <SettingsRow
              rowRef={identityEndRef}
              label="To"
              value={getAirportDisplayCode(formData.arrivalIcao, formData.arrivalIata, airportPref)}
              placeholder="Select"
              onClick={() => openAirportPicker("arrivalIcao")}
              showChevron
              icon={<PlaneLanding className="h-4 w-4" />}
            />
          </SwipeableRow>
          </>
          )}
          {entryKind !== "simulator" && formData.id && <DivertNote flight={formData as FlightLog} onDivert={onDivert} />}

          {(!sim || formData.reportTime) && (
          <SwipeableRow onClear={() => withUndo("Report", ["reportTime"], () => clearField("reportTime"))}>
            <ReportRow
              // Its own per flight: a live query keeps the LAST flight's answer
              // until the next one's is in.
              key={formData.id}
              flight={formData as FlightLog}
              utcValue={formData.reportTime || ""}
              derivedValue={rosteredReport}
              timezoneOffset={depTimezone}
              zoneKnown={!!formData.departureIcao}
              onTap={(frame) => openTimePicker("reportTime", frame)}
              openFrame={activeTimePicker === "reportTime" ? timePickerFrame : null}
              onNow={() => setNowTime("reportTime")}
              showNow={canStampNow}
              clockSeparator={clockSeparator}
            />
          </SwipeableRow>
          )}

          {(!sim || formData.scheduledOut) && (
          <SwipeableRow onClear={() => withUndo("Scheduled Out", ["scheduledOut"], () => clearField("scheduledOut"))}>
            <TimeRow
              label="Scheduled Out"
              utcValue={formData.scheduledOut || ""}
              timezoneOffset={depTimezone}
              zoneKnown={!!formData.departureIcao}
              onTap={(frame) => openTimePicker("scheduledOut", frame)}
              openFrame={activeTimePicker === "scheduledOut" ? timePickerFrame : null}
              onNow={() => setNowTime("scheduledOut")}
              // A schedule is published, not stamped: NOW is for the times
              // that happen (report, OOOI), and five of them down an empty
              // form read as five things to press.
              showNow={false}
              clockSeparator={clockSeparator}
            />
          </SwipeableRow>
          )}
          {!sim && <RetimeNote flightId={formData.id} />}

          {(!sim || formData.scheduledIn) && (
          <SwipeableRow onClear={() => withUndo("Scheduled In", ["scheduledIn"], () => clearField("scheduledIn"))}>
            <TimeRow
              label="Scheduled In"
              utcValue={formData.scheduledIn || ""}
              timezoneOffset={arrTimezone}
              zoneKnown={!!formData.arrivalIcao}
              onTap={(frame) => openTimePicker("scheduledIn", frame)}
              openFrame={activeTimePicker === "scheduledIn" ? timePickerFrame : null}
              onNow={() => setNowTime("scheduledIn")}
              // A schedule is published, not stamped: NOW is for the times
              // that happen (report, OOOI), and five of them down an empty
              // form read as five things to press.
              showNow={false}
              clockSeparator={clockSeparator}
            />
          </SwipeableRow>
          )}

          {/* The photo, right above the four times it fills — the form's
              first offer for them while any is missing (the re-audit, 22 Dec
              2026: the founding action was a camera icon in the header). A
              flight only: positioning is flown from the cabin. */}
          {photoRowShown && (
              <PhotoTimesRow
                onFile={photo.read}
                busy={photo.busy}
                rowRef={photoRowRef}
                lit={photoRowLit}
                photo={entryKind === "flight"}
                onConfirm={toConfirm ? confirmTracked : undefined}
                confirmLabel={[...trackedFields.values()].some((t) => t.kind === "estimated") ? "Confirm estimated and tracked times" : "Confirm tracked times"}
              />
            )}

          <SwipeableRow onClear={() => withUndo(sim ? "Start" : "Out", ["outTime"], () => clearField("outTime"))}>
            <TimeRow
              label={sim ? "Start" : "Out"}
              utcValue={formData.outTime || ""}
              timezoneOffset={depTimezone}
              zoneKnown={atBase || !!formData.departureIcao}
              onTap={(frame) => openTimePicker("outTime", frame)}
              openFrame={activeTimePicker === "outTime" ? timePickerFrame : null}
              onNow={() => setNowTime("outTime")}
              showNow={canStampNow}
              nextUp={nextStamp === "outTime"}
              tracked={trackedFields.get("outTime")}
              nextDay={!!oooi.nextDay.outTime}
              note={timeNote("outTime")}
            clockSeparator={clockSeparator}
            />
          </SwipeableRow>

          {(wheels || formData.offTime) && (
          <SwipeableRow onClear={() => withUndo("Off", ["offTime"], () => clearField("offTime"))}>
            <TimeRow
              label="Off"
              utcValue={formData.offTime || ""}
              timezoneOffset={depTimezone}
              zoneKnown={!!formData.departureIcao}
              onTap={(frame) => openTimePicker("offTime", frame)}
              openFrame={activeTimePicker === "offTime" ? timePickerFrame : null}
              onNow={() => setNowTime("offTime")}
              showNow={canStampNow}
              nextUp={nextStamp === "offTime"}
              tracked={trackedFields.get("offTime")}
              nextDay={!!oooi.nextDay.offTime}
              note={timeNote("offTime")}
            clockSeparator={clockSeparator}
            />
          </SwipeableRow>
          )}

          {(wheels || formData.onTime) && (
          <SwipeableRow onClear={() => withUndo("On", ["onTime"], () => clearField("onTime"))}>
            <TimeRow
              label="On"
              utcValue={formData.onTime || ""}
              timezoneOffset={arrTimezone}
              zoneKnown={!!formData.arrivalIcao}
              onTap={(frame) => openTimePicker("onTime", frame)}
              openFrame={activeTimePicker === "onTime" ? timePickerFrame : null}
              onNow={() => setNowTime("onTime")}
              showNow={canStampNow}
              nextUp={nextStamp === "onTime"}
              tracked={trackedFields.get("onTime")}
              nextDay={!!oooi.nextDay.onTime}
              note={timeNote("onTime")}
            clockSeparator={clockSeparator}
            />
          </SwipeableRow>
          )}

          <SwipeableRow onClear={() => withUndo(sim ? "End" : "In", ["inTime"], () => clearField("inTime"))}>
            <TimeRow
              label={sim ? "End" : "In"}
              utcValue={formData.inTime || ""}
              timezoneOffset={arrTimezone}
              zoneKnown={atBase || !!formData.arrivalIcao}
              onTap={(frame) => openTimePicker("inTime", frame)}
              openFrame={activeTimePicker === "inTime" ? timePickerFrame : null}
              onNow={() => setNowTime("inTime")}
              showNow={canStampNow}
              nextUp={nextStamp === "inTime"}
              tracked={trackedFields.get("inTime")}
              nextDay={!!oooi.nextDay.inTime}
              note={timeNote("inTime")}
            clockSeparator={clockSeparator}
            />
          </SwipeableRow>
          {/* Under the four times, not over them: it goes once an Out is in,
              and a row leaving above them would move Out under the thumb. */}
          {entryKind !== "simulator" && formData.id && onCancelled && <CancelledNote flight={formData as FlightLog} onCancelled={onCancelled} />}
        </div>

        {/* Everything under the FLIGHT section is under the first screen
            on a phone: it mounts a beat after it, in three commits
            (`lowerStage`). */}
        {/* In the order a flight is FINISHED (24 Dec 2026, off the owner's own
            edits): who flew it, the approach, the captain's signature — then
            what is mostly read. Those three were a screen each apart, with
            the crew, the hours and nine counters between them. */}
        {lowerStage >= 1 && (
        <>
        {/* A positioning sector was not flown by this pilot: no role, no
            landings, no approaches to record. */}
        {entryKind !== "positioning" && (
        <>
        {/* A session is no sector: nobody flew it for the record, in no seat. */}
        {!sim && (
        <div className="rounded-xl bg-card border border-border overflow-hidden">
          <div className="px-4 py-2 bg-muted/30">
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              DUTY
            </h2>
          </div>

          <ToggleRow
            label="Pilot Flying"
            checked={formPilotFlying}
            onCheckedChange={(checked) => {
              updateField("pilotFlying", checked);
              // The role follows who had the controls: a first officer's
              // flown leg takes their card's convention (SIC or PICUS), and
              // PICUS falls back to SIC when they were monitoring. A captain
              // stays PIC either way — see `reconcilePilotRole`.
              const nextRole = reconcilePilotRole({
                currentRole: formPilotRole,
                pilotFlying: checked,
                nonPicPfRole: nonPicPfRoleOf(
                  withLoggingPreferences(pickSelfCard(personnel), preferences.logging),
                  preferences.importDefaults?.nonPicPfRole,
                  formData.date
                ),
              });
              if (nextRole !== formData.pilotRole) updateField("pilotRole", nextRole);
            }}
          />

          {/* The whole row opens the app's own menu. Named by the logbook
              rules. "Examiner" used to be offered too; it is not a role the
              record can hold, so choosing it filed the hours under nothing. */}
          <ChoicePicker
            label="Pilot Role"
            value={formPilotRole}
            options={PILOT_ROLE_OPTIONS(authority)}
            onValueChange={(role) => updateField("pilotRole", role)}
            className="row-divider flex w-full items-center justify-between px-4 py-3.5 text-left outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2"
          >
            <span className="text-foreground">Pilot Role</span>
            <span className="flex items-center gap-1 text-foreground">
              {roleLabel(formPilotRole, authority)}
              <ChevronsUpDown className="h-4 w-4 text-muted-foreground" aria-hidden />
            </span>
          </ChoicePicker>
        </div>
        )}

        {/* APPROACHES Section */}
        <div className="rounded-xl bg-card border border-border overflow-hidden">
          <div className="px-4 py-2 bg-muted/30">
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              APPROACHES
            </h2>
          </div>

          {(formData.approaches || []).map((approach, index) => (
            <div
              key={approach.id}
              className="flex items-center justify-between py-3 px-4 row-divider"
            >
              <div className="flex items-center gap-2 flex-1">
                <ChoicePicker
                  label="Approach Type"
                  value={approach.type}
                  options={approachTypeOptions(approach.type)}
                  onValueChange={(type) => updateApproach(approach.id, { type: type as Approach["type"] })}
                  align="start"
                  className="-my-1.5 flex h-9 items-center gap-1 rounded-md text-sm text-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {approach.type}
                  <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                </ChoicePicker>
                <span className="text-xs text-muted-foreground px-2 py-0.5 rounded bg-muted/50">
                  {approach.category === "precision"
                    ? "Precision"
                    : "Non-Precision"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <DraftInput
                  type="text"
                  value={approach.runway || ""}
                  transform={toUpper}
                  onCommit={(runway) => updateApproach(approach.id, { runway })}
                  placeholder="RWY"
                  aria-label="Runway"
                  {...CODE_INPUT_PROPS}
                  className="bg-transparent text-foreground text-right outline-none w-16"
                />
                <button
                  type="button"
                  onClick={() => withUndo(`${approach.type || "Approach"} ${approach.runway || ""}`.trim(), ["approaches"], () => removeApproach(approach.id))}
                  aria-label="Remove approach"
                  className="-m-2 p-2 text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}

          {/* One tap for the ordinary landing: an ILS on the runway pressed.
              On an approach added below it, its runway. */}
          {runwayFor && (
            <RunwayChoice
              icao={formData.arrivalIcao || ""}
              label={runwayFor === "new" ? "ILS" : "Runway"}
              onPick={(runway) => (runwayFor === "new" ? addApproach(runway) : updateApproach(runwayFor, { runway }))}
            />
          )}

          <div className="flex items-center justify-center py-1.5 row-divider">
            <Button variant="ghost" size="sm" className="h-9 px-3 text-xs text-primary" onClick={() => addApproach()}>
              <Plus className="h-3.5 w-3.5 mr-1" />
              {runwayFor === "new" ? "Another Approach" : "Add Approach"}
            </Button>
          </div>
        </div>

        </>
        )}

        {/* SIGNATURE Section — the row that signs, not a section to open first.
            Signing happens FULL SCREEN: a signature is a drawing, and it was
            being collected in a 120px strip at the bottom of a long form; the
            summary stays here, the act moves out. */}
        <div className="rounded-xl bg-card border border-border overflow-hidden">
          <div className="px-4 py-2 bg-muted/30">
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              SIGNATURE
            </h2>
          </div>
        {/* Taken off by a swipe, like any row — with the way back a captain's
            signature needs. */}
        <SwipeableRow onClear={formData.signature ? () => withUndo("Signature", ["signature"], () => updateField("signature", undefined)) : undefined}>
        <button
          type="button"
          onClick={() => setSignatureOpen(true)}
          className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors active:bg-secondary/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          {formData.signature ? (
            <span className="min-w-0">
              <span className="block truncate font-medium">
                {formData.signature.signerName}
                {formData.signature.signerRole && (
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    ({formData.signature.signerRole.toUpperCase()})
                  </span>
                )}
              </span>
              <span className="block text-xs text-muted-foreground">
                Signed{" "}
                {formatDayAt(formData.signature.capturedAt)}
              </span>
              <SignedSince flight={formData} />
            </span>
          ) : (
            <span className="text-muted-foreground">
              {flightCrew.length === 0
                ? "Assign crew to enable signing"
                : "Tap to sign"}
            </span>
          )}
          <PenLine className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
        </button>
        </SwipeableRow>
        </div>

        </>
        )}
        {lowerStage >= 2 && (
        <>
        {/* CREW Section */}
        <div className="rounded-xl bg-card border border-border overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2 bg-muted/30">
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              CREW
            </h2>
            {/* Only when there is someone to swap. */}
            {(formData.picName || formData.sicName) && (
              <button
                type="button"
                onClick={swapCrew}
                aria-label="Swap PIC and SIC"
                className="relative flex items-center gap-1 text-xs font-medium text-primary after:absolute after:-inset-x-3 after:-inset-y-2.5 after:content-['']"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
                Swap
              </button>
            )}
          </div>

          <SwipeableRow
            onClear={() => withUndo("PIC", ["picId", "picName"], () => {
              updateField("picId", "");
              updateField("picName", "");
            })}
          >
            <SettingsRow
              label="PIC / P1"
              value={formData.picName}
              placeholder="Select"
              onClick={() => openCrewPicker("picId")}
              showChevron
              icon={<User className="h-4 w-4" />}
            />
          </SwipeableRow>
          {!sim && <AlsoSectorsNote flightId={formData.id} kind="pic" />}

          <SwipeableRow
            onClear={() => withUndo("SIC", ["sicId", "sicName"], () => {
              updateField("sicId", "");
              updateField("sicName", "");
            })}
          >
            <SettingsRow
              label="SIC / P2"
              value={formData.sicName}
              placeholder="Select"
              onClick={() => openCrewPicker("sicId")}
              showChevron
              icon={<User className="h-4 w-4" />}
            />
          </SwipeableRow>
          {!sim && <AlsoSectorsNote flightId={formData.id} kind="sic" />}

          {/* Crew beyond the two seats — a relief pilot on an augmented crew,
              a check pilot, an instructor. Each is a row in the PIC/SIC rows'
              own structure: the ROLE is the label on the left and opens the
              role menu; the NAME is the value on the right and opens the crew
              picker for THIS row (`additionalCrewField(role, i)` — the pick
              replaces it, in its role). Swipe clears it, as it does a seat. */}
          {(formData.additionalCrew ?? []).map((member, i) => (
            <SwipeableRow key={member.id ?? `${member.name}-${i}`} onClear={() => withUndo(member.name || "Crew member", ["additionalCrew"], () => removeAdditionalCrew(i))}>
              <AdditionalCrewRow
                role={member.role}
                name={member.name || "Unnamed"}
                onRoleChange={(role) => updateAdditionalCrew(i, { role })}
                onPickCrew={() => openCrewPicker(additionalCrewField(member.role, i))}
              />
            </SwipeableRow>
          ))}

          {/* "Add Crew" makes the ROW first — its role chosen on the left, its
              name picked on the right, as on a filled row. It is the form's
              own state until the pick lands (`crewSlot` is DERIVED away once
              the list grows), so an abandoned row writes nothing. */}
          {crewSlotRole && (
            <SwipeableRow onClear={() => setCrewSlotRole(null)}>
              <AdditionalCrewRow
                role={crewSlotRole}
                onRoleChange={setCrewSlotRole}
                onPickCrew={() => openCrewPicker(additionalCrewField(crewSlotRole))}
              />
            </SwipeableRow>
          )}

          {!crewSlotRole && (
            <div className="flex items-center justify-center py-1.5 row-divider">
              <Button
                variant="ghost"
                size="sm"
                className="h-9 px-3 text-xs text-primary"
                onClick={() => setCrewSlotRole("Relief Pilot")}
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                Add Crew
              </Button>
            </div>
          )}
        </div>

        {/* TIME Section */}
        <div className="rounded-xl bg-card border border-border overflow-hidden">
          <div className="px-4 py-2 bg-muted/30">
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              TIME
            </h2>
          </div>

          {entryKind === "positioning" ? (
            // Carried, not flown: the time on board is duty (the FDP pipeline
            // reads its OUT/IN) and is held in no hour field.
            <TimeDisplayRow
              label="Positioning"
              value={gateSpan(formData.outTime, formData.inTime) || "00:00"}
            />
          ) : entryKind === "simulator" ? (
            // A session is an EVENT: its length lives in the one field a
            // flight uses for hood time, told apart by the entry type.
            <SwipeableRow
              onClear={() => withUndo("Session", ["simulatedInstrumentTime"], () => {
                updateField("simulatedInstrumentTime", "00:00");
                markManualOverride("simulatedInstrumentTime", false);
              })}
            >
              <TimeDisplayRow
                label="Session"
                value={formData.simulatedInstrumentTime || "00:00"}
                showUseButton={
                  (formData.simulatedInstrumentTime || "00:00") === "00:00" && !!sessionSpan
                }
                useLabel={`USE ${sessionSpan}`}
                onUse={() => {
                  updateField("simulatedInstrumentTime", sessionSpan);
                  markManualOverride("simulatedInstrumentTime", true);
                }}
                onEdit={() => openTimePicker("simulatedInstrumentTime", "utc")}
              />
            </SwipeableRow>
          ) : (
            <>
              <TimeDisplayRow
                label="Total Time"
                value={formData.blockTime || "00:00"}
                helper={
                  oooi.longBlock
                    ? "Over 20 hours · check Out and In"
                    : plannedSpan
                      ? `Scheduled ${plannedSpan}`
                      : undefined
                }
                warning={oooi.longBlock}
                placeholder={plannedSpan ? "--:--" : undefined}
              />

              <TimeDisplayRow
                label="Night"
                value={formData.nightTime || calculatedFields?.nightTime || "00:00"}
                secondaryLabel="Day"
                secondaryValue={
                  formData.dayTime || calculatedFields?.dayTime || "00:00"
                }
                // Not flown yet: Night and Day are no more a zero than the
                // Total Time over them.
                placeholder={plannedSpan ? "--:--" : undefined}
              />

              {/* One row per hour category, named by the pilot's logbook
                  rules (Settings › Logging) with the other authorities' names
                  beneath. Night is the row above; a category the rules do not
                  keep is offered only once it holds time, so nothing logged
                  is hidden. */}
              {(() => {
                const renderCategory = (category: (typeof TIME_CATEGORIES)[number]) => {
                const { field } = category;
                const { label, helper } = categoryLabel(category, authority);
                const value = formData[field] || "00:00";
                // Solo on a two-pilot type, or with another pilot aboard, is
                // a mistake in the record. Said, not silently corrected.
                const warning = field === "soloTime" ? soloWarning : null;
                // Nothing to offer while there is no block: a column of
                // "USE 0:00" down an unflown sector offered to copy a zero.
                const offerUse =
                  value === "00:00" &&
                  (formData.blockTime || "00:00") !== "00:00" &&
                  !(field === "soloTime" && soloImpossible);
                return (
                  <SwipeableRow
                    key={field}
                    onClear={() => withUndo(label, [field], () => {
                      updateField(field, "00:00");
                      markManualOverride(field, false);
                    })}
                  >
                    <TimeDisplayRow
                      label={label}
                      // PIC U/S has its rule in Settings, beside the choice: not again on every leg.
                      helper={warning ?? (field === "picusTime" ? undefined : helper)}
                      warning={!!warning}
                      value={value}
                      placeholder={plannedSpan && value === "00:00" ? "--:--" : undefined}
                      showUseButton={offerUse}
                      useLabel={`USE ${formatTimeShort(formData.blockTime || "00:00")}`}
                      onUse={() => {
                        // "Use the block" — not a pin. The override with a
                        // figure EQUAL to the block is how that is stored, so
                        // the category follows the block when OUT/IN move
                        // and reads the same way when the flight is reopened.
                        updateField(field, formData.blockTime || "00:00");
                        markManualOverride(field, true);
                      }}
                      onEdit={() => openTimePicker(field, "utc")}
                      locked={isBlockFollowingField(field) && categoryState(formData, field, manualOverrides) === "pinned"}
                    />
                  </SwipeableRow>
                );
                };
                const offered = TIME_CATEGORIES.filter(
                  (c) => c.field !== "nightTime" && showsCategory(c, authority, formData[c.field])
                );
                // The figures this flight holds (and its seat's role time)
                // lead; every other category waits behind ONE row instead of
                // each standing at 0:00 with its own USE (`leadsTimeSection`).
                const lead = offered.filter((c) => leadsTimeSection(c, formData[c.field], formPilotRole, formData.blockTime));
                const more = offered.filter((c) => !leadsTimeSection(c, formData[c.field], formPilotRole, formData.blockTime));
                const whole = more.filter((c) => isWholeFlight(c, formData[c.field], formData.blockTime));
                return (
                  <>
                    {lead.map(renderCategory)}
                    {more.length > 0 && (
                      <FoldRow
                        label="More Categories"
                        held={whole.length > 0 ? `${whole.map((c) => categoryLabel(c, authority).label).join(", ")} ${formatTimeShort(formData.blockTime || "00:00")}` : undefined}
                        open={moreTimeOpen}
                        onToggle={() => setMoreTimeFor(moreTimeOpen ? null : timeDisclosureKey)}
                      />
                    )}
                    {moreTimeOpen && more.map(renderCategory)}
                  </>
                );
              })()}
            </>
          )}
        </div>
        </>
        )}
        {lowerStage >= 3 && (
        <>
        {entryKind !== "positioning" && (
        <>
        {/* What the flight holds; the rest behind one row, as in TIME. Worked
            out from PF and the sun, corrected by hand on five flights of 333;
            holds and autolands on none. Open, every row in its own place, so
            nothing moves under the thumb on a + . */}
        <div className="rounded-xl bg-card border border-border overflow-hidden">
          <div className="px-4 py-2 bg-muted/30">
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              TAKEOFFS &amp; LANDINGS
            </h2>
          </div>
          {COUNT_ROWS.filter(({ field }) => moreCountsOpen || !!formData[field] || countStays(field)).map(({ field, label, pins }) => (
            <NumberRow
              key={field}
              label={label}
              value={formData[field] || 0}
              onChange={(val) => {
                setTouchedCounts((t) => ({ key: timeDisclosureKey, fields: t.key === timeDisclosureKey ? [...t.fields, field] : [field] }));
                updateField(field, val);
                if (pins) {
                  const worked = airportsPending ? null : calculatedFields;
                  setManualOverrides((prev) => pinsAfterCount(prev ?? {}, field, { ...formData, [field]: val }, worked));
                }
              }}
            />
          ))}
          {(moreCountsOpen || formData.ipcIcc) && (
            <ToggleRow
              label="IPC / ICC"
              checked={formData.ipcIcc || false}
              onCheckedChange={(checked) => updateField("ipcIcc", checked)}
            />
          )}
          <FoldRow
            label={moreCountsOpen ? "Less" : "Add or Correct"}
            open={moreCountsOpen}
            onToggle={() => setMoreCountsFor(moreCountsOpen ? null : timeDisclosureKey)}
          />
        </div>
        </>
        )}

        {/* REMARKS Section */}
        <div className="rounded-xl bg-card border border-border overflow-hidden">
          <div className="px-4 py-2 bg-muted/30">
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              REMARKS
            </h2>
          </div>

          {/* Typed IN the row, multi-line, and growing with what is written.
              It was a native `prompt()`: one cramped line under the site's
              origin, the old remark unreadable past its first words, and no
              way to write a second line — on the field where a pilot records
              what happened on the flight. */}
          <SwipeableRow onClear={() => withUndo("Remarks", ["remarks"], () => clearField("remarks"))}>
            <div className="px-4 py-3 row-divider">
              <RemarksField value={pilotRemarks(formData.remarks)} onCommit={commitRemarks} />
            </div>
          </SwipeableRow>
        </div>
        </>
        )}
        {lowerStage < LOWER_STAGES && (
          // A screen's height, so the scroller is as tall as a scroll restore
          // within the first screen needs — drawn as the sections still to
          // come (still, not pulsing: nothing repaints while they mount). It
          // was a blank gap a fast scroll could reach on a slow phone (Muse
          // audit, Dec 2026).
          <div ref={lowerSentinelRef} aria-hidden className="h-dvh space-y-4">
            {[3, 4].map((rows, i) => (
              <div key={i} className="overflow-hidden rounded-xl border border-border bg-card">
                <div className="bg-muted/30 px-4 py-2.5">
                  <div className="h-3 w-16 rounded bg-muted" />
                </div>
                {Array.from({ length: rows }, (_, r) => (
                  <div key={r} className="row-divider flex items-center justify-between px-4 py-4">
                    <div className="h-3.5 w-24 rounded bg-muted" />
                    <div className="h-3.5 w-12 rounded bg-muted" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      <SignatureDialog
        open={signatureOpen}
        onClose={() => setSignatureOpen(false)}
        onSave={handleSignatureSave}
        onLicenseUpdate={handleLicenseUpdate}
        initialSignature={formData.signature}
        flightCrew={flightCrew}
      />

      {/* Time Picker Modal */}
      {activeTimePicker && (
        <TimePicker
          step={activeTimePicker}
          isOpen={!!activeTimePicker}
          initialTime={(formData[activeTimePicker as keyof FlightLog] as string) || ""}
          // A blank row starts near its answer: a time tracking holds, else
          // beside the times already in, else this minute on the day itself.
          startAt={
            trackedFields.get(activeTimePicker as OooiField)?.value ||
            (activeTimePicker === "reportTime" ? rosteredReport : startOf(formData, activeTimePicker)) ||
            (canStampNow && !isBlockFollowingField(activeTimePicker) ? getCurrentTimeUTC() : "")
          }
          onSelect={handleTimeSelect}
          next={pickerNext ? { label: pickerLabel(pickerNext), onNext: (time) => handleTimeSelect(time, pickerNext) } : undefined}
          onClose={() => setActiveTimePicker(null)}
          label={pickerLabel(activeTimePicker)}
          timezoneOffset={getTimePickerTimezone()}
          duration={isBlockFollowingField(activeTimePicker)}
          frame={timePickerFrame}
          onFrameChange={setTimePickerFrame}
        />
      )}

      {datePickerOpen && (
        <DatePicker
          isOpen={datePickerOpen}
          initialDate={formData.date}
          onSelect={(value) => {
            updateField("date", value);
          }}
          onClose={() => setDatePickerOpen(false)}
          label="Date (UTC)"
          utc
        />
      )}

      </div>
      </div>
      </div>

    </div>
  );
}
