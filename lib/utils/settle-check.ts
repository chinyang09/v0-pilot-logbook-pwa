/** What a check's two answers do (`flight-check.ts`): the correction onto the flight, or "it's right", kept so it is not asked again. */

import { mutate } from "swr"
import { CACHE_KEYS } from "@/hooks/data/use-db"
import { ensureDiscrepancy, resolveDiscrepancy, unresolveDiscrepancy, updateFlight } from "@/lib/db"
import { appConfirm } from "@/lib/utils/app-alert"
import type { FlightCheck } from "@/lib/utils/flight-check"
import { showUndoToast } from "@/lib/utils/undo-toast"
import type { FlightLog } from "@/types/entities/flight.types"

const refresh = () => Promise.all([mutate(CACHE_KEYS.flights), mutate(CACHE_KEYS.discrepancies)])

/** A signed flight is asked about first. */
const signedToo = async (flight: FlightLog, label: string): Promise<boolean> =>
  !flight.signature ||
  appConfirm({
    title: `${label}?`,
    message: `${flight.flightNumber || "This flight"} is signed by ${flight.signature.signerName || "the captain"}. The signature stays.`,
    confirmLabel: label,
  })

/** Take the correction. A signed flight is asked about first; a locked one is not offered it. */
export async function takeFix(flight: FlightLog, check: FlightCheck): Promise<void> {
  if (!check.fix || flight.isLocked) return
  if (!(await signedToo(flight, check.fix.label))) return
  const patch = check.fix.patch
  const before = Object.fromEntries(Object.keys(patch).map((k) => [k, flight[k as keyof FlightLog] ?? ""])) as Partial<FlightLog>
  if (!(await updateFlight(flight.id, patch))) return
  await refresh()
  showUndoToast(`${flight.flightNumber || "Flight"} · ${check.fix.label.replace(/^Use /, "now ")}`, async () => {
    await updateFlight(flight.id, before)
    await refresh()
  })
}

/** The approach a leg flown was logged without, on the runway tapped: an ILS, as the form's own row writes it. */
export async function addMissingApproach(flight: FlightLog, runway: string): Promise<void> {
  if (flight.isLocked || flight.approaches?.length || !(await signedToo(flight, `Add ILS ${runway}`))) return
  const approach = { id: `approach-${Date.now()}`, type: "ILS" as const, category: "precision" as const, runway, airport: flight.arrivalIcao }
  if (!(await updateFlight(flight.id, { approaches: [approach] }))) return
  await refresh()
  showUndoToast(`ILS ${runway} added to ${flight.flightNumber || "the flight"}`, async () => {
    await updateFlight(flight.id, { approaches: [] })
    await refresh()
  })
}

/** The side a runway was logged without ("20" → "20R"), as tapped. */
export async function nameRunway(flight: FlightLog, approachId: string, runway: string): Promise<void> {
  const before = flight.approaches ?? []
  if (flight.isLocked || !before.some((a) => a.id === approachId) || !(await signedToo(flight, `Use ${runway}`))) return
  if (!(await updateFlight(flight.id, { approaches: before.map((a) => (a.id === approachId ? { ...a, runway } : a)) }))) return
  await refresh()
  showUndoToast(`${flight.flightNumber || "Flight"} · now ${runway}`, async () => {
    await updateFlight(flight.id, { approaches: before })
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
