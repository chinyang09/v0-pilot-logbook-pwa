"use client"
import { setNextPageTransition } from "@/lib/layout/page-transition";

import type React from "react";
import { haptic } from "@/lib/utils/haptics";
import { SCROLL_HOME_EVENT } from "@/lib/utils/scroll";

import {
  useState,
  useMemo,
  useRef,
  useEffect,
  useCallback,
  forwardRef,
  useImperativeHandle,
  memo,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { observeRectAfterLayout, scrollAfterAttach, viewportRect } from "@/lib/utils/virtual-scroll";
import type { FlightLog } from "@/lib/db";
import { deleteFlight, restoreFlight } from "@/lib/db";
import { showToast, showUndoToast } from "@/lib/utils/undo-toast";
import { formatDay, parseYMDLocal as parseDateLocal } from "@/lib/utils/date";
import { shownDay } from "@/lib/utils/shown-time";
import { usePreferences } from "@/components/providers/preferences-provider";
import type { DisplayPreferences } from "@/types/db/stores.types";
import { syncService } from "@/lib/sync";
import { mutate } from "swr";
import { CACHE_KEYS } from "@/hooks/data";
import { Card, CardContent } from "@/components/ui/card";
import { FlightCardBody } from "@/components/flight-card-body";
import { Skeleton } from "@/components/ui/skeleton";
import { Trash2, FileText } from "lucide-react";
import { useRouter } from "next/navigation";
import { isOperatedFlight } from "@/lib/utils/entry-type";
import { flightBriefingId } from "@/lib/briefing/ids";
import { cn } from "@/lib/utils";
import { SwipeableCard } from "@/components/swipeable-card";
import { primeFlightCache } from "@/components/flight-form";
import { FastScroll, type FastScrollItem } from "@/components/ui/fast-scroll";
import { ScrollIndicator } from "@/components/ui/scroll-indicator";
import type { FlightQuickAction } from "@/components/flight-quick-actions";
import {
  FlightContextPreview,
  type PreviewAnchor,
  cornerOf,
} from "@/components/flight-context-preview";
import { deriveFlight, type DeriveKind } from "@/lib/utils/derive-flight";
import { insertFlightSorted } from "@/lib/utils/flight-sort";
import { useCalibratedRowHeight, useRemeasureOnCalibration } from "@/hooks/use-calibrated-row";
import { useFlipPush } from "@/hooks/use-flip-push";
import { EXIT_MS, PANEL_EASE, PANEL_MS } from "@/components/calendar-panel";
import { logbookNowIndex } from "@/lib/utils/logbook-now";
import { useWholeLogbook } from "@/hooks/use-whole-logbook";
import type { ScheduleEntry } from "@/types/entities/roster.types";
import { DutyCardBody } from "@/components/duty-card-body";
import { buildLogbookRows, type LogbookRow } from "@/lib/utils/logbook-rows";
import { useAirportCode } from "@/hooks/use-airport-code"

type DutyRow = Extract<LogbookRow, { kind: "duty" }>;

export interface FlightListRef {
  scrollToFlight: (flightId: string, instant?: boolean) => void;
  /**
   * Scroll to the first row (newest first) that `match` accepts — a flight or
   * a duty. The calendar's date and month taps go through this, so they land
   * on a day's duty as readily as on its flight. False when nothing matches.
   */
  scrollToFirst: (match: (row: { key: string; date: string; startDate: string }) => boolean) => boolean;
  /** Bring a flight into view only if it is not already on screen. False when
   *  the list does not hold it (yet). */
  revealFlight: (flightId: string) => boolean;
  /** How far the list is scrolled, and to put it there: a search starts at the top of what it found, and gives the place back. */
  getScroll: () => number;
  setScroll: (px: number) => void;
  /**
   * Absorb a change in the top spacer's height without the rows appearing to
   * move.
   *
   * The list deliberately has `overflow-anchor: none` — growing the spacer is
   * how the floating panels PUSH the list, and scroll anchoring exists to
   * cancel exactly that. But the spacer also changes for reasons that are not
   * a push: switching the calendar between one month and two makes its grid a
   * different height while it is already open, and with anchoring off that
   * silently slid the whole list under the reader's eye. So the push stays
   * uncompensated and this is called for the resize.
   */
  absorbSpacerDelta: (delta: number) => void;
  /** The row at the top NOW, worked out from the scroll as it stands — what
   *  `onTopFlightChange` last reported may be stale or missing (a reload that
   *  restored the list's place reported nothing, and the calendar opened on
   *  the newest month). */
  topRow: () => TopRow | null;
}

/** What the list reports as the row at its top: a flight's id, or a duty's row key. */
export interface TopRow {
  id: string;
  date: string;
}

interface FlightListProps {
  flights: FlightLog[];
  /**
   * The roster's duties, drawn as cards among the flights (the Duties toggle
   * on). Empty or absent, the list is the logbook alone.
   */
  duties?: ScheduleEntry[];
  /** When each called-out standby was called (para 6(6)), keyed by entry id. */
  calledOut?: ReadonlyMap<string, string>;
  onEditDuty?: (entry: ScheduleEntry) => void;
  /** Every entry the card stands for — a run of leave is one card, deleted whole. */
  onDeleteDuty?: (entries: ScheduleEntry[]) => void;
  isLoading?: boolean;
  onEdit?: (flight: FlightLog) => void;
  /** A flight was binned or brought back — which one, so only ITS open form is closed. */
  onDeleted?: (flightId: string) => void;
  onTopFlightChange?: (top: TopRow | null) => void;
  onScrollStart?: () => void;
  /** CSS length: the header offset plus whatever floats above the list. */
  topSpacerHeight?: string;
  /** The part of `topSpacerHeight` that is open space above the first card,
   *  not chrome — the "top row" is judged against the line the rows pass
   *  under, which is this much lower in the list than the scroll offset. */
  topGapPx?: number;
  /** CSS transition for the spacer, so it moves in lock-step with whatever is
   *  growing above it (the calendar) instead of on its own separate curve. */
  topSpacerTransition?: string;
  /** Over the rows, in the scroller (a search's count and hours). */
  headerContent?: React.ReactNode;
  /** The open row — a flight's id, or a duty's row key (`duty:<id>`). */
  selectedFlightId?: string | null;
  /** What an empty list says. The page knows WHY it is empty (nothing logged
   *  yet, or a search that matched nothing) and the list does not. */
  emptyState: React.ReactNode;
  /** The header tap / a repeat tab tap: where "home" is for this list (today). */
  onScrollHome?: () => void;
}



/**
 * Room for the year rail INSIDE each card, as the aircraft, airports and crew
 * lists give their A–Z rail (`pr-6`; the owner, Dec 2026: the logbook's cards
 * to be as wide as those). The cards span the panel gutter like every other
 * list, and the rail (one 20px label cell and 6px clear of the edge, see
 * `railClassName` below) sits over their right padding — never over their
 * right-hand column ("TR602" and "1N" once read "TR60226" and "1N 25" under
 * it). It was a 32px column OUTSIDE the cards, so the logbook's cards were
 * 20px narrower than every other list's.
 */
// 32px, not the A–Z lists' 24: a year label is three characters ("'26"), and
// the active one bold and scaled 1.25 reached over the 1D / pencil marks at
// the cards' right edge (the audit, 21 Dec 2026, at 500px and on iPad).
const RAIL_CLEAR_CLASS = "[&_[data-logbook-card]]:pr-8";

/**
 * The space between two flight cards — the same 4px every other card list
 * puts between its rows (`pt-1` on crew, aircraft, airports). It was 8, which
 * read as a gap between separate items rather than a list.
 */
const ROW_GAP_PX = 2;

/** Press-and-hold before the context preview opens. Long enough not to be
 *  mistaken for a tap, short enough to feel deliberate. */
const HOLD_MS = 450;
/** Movement that cancels the hold — a scroll, or the start of a swipe. */
const HOLD_SLOP = 8;

/**
 * A card's answer to a press (design audit, Dec 2026): the pressed tint a
 * settings row has, drawn on the card's own surface. The tint waits ~80ms
 * (globals.css `.logbook-card-press`) so a scroll that starts on a card does not flash it,
 * and a quick tap keeps it a moment after the finger lifts so it is seen.
 * Written straight onto the DOM: a press must not re-render the row.
 */
const PRESS_LINGER_MS = 140;
const pressTimers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
const pressFrom = new WeakMap<Element, { x: number; y: number }>();
function cardSurfaceOf(row: Element): HTMLElement | null {
  return row.querySelector<HTMLElement>('[data-slot="card"]');
}
function pressCard(row: Element, holding: boolean) {
  const card = cardSurfaceOf(row);
  if (!card) return;
  const t = pressTimers.get(card);
  if (t) clearTimeout(t);
  card.setAttribute("data-pressed", "");
  if (holding) card.setAttribute("data-holding", "");
}
/** `linger`: a lift (the tap landed) keeps the tint briefly; a move or cancel clears it at once. */
function releaseCard(row: Element, linger: boolean) {
  const card = cardSurfaceOf(row);
  if (!card) return;
  card.removeAttribute("data-holding");
  const t = pressTimers.get(card);
  if (t) clearTimeout(t);
  if (!linger) {
    card.removeAttribute("data-pressed");
    return;
  }
  pressTimers.set(card, setTimeout(() => card.removeAttribute("data-pressed"), PRESS_LINGER_MS));
}
/** A press that has moved past the slop is a scroll or a swipe: drop the tint. */
function movePress(e: React.PointerEvent) {
  const from = pressFrom.get(e.currentTarget);
  if (!from) return;
  if (Math.abs(e.clientX - from.x) > HOLD_SLOP || Math.abs(e.clientY - from.y) > HOLD_SLOP) {
    pressFrom.delete(e.currentTarget);
    releaseCard(e.currentTarget, false);
  }
}
/** Whether a pointerdown on a row is a press on the CARD (not a control, not an open swipe panel). */
function isCardPress(e: React.PointerEvent): boolean {
  const target = e.target as Element | null;
  if (target?.closest?.("button, a, input, textarea, [data-swipe-actions]")) return false;
  return e.currentTarget.getAttribute("data-swipe-open") !== "true";
}
/** Shared classes for the pressed tint and the hold's ease-in (see globals.css `[data-holding]`). */
const CARD_PRESS = "data-[pressed]:bg-[color-mix(in_oklab,var(--card),var(--foreground)_var(--press))] logbook-card-press";

// Callbacks receive the flight so the parent can pass stable (useCallback)
// handlers — inline `() => …` closures would give every card new props each
// render and defeat the memo below.
interface SwipeableFlightCardProps {
  flight: FlightLog;
  onEdit: (flight: FlightLog) => void;
  onDelete: (flight: FlightLog) => void;
  onHold: (flight: FlightLog, at: PreviewAnchor) => void;
  /** Opens the flight's briefing — the leading (swipe-right) action. */
  onBriefing: (flight: FlightLog) => void;
  isSelected?: boolean;
  /** This row is the one the context preview lifted — see below. */
  isPreviewing?: boolean;
  displayPrefs?: DisplayPreferences;
}

const SwipeableFlightCard = memo(function SwipeableFlightCard({
  flight,
  onEdit,
  onDelete,
  onHold,
  onBriefing,
  isSelected = false,
  isPreviewing = false,
  displayPrefs,
}: SwipeableFlightCardProps) {
  const isLocked = flight.isLocked || false;

  // Press-and-hold opens the context preview. Cancelled by any movement past a
  // few px, so it never fires on a scroll or on the start of a swipe — those
  // own the card's other gestures.
  const holdRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdFromRef = useRef<{ x: number; y: number } | null>(null);
  const cancelHold = useCallback(() => {
    if (holdRef.current) clearTimeout(holdRef.current);
    holdRef.current = null;
    holdFromRef.current = null;
  }, []);
  useEffect(() => cancelHold, [cancelHold]);

  return (
    <SwipeableCard
      onPointerDown={(e) => {
        cancelHold();
        if (isCardPress(e)) pressCard(e.currentTarget, !isLocked);
        // A press on one of the row's CONTROLS is not a press on the row.
        //
        // These hooks are on the outer container, so the swipe panel's buttons
        // are inside them — and a thumb resting on Delete or Briefing for the
        // 450ms this hold takes is an ordinary tap, not a long press. A tap on
        // a phone is comfortably slower than on a trackpad.
        const target = e.target as Element | null;
        if (target?.closest?.("button, a, input, textarea, [data-swipe-actions]")) return;
        // Nor is a press on a row whose SWIPE PANEL is already out. The actions
        // are showing and the card has been pushed aside to show them, so a
        // press there is aimed at one of those buttons or at putting the row
        // back — not at holding the card. Opening the preview on top of an open
        // panel also loses the panel, since the preview locks the list.
        if (e.currentTarget.getAttribute("data-swipe-open") === "true") return;
        holdFromRef.current = { x: e.clientX, y: e.clientY };
        // The CARD's own box, not the row's. The row wrapper carries the
        // list's per-row top gap, and the preview opens as an exact copy of
        // the card sitting on it — a gap out and the morph starts with a jump.
        const surface = e.currentTarget.querySelector('[data-slot="card"]');
        const card = (surface ?? e.currentTarget).getBoundingClientRect();
        const box = { left: card.left, top: card.top, width: card.width, height: card.height };
        // Carried onto the synthetic cancel below — a PointerEvent built
        // without them reports (0, 0), and framer reads the point off the
        // event it ends on.
        const { pointerId, pointerType, clientX, clientY } = e;
        const rowEl = e.currentTarget;
        holdRef.current = setTimeout(() => {
          holdRef.current = null;
          // END THIS CARD'S POINTER SESSION before the preview opens. framer
          // registers its window pointermove/pointerup listeners on
          // pointerdown; the overlay then takes the lift, so framer would
          // never see the gesture finish and the session would stay live —
          // that is the ghost swipe this cost us last time. `pointercancel` is
          // what this genuinely is: the press stopped being a drag.
          window.dispatchEvent(
            new PointerEvent("pointercancel", {
              pointerId,
              pointerType,
              clientX,
              clientY,
              bubbles: true,
            })
          );
          if (rowEl) releaseCard(rowEl, false);
          onHold(flight, { ...box, corner: cornerOf(surface ?? rowEl) });
        }, HOLD_MS);
      }}
      onPointerMove={(e) => {
        const from = holdFromRef.current;
        if (!from) return;
        if (Math.abs(e.clientX - from.x) > HOLD_SLOP || Math.abs(e.clientY - from.y) > HOLD_SLOP) {
          cancelHold();
          releaseCard(e.currentTarget, false);
        }
      }}
      onPointerUp={(e) => {
        cancelHold();
        releaseCard(e.currentTarget, true);
      }}
      onPointerCancel={(e) => {
        cancelHold();
        releaseCard(e.currentTarget, false);
      }}
      // Stable across the virtualiser recycling this row, so an armed delete
      // keeps its overlay while the list scrolls. NOT `flight-…`: that is the
      // row wrapper's DOM id (performDelete measures it), and SwipeableCard
      // puts this on its own root — the same id twice in the document.
      id={`flight-card-${flight.id}`}
      openLabel={`Open ${flight.flightNumber || flight.simSessionCode || "flight"}, ${formatDay(shownDay(flight, displayPrefs?.useZuluTime ?? true))}`}
      onClick={() => {
        if (isLocked) {
          // A locked flight cannot be EDITED, but it used to be a dead tap —
          // no feedback, and no way to read the entry short of unlocking it.
          // It opens the context preview instead: every field the card has no
          // room for, plus the action row, which is where Unlock lives. The
          // preview grows out of the card's own box, so measure that.
          const surface = document
            .getElementById(`flight-${flight.id}`)
            ?.querySelector('[data-slot="card"]');
          if (!surface) return;
          const r = surface.getBoundingClientRect();
          onHold(flight, { left: r.left, top: r.top, width: r.width, height: r.height, corner: cornerOf(surface) });
          return;
        }
        // Hand the panel its data before it mounts — see primeFlightCache.
        primeFlightCache(flight);
        onEdit(flight);
      }}
      // Swipe RIGHT: the flight's briefing (the company's OFP + NOTAM package,
      // `/briefing`) — found by its derived id, so every flight with a
      // number offers it; one with none imported opens the page that imports it.
      leadingActions={
        isOperatedFlight(flight) && flight.flightNumber
          ? [
              {
                icon: <FileText className="h-5 w-5" />,
                ariaLabel: "Briefing",
                onClick: () => onBriefing(flight),
                variant: "secondary",
              },
            ]
          : undefined
      }
      // Swipe LEFT: Delete, and only Delete (design audit, Dec 2026). Next,
      // Return, Repeat, Share and Lock are the press-and-hold preview's —
      // they used to cascade out of a `…` here too, two menus for one set.
      actions={[
        {
          icon: <Trash2 className="h-5 w-5" />,
          ariaLabel: "Delete flight",
          onClick: () => onDelete(flight),
          variant: "destructive",
          disabled: isLocked,
        },
      ]}
    >
      <Card
        className={cn(
          // `transition-colors`, NOT `transition-all` — this row's visibility is
          // toggled by the context preview, and `transition-all` animates
          // `visibility`. Measured: hidden→visible still computes `hidden` for
          // the first frame, so the overlay unmounted and the row was blank for
          // a frame before it appeared — that is the flash on collapse. The
          // other direction is worse in principle: visible→hidden HOLDS visible
          // for the full 150ms, so the source row showed through the opening
          // morph as a second copy of the same flight. Only the hover/selected
          // colours ever wanted a transition here.
          "bg-card rounded-[var(--tile-corner,1rem)] cursor-pointer relative py-0 transition-colors",
          !isSelected && CARD_PRESS,
          isLocked && "opacity-75",
          isSelected && "on-selected bg-[color-mix(in_oklab,var(--card),var(--primary)_20%)]",
          !isSelected && "hover:bg-[color-mix(in_oklab,var(--card),var(--foreground)_3%)]",
          // The preview opens as an exact copy of this card, ON this card, so
          // while it is up the original would show through the scrim as a
          // second copy of the same flight. It comes back the moment the
          // preview has collapsed back onto it — which is the same box, so
          // there is nothing to see.
          isPreviewing && "invisible"
        )}
      >
        <CardContent data-logbook-card className="px-3 py-1">
          <FlightCardBody flight={flight} displayPrefs={displayPrefs} />
        </CardContent>
      </Card>
    </SwipeableCard>
  );
});

interface SwipeableDutyCardProps {
  row: DutyRow;
  calledOutAt: string | null;
  onEdit: (entry: ScheduleEntry) => void;
  onDelete: (entries: ScheduleEntry[]) => void;
  isSelected?: boolean;
  displayPrefs?: DisplayPreferences;
}

/**
 * A roster duty among the flights: the same card, the same height (the list
 * positions every row at one calibrated height), told apart by its colour and
 * icon. Tap opens it in the detail panel; swipe deletes it into the Bin. No
 * press-and-hold preview and no `…` — those are a flight's.
 */
const SwipeableDutyCard = memo(function SwipeableDutyCard({
  row,
  calledOutAt,
  onEdit,
  onDelete,
  isSelected = false,
  displayPrefs,
}: SwipeableDutyCardProps) {
  const { entry, entries } = row;
  return (
    <SwipeableCard
      id={`duty-card-${row.key}`}
      openLabel={`Open ${entry.dutyCode || "duty"}, ${formatDay(row.date)}`}
      onPointerDown={(e) => {
        if (!isCardPress(e)) return;
        pressFrom.set(e.currentTarget, { x: e.clientX, y: e.clientY });
        pressCard(e.currentTarget, false);
      }}
      onPointerMove={movePress}
      onPointerUp={(e) => releaseCard(e.currentTarget, true)}
      onPointerCancel={(e) => releaseCard(e.currentTarget, false)}
      onClick={() => onEdit(entry)}
      actions={[
        {
          icon: <Trash2 className="h-5 w-5" />,
          ariaLabel: entries.length > 1 ? `Delete ${entries.length} days` : "Delete duty",
          variant: "destructive",
          onClick: () => onDelete(entries),
        },
      ]}
    >
      <Card
        className={cn(
          "overflow-hidden rounded-[var(--tile-corner,1rem)] bg-card py-0 gap-0 cursor-pointer transition-colors",
          !isSelected && CARD_PRESS,
          isSelected && "on-selected bg-[color-mix(in_oklab,var(--card),var(--primary)_20%)]"
        )}
      >
        <CardContent data-logbook-card className="px-3 py-1">
          <DutyCardBody
            entry={entry}
            displayPrefs={displayPrefs}
            calledOutAt={calledOutAt}
            through={row.date}
            days={entries.length}
          />
        </CardContent>
      </Card>
    </SwipeableCard>
  );
});

// Generate FastScroll items from flight dates (year-based navigation)
function generateFlightYearItems(flights: readonly { date: string }[]): FastScrollItem[] {
  if (flights.length === 0) return [];

  const years = new Map<string, number>();

  flights.forEach((flight, index) => {
    const date = parseDateLocal(flight.date);
    const year = date.getFullYear().toString();

    if (!years.has(year)) {
      years.set(year, index);
    }
  });

  // Sort years in descending order (newest first)
  const sorted = Array.from(years.keys()).sort((a, b) => b.localeCompare(a));

  return sorted.map((year) => ({
    key: year,
    // "'24", not "24": bare, beside cards that open with a day number, it
    // read as a date.
    label: `'${year.slice(-2)}`,
  }));
}

// Get first flight index for a given year
function getFirstFlightIndexForYear(flights: readonly { date: string }[], targetYear: string): number {
  const year = parseInt(targetYear, 10);

  for (let i = 0; i < flights.length; i++) {
    const date = parseDateLocal(flights[i].date);
    if (date.getFullYear() === year) {
      return i;
    }
  }

  return -1;
}

export const FlightList = forwardRef<FlightListRef, FlightListProps>(
  function FlightList(
    {
      flights,
      duties,
      calledOut,
      onEditDuty,
      onDeleteDuty,
      isLoading,
      onEdit,
      onDeleted,
      onTopFlightChange,
      onScrollStart,
      topSpacerHeight = "0px",
      topGapPx = 0,
      topSpacerTransition,
      headerContent,
      selectedFlightId,
      emptyState,
      onScrollHome,
    },
    ref
  ) {
    const { preferences } = usePreferences();
    const newFlightPilotFlying = preferences.logging.newFlightPilotFlying;
    const zulu = preferences.display.useZuluTime ?? true;

    const scrollContainerRef = useRef<HTMLDivElement>(null);
    // "Home" for the logbook is TODAY, not the top: the top is the furthest
    // planned flight (design audit, Dec 2026). See `scrollHome`.
    const onScrollHomeRef = useRef(onScrollHome);
    useEffect(() => {
      onScrollHomeRef.current = onScrollHome;
    });
    useEffect(() => {
      const onHome = (e: Event) => {
        if (!onScrollHomeRef.current || e.target !== scrollContainerRef.current) return;
        e.preventDefault();
        onScrollHomeRef.current();
      };
      window.addEventListener(SCROLL_HOME_EVENT, onHome);
      return () => window.removeEventListener(SCROLL_HOME_EVENT, onHome);
    }, []);
    // The panels above push the list on a transform, not a height (see hook).
    const { spacerRef, pushedRef } = useFlipPush(topSpacerTransition !== "none", PANEL_MS, PANEL_EASE, EXIT_MS);
    const isExternalScrollRef = useRef(false);
    const lastDetectedFlightRef = useRef<string | null>(null);
    const [activeYearKey, setActiveYearKey] = useState<string | undefined>(undefined);
    const isFastScrollingRef = useRef(false);
    // Tracks the card currently being deleted + its measured height.
    // Cards below use a CSS translateY(-height) transition to shift up smoothly
    // without touching the virtualizer's ResizeObserver measurements (which would
    // cause the index-stale-size bug that makes cards B and C overlap).
    const [deletingInfo, setDeletingInfo] = useState<{ id: string; height: number } | null>(null);

    // Generate FastScroll items from flights (year-based)
    // Flights and (with the Duties toggle on) the roster's duties, one list.
    const rows = useMemo<LogbookRow[]>(() => buildLogbookRows(flights, duties ?? [], zulu), [flights, duties, zulu]);
    const fastScrollItems = useMemo(() => generateFlightYearItems(rows), [rows]);
    const hasYearRail = fastScrollItems.length > 1;

    // ONE row height, calibrated from the first card that lays out — every
    // flight card is the same height by construction (the two optional rows in
    // flight-card-body reserve their line), so nothing is measured after it.
    // See `useCalibratedRowHeight` for why per-row measuring kills a fling.
    const { rowHeight, heightChanged, measureRow, estimateSize } = useCalibratedRowHeight("logbook", 110);

    // Create virtualizer instance
    // STABLE: the virtualizer rebuilds every row's measurement whenever
    // `getItemKey` changes identity, and an inline arrow is a new one each
    // render — a full pass over the whole list per scroll-driven render.
    const getFlightKey = useCallback((index: number) => rows[index]?.key ?? `row-${index}`, [rows]);
    const rowVirtualizer = useVirtualizer({
      count: rows.length,
      getScrollElement: () => scrollContainerRef.current,
      // Sized from a ResizeObserver, not a synchronous read mid-commit (see
      // `observeRectAfterLayout`).
      observeElementRect: observeRectAfterLayout,
      scrollToFn: scrollAfterAttach,
      initialRect: viewportRect(),
      estimateSize,
      // Enough that a fast flick doesn't outrun the rendered window. Cheap now
      // that the rows aren't measured individually.
      overscan: 8,
      // Sizes are keyed per FLIGHT, not per index. Keyed by index they get
      // misattributed the moment the list changes — a delete or a re-sort
      // hands row N the height that belonged to whatever used to be there.
      getItemKey: getFlightKey,
    });

    useRemeasureOnCalibration(rowHeight, heightChanged, rowVirtualizer);

    // The logbook OPENS AT NOW: the next flight to fly at the top, what was
    // just flown beneath it, the rest of the roster a scroll up
    // (`logbookNowIndex`). Once per mount — the first time there are rows and
    // a calibrated height to place them by — and never over a selection, which
    // `revealFlight` brings into view itself. A programmatic scroll before the
    // pilot has touched the list, so there is no momentum to cancel.
    // Part of a logbook has no now: it waits for the rest.
    const partial = useWholeLogbook().whole === false;
    const openedAtNowRef = useRef(false);
    useEffect(() => {
      if (openedAtNowRef.current || partial || isLoading || rows.length === 0 || rowHeight <= 0) return;
      openedAtNowRef.current = true;
      // A selection the list holds; one it does not (a new duty being entered
      // when the app was reloaded) opened it on the far end of the roster.
      if (selectedFlightId && rows.some((r) => r.key === selectedFlightId)) return;
      const flightIndex = logbookNowIndex(flights, new Date().toISOString().slice(0, 10));
      const index = flightIndex <= 0 ? flightIndex : rows.findIndex((r) => r.key === flights[flightIndex].id);
      if (index <= 0) return;
      requestAnimationFrame(() => {
        isExternalScrollRef.current = true;
        rowVirtualizer.scrollToIndex(index, { align: "start", behavior: "auto" });
        window.setTimeout(() => {
          isExternalScrollRef.current = false;
          scrollContainerRef.current?.dispatchEvent(new Event("scroll"));
        }, 100);
      });
    }, [flights, rows, partial, isLoading, rowHeight, selectedFlightId, rowVirtualizer]);

    // Get virtual items
    const virtualItems = rowVirtualizer.getVirtualItems();

    // The handle, for its own methods to call one another.
    // The row at the top of the list as the scroll stands (`handleScroll`,
    // and the calendar as it opens through the handle's `topRow`).
    const findTopRow = useCallback((): TopRow | null => {
      if (rows.length === 0) return null;

      const visibleItems = rowVirtualizer.getVirtualItems();
      if (visibleItems.length === 0) return null;

      // The line the rows pass under — the chrome and any open panel — in the
      // rows' own coordinates: the scroll offset, less the gap the spacer
      // leaves above the first card (`topGapPx`), which is not covered.
      const line = (rowVirtualizer.scrollOffset ?? 0) - topGapPx;

      // The TOP row is the first one at least HALF on screen: its card's
      // midpoint at or below the line. It was the first row with any pixel
      // left showing, so a card all but gone under the calendar still named
      // the day — the calendar lit a date the reader could no longer see, and
      // switched only when the last sliver went. Half is where a reader stops
      // reading a card as "the one at the top"; in both directions the date
      // changes as the next card takes over that half.
      let topVisibleItem = visibleItems[visibleItems.length - 1];
      for (const item of visibleItems) {
        const cardMid = item.start + (item.size - ROW_GAP_PX) / 2;
        if (cardMid >= line) {
          topVisibleItem = item;
          break;
        }
      }

      const top = rows[topVisibleItem.index];
      return top ? { id: top.key, date: top.date } : null;
    }, [rows, rowVirtualizer, topGapPx]);

    const handle = useRef<FlightListRef | null>(null);
    useImperativeHandle(
      ref,
      () => (handle.current = {
        revealFlight: (flightId: string) => {
          const index = rows.findIndex((r) => r.key === flightId);
          const container = scrollContainerRef.current;
          if (index === -1 || !container) return false;
          // Rows are one fixed height, so whether it is on screen is arithmetic
          // on the virtualizer's own offsets — no row is measured.
          const item = rowVirtualizer.measurementsCache[index];
          if (item) {
            const top = item.start - container.scrollTop;
            const bottom = item.end - container.scrollTop;
            if (top >= 0 && bottom <= container.clientHeight) return true;
          }
          rowVirtualizer.scrollToIndex(index, { align: "center", behavior: "auto" });
          return true;
        },
        getScroll: () => scrollContainerRef.current?.scrollTop ?? 0,
        setScroll: (px) => {
          if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = px;
        },
        scrollToFlight: (flightId: string, instant?: boolean) => {
          const index = rows.findIndex((r) => r.key === flightId);
          if (index !== -1) {
            isExternalScrollRef.current = true;

            if (instant) {
              rowVirtualizer.scrollToIndex(index, { align: "start", behavior: "auto" });
              setTimeout(() => {
                isExternalScrollRef.current = false;
                scrollContainerRef.current?.dispatchEvent(new Event('scroll'));
              }, 100);
              return;
            }

            const container = scrollContainerRef.current;
            if (!container) return;

            // Capture current position, instant-jump to target, capture target, reset
            const startOffset = container.scrollTop;
            rowVirtualizer.scrollToIndex(index, { align: "start", behavior: "auto" });
            const targetOffset = container.scrollTop;
            container.scrollTop = startOffset;

            // Animate smoothly over fixed 300ms with ease-out cubic
            const duration = 300;
            const startTime = performance.now();
            const distance = targetOffset - startOffset;

            if (Math.abs(distance) < 1) {
              isExternalScrollRef.current = false;
              return;
            }

            const animate = (currentTime: number) => {
              const elapsed = currentTime - startTime;
              const progress = Math.min(elapsed / duration, 1);
              const eased = 1 - Math.pow(1 - progress, 3);
              container.scrollTop = startOffset + distance * eased;

              if (progress < 1) {
                requestAnimationFrame(animate);
              } else {
                isExternalScrollRef.current = false;
                container.dispatchEvent(new Event('scroll'));
              }
            };

            requestAnimationFrame(animate);
          }
        },
        scrollToFirst: (match) => {
          const row = rows.find((r) => match(r));
          if (!row) return false;
          handle.current?.scrollToFlight(row.key);
          return true;
        },
        absorbSpacerDelta: (delta: number) => {
          const container = scrollContainerRef.current;
          if (!container || !delta) return;
          // At the very top there is nothing to absorb — the rows are already
          // against the spacer, so shifting scrollTop would scroll the list
          // away from the top instead of holding it still.
          if (container.scrollTop <= 0) return;
          container.scrollTop += delta;
        },
        topRow: findTopRow,
      }),
      [rows, rowVirtualizer, findTopRow]
    );

    const handleScroll = useCallback(() => {
      if (isExternalScrollRef.current) return;
      // Note: onScrollStart is now triggered by touch events, not scroll events
      // This prevents programmatic/momentum scrolls from changing the sync source
      const topFlight = findTopRow();

      if (topFlight) {
        // Update active year for FastScroll (use ref to avoid stale closure)
        if (!isFastScrollingRef.current) {
          const date = parseDateLocal(topFlight.date);
          const newYearKey = date.getFullYear().toString();
          setActiveYearKey(newYearKey);
        }

        if (topFlight.id !== lastDetectedFlightRef.current) {
          lastDetectedFlightRef.current = topFlight.id;
          onTopFlightChange?.(topFlight);
        }
      }
    }, [findTopRow, onTopFlightChange]);

    // Handle user touch/interaction/wheel start on flight list
    const handleTouchStart = useCallback(() => {
      if (!isExternalScrollRef.current) {
        onScrollStart?.();
      }
    }, [onScrollStart]);

    const handleWheelStart = useCallback(() => {
      if (!isExternalScrollRef.current) {
        onScrollStart?.();
      }
    }, [onScrollStart]);


    useEffect(() => {
      const container = scrollContainerRef.current;
      if (!container) return;

      // One rAF-throttled listener, and nothing runs per raw scroll event: the
      // calendar sync is the only work the list owes a scroll.
      let ticking = false;
      const scrollHandler = () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
          handleScroll();
          ticking = false;
        });
      };

      container.addEventListener("scroll", scrollHandler, { passive: true });

      return () => {
        container.removeEventListener("scroll", scrollHandler);
      };
    }, [handleScroll]);

    const handleEdit = useCallback(
      (flight: FlightLog) => onEdit?.(flight),
      [onEdit]
    );
    const handleEditDuty = useCallback((entry: ScheduleEntry) => onEditDuty?.(entry), [onEditDuty]);
    const handleDeleteDuty = useCallback((entries: ScheduleEntry[]) => onDeleteDuty?.(entries), [onDeleteDuty]);

    const performDelete = useCallback(async (flight: FlightLog) => {
      // Measure the card's current rendered height from the outer wrapper div.
      // This height is used to shift cards below upward by the exact right amount.
      const outerEl = document.getElementById(`flight-${flight.id}`);
      const height = outerEl?.getBoundingClientRect().height ?? 104;

      // Declaratively trigger two simultaneous CSS animations:
      // 1. The deleting card fades + slides left (matched by isDeleting below).
      // 2. Cards below shift up by `height` px (matched by isBelow below).
      // The virtualizer's ResizeObserver is never involved — no measured heights
      // change — so sizesRef[N] stays correct and the B/C overlap bug cannot occur.
      setDeletingInfo({ id: flight.id, height });

      // Wait for CSS transitions to complete (longest is 200ms shift-up).
      await new Promise((resolve) => setTimeout(resolve, 200));

      // Clear animation state and remove from SWR cache. React 18 batches these
      // into a single render: deletingIndex becomes -1 → isBelow becomes false for
      // all cards → shift divs remove their translateY(-height). At the same time
      // the virtualizer recalculates new_start[B] = old_start[B] - height.
      // Net position: translateY(new_start) + translateY(0) = translateY(old_start - height).
      // This is exactly where the CSS animation left the cards → no jump.
      setDeletingInfo(null);
      mutate(
        CACHE_KEYS.flights,
        (prev: FlightLog[] | undefined) => prev?.filter((f) => f.id !== flight.id),
        { revalidate: false }
      );
      await deleteFlight(flight.id);
      if (navigator.onLine) syncService.fullSync();
      onDeleted?.(flight.id);
      showUndoToast(`${flight.flightNumber || "Flight"} deleted`, async () => {
        await restoreFlight(flight.id);
        await mutate(CACHE_KEYS.flights);
        if (navigator.onLine) syncService.fullSync();
        void mutate(CACHE_KEYS.stats, undefined, { revalidate: true });
      });
    }, [onDeleted]);

    const handleToggleLock = useCallback(async (flight: FlightLog) => {
      const { updateFlight } = await import("@/lib/db");
      // Optimistic: flip lock state in SWR cache immediately.
      mutate(
        CACHE_KEYS.flights,
        (prev: FlightLog[] | undefined) =>
          prev?.map((f) => (f.id === flight.id ? { ...f, isLocked: !f.isLocked } : f)),
        { revalidate: false }
      );
      await updateFlight(flight.id, { isLocked: !flight.isLocked });
    }, []);

    // ─── The press-and-hold context preview ───
    // A LOOK at one row without leaving your place in the list, and the one
    // home of the card's actions beyond Delete and Briefing.
    const [preview, setPreview] = useState<{ flight: FlightLog; at: PreviewAnchor } | null>(null);
    const handleHold = useCallback((flight: FlightLog, at: PreviewAnchor) => {
      // Any open swipe panel would sit under the overlay; close it first.
      window.dispatchEvent(new CustomEvent("swipe-card-close-others", { detail: null }));
      haptic("tap");
      setPreview({ flight, at });
    }, []);

    const router = useRouter();
    const handleBriefing = useCallback(
      (flight: FlightLog) => {
        setNextPageTransition("push")
        router.push(`/briefing?id=${encodeURIComponent(flightBriefingId(flight))}`)
      },
      [router],
    );

    const codes = useAirportCode();
    // The context preview's actions.
    const handleQuickAction = useCallback(
      async (action: FlightQuickAction, source: FlightLog) => {
        if (action === "lock") {
          await handleToggleLock(source);
          return;
        }
        if (action === "share") {
          const { shareFlight } = await import("@/lib/utils/share-flight");
          const done = await shareFlight(source, codes);
          if (done === "copied") showToast("Flight copied");
          if (done === "failed") showToast("Couldn't share this flight");
          return;
        }
        const { addFlight } = await import("@/lib/db");
        const created = await addFlight(
          deriveFlight(source, action as DeriveKind, { pilotFlying: newFlightPilotFlying })
        );
        // Placed by the shared comparator, never prepended — see flight-sort.
        mutate(
          CACHE_KEYS.flights,
          (prev: FlightLog[] | undefined) => insertFlightSorted(prev ?? [], created),
          { revalidate: false }
        );
        primeFlightCache(created);
        onEdit?.(created);
        // The missing sector: what the aeroplane flies after the leg this one
        // follows fills the new leg's blanks (number, far end, times).
        if (action === "next-leg" || action === "return-trip") {
          void import("@/lib/utils/seed-derived-leg")
            .then(({ seedDerivedLeg }) => seedDerivedLeg(created, source))
            .then((seeded) => {
              if (seeded) mutate(CACHE_KEYS.flights);
            })
            .catch(() => {});
        }
      },
      [handleToggleLock, onEdit, newFlightPilotFlying, codes]
    );

    // FastScroll selection handler (year-based) with instant scrolling
    const handleFastScrollSelect = useCallback(
      (year: string) => {
        const index = getFirstFlightIndexForYear(rows, year);
        if (index !== -1) {
          isExternalScrollRef.current = true;
          isFastScrollingRef.current = true;
          setActiveYearKey(year);
          rowVirtualizer.scrollToIndex(index, {
            align: "start",
            behavior: "auto", // Use "auto" for instant scroll during fast scroll
          });

          // Notify parent for calendar sync
          onScrollStart?.();
          onTopFlightChange?.({ id: rows[index].key, date: rows[index].date });

          setTimeout(() => {
            isExternalScrollRef.current = false;
          }, 100);
        }
      },
      [rows, rowVirtualizer, onScrollStart, onTopFlightChange]
    );

    const handleFastScrollStart = useCallback(() => {
      isFastScrollingRef.current = true;
    }, []);

    const handleFastScrollEnd = useCallback(() => {
      // Delay resetting to allow final scroll position to settle
      setTimeout(() => {
        isFastScrollingRef.current = false;
      }, 100);
    }, []);

    if (isLoading) {
      // The same top spacer and gutter as the list itself: without them the
      // skeleton sat under the header and the cards jumped down ~60px the
      // moment the flights arrived.
      return (
        <div className="h-full overflow-y-auto overscroll-contain scrollbar-hide">
          <div style={{ height: topSpacerHeight }} />
          <div className="px-panel pt-1 space-y-1">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="bg-card py-0 gap-0">
              <CardContent className="p-4">
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-4 w-16" />
                    <Skeleton className="h-4 w-24" />
                  </div>
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-6 w-12" />
                    <Skeleton className="h-px w-20" />
                    <Skeleton className="h-6 w-12" />
                  </div>
                  <div className="flex gap-2">
                    <Skeleton className="h-5 w-16 rounded-full" />
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
          </div>
        </div>
      );
    }

    if (rows.length === 0) {
      return (
        <>
          <div
            ref={scrollContainerRef}
            data-flight-scroller
            data-elastic
            className="h-full overflow-y-auto overscroll-contain"
            style={{ overflowAnchor: "none" }}
            onTouchStart={handleTouchStart}
            onMouseDown={handleTouchStart}
            onWheel={handleWheelStart}
          >
            <div style={{ height: topSpacerHeight }} />
            {headerContent}
            <div className="px-panel">
              {emptyState}
            </div>
          </div>
        </>
      );
    }

    return (
      <>
        <div className="relative h-full flex">
          {/* Main scrollable container */}
          <div
            ref={scrollContainerRef}
            data-flight-scroller
            data-elastic
            // scrollbar-hide + ScrollIndicator: the native overlay indicator
            // spans from the screen edge over the status bar; the inset
            // replacement starts below the action buttons, like native.
            className="h-full overflow-y-auto flex-1 overscroll-contain scrollbar-hide"
            // `overflow-anchor: none` is load-bearing. When the spacer above
            // the viewport grows (the calendar opening), the browser's scroll
            // ANCHORING compensates by bumping scrollTop the same amount, so
            // the list appears not to move at all — and the adjustment it
            // makes is reported as a downward scroll, which is what hid the
            // nav pill. Anchoring off, the added height simply pushes the
            // content down, at any scroll position.
            style={{ contain: "strict", overflowAnchor: "none" }}
            onTouchStart={handleTouchStart}
            onMouseDown={handleTouchStart}
            onWheel={handleWheelStart}
          >
            <ScrollIndicator />
            {/* Top spacer: the floating chrome, plus the calendar when open.
                It takes its new height in ONE layout; the content under it is
                slid there on a transform (useFlipPush), so the rows are never
                re-laid out or repainted while the panels push them. */}
            <div ref={spacerRef} style={{ height: topSpacerHeight }} />

            <div ref={pushedRef}>
            {headerContent}

            {/* Virtual list container */}
            <div
              className={hasYearRail ? RAIL_CLEAR_CLASS : undefined}
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: "100%",
                position: "relative",
              }}
            >
              {(() => {
                // Index of the card currently animating out. Computed once here
                // (not inside the map) to avoid redundant findIndex calls per item.
                const deletingIndex = deletingInfo
                  ? rows.findIndex((r) => r.key === deletingInfo.id)
                  : -1;
                return virtualItems.map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  const isDeleting = deletingInfo?.id === row.key;
                  // Cards strictly below the deleting card shift upward via CSS.
                  const isBelow = deletingIndex !== -1 && virtualRow.index > deletingIndex;
                  return (
                    <div
                      key={row.key}
                      id={`flight-${row.key}`}
                      data-tile-row
                      data-first={virtualRow.index === 0 || undefined}
                      data-last={virtualRow.index === rows.length - 1 || undefined}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                      data-index={virtualRow.index}
                      ref={measureRow}
                    >
                      {/* Shift div: slides cards below the deleting card upward
                          using a CSS translateY transition. This keeps the
                          virtualizer's ResizeObserver measurements untouched —
                          only layout height changes trigger remeasure, not CSS
                          transforms. Avoids the stale sizesRef[N]=0 overlap bug. */}
                      <div
                        style={isBelow ? {
                          transform: `translateY(-${deletingInfo!.height}px)`,
                          transition: "transform 200ms ease-out",
                        } : undefined}
                      >
                        {/* Content wrapper: padding + fade-out for the deleting card */}
                        <div
                          style={{
                            // Horizontal = the shared --panel-gutter, so the
                            // logbook's cards line up with the detail panel
                            // and the sidebar. The bottom is this list's
                            // per-row gap (its spacer subtracts it).
                            padding: `0 var(--panel-gutter) ${ROW_GAP_PX}px`,
                            ...(isDeleting && {
                              opacity: 0,
                              transform: "translateX(-40px)",
                              transition: "opacity 150ms ease-out, transform 150ms ease-out",
                              pointerEvents: "none",
                            }),
                          }}
                        >
                          {row.kind === "flight" ? (
                            <SwipeableFlightCard
                              flight={row.flight}
                              onEdit={handleEdit}
                              onDelete={performDelete}
                              onHold={handleHold}
                              onBriefing={handleBriefing}
                              isSelected={selectedFlightId === row.key}
                              isPreviewing={preview?.flight.id === row.key}
                              displayPrefs={preferences.display}
                            />
                          ) : (
                            <SwipeableDutyCard
                              row={row}
                              calledOutAt={calledOut?.get(row.entry.id) ?? null}
                              onEdit={handleEditDuty}
                              onDelete={handleDeleteDuty}
                              isSelected={selectedFlightId === row.key}
                              displayPrefs={preferences.display}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>

            {/* Bottom padding — minus the trailing gap every row wrapper
                already carries, so the LAST card's edge rests on the same
                line as the sidebar's lower end and the other panels' last
                rows (they end flush with their spacers; this list doesn't) */}
            <div style={{ height: `calc(var(--chrome-bottom) - ${ROW_GAP_PX}px)` }} />
            </div>
          </div>

          {/* FastScroll rail (year-based navigation) - positioned in visible area below calendar/header */}
          {hasYearRail && (
            <div
              className="absolute right-0 bottom-0 z-40 flex items-center pointer-events-none"
              style={{ top: topSpacerHeight }}
            >
              <div className="pointer-events-auto">
                <FastScroll
                  items={fastScrollItems}
                  activeKey={activeYearKey}
                  onSelect={handleFastScrollSelect}
                  onScrollStart={handleFastScrollStart}
                  onScrollEnd={handleFastScrollEnd}
                  indicatorPosition="left"
                  className="py-8"
                  // Clear of the screen's edge: the active year is bold and
                  // scaled 1.25, and at the edge "'26" was cut off.
                  railClassName="pl-0 pr-1.5"
                />
              </div>
            </div>
          )}
        </div>

        {preview && (
          <FlightContextPreview
            flight={preview.flight}
            anchor={preview.at}
            displayPrefs={preferences.display}
            onSelect={(a) => handleQuickAction(a, preview.flight)}
            onClose={() => setPreview(null)}
            railClear={hasYearRail}
          />
        )}
      </>
    );
  }
);
