/**
 * Discrepancy store operations
 */

import { userDb } from "../../user-db"
import type {
  Discrepancy,
  DiscrepancyCreate,
} from "@/types/entities/roster.types"
import { addToSyncQueue, getDeviceId } from "./sync-queue.store"
import { updateEntity, purgeEntity, silentDeleteEntity } from "./crud-helpers"
import { isWithinRetention } from "@/lib/utils/retention"
import { CHECK_PREFIX } from "@/lib/utils/flight-check"
import { COMPARISON_TYPES } from "@/lib/utils/roster/discrepancy-kinds"

/**
 * Add a note under a DERIVED id, once — for a note a repair raises about a
 * flight, which must not be raised again on every launch. Returns whether it
 * was added. A note already there, resolved or not, is left as it is: the
 * pilot's "handled" stands.
 */
export async function ensureDiscrepancy(discrepancy: DiscrepancyCreate & { id: string }): Promise<boolean> {
  if (await userDb.discrepancies.get(discrepancy.id)) return false
  const row: Discrepancy = {
    ...discrepancy,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    deviceId: await getDeviceId(),
    syncStatus: "pending",
  }
  await userDb.discrepancies.put(row)
  await addToSyncQueue("create", "discrepancies", row, { changedFields: [] })
  return true
}

/**
 * Resolve discrepancy
 */
export async function resolveDiscrepancy(
  id: string,
  resolution: Discrepancy["resolvedBy"],
  notes?: string
): Promise<Discrepancy | null> {
  return updateEntity<Discrepancy>(userDb.discrepancies, "discrepancies", id, {
    resolved: true,
    resolvedAt: Date.now(),
    resolvedBy: resolution,
    resolutionNotes: notes,
  })
}

/**
 * Unresolve discrepancy (reopen)
 */
export async function unresolveDiscrepancy(id: string): Promise<Discrepancy | null> {
  return updateEntity<Discrepancy>(userDb.discrepancies, "discrepancies", id, {
    resolved: false,
    resolvedAt: undefined,
    resolvedBy: undefined,
    resolutionNotes: undefined,
  })
}

/**
 * Take one side of a pilot-vs-company comparison.
 *
 * Taking the COMPANY's value starts the undo clock: the row leaves the standing
 * comparisons and is retained for 90 days holding the pilot's original value,
 * after which it is purged and the change can no longer be put back. Taking
 * (or going back to) the PILOT's value clears the clock — the difference is a
 * standing one again, and those are kept indefinitely because a licence
 * submission is checked against them.
 */
export async function setDiscrepancyHolding(
  id: string,
  holding: "logbook" | "schedule"
): Promise<Discrepancy | null> {
  return updateEntity<Discrepancy>(userDb.discrepancies, "discrepancies", id, {
    holding,
    // Explicitly null when going back to the pilot's value — an undefined would
    // not survive the push and the server's stamp would re-file the row as
    // accepted on the next pull. See `acceptedAt` on Discrepancy.
    acceptedAt: holding === "schedule" ? Date.now() : null,
  })
}

/**
 * Drop accepted comparisons whose 90-day undo window has closed.
 *
 * This is the point at which the original value is really gone — the row is the
 * only place it was kept. Rows still holding the pilot's own value are never
 * touched: nothing was overwritten, so there is nothing to expire.
 *
 * Deleted through the normal path so the removal propagates to other devices
 * rather than reappearing on the next pull. Returns how many went.
 */
export async function purgeExpiredAcceptedDiscrepancies(
  now = Date.now()
): Promise<number> {
  const expired = await userDb.discrepancies
    .filter(
      (d: Discrepancy) =>
        d.acceptedAt != null && !isWithinRetention(d.acceptedAt, now)
    )
    .toArray()

  for (const d of expired) {
    await purgeEntity<Discrepancy>(userDb.discrepancies, "discrepancies", d.id)
  }
  return expired.length
}

/**
 * Drop import notes handled more than 90 days ago. Settled, they are nothing
 * but history, and they were kept for good. A note a repair raises ONCE about
 * a flight it may not change (`airport-code:`) stays: gone, the next launch
 * would raise it again. So does "it's right" on a check (`flight-check.ts`):
 * gone, the flight would be asked about again.
 */
export async function purgeHandledNotes(now = Date.now()): Promise<number> {
  const done = await userDb.discrepancies
    .filter((d: Discrepancy) => d.resolved && !COMPARISON_TYPES.has(d.type) && !d.id.startsWith("airport-code:") && !d.id.startsWith(CHECK_PREFIX) && !isWithinRetention(d.resolvedAt ?? d.createdAt, now))
    .toArray()
  for (const d of done) await purgeEntity<Discrepancy>(userDb.discrepancies, "discrepancies", d.id)
  return done.length
}

/**
 * Get all discrepancies
 */
export async function getAllDiscrepancies(): Promise<Discrepancy[]> {
  return userDb.discrepancies.orderBy("createdAt").reverse().toArray()
}

/**
 * Get unresolved discrepancies
 */
export async function getUnresolvedDiscrepancies(): Promise<Discrepancy[]> {
  return userDb.discrepancies.filter((d: Discrepancy) => !d.resolved).toArray()
}

/**
 * Delete discrepancy without enqueuing (server-initiated)
 */
export async function silentDeleteDiscrepancy(id: string): Promise<boolean> {
  return silentDeleteEntity<Discrepancy>(userDb.discrepancies, id)
}

/**
 * Normalize a server discrepancy record.
 */
export function normalizeDiscrepancyFromServer(server: Discrepancy): Discrepancy {
  return {
    ...server,
    resolved: server.resolved ?? false,
    createdAt: server.createdAt || Date.now(),
    updatedAt: server.updatedAt,
    syncStatus: "synced",
  }
}

/**
 * Get discrepancies count
 */
export async function getDiscrepanciesCount(): Promise<{
  total: number
  unresolved: number
  resolved: number
}> {
  const all = await userDb.discrepancies.toArray()
  const unresolved = all.filter((d: Discrepancy) => !d.resolved).length
  return {
    total: all.length,
    unresolved,
    resolved: all.length - unresolved,
  }
}
