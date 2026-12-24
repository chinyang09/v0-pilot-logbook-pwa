/**
 * Recording a diversion on the device — the writes behind `lib/utils/diversion.ts`:
 * the flight's new arrival (and everything that follows from it: its offset, its
 * night time, its landing by day or night), and the leg made to fly on. Each
 * hands back its undo.
 */

import { addFlight, getAirportByIcao, getAirportTimeInfo, updateFlight, userDb } from "@/lib/db"
import { discardUntouchedFlight, isLiveFlight } from "@/lib/db/stores/user/flights.store"
import { refreshAllData } from "@/hooks/data/use-db"
import { recalculateStoredFlight } from "@/lib/utils/recalculate-stored-flight"
import { canDivert, divertPatch, divertedInMs, onwardLeg, undoDivertPatch } from "@/lib/utils/diversion"
import type { NewFlightStart } from "@/lib/utils/flight-calculations"
import type { FlightLog } from "@/types/entities/flight.types"

export interface DivertRequest {
  flightId: string
  /** Where it landed. */
  icao: string
  /** The leg on to where it was going; null = none (the duty ends there, or it is already in the logbook). */
  onward: { flightNumber: string; outMs: number; inMs: number } | null
  start?: NewFlightStart
}

const settle = async (id: string) => {
  await recalculateStoredFlight(id).catch((err) => console.error("[Divert] recalculation failed:", err))
}

/** Null when the flight may not be changed (signed, locked, gone). */
export async function recordDiversion(req: DivertRequest): Promise<{ onwardId: string | null; undo: () => Promise<void> } | null> {
  const before = await userDb.flights.get(req.flightId)
  if (!before || !canDivert(before)) return null
  const airport = await getAirportByIcao(req.icao)
  const at = divertedInMs(before) ?? Date.now()
  const to = {
    icao: req.icao,
    iata: airport?.iata || "",
    timezone: airport?.tz ? getAirportTimeInfo(airport.tz, new Date(at)).offset : before.arrivalTimezone,
  }
  // The leg already made for it is kept, and leaves from where it landed.
  const made = before.diversion?.onwardId ? await userDb.flights.get(before.diversion.onwardId) : undefined
  const held = made && isLiveFlight(made) ? made : undefined
  const patch = divertPatch(before, to, Date.now(), held?.id)

  let created: FlightLog | null = null
  if (!held && req.onward) {
    created = await addFlight(onwardLeg({ ...before, ...patch }, req.onward, req.start))
    patch.diversion = { ...patch.diversion!, onwardId: created.id }
  }
  await updateFlight(before.id, patch)
  if (held && !held.outTime && held.departureIcao !== to.icao) {
    await updateFlight(held.id, { departureIcao: to.icao, departureIata: to.iata, departureTimezone: to.timezone })
  }
  await settle(before.id)
  await refreshAllData()

  return {
    onwardId: created?.id ?? held?.id ?? null,
    undo: async () => {
      await updateFlight(before.id, {
        arrivalIcao: before.arrivalIcao,
        arrivalIata: before.arrivalIata,
        arrivalTimezone: before.arrivalTimezone,
        diversion: before.diversion ?? null,
      })
      if (held && held.departureIcao !== to.icao) {
        await updateFlight(held.id, { departureIcao: held.departureIcao, departureIata: held.departureIata, departureTimezone: held.departureTimezone })
      }
      // Only as it was made: a leg the pilot has put anything on is theirs.
      if (created) await discardUntouchedFlight(created)
      await settle(before.id)
      await refreshAllData()
    },
  }
}

/** The arrival was already changed by hand: only what it was planned to be is kept. */
export async function markDiverted(flightId: string, planned: { icao: string; iata: string; timezone: number }): Promise<void> {
  const f = await userDb.flights.get(flightId)
  if (!f || !canDivert(f) || f.arrivalIcao === planned.icao) return
  await updateFlight(flightId, { diversion: { ...planned, at: Date.now() } })
  await refreshAllData()
}

/**
 * Not diverted after all: the arrival is the planned one again. The leg on is
 * left where it is — the pilot may have flown it — and the caller says so.
 */
export async function undoDiversion(flightId: string): Promise<{ onwardId: string | null } | null> {
  const f = await userDb.flights.get(flightId)
  const patch = f && canDivert(f) ? undoDivertPatch(f) : null
  if (!f || !patch) return null
  const onward = f.diversion?.onwardId ? await userDb.flights.get(f.diversion.onwardId) : undefined
  await updateFlight(flightId, patch)
  await settle(flightId)
  await refreshAllData()
  return { onwardId: onward && isLiveFlight(onward) ? onward.id : null }
}
