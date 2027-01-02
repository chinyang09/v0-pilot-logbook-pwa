/** The last copy seen of each flight, so a form opens on it at once; and which fields the form fills in by itself. */

import { prefetchAirports } from "@/hooks/data";
import type { FlightLog } from "@/lib/db";
import { BLOCK_FOLLOWING_FIELDS } from "@/lib/utils/flight-calculations";

export const PICKER_FIELDS: ReadonlySet<string> = new Set([
  "aircraftReg", "aircraftType",
  "departureIcao", "departureIata", "arrivalIcao", "arrivalIata",
  "picId", "picName", "sicId", "sicName",
]);

// Caches the last-known data for each flight at module scope so the form can
// seed its initial state synchronously when it re-mounts (e.g. when switching
// back to the logbook from another section). Without this, the form mounts with
// empty data while useLiveQuery resolves asynchronously, briefly showing blank
// times before snapping to the real values. Cleared when the PWA is closed.
export const flightDataCache = new Map<string, FlightLog>();

/**
 * Fields the form fills in by itself on opening a flight — a difference in one
 * of them is not an edit (`settledBaseline`). An hour the pilot enters by hand
 * is told by its pin (`manualOverrides`), which is not on this list.
 */
export const LOGGED_FIGURES = [
  "blockTime", "flightTime", "nightTime", "dayTime",
  "dayTakeoffs", "nightTakeoffs", "dayLandings", "nightLandings",
  ...BLOCK_FOLLOWING_FIELDS,
] as const;
export const FORM_DERIVED_FIELDS: ReadonlySet<string> = new Set([
  ...LOGGED_FIGURES,
  "departureIata", "arrivalIata", "departureTimezone", "arrivalTimezone",
]);

/**
 * Two copies of a flight from the same write of its row: the list's copy and
 * the one the form's query reads. Every write moves `updatedAt` (a pull writes
 * the server's), so equal stamps are equal rows.
 */
export function sameWrite(a: Partial<FlightLog>, b: Partial<FlightLog>): boolean {
  return (
    a.id === b.id &&
    a.updatedAt === b.updatedAt &&
    a.serverSeq === b.serverSeq &&
    a.syncStatus === b.syncStatus &&
    a.deletedAt === b.deletedAt
  );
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
