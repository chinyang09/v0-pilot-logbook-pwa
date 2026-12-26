/**
 * Putting an accepted duty on the roster — the writes behind
 * `roster/accepted-duty.ts`: the new duties first, then the ones they take the
 * place of to the Bin, so stopped between the two nothing has been lost.
 * Hands back its undo.
 */

import {
  addFlight,
  addScheduleEntry,
  deleteFlight,
  deleteScheduleEntry,
  getAirportByIcao,
  purgeScheduleEntry,
  restoreFlight,
  restoreScheduleEntry,
  userDb,
} from "@/lib/db"
import { discardUntouchedFlight, isLiveFlight } from "@/lib/db/stores/user/flights.store"
import { getAirportTimeInfo } from "@/lib/db/stores/reference/airports.store"
import { refreshAllData } from "@/hooks/data/use-db"
import { newFlightOn } from "@/lib/utils/new-flight"
import { sectorFields, type AcceptedSector } from "@/lib/utils/roster/accepted-duty"
import type { CheckTimesOn } from "@/lib/utils/roster/duty-times"
import type { FlightLog } from "@/types/entities/flight.types"
import type { ScheduleEntry, ScheduleEntryCreate } from "@/types/entities/roster.types"

export interface AcceptedDuties {
  /** `runsOn`: more sectors on a duty already reported for. */
  flights: { sectors: AcceptedSector[]; reportMs: number; runsOn?: boolean }[]
  entries: ScheduleEntryCreate[]
  replaced: { flightIds: string[]; entryIds: string[] }
  timesOn: CheckTimesOn
}

/** A rostered flight nobody has flown, signed or locked: it may give way to another duty. */
const maySwap = (f: FlightLog | undefined): f is FlightLog => !!f && isLiveFlight(f) && !f.outTime && !f.inTime && !f.signature && !f.isLocked

/** Null when a duty it replaces has been flown, signed or locked meanwhile: nothing is written. */
export async function addToRoster({ flights, entries, replaced, timesOn }: AcceptedDuties): Promise<{ undo: () => Promise<void> } | null> {
  const outgoing = (await userDb.flights.bulkGet(replaced.flightIds)).filter((f) => f && isLiveFlight(f))
  if (outgoing.some((f) => !maySwap(f))) return null

  const place = async (icao: string, atMs: number) => {
    const a = await getAirportByIcao(icao)
    return { icao, iata: a?.iata ?? "", timezone: a?.tz ? getAirportTimeInfo(a.tz, new Date(atMs)).offset : 0 }
  }
  const made: FlightLog[] = []
  const added: ScheduleEntry[] = []
  const undo = async () => {
    for (const f of outgoing) await restoreFlight(f!.id)
    for (const id of replaced.entryIds) await restoreScheduleEntry(id)
    // Only as it was made: one the pilot has put anything on is theirs.
    for (const f of made) await discardUntouchedFlight(f)
    for (const e of added) await purgeScheduleEntry(e.id)
    await refreshAllData()
  }
  try {
    for (const duty of flights) {
      const fields = sectorFields(duty.sectors, duty.reportMs, timesOn, duty.runsOn)
      for (let i = 0; i < duty.sectors.length; i++) {
        const s = duty.sectors[i]
        const [from, to] = [await place(s.from, s.outMs), await place(s.to, s.inMs)]
        made.push(
          await addFlight({
            ...(await newFlightOn(fields[i].date)),
            ...fields[i],
            departureIcao: from.icao,
            departureIata: from.iata,
            departureTimezone: from.timezone,
            arrivalIcao: to.icao,
            arrivalIata: to.iata,
            arrivalTimezone: to.timezone,
          }),
        )
      }
    }
    for (const e of entries) added.push(await addScheduleEntry(e))
    for (const f of outgoing) await deleteFlight(f!.id)
    for (const id of replaced.entryIds) await deleteScheduleEntry(id)
  } catch (err) {
    await undo().catch(() => {})
    throw err
  }
  await refreshAllData()
  return { undo }
}
