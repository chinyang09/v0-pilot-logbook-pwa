"use client"

import { useCallback } from "react"
import { updateFlight, userDb } from "@/lib/db"
import { refreshAllData } from "@/hooks/data/use-db"
import { usePreferences } from "@/components/providers/preferences-provider"
import { formatDay } from "@/lib/utils/date"
import { shownDay } from "@/lib/utils/shown-time"
import { formatInstant } from "@/lib/utils/tz-format"
import { recalculateStoredFlight } from "@/lib/utils/recalculate-stored-flight"
import { showUndoToast } from "@/lib/utils/undo-toast"
import { OOOI_LABEL, nowStampPatch, undoStampPatch, type OooiField } from "@/lib/utils/oooi-now"

/**
 * A Flight Deck NOW tap: the time written onto the stored flight at the
 * minute of the tap, its block and night worked out again, and an Undo — a
 * mis-tap in a dark cockpit is one tap to take back, as a delete is.
 *
 * The flight is read again at the tap, not trusted from the render: a time
 * the form, an import or tracking wrote a moment ago is never written over.
 */
export function useStampNow() {
  const { display } = usePreferences().preferences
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
    // Which flight took it, and its day where the tap moved that: on a
    // turnaround the strip passes to the return leg once the outbound is in.
    const what = [before.flightNumber, OOOI_LABEL[field], `${formatInstant(at, display)} logged`].filter(Boolean).join(" ")
    const [was, now] = [before, written].map((f) => shownDay(f, display.useZuluTime))
    const moved = now !== was ? ` · now ${formatDay(now)}` : ""
    showUndoToast(`${what}${moved}`, async () => {
      // Only the time this tap wrote: one changed since (in the form) stays.
      const now = await userDb.flights.get(flightId)
      if (!now || now[field] !== patch[field]) return
      await updateFlight(flightId, undoStampPatch(before, field))
      await recalculateStoredFlight(flightId).catch(() => undefined)
      await refreshAllData()
    })
    return true
  }, [display])
}
