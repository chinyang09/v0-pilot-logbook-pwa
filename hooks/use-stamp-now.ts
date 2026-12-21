"use client"

import { useCallback } from "react"
import { updateFlight, userDb } from "@/lib/db"
import { refreshAllData } from "@/hooks/data/use-db"
import { recalculateStoredFlight } from "@/lib/lookup/fill-tracked-times"
import { showUndoToast } from "@/lib/utils/undo-toast"
import { OOOI_LABEL, nowStampPatch, undoStampPatch, utcHHMM, type OooiField } from "@/lib/utils/oooi-now"

/**
 * A Flight Deck NOW tap: the time written onto the stored flight at the
 * minute of the tap, its block and night worked out again, and an Undo — a
 * mis-tap in a dark cockpit is one tap to take back, as a delete is.
 *
 * The flight is read again at the tap, not trusted from the render: a time
 * the form, an import or tracking wrote a moment ago is never written over.
 */
export function useStampNow() {
  return useCallback(async (flightId: string, field: OooiField) => {
    const before = await userDb.flights.get(flightId)
    if (!before) return false
    const at = Date.now()
    const patch = nowStampPatch(before, field, at)
    if (!patch) return false
    const written = await updateFlight(flightId, patch)
    if (!written) return false
    await recalculateStoredFlight(flightId).catch((err) => console.error("[Deck] recalculation failed:", err))
    await refreshAllData()
    showUndoToast(`${OOOI_LABEL[field]} ${utcHHMM(at).replace(":", "")}Z logged`, async () => {
      // Only the time this tap wrote: one changed since (in the form) stays.
      const now = await userDb.flights.get(flightId)
      if (!now || now[field] !== patch[field]) return
      await updateFlight(flightId, undoStampPatch(before, field))
      await recalculateStoredFlight(flightId).catch(() => undefined)
      await refreshAllData()
    })
    return true
  }, [])
}
