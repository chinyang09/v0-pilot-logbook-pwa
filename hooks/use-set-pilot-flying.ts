"use client"

import { useCallback } from "react"
import { getLoggingProfile, getUserPreferences, updateFlight, userDb } from "@/lib/db"
import { refreshAllData } from "@/hooks/data/use-db"
import { getEntryType } from "@/lib/utils/entry-type"
import { haptic } from "@/lib/utils/haptics"
import { recalculateStoredFlight } from "@/lib/utils/recalculate-stored-flight"
import { nonPicPfRoleOf, reconcilePilotRole } from "@/lib/utils/roster/pilot-role"
import type { FlightLog } from "@/types/entities/flight.types"

/** A leg whose pilot flying can still be said here: one this pilot operates, not signed or locked. */
export const canSetPilotFlying = (f: FlightLog) => getEntryType(f) === "flight" && !f.signature && !f.isLocked

/**
 * Who flies a leg, said from the Flight Deck — where the pilots agree on it.
 * A schedule report brings every leg as pilot flying, so one leg of nearly
 * every duty was put right by hand in the flight form, two screens down
 * (24 Dec 2026: the commonest edit in the owner's logbook). The role follows
 * it and the counts are worked out again, exactly as the form's switch does.
 */
export function useSetPilotFlying() {
  return useCallback(async (flightId: string, pilotFlying: boolean) => {
    const flight = await userDb.flights.get(flightId)
    if (!flight || !canSetPilotFlying(flight) || flight.pilotFlying === pilotFlying) return
    haptic("tick")
    const [self, preferences] = await Promise.all([getLoggingProfile(), getUserPreferences().catch(() => null)])
    const pilotRole = reconcilePilotRole({
      currentRole: flight.pilotRole,
      pilotFlying,
      nonPicPfRole: nonPicPfRoleOf(self, preferences?.importDefaults?.nonPicPfRole, flight.date),
    })
    await updateFlight(flightId, { pilotFlying, ...(pilotRole !== flight.pilotRole ? { pilotRole } : {}) })
    await recalculateStoredFlight(flightId).catch((err) => console.error("[Deck] recalculation failed:", err))
    await refreshAllData()
  }, [])
}
