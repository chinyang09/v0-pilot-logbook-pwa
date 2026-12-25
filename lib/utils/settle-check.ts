/** What a check's two answers do (`flight-check.ts`): the correction onto the flight, or "it's right", kept so it is not asked again. */

import { mutate } from "swr"
import { CACHE_KEYS } from "@/hooks/data/use-db"
import { ensureDiscrepancy, resolveDiscrepancy, unresolveDiscrepancy, updateFlight } from "@/lib/db"
import { appConfirm } from "@/lib/utils/app-alert"
import type { FlightCheck } from "@/lib/utils/flight-check"
import { showUndoToast } from "@/lib/utils/undo-toast"
import type { FlightLog } from "@/types/entities/flight.types"

const refresh = () => Promise.all([mutate(CACHE_KEYS.flights), mutate(CACHE_KEYS.discrepancies)])

/** Take the correction. A signed flight is asked about first; a locked one is not offered it. */
export async function takeFix(flight: FlightLog, check: FlightCheck): Promise<void> {
  if (!check.fix || flight.isLocked) return
  if (flight.signature) {
    const yes = await appConfirm({
      title: `${check.fix.label}?`,
      message: `${flight.flightNumber || "This flight"} is signed by ${flight.signature.signerName || "the captain"}. The signature stays.`,
      confirmLabel: check.fix.label,
    })
    if (!yes) return
  }
  const patch = check.fix.patch
  const before = Object.fromEntries(Object.keys(patch).map((k) => [k, flight[k as keyof FlightLog] ?? ""])) as Partial<FlightLog>
  if (!(await updateFlight(flight.id, patch))) return
  await refresh()
  showUndoToast(`${flight.flightNumber || "Flight"} · ${check.fix.label.replace(/^Use /, "now ")}`, async () => {
    await updateFlight(flight.id, before)
    await refresh()
  })
}

/** "It's Right": kept under the check's own id, for the value it was asked about. */
export async function settleCheck(flight: FlightLog, check: FlightCheck, text: string): Promise<void> {
  const now = Date.now()
  const added = await ensureDiscrepancy({ id: check.id, type: "detail_check", severity: "info", flightLogId: flight.id, message: `${flight.flightNumber || "Flight"} · ${text}`, resolved: true, resolvedAt: now, resolvedBy: "keep_logbook" })
  if (!added) await resolveDiscrepancy(check.id, "keep_logbook")
  await refresh()
  showUndoToast("Kept as logged", async () => {
    await unresolveDiscrepancy(check.id)
    await refresh()
  })
}
