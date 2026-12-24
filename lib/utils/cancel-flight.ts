/**
 * Recording a flight cancelled after the report — the writes behind
 * `cancelled-duty.ts`: the duty onto the roster, then the sectors to the Bin.
 * Hands back its undo.
 */

import { addScheduleEntry, deleteFlight, purgeScheduleEntry, restoreFlight, userDb } from "@/lib/db"
import { refreshAllData } from "@/hooks/data/use-db"
import { canCancel } from "@/lib/utils/cancelled-duty"
import type { ScheduleEntryCreate } from "@/types/entities/roster.types"

/** Null when a sector may no longer be cancelled (it has gone, or it is signed or locked). */
export async function cancelFlights(ids: readonly string[], entry: ScheduleEntryCreate): Promise<{ undo: () => Promise<void> } | null> {
  const rows = await userDb.flights.bulkGet([...ids])
  if (rows.length === 0 || rows.some((f) => !f || !canCancel(f))) return null
  // The duty first: stopped between the two, the hours are there and the flight still says it has not flown.
  const made = await addScheduleEntry(entry)
  for (const id of ids) await deleteFlight(id)
  await refreshAllData()
  return {
    undo: async () => {
      for (const id of ids) await restoreFlight(id)
      await purgeScheduleEntry(made.id)
      await refreshAllData()
    },
  }
}
