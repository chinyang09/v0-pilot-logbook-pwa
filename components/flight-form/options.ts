/** The form's short lists and fixed words. */

import { getAirportTimeInfo, type FlightLog } from "@/lib/db";
import { roleLabel, PILOT_ROLES } from "@/lib/utils/logbook-rules";
import type { MenuOption } from "@/components/ui/option-menu";

/** Only on this screen still: typed on, or left by, it is tried again. */
export const NOT_SAVED = "Couldn’t save this flight";
/** How long after a sector begins the photo row stays on its form. */
export const PHOTO_ROW_DAYS = 14;

/** Hours east of UTC for a zone at an instant (now where the flight has no date yet). */
export const offsetOn = (tz: string, atMs: number | null) => getAirportTimeInfo(tz, new Date(atMs ?? Date.now())).offset;

/** Fields only ever written straight to the database, by the pickers. */
/** The seat a pilot can log, named by the logbook rules they log under. */
export const PILOT_ROLE_OPTIONS = (authority: Parameters<typeof roleLabel>[1]): Array<MenuOption<FlightLog["pilotRole"]>> =>
  PILOT_ROLES.map((role) => ({ value: role, label: roleLabel(role, authority) }));

/** Where a simulator session is taken to be: its record names no place. */

const APPROACH_TYPES = ["ILS", "LOC", "VOR", "NDB", "RNAV", "RNP", "GLS", "Visual", "Circling"];

/**
 * The approach types offered — plus the record's own, when an import wrote one
 * the list does not carry (LogTen writes "VISUAL"). Left out, the picker would
 * show nothing chosen, and the first tap would rewrite the stored type.
 */
export function approachTypeOptions(current: string): Array<MenuOption<string>> {
  const types = APPROACH_TYPES.includes(current) || !current ? APPROACH_TYPES : [...APPROACH_TYPES, current];
  return types.map((t) => ({ value: t, label: t }));
}

/** The counts of a flight, in the order they are read. `pins`: worked out by the app until set by hand. */
export const COUNT_ROWS = [
  { field: "dayTakeoffs", label: "Day Takeoffs", pins: true },
  { field: "dayLandings", label: "Day Landings", pins: true },
  { field: "nightTakeoffs", label: "Night Takeoffs", pins: true },
  { field: "nightLandings", label: "Night Landings", pins: true },
  { field: "autolands", label: "Autolands", pins: false },
  { field: "holds", label: "Holds", pins: false },
] as const;
