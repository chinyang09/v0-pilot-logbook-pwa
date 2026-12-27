/**
 * Whether a flight open in its form still stands on what its row was worked
 * out from. While it does, the form shows the row's OWN hours and counts.
 *
 * The form worked them out afresh on opening and wrote nothing, so it showed
 * figures the logbook does not hold: with IFR's rule since turned on, a flight
 * the captain had signed read IFR 4:27 on the form and 0:00 in the totals and
 * the export (27 Dec 2026). Change a time, an airport, the crew or who flew, and
 * it is worked out by today's rules, and written with the change. PURE.
 */

import { sameValue } from "@/lib/sync/changes"
import type { FlightLog } from "@/types/entities/flight.types"

/** What the hours and the counts are worked out from. */
const WORKED_FROM = [
  "date", "outTime", "offTime", "onTime", "inTime", "flightNumber",
  "departureIcao", "departureIata", "arrivalIcao", "arrivalIata",
  "aircraftType", "pilotFlying", "pilotRole", "picName", "sicName", "additionalCrew",
  "entryType", "isSimulator",
] as const satisfies readonly (keyof FlightLog)[]

type Pins = FlightLog["manualOverrides"] | undefined
const pinned = (p: Pins) => Object.entries(p ?? {}).filter(([, on]) => on).map(([k]) => k).sort()

/** `blockTime`: what its OUT and IN come to. A row that holds another was never worked out, and is not taken as it stands. */
export function asLogged(form: Partial<FlightLog>, pins: Pins, row: Partial<FlightLog>, blockTime: string): boolean {
  if (form.id !== row.id || (row.blockTime || "00:00") !== blockTime) return false
  const [mine, its] = [pinned(pins), pinned(row.manualOverrides)]
  if (mine.join() !== its.join()) return false
  return [...WORKED_FROM, ...(mine as (keyof FlightLog)[])].every((k) => sameValue(form[k], row[k]))
}
