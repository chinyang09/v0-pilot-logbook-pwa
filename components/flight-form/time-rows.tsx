"use client";

/** A time on its two clocks, a report with what it follows from, and a length of time. */

import { HOME_OFFSET_HOURS, HOME_CLOCK } from "@/lib/utils/home-clock";
import { shownClock } from "@/lib/utils/shown-time";
import { ClockText } from "@/components/ui/clock-text";
import type React from "react";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { userDb } from "@/lib/db/user-db";
import { dutySectorsOf } from "@/lib/utils/dashboard/duty-flights";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FlightLog } from "@/lib/db";
import { isValidHHMM, utcToLocal, formatClockDisplay, formatTimeShort } from "@/lib/utils/time";
import { usePreferences } from "@/components/providers/preferences-provider";
import { cn } from "@/lib/utils";
import { isSimulatorEntry } from "@/lib/utils/entry-type";
import type { DisplayPreferences } from "@/types/db/stores.types";
import type { TrackedState } from "@/lib/utils/tracked-times";
import { pressableRow } from "./rows";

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

export const SESSION_ROW_LABEL: Record<string, string> = { outTime: "Start", inTime: "End" };

/** The picker names the row it was opened from ("Out"), as the row does. */
export const TIME_ROW_LABEL: Record<string, string> = {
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
export function ReportRow({ flight, derivedValue, showNow, ...row }: Omit<React.ComponentProps<typeof TimeRow>, "label" | "note"> & { flight: Pick<FlightLog, "id" | "date" | "scheduledOut" | "outTime"> }) {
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

/** Beside a time that is the day after the OUT's, on the clock of its column. */
const NEXT_DAY = (
  <span aria-hidden className="pointer-events-none absolute -right-1.5 top-0 text-[11px] font-semibold leading-none text-primary">
    +1
  </span>
);

/** The UTC date `n` days from `ymd`. */
export const utcDay = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function TimeRow({
  label,
  utcValue,
  onTap,
  onNow,
  showNow = true,
  nextUp = false,
  clockSeparator = "colon",
  derivedValue,
  openFrame = null,
  tracked,
  nextDay = false,
  nextDayHome = false,
  note,
}: {
  label: string;
  /**
   * The time falls on the UTC day after the flight's OUT — "+1" beside the
   * clock (Muse audit, Dec 2026: In 00:00 under Out 01:00 made a 23-hour
   * block with nothing on screen to say why).
   */
  nextDay?: boolean;
  /** The same at home base, over the second column. */
  nextDayHome?: boolean;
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
  onTap: (frame: "utc" | "home") => void;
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
  openFrame?: "utc" | "home" | null;
}) {
  // A tracked time held back stands in the row, muted, as a derived one does.
  const derived = derivedValue || (tracked?.state === "pending" ? tracked.value : undefined);
  const hasValue = isValidHHMM(utcValue);
  const hasDerived = !hasValue && isValidHHMM(derived || "");
  // A derived value is in force, so its time at home base is shown beside it (muted,
  // like the UTC) rather than NOW — the Report row read "20:55 UTC | NOW"
  // under rows that each carried both clocks.
  const { display } = usePreferences().preferences;
  const homeValue = utcToLocal(hasValue ? utcValue : hasDerived ? derived! : "", HOME_OFFSET_HOURS);
  // NOW sits OVER the second column while the row is empty (the owner's
  // choice): the row keeps its height and its two columns, and the picker's
  // UTC | SGT switch is how an empty row is started from home base's.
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
      className="flex items-center justify-between py-3 px-4 row-divider cursor-pointer press-tint"
      onClick={() => onTap(display.useZuluTime ? "utc" : "home")}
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
          {hasValue && nextDay && NEXT_DAY}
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
            <span className="text-xs text-muted-foreground">{HOME_CLOCK}</span>
          </div>
        ) : (
          <div
            key={`l${stamped}`}
            {...clockColumn(
              () => onTap("home"),
              `${label}, ${hasValue || hasDerived ? homeValue : "not set"} ${HOME_CLOCK}${hasValue && nextDayHome ? ", next day" : ""}`,
              openFrame === "home",
            )}
            {...(stamped ? { "data-stamped": "" } : {})}
          >
            {hasValue && nextDayHome && NEXT_DAY}
            <span className={valueClass}>
              {hasValue || hasDerived
                ? <ClockText text={shownClock("2000-01-01", homeValue, { ...display, useZuluTime: false }, null, "UTC")} />
                : formatClockDisplay("--:--", clockSeparator, "--:--")}
            </span>
            <span className="text-xs text-muted-foreground">{HOME_CLOCK}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// Time display row for calculated values
export function TimeDisplayRow({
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
          className: "text-foreground rounded-sm active:bg-transparent focus-visible:outline-2 focus-visible:outline-ring",
        }
      : {};
  return (
    <div
      className={cn("flex items-center justify-between gap-3 py-4 px-4 row-divider", onEdit && "cursor-pointer press-tint")}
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
