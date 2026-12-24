import { DEFAULT_HOME_BASE } from "@/lib/utils/roster/days-off"
import { stationLocal } from "@/lib/utils/station-local"
import type { FlightBrief } from "./model"

/** The home base's offset: a standby is served there (`DEFAULT_HOME_BASE`, Changi). */
const HOME_OFFSET = 8

/**
 * The report on the clock of the airport the duty starts from, with its day
 * there ("0815 at ROAH · Sun, 24 Jan") — null where the pilot's own clock
 * already reads it.
 */
export function reportLocal(brief: FlightBrief, ms: number): string | null {
  const leg = brief.duty.legs[0]
  if (!leg) return null
  const home = DEFAULT_HOME_BASE.includes((leg.departureIcao || leg.departureIata || "").toUpperCase())
  const offsetHours = leg.departureTimezone ?? (home ? HOME_OFFSET : null)
  if (offsetHours === null || !leg.departureIcao) return null
  return stationLocal(ms, { offsetHours, code: brief.code(leg.departureIcao, leg.departureIata), home }, brief.display)
}

/** The same for a standby or a day at base. */
export const homeLocal = (brief: FlightBrief, ms: number): string | null =>
  stationLocal(ms, { offsetHours: HOME_OFFSET, code: DEFAULT_HOME_BASE[0], home: true }, brief.display)
