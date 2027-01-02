/** What a flight number's Lookup says: what it found, and what it kept of the pilot's. */

import type { ShownClock } from "@/lib/utils/shown-time";
import { formatInstant } from "@/lib/utils/tz-format";
import { formatDay } from "@/lib/utils/date";
import type { DisplayPreferences } from "@/types/db/stores.types";
import { normalizeFlightNumber, type FlightSuggestion } from "@/lib/lookup/flight-suggest";
import { type LookupOwned, withAirlinePrefix, type SeedField } from "@/lib/utils/flight-seed";
import { getAirportDisplayCode } from "@/lib/utils/airport-display";
import type { FlightLookupState } from "@/hooks/use-flight-suggestion";

export const EMPTY_OWNED: LookupOwned = {};

/** Two spellings of one flight number — "288" with the airline, "TR0288", "TR288". */
export function sameFlightNumber(a: string | undefined, b: string | undefined, airline: string | null): boolean {
  const norm = (n: string | undefined) => normalizeFlightNumber(withAirlinePrefix(n || "", airline));
  return !!a && !!b && norm(a) === norm(b);
}

/**
 * What a lookup found, in one line: "Scheduled SIN → KIX · 02:25Z–08:55Z ·
 * 9V-TNF", or "Usual times (6 Nov) SIN → KIX · 02:25Z–08:55Z" for a date past
 * the published schedule — the times are that day's, moved onto this one.
 */
export function lookupSummary(
  state: FlightLookupState,
  airportPref: DisplayPreferences["airportIdentifier"],
  display: ShownClock
): string[] {
  const day = formatDay(state.date);
  if (state.status === "loading") return [`Looking up ${state.number}…`];
  if (state.status === "missing") return [`No ${state.number} found on ${day}`, "it may not operate that day"];
  if (state.status === "failed") return ["The lookup is unavailable right now", "try again later"];
  const s = state.suggestion;
  const code = (a: FlightSuggestion["origin"]) => (a ? getAirportDisplayCode(a.icao, a.iata, airportPref) : "?");
  const clock = (iso: string | null) => (iso ? formatInstant(Date.parse(iso), display) : "");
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
export function conflictLabels(fields: SeedField[]): string[] {
  return CONFLICT_ROWS.filter(([, of]) => of.some((f) => fields.includes(f))).map(([label]) => label);
}
