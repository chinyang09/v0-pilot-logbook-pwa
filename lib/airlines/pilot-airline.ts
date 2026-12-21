/**
 * The pilot's airline designator for an IMPORT, outside React — what
 * `useAirlineCode` answers on screen: Settings › Logging › Airline when set,
 * else the company on the pilot's own crew card through the airline list.
 *
 * A report's bare flight number ("288") takes it. It used to take "TR"
 * whoever the pilot flew for (Muse audit, Dec 2026). The schedule report
 * this importer reads is the crew system's own format, so where neither the
 * setting nor the card names an airline, `REPORT_FORMAT_AIRLINE` — the
 * airline that format is written for — still stands in.
 */

import { loadAirlines, resolveAirline } from "@/lib/airlines/airlines"

/** The airline whose crew-system reports the schedule importer reads. */
export const REPORT_FORMAT_AIRLINE = "TR"

const DESIGNATOR = /^[A-Z0-9]{2}$/

/** The designator itself, or null: the setting first, then the company on the card. */
export async function resolvePilotAirline(
  loggingAirline: string | null | undefined,
  organization: string | null | undefined,
): Promise<string | null> {
  const set = loggingAirline?.trim().toUpperCase()
  if (set && DESIGNATOR.test(set)) return set
  const company = organization?.trim()
  if (!company) return null
  try {
    const rows = await loadAirlines()
    return resolveAirline(rows, company)?.iata || null
  } catch {
    return null
  }
}
