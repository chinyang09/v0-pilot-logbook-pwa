/**
 * The pilot takes a signer's changes: they go onto the flight with what
 * follows from them (block, night, the role's hours, the aeroplane's type),
 * and the signature with them, over the figures as they then stand. On the
 * device, like any other edit, so it works with no signal and every device
 * pulls it. Nothing the signer sent is in the logbook before this.
 */

import { getAircraftByRegistrationFromDB, updateFlight, userDb } from "@/lib/db"
import type { FlightLog, FlightSignature, SignedFigures } from "@/types/entities/flight.types"
import { recalculateStoredFlight } from "@/lib/utils/recalculate-stored-flight"
import { figuresToSign } from "@/lib/utils/signed-figures"
import { type SignChanges, amendmentPatch, movedSince } from "./amend"

export interface ToAccept {
  signature: FlightSignature
  base: SignedFigures
  changes: SignChanges
}

/** What an acceptance never touches, or a store write sets by itself. */
const NOT_FIGURES = new Set(["id", "userId", "createdAt", "updatedAt", "syncStatus", "serverSeq", "deviceId"])

/** Returns the way back, or null where the flight can no longer take it: signed, locked, gone, or not what was signed. */
export async function acceptAmendment(flightId: string, a: ToAccept): Promise<(() => Promise<void>) | null> {
  const before = await userDb.flights.get(flightId)
  if (!before || before.deletedAt != null || before.signature || before.isLocked || movedSince(before, a.base, a.changes).length) return null
  const patch = amendmentPatch(before, a.changes)
  if (patch.aircraftReg) {
    const held = await getAircraftByRegistrationFromDB(patch.aircraftReg).catch(() => undefined)
    // The old aeroplane's type is not the new one's; the logbook's list spells it.
    Object.assign(patch, { aircraftReg: held?.registration ?? patch.aircraftReg, aircraftType: held?.typecode ?? "" })
  }
  await updateFlight(flightId, patch)
  await recalculateStoredFlight(flightId)
  const now = await userDb.flights.get(flightId)
  if (!now) return null
  await updateFlight(flightId, { signature: { ...a.signature, certified: figuresToSign(now) } })
  return async () => {
    const after = await userDb.flights.get(flightId)
    // Only while it is still this signature's flight.
    if (!after || after.signature?.capturedAt !== a.signature.capturedAt) return
    const back: Record<string, unknown> = {}
    const was = before as unknown as Record<string, unknown>
    for (const [k, v] of Object.entries(after)) if (!NOT_FIGURES.has(k) && JSON.stringify(v) !== JSON.stringify(was[k])) back[k] = was[k]
    await updateFlight(flightId, back as Partial<FlightLog>)
  }
}
