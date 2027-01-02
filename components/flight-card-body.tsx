/**
 * Shared flight-card body — the single visual definition of "a flight card".
 *
 * Used by the logbook list (inside a SwipeableCard) and by the import review
 * dialog, so both render an identical layout: big day block, out/duration/in
 * strip, route, `flight # • reg • type`, crew, and the landing chips.
 *
 * The import review passes a `diffs` map, which turns any slot it covers into
 * `old value struck through in grey` + `new value in the accent colour`. With
 * no map the card renders exactly as the logbook always has.
 */

"use client";

import * as React from "react";
import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { Sun, Moon, Pen, Lock, MonitorPlay, Ticket } from "lucide-react";
import type { FlightLog } from "@/types/entities/flight.types";
import type { DisplayPreferences } from "@/types/db/stores.types";
import type { FieldDiff } from "@/lib/utils/roster/reconciler";
import { getDepartureDisplay, getArrivalDisplay } from "@/lib/utils/airport-display";
import { formatHHMMDisplay } from "@/lib/utils/time";
import { inIsNextDay, shownClock, shownDay } from "@/lib/utils/shown-time";
import { ClockText } from "@/components/ui/clock-text";
import { NextDay } from "@/components/ui/next-day";
import { parseYMDLocal as parseDateLocal, utcDayOfKey } from "@/lib/utils/date";
import { entryDuration, isPositioningEntry, isSimulatorEntry } from "@/lib/utils/entry-type";
import { isLoggedFlight } from "@/lib/utils/flight-calculations";
import { isUnloggedPast } from "@/lib/utils/logbook-now";
import { useUnheardSince } from "@/lib/sync/last-heard";
import { scheduledInMs } from "@/lib/utils/flight-day";
import { useDayKey } from "@/hooks/use-day-key";

const MONTHS = [
  "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
  "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
];

function timeToMinutes(hhmm: string): number {
  const parts = hhmm.split(":").map(Number);
  return (parts[0] || 0) * 60 + (parts[1] || 0);
}

export function formatScheduledDuration(
  scheduledOut: string,
  scheduledIn: string
): string {
  let diff = timeToMinutes(scheduledIn) - timeToMinutes(scheduledOut);
  if (diff < 0) diff += 1440;
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  return `${h}:${m.toString().padStart(2, "0")}`;
}

/**
 * One value slot. Without a diff it renders plainly, preserving the logbook's
 * existing look; with one it shows the superseded value struck through in grey
 * ahead of the incoming value in the accent colour.
 */
function Slot({
  diff,
  current,
  format = (v: string) => v,
  placeholder = "",
  className,
  wraps = false,
}: {
  diff?: FieldDiff;
  current?: string;
  format?: (v: string) => React.ReactNode;
  placeholder?: string;
  className?: string;
  /** Words that may run onto a second line, not a figure. */
  wraps?: boolean;
}) {
  if (!diff) {
    const v = (current || "").trim();
    return <span className={className}>{v ? format(v) : placeholder}</span>;
  }
  // No block yet is a blank, not a figure struck out.
  const from = diff.field === "blockTime" && diff.from === "00:00" ? "" : (diff.from || "").trim();
  return (
    <span className={cn(!wraps && "inline-flex items-baseline gap-1", className)}>
      {from && (
        <span className="font-normal text-muted-foreground line-through decoration-muted-foreground/60">
          {format(from)}
        </span>
      )}
      {wraps && from && " "}
      <span className="text-primary">{format(diff.to)}</span>
    </span>
  );
}



/** Two clocks with their AM and PM, and the length between them, on a phone zoomed for reading. */
export const NARROW_CLOCKS = "max-[350px]:[&>div>span]:text-[13px] max-[350px]:[&>span]:text-[13px]";

/** Stored pilotFlying is a boolean string; pilots read it as PF / PM. */
const pfLabel = (v: string) => (v === "true" ? "PF" : "PM");

export interface FlightCardBodyProps {
  flight: FlightLog;
  displayPrefs?: DisplayPreferences;
  /**
   * Import review only: field → change. Slots covered by the map render as a
   * strike-through diff.
   */
  diffs?: Map<string, FieldDiff>;
  /**
   * Day/night landing chips. Hidden in the import review — the day/night split
   * is decided by our sun calculator there and surfaced separately, so the
   * chips would just be noise.
   */
  showLandingChips?: boolean;
  /** Signature / lock status icons — logbook only. */
  showStatusIcons?: boolean;
  /**
   * Show the pilot-flying role (PF/PM) in the bottom-right slot. The import
   * review uses this in place of the landing chips so a pilot-flying change —
   * otherwise invisible — is actually legible on the card.
   */
  showPilotRole?: boolean;
}

export function FlightCardBody({
  flight,
  displayPrefs,
  diffs,
  showLandingChips = true,
  showStatusIcons = true,
  showPilotRole = false,
}: FlightCardBodyProps) {
  const d = (field: string) => diffs?.get(field);
  // OUT and IN on the pilot's own clock (Zulu or local, 12 or 24 hours), and
  // the day with them (`shown-time.ts`); the duration in the middle always
  // keeps its colon. Beside a struck-out time the Z has no room.
  const clock = (v: string, diff?: FieldDiff) => {
    const text = shownClock(flight.date, v, displayPrefs, flight.outTime || flight.scheduledOut);
    const zulu = text.endsWith("Z");
    return (
      <>
        <ClockText text={zulu ? text.slice(0, -1) : text} />
        {zulu && !diff && <span className="ml-px text-[11px] font-medium leading-tight text-muted-foreground">Z</span>}
      </>
    );
  };

  const isLocked = flight.isLocked || false;
  const hasOut = !!flight.outTime;
  const hasIn = !!flight.inTime;
  // One kept as a total alone is logged: it read "not logged" over its 1:30.
  const isScheduled = !isLoggedFlight(flight);
  // A past sector with no times is not "planned" any more — it is a gap in
  // the record (flown and not logged, or cancelled and still here). The
  // logbook draws it apart from the roster ahead: no accent, the day and a
  // "not logged" in the caution colour (`isUnloggedPast`). Not in the import
  // review or a comparison card, which carry `diffs` and show what a report
  // says, not what the logbook is missing.
  const dayKey = useDayKey();
  const unlogged =
    showStatusIcons && !diffs && isScheduled && isUnloggedPast(flight, utcDayOfKey(dayKey));
  // It may be logged on another device this one has not heard from since it was due in, or not at all.
  const unheard = useUnheardSince(unlogged ? scheduledInMs(flight) : null) !== null;
  const planned = isScheduled && !unlogged;

  // A scheduled-time change is drawn in the slot only while the slot SHOWS
  // the scheduled time. On a flown flight the slot is the actual OUT/IN, and
  // drawing the schedule's change there read as the import moving the time
  // the aeroplane actually arrived (TR490: "02:59 → 03:10" over an IN of 03:11).
  const outDiff = d("outTime") ?? (hasOut ? undefined : d("scheduledOut"));
  const inDiff = d("inTime") ?? (hasIn ? undefined : d("scheduledIn"));

  const displayOut = hasOut
    ? flight.outTime!.slice(0, 5)
    : flight.scheduledOut
      ? flight.scheduledOut.slice(0, 5)
      : "";
  const displayIn = hasIn
    ? flight.inTime!.slice(0, 5)
    : flight.scheduledIn
      ? flight.scheduledIn.slice(0, 5)
      : "";

  const durationInfo = useMemo(() => {
    // A simulator session's length is its simulated-instrument time — block
    // time is deliberately zero on a sim so it never reaches flight totals.
    if (isSimulatorEntry(flight)) {
      return {
        text: formatHHMMDisplay(entryDuration(flight), displayPrefs?.timeFormat),
        suffix: "hrs",
        scheduled: false,
      };
    }
    // Positioning holds no hours: its OUT→IN is duty, and says so ("pos").
    if (isPositioningEntry(flight) && hasOut && hasIn) {
      return {
        text: formatHHMMDisplay(entryDuration(flight), displayPrefs?.timeFormat),
        suffix: "pos",
        scheduled: false,
      };
    }
    if (isLoggedFlight(flight)) {
      return {
        text: formatHHMMDisplay(flight.blockTime, displayPrefs?.timeFormat),
        suffix: "hrs",
        scheduled: false,
      };
    }
    if (flight.scheduledOut && flight.scheduledIn) {
      return {
        text: formatScheduledDuration(flight.scheduledOut, flight.scheduledIn),
        suffix: "sch",
        scheduled: true,
      };
    }
    return { text: "", suffix: "hrs", scheduled: false };
  }, [flight, hasOut, hasIn, displayPrefs?.timeFormat]);

  // With no times at all — a just-created entry — there is nothing for the
  // connector to join, and two bare rules across an empty row read as damage.
  const hasTimeStrip = Boolean(
    displayOut || displayIn || durationInfo.text || outDiff || inDiff || d("blockTime") || unlogged
  );

  const flightDate = parseDateLocal(shownDay(flight, displayPrefs?.useZuluTime ?? true));
  const day = flightDate.getDate().toString().padStart(2, "0");
  const month = MONTHS[flightDate.getMonth()];
  const year = flightDate.getFullYear().toString().slice(2);

  const totalDayLandings = flight.dayLandings || 0;
  const totalNightLandings = flight.nightLandings || 0;

  const crewNames = useMemo(() => {
    const names: string[] = [];
    if (flight.picName) names.push(flight.picName);
    if (flight.sicName) names.push(flight.sicName);
    if (flight.additionalCrew && Array.isArray(flight.additionalCrew)) {
      flight.additionalCrew.forEach((crew) => {
        if (crew.name) names.push(crew.name);
      });
    }
    return names;
  }, [flight.picName, flight.sicName, flight.additionalCrew]);

  // The two SEATS are named; anyone else on board is a count. With every
  // name in one line, a flight carrying four extra crew squeezed the
  // captain's name to nothing (", Chr… , Obs…").
  const seatNames = crewNames.slice(0, 2);
  const extraCrew = crewNames.slice(2);

  const departureText = getDepartureDisplay(flight, displayPrefs?.airportIdentifier);
  const arrivalText = getArrivalDisplay(flight, displayPrefs?.airportIdentifier);
  // The route line is sized for two 4-letter codes. With the "both"
  // identifier ("VHHH/HKG") at that size the two ran together and the arrival
  // was cut off by the card edge on a phone, so longer codes step down a size.
  // The row's height is fixed either way, so every card stays the same height.
  const longRoute =
    Math.max(departureText.length, arrivalText.length) > 4 ||
    Boolean(diffs && (d("departureIata") || d("arrivalIata")));
  // In the import review the card is narrower by its tick and its dialog.
  const routeText = longRoute ? "text-[1.1rem]" : cn("text-[1.65rem]", diffs && "max-[350px]:text-[1.3rem]");

  const blockDiff = d("blockTime");
  const pfDiff = d("pilotFlying");
  // A new captain is two names on one line: the review's card grows for them
  // (a plain list; the logbook's, where every card is one height, has no diffs).
  const crewDiff = Boolean(d("picName") || d("sicName"));
  // An OUT or IN and the block that follows it, each struck out beside the new
  // one, are five figures where three fit.
  const crowded = Boolean(blockDiff && (outDiff || inDiff));

  // `reg, type` on the left of the meta row. The flight number used to sit in
  // this same list; it now has the right-hand side to itself, directly above
  // the landing chips, so the aircraft and the flight read as two facts rather
  // than one bulleted string.
  const metaParts = (
    [
      { key: "aircraftReg", current: flight.aircraftReg },
      { key: "aircraftType", current: flight.aircraftType },
    ] as const
  )
    .map((p) => ({ ...p, diff: d(p.key) }))
    .filter((p) => Boolean(p.diff) || Boolean((p.current || "").trim()));

  const flightNumberDiff = d("flightNumber");
  const hasFlightNumber =
    Boolean(flightNumberDiff) || Boolean((flight.flightNumber || "").trim());
  const isSim = isSimulatorEntry(flight);
  // Carried as a passenger: the second entry kind worth an icon.
  const isPositioning = isPositioningEntry(flight);

  return (
    <div
      className={cn(
        "flex items-start gap-2",
        planned && "text-primary dark:text-primary/85"
      )}
    >
      <div className={cn("flex flex-col items-center justify-start shrink-0 w-[4.25rem]", diffs && "max-[350px]:w-12")}>
        <div className={cn("text-6xl font-bold leading-none tracking-tight", diffs && "max-[350px]:text-4xl", unlogged && "text-status-warning")}>{day}</div>
        <div
          className={cn(
            "text-base mt-0.5 tracking-wide",
            diffs && "max-[350px]:text-xs",
            planned
              ? "text-primary-muted"
              : "text-muted-foreground"
          )}
        >
          {month} {year}
        </div>
      </div>

      <div className="flex-1 min-w-0 flex flex-col justify-between">
        <div className="flex flex-col">
          {/* Every row of this card has a FIXED line box, whatever it holds.
              The logbook positions rows at one calibrated height (see
              flight-list.tsx), so a card even 3px shorter than the first one
              measured leaves a visibly wider gap beneath it. A row's height
              must therefore never depend on its content: empty Slots collapse
              to 0, and an icon or a span without its own `leading` inherits a
              taller line box than its neighbours. */}
          <div className={cn("flex h-6 items-center justify-between gap-1 text-base leading-tight", diffs && "max-[350px]:[&>div>span]:text-[13px] max-[350px]:[&>span]:text-[13px]", crowded && "[&>div>span]:text-[13px] [&>span]:text-[13px]", !(displayPrefs?.useZuluTime ?? true) && displayPrefs?.timeFormat === "12h" && NARROW_CLOCKS)}>
            <span
              className={cn(
                "text-base font-semibold leading-tight",
                planned && hasOut && "text-foreground"
              )}
            >
              <Slot diff={outDiff} current={displayOut} format={(v) => clock(v, outDiff)} />
            </span>
            <div className="flex items-center gap-1 flex-1 justify-center">
              <div
                className={cn(
                  "h-px flex-1 rounded-full bg-current",
                  !hasTimeStrip && "invisible"
                )}
              />
              <span className="text-base font-medium leading-tight whitespace-nowrap px-1">
                {blockDiff ? (
                  <Slot diff={blockDiff} />
                ) : unlogged ? (
                  <span className="text-status-warning">{unheard ? "not logged here" : "not logged"}</span>
                ) : (
                  <>
                    {durationInfo.text}
                    {durationInfo.text ? ` ${durationInfo.suffix}` : ""}
                  </>
                )}
              </span>
              <div
                className={cn(
                  "h-px flex-1 rounded-full bg-current",
                  !hasTimeStrip && "invisible"
                )}
              />
            </div>
            <span
              className={cn(
                "whitespace-nowrap text-base font-semibold leading-tight",
                planned && hasIn && "text-foreground"
              )}
            >
              <Slot diff={inDiff} current={displayIn} format={(v) => clock(v, inDiff)} />
              {!inDiff && inIsNextDay(flight, displayPrefs?.useZuluTime ?? true) && <NextDay />}
            </span>
          </div>

          <div className="flex h-[calc(1.65rem*1.25)] items-center justify-between -mt-0.5 text-[1.65rem] leading-tight">
            {isSim ? (
              <span className="text-[1.65rem] font-bold leading-tight tracking-tight">
                SIMULATOR
              </span>
            ) : (
              <>
                <span className={cn("min-w-0 truncate font-bold leading-tight tracking-tight", routeText)}>
                  <Slot diff={d("departureIata")} current={departureText} />
                </span>
                <span className={cn("ml-2 min-w-0 truncate font-bold leading-tight tracking-tight", routeText)}>
                  <Slot diff={d("arrivalIata")} current={arrivalText} />
                </span>
              </>
            )}
          </div>
        </div>

        <div
          className={cn(
            // `min-h` reserves the line even when the row is empty (a flight
            // with no aircraft and no number yet), so every card is the SAME
            // height. That is what lets the logbook's virtualizer estimate row
            // heights exactly — a variable row makes it correct the scroll
            // offset as rows are measured, and a programmatic scroll cancels an
            // in-progress fling. 1.25em is `leading-tight` at this font size.
            "flex h-[1.25em] items-center gap-1.5 text-[13px] leading-tight mt-0.5",
            planned
              ? "text-primary-muted"
              : "text-muted-foreground"
          )}
        >
          {metaParts.length > 0 && (
            <span className="inline-flex min-w-0 items-center gap-1">
              {/* Only a simulator or a positioning sector carries an icon — the
                  entries that are NOT flying are the thing worth
                  calling out. A plane on every flight row said nothing. */}
              {isSim && <MonitorPlay className="size-3 shrink-0" aria-hidden />}
              {isPositioning && <Ticket className="size-3 shrink-0" aria-label="Positioning" />}
              {/* One inline run so the comma sits tight against the value it
                  follows — a gapped flex row reads "9V-NCE , A21N". Separators
                  go only BETWEEN present values, so a sector with no aircraft
                  assigned yet doesn't render a bare ", A21N". */}
              <span className="min-w-0 truncate">
                {metaParts.map((part, i) => (
                  <span key={part.key}>
                    {i > 0 && ", "}
                    <Slot diff={part.diff} current={part.current} />
                  </span>
                ))}
              </span>
            </span>
          )}
          {hasFlightNumber && (
            <span className="ml-auto shrink-0 pl-2">
              <Slot diff={flightNumberDiff} current={flight.flightNumber} />
            </span>
          )}
          {/* A session's name where a flight's number is. */}
          {isSim && !hasFlightNumber && flight.simSessionCode && flight.simSessionCode !== "SIM" && (
            <span className="ml-auto shrink-0 pl-2">{flight.simSessionCode}</span>
          )}
        </div>

        {/* Reserves its line for the same reason as the row above — a flight
            with no crew and no chips must not make the card shorter. The
            `leading-tight` is on the ROW, not just the crew column: the chips
            beside it used to inherit the page's taller line height, so a card
            with a ☾ 1N chip came out ~3px taller than one without, and the
            logbook showed two different gaps between cards. */}
        <div className={cn("mt-0.5 flex justify-between text-[13px] leading-tight", crewDiff ? "min-h-[1.25em] items-start" : "h-[1.25em] items-center")}>
          <div
            className={cn(
              "flex flex-1 min-w-0 overflow-hidden text-[13px] leading-tight",
              planned
                ? "text-primary-muted"
                : "text-muted-foreground"
            )}
          >
            {/* Diff variant uses inline flow (not a gapped flex row) so the
                comma sits tight against the preceding name, rather than
                reading "Bennet , Self". */}
            {crewDiff ? (
              <span className="min-w-0">
                {d("picName") ? <Slot diff={d("picName")} wraps /> : crewNames[0]}
                {(d("sicName") || crewNames[1]) && <span>, </span>}
                {d("sicName") ? <Slot diff={d("sicName")} wraps /> : crewNames[1]}
              </span>
            ) : (
              // Each name keeps its natural width and only SHRINKS (truncating)
              // when the row runs out of room — a long captain's name gives way
              // before "Self" does. They used to be `flex-1` each, which split
              // the row into equal columns and stranded the comma half a row
              // away from the name it follows ("Wang Tsan        , Self").
              seatNames.map((name, i) => (
                <span
                  key={`${name}-${i}`}
                  // Only the FIRST name shrinks, so a long captain's name
                  // truncates before "Self" is cut to "S…". Weighting the
                  // shrink is not enough: the later names still take a
                  // sub-pixel share, and 0.05px is all an ellipsis needs. A
                  // later name is capped at half the row instead, so a long
                  // one still truncates rather than pushing the row out.
                  className={cn(
                    "min-w-0 truncate",
                    i > 0 && "shrink-0 max-w-[50%]"
                  )}
                >
                  {i > 0 ? ", " : ""}
                  {name}
                </span>
              ))
            )}
            {extraCrew.length > 0 && (
              <span
                className="shrink-0 pl-1"
                title={extraCrew.join(", ")}
                role="img"
                aria-label={`and ${extraCrew.length} more crew: ${extraCrew.join(", ")}`}
              >
                +{extraCrew.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[13px] font-medium leading-tight shrink-0 ml-2">
            {showPilotRole && (
              <span className="inline-flex items-baseline gap-1">
                {pfDiff ? (
                  <>
                    <span className="text-muted-foreground line-through decoration-muted-foreground/60">
                      {pfLabel(pfDiff.from)}
                    </span>
                    <span className="font-semibold text-primary">
                      {pfLabel(pfDiff.to)}
                    </span>
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    {pfLabel(String(flight.pilotFlying))}
                  </span>
                )}
              </span>
            )}
            {showLandingChips && totalDayLandings > 0 && (
              <div className="flex items-center gap-0.5" role="img" title={`${totalDayLandings} day landing${totalDayLandings === 1 ? "" : "s"}`} aria-label={`${totalDayLandings} day landing${totalDayLandings === 1 ? "" : "s"}`}>
                <Sun className="h-3 w-3" aria-hidden />
                <span aria-hidden>{totalDayLandings}D</span>
              </div>
            )}
            {showLandingChips && totalNightLandings > 0 && (
              <div className="flex items-center gap-0.5" role="img" title={`${totalNightLandings} night landing${totalNightLandings === 1 ? "" : "s"}`} aria-label={`${totalNightLandings} night landing${totalNightLandings === 1 ? "" : "s"}`}>
                <Moon className="h-3 w-3" aria-hidden />
                <span aria-hidden>{totalNightLandings}N</span>
              </div>
            )}
            {showStatusIcons && flight.signature && (
              <Pen className="h-3 w-3 text-primary" aria-label="Signed"><title>Signed</title></Pen>
            )}
            {showStatusIcons && isLocked && (
              <Lock className="h-3 w-3 text-muted-foreground" aria-label="Locked"><title>Locked</title></Lock>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
