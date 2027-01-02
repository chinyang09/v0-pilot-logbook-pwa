/** How far down the form is read, kept from flight to flight, and the title that stands in the bar over it. */
import { useFlightDay } from "@/hooks/use-flight-day";
import { useFlatGround } from "@/lib/layout/flat-ground";
import type React from "react";
import { useRef, useCallback, useMemo, useLayoutEffect } from "react";
import { formatDay } from "@/lib/utils/date";
import { useCollapsingTitle } from "@/hooks/use-collapsing-title";
import { DETAIL_TITLE_KEY } from "@/lib/layout/header-title";
import type { FlightLog } from "@/lib/db";
import { getEntryType } from "@/lib/utils/entry-type";
import type { DisplayPreferences } from "@/types/db/stores.types";
import { getAirportDisplayCode } from "@/lib/utils/airport-display";
import { FRESH_FLIGHT_MS, SCROLL_STORAGE_KEY } from "@/components/flight-form/depth";
import type { FormRecord } from "@/components/flight-form/use-form-record";

/** What the bar calls the flight: its number and route, a session by its name. */
function formTitle(
  formData: Partial<FlightLog>,
  airportPref: DisplayPreferences["airportIdentifier"],
  flightDay: ReturnType<typeof useFlightDay>,
): string {
  if (getEntryType(formData) === "simulator") {
    return [formData.simSessionCode || "Simulator", formData.date ? formatDay(flightDay(formData), { weekday: false }) : ""].filter(Boolean).join(" · ");
  }
  // One code an airport in the bar, whichever the pilot reads: both would not fit.
  const titleCode = (icao?: string, iata?: string) => getAirportDisplayCode(icao, iata, airportPref === "iata" ? "iata" : "icao");
  const route =
    formData.departureIcao && formData.arrivalIcao
      ? `${titleCode(formData.departureIcao, formData.departureIata)}–${titleCode(formData.arrivalIcao, formData.arrivalIata)}`
      : titleCode(formData.departureIcao || formData.arrivalIcao, formData.departureIata || formData.arrivalIata);
  return (
    [formData.flightNumber, route].filter(Boolean).join(" · ") ||
    (formData.date ? formatDay(flightDay(formData), { weekday: false }) : "Flight")
  );
}

export function useFormScroll(
  { resolvedFlight, liveFlight, cachedFlight, formData, reads }: FormRecord,
  {
    scrollContainerRef,
    flightIdProp,
    editingFlight,
    airportPref,
  }: {
    scrollContainerRef: React.RefObject<HTMLDivElement | null>;
    flightIdProp?: string;
    editingFlight?: FlightLog | null;
    airportPref: DisplayPreferences["airportIdentifier"];
  },
) {
  const flightDay = useFlightDay();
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
  }, [scrollContainerRef, scrollFlightId]);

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
  const headerTitle = useMemo(() => formTitle(formData, airportPref, flightDay), [formData, airportPref, flightDay]);
  // A flight that is not on this device, or is in the Bin, says so. Only once
  // the query has ANSWERED (null), and never over a draft.
  const missing = !editingFlight && !!flightIdProp && liveFlight === null;
  const binned = !editingFlight && liveFlight != null && liveFlight.deletedAt != null;
  // With no flight on show the bar names none and offers no camera.
  const drawn = !missing && !binned && (!flightIdProp || !!resolvedFlight || !!formData.id);
  useFlatGround("detail");
  const {
    titleRef: identityEndRef,
    spacerRef: titleSpacerRef,
    onScroll: onScrollTitle,
  } = useCollapsingTitle<HTMLDivElement>(DETAIL_TITLE_KEY, drawn ? headerTitle : undefined, scrollContainerRef, "shown");
  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLElement>) => {
      // How far down the FORM is read: the page to read has no such depth.
      if (!reads) handleScrollSave();
      onScrollTitle(e);
    },
    [handleScrollSave, onScrollTitle, reads]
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
    if (reads || isFreshFlight()) return;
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
    if (switched && (reads || isFreshFlight()) && scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
    // `isFreshFlight` reads the flight being switched TO.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollFlightId]);

  return { missing, binned, drawn, identityEndRef, titleSpacerRef, handleScroll, saveScrollPosition };
}
