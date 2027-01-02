/** Which flights open as a page to read (`flight-reading.tsx`), not as the form. */
import type { FlightLog } from "@/lib/db";
import { getEntryType } from "@/lib/utils/entry-type";
import { isLoggedFlight } from "@/lib/utils/flight-calculations";

const DAY_MS = 86_400_000;
/** Days after its own in which a flight is still being finished: PF, the approach, a time put right. */
export const FINISHING_DAYS = 3;

/**
 * Signed, locked, or flown more than `FINISHING_DAYS` ago. Not one just put in:
 * a paper logbook typed in today holds flights of any date.
 */
export function readsFirst(flight: Partial<FlightLog>, nowMs = Date.now()): boolean {
  if (!flight.id || !flight.date || getEntryType(flight) !== "flight" || !isLoggedFlight(flight as FlightLog)) return false;
  if (flight.signature || flight.isLocked) return true;
  if (flight.createdAt && nowMs - flight.createdAt < DAY_MS) return false;
  return Date.parse(`${flight.date}T00:00:00Z`) + (FINISHING_DAYS + 1) * DAY_MS <= nowMs;
}

/** The flight a picker was opened from: on a phone the form is mounted afresh when it comes back, and is still the form. */
let picking: string | null = null;
export const pickingFor = (id: string | null) => {
  picking = id;
};
export const isPickingFor = (id: string | undefined): boolean => !!id && picking === id;
