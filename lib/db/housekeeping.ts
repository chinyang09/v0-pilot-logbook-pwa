/**
 * What the app lets go of, once a launch and after the pull (`SyncProvider`).
 *
 * Every window here used to be swept by the page that shows it, so a pilot who
 * never opened the Bin kept every deleted flight for good, on every device
 * (two of the owner's were past their 30 days, Dec 2026), and accepted
 * comparisons and handled notes were never cleared at all.
 *
 * | what | kept |
 * |---|---|
 * | the Bin | 30 days |
 * | a company figure accepted, a note handled | 90 days |
 * | a briefing package | 90 days, and the newest on each route for good |
 *
 * Each is a purge the other devices pull; one that fails is only logged.
 */

import { purgeExpiredDeletedAircraftReferences } from "./stores/reference/aircraft.store"
import { purgeExpiredBriefings } from "./stores/user/briefings.store"
import { purgeExpiredDeletedPersonnel } from "./stores/user/crew.store"
import { purgeExpiredDeletedCurrency } from "./stores/user/currencies.store"
import { purgeExpiredAcceptedDiscrepancies, purgeHandledNotes } from "./stores/user/discrepancies.store"
import { purgeExpiredDeletedFlights } from "./stores/user/flights.store"
import { purgeExpiredDeletedScheduleEntries } from "./stores/user/schedule.store"

const SWEEPS: ReadonlyArray<[string, () => Promise<number>]> = [
  ["flights in the Bin", purgeExpiredDeletedFlights],
  ["crew in the Bin", purgeExpiredDeletedPersonnel],
  ["currencies in the Bin", purgeExpiredDeletedCurrency],
  ["duties in the Bin", purgeExpiredDeletedScheduleEntries],
  ["aircraft in the Bin", purgeExpiredDeletedAircraftReferences],
  ["accepted comparisons", purgeExpiredAcceptedDiscrepancies],
  ["handled notes", purgeHandledNotes],
  ["old briefings", purgeExpiredBriefings],
]

/** Returns how many records went. */
export async function letGoOfExpired(): Promise<number> {
  let gone = 0
  for (const [what, sweep] of SWEEPS) {
    try {
      const n = await sweep()
      if (n > 0) console.warn(`[App] cleared ${n} ${what} past their time`)
      gone += n
    } catch (error) {
      console.error(`[App] clearing ${what} failed:`, error)
    }
  }
  return gone
}
