/**
 * Generic CRUD helper functions for store operations
 * Reduces code duplication across entity stores
 */

import type { Table } from "dexie"
import { userDb } from "../../user-db"
import { enqueueInTransaction, enqueueManyInTransaction, getDeviceId, notifySyncService } from "./sync-queue.store"
import { DELETED_RETENTION_MS, isWithinRetention } from "@/lib/utils/retention"
import { compareAuthorship as compareAuthorshipPure } from "@/lib/sync/authorship"
import { diffFields } from "@/lib/sync/changes"

/**
 * Base entity interface that all syncable entities must implement
 */
export interface SyncableEntity {
  id: string
  userId?: string
  createdAt: number
  updatedAt?: number
  syncStatus?: "pending" | "synced" | "error"
  // Sync engine: server-authored monotonic version (delta cursor)
  serverSeq?: number
  // Sync engine: authoring device, used as a deterministic LWW tiebreaker
  deviceId?: string
  /**
   * Soft-delete stamp — the row is in Recently Deleted, not gone.
   *
   * `null` rather than `undefined` when CLEARED: `/api/sync/bulk` applies an
   * update as a `$set` of the payload's keys and `JSON.stringify` drops
   * undefined ones, so an undefined here would leave the server's stamp in
   * place and the next pull would undo the restore.
   */
  deletedAt?: number | null
}

/**
 * A row that should appear in a list, a total or an import match.
 *
 * Read every list through this. A deleted row that reaches the reconciler
 * would be silently updated and so resurrected — the exact bug `isLiveFlight`
 * exists to prevent, now that every entity can be deleted rather than only
 * flights.
 */
export function isLiveEntity<T extends SyncableEntity>(entity: T): boolean {
  return entity.deletedAt == null
}

/**
 * Deterministic last-write-wins comparison — see `lib/sync/authorship.ts`,
 * which the server uses too, so both ends always agree on the winner.
 */
export function compareAuthorship(a: SyncableEntity, b: SyncableEntity): number {
  return compareAuthorshipPure(a, b)
}

/**
 * Table name type for sync queue operations
 */
export type SyncableTableName =
  | "flights"
  | "personnel"
  | "aircraft"
  | "scheduleEntries"
  | "currencies"
  | "discrepancies"
  | "settings"
  | "briefings"
  | "notams"
  | "briefingNotes"

/**
 * Run a record write and its queue row as ONE transaction.
 *
 * Every write here reads the row, lays an edit over it and puts the whole row
 * back. With an await between the read and the put, two writers of one row —
 * the form's auto-save, a NOW tap on the Flight Deck, tracked times landing, a
 * pull being applied — could each read the same copy, and the second put sent
 * the first one's fields back to what they were: an OUT the pilot had just
 * logged gone, locally AND on the queue (the row pushed is the row put). Inside
 * a read-write transaction the second reads what the first wrote. It also
 * means a tab killed between the two leaves neither, never a record with no
 * queue row.
 *
 * `body` may only await this transaction's own tables: read the device id (and
 * anything else) before.
 */
async function inOneWrite<R>(table: Table, body: () => Promise<R>): Promise<R> {
  const result = await userDb.transaction("rw", [table, userDb.syncQueue], body)
  notifySyncService()
  return result
}

/**
 * Generic add operation for syncable entities
 */
export async function createEntity<T extends SyncableEntity>(
  table: Table<T>,
  tableName: SyncableTableName,
  data: Omit<T, "id" | "createdAt" | "updatedAt" | "syncStatus">,
  options?: { includeUpdatedAt?: boolean }
): Promise<T> {
  const now = Date.now()
  const deviceId = await getDeviceId()
  const newEntity = {
    ...data,
    id: crypto.randomUUID(),
    createdAt: now,
    ...(options?.includeUpdatedAt !== false && { updatedAt: now }),
    deviceId,
    syncStatus: "pending" as const,
  } as unknown as T

  await inOneWrite(table, async () => {
    await table.put(newEntity)
    // An empty field set: nothing has changed since the create. Edits that
    // collapse into this row add to it.
    await enqueueInTransaction("create", tableName, newEntity as never, { changedFields: [] })
  })

  return newEntity
}

/** Envelope keys a patch never claims to change. */
const QUEUE_BOOKKEEPING = new Set(["id", "userId", "createdAt", "updatedAt", "deviceId", "syncStatus", "serverSeq"])

/**
 * Write rows that ALREADY HAVE ids, and put them on the sync queue.
 *
 * `createEntity` mints an id, which is exactly why the importers could not use
 * it: an import resolves crew before it builds flights, so the flight rows are
 * already pointing at `person.id` by the time anything is written. They reached
 * for `table.put()` instead — and that is a raw Dexie write with no queue entry
 * behind it, so **every crew member, currency and discrepancy an import created
 * lived only on the device that ran the import**. Flights and aircraft were
 * fine; they go through the store helpers.
 *
 * Bulk on purpose: one `bulkPut` and one `enqueueMany` instead of 2N round
 * trips, which for a migration's crew list is the difference between one write
 * and several hundred.
 */
export async function putManyWithSync<T extends SyncableEntity>(
  table: Table<T>,
  tableName: SyncableTableName,
  entities: T[],
  type: "create" | "update" = "create",
  /** Put back from a backup: made again even where the id was destroyed (`decidePush`). */
  { restored }: { restored?: boolean } = {}
): Promise<T[]> {
  if (entities.length === 0) return []

  const now = Date.now()
  const deviceId = await getDeviceId()
  const stamped = entities.map((entity) => ({
    ...entity,
    updatedAt: now,
    deviceId,
    syncStatus: "pending" as const,
  })) as T[]

  return inOneWrite(table, async () => {
    // An UPDATE says which fields it changed, so the server applies only those
    // (see lib/sync/changes.ts). That needs the rows as they were.
    const before = type === "update" ? await table.bulkGet(stamped.map((e) => e.id)) : []

    // An update that changes nothing is not written at all — the same rule
    // `updateEntity` applies to an edit. Re-uploading a report used to rewrite
    // and queue every currency it named (ten empty patches per upload, each one
    // a pending-sync count and a round trip for nothing).
    const rows = stamped
      .map((data, i) => {
        const prior = before[i]
        const changedFields = prior ? diffFields(prior as never, data as never) : undefined
        return { data, prior, changedFields }
      })
      .filter((row) => !row.prior || row.changedFields!.length > 0)
    if (rows.length === 0) return []

    await table.bulkPut(rows.map((row) => row.data))
    await enqueueManyInTransaction(
      rows.map(({ data, prior, changedFields }) =>
        prior
          ? {
              type,
              collection: tableName,
              data,
              changedFields,
              baseSeq: prior.serverSeq ?? 0,
            }
          : type === "create"
            ? { type, collection: tableName, data, changedFields: [], ...(restored ? { restored } : {}) }
            : // An UPDATE of a row this device does not hold (another device
              // created it). As a whole record it REPLACED the stored document,
              // clearing every key the import does not carry — a comparison's
              // `acceptedAt`, say. As a patch of exactly the keys it carries,
              // from base 0, the rest of the record stands and any field another
              // device set is arbitrated (and kept in syncConflicts if it loses).
              {
                type,
                collection: tableName,
                data,
                changedFields: Object.keys(data).filter((k) => !QUEUE_BOOKKEEPING.has(k)),
                baseSeq: 0,
              }
      ) as never
    )

    return rows.map((row) => row.data)
  })
}

/**
 * Generic update operation for syncable entities
 */
export async function updateEntity<T extends SyncableEntity>(
  table: Table<T>,
  tableName: SyncableTableName,
  id: string,
  updates: Partial<T>,
  /** Fields that follow from this edit on THIS row, judged against the row as it was. */
  follow?: (existing: T, updates: Partial<T>) => Partial<T>
): Promise<T | null> {
  const deviceId = await getDeviceId()
  let changed = false
  const result = await userDb.transaction("rw", [table, userDb.syncQueue], async () => {
    const existing = await table.get(id)
    if (!existing) return null

    const updatedEntity = {
      ...existing,
      ...(follow ? follow(existing, updates) : {}),
      ...updates,
      updatedAt: Date.now(),
      deviceId,
      syncStatus: "pending",
    } as T

    // What this edit actually changes. The push carries only these fields and
    // the server version they were made against, so a device that hasn't caught
    // up cannot overwrite fields another device changed in the meantime.
    const changedFields = diffFields(existing as never, updatedEntity as never)
    if (changedFields.length === 0) return existing

    await table.put(updatedEntity)
    await enqueueInTransaction("update", tableName, updatedEntity as never, {
      changedFields,
      baseSeq: existing.serverSeq ?? 0,
    })
    changed = true

    return updatedEntity
  })
  if (changed) notifySyncService()
  return result
}

/**
 * SOFT delete — the row goes to Recently Deleted, it does not go away.
 *
 * This pushes an UPDATE, not a delete, and that is what makes Recently Deleted
 * work across devices: binning and restoring both ride the ordinary sync path,
 * and only `purgeEntity` below ever writes a tombstone. Pushing a real delete
 * here would mean the row was gone on every other device with nothing left to
 * restore.
 */
export async function deleteEntity<T extends SyncableEntity>(
  table: Table<T>,
  tableName: SyncableTableName,
  id: string
): Promise<boolean> {
  const existing = await table.get(id)
  if (!existing) return false
  if (existing.deletedAt != null) return true

  return (await updateEntity(table, tableName, id, { deletedAt: Date.now() } as Partial<T>)) != null
}

/** Put a soft-deleted row back. Clears the stamp with `null`, never undefined. */
export async function restoreEntity<T extends SyncableEntity>(
  table: Table<T>,
  tableName: SyncableTableName,
  id: string
): Promise<boolean> {
  const existing = await table.get(id)
  if (!existing) return false

  return (await updateEntity(table, tableName, id, { deletedAt: null } as Partial<T>)) != null
}

/**
 * HARD delete — the row and a tombstone, so it is gone everywhere.
 *
 * Only three things call this: "Delete permanently" in Recently Deleted, the
 * sweep that runs when a row's 30 days are up, and an import taken back.
 */
export async function purgeEntity<T extends SyncableEntity>(
  table: Table<T>,
  tableName: SyncableTableName,
  id: string,
  /** Never binned (an import taken back): refused too where another device has changed it since. */
  { asSeen = false }: { asSeen?: boolean } = {}
): Promise<boolean> {
  return inOneWrite(table, async () => {
    const existing = await table.get(id)
    if (!existing) return false

    await table.delete(id)
    // The seq this device saw the record BINNED at. A device that has not
    // caught up may purge a copy another device has since RESTORED — the
    // server refuses a purge of a live record that moved on past this base and
    // answers with the restored record instead (see `decidePush`).
    const seen = asSeen || (existing as { serverSeq?: number; deletedAt?: unknown }).deletedAt != null
      ? (existing as { serverSeq?: number }).serverSeq
      : undefined
    await enqueueInTransaction("delete", tableName, { id } as never, typeof seen === "number" ? { baseSeq: seen } : {})

    return true
  })
}

/** Destroy everything whose window has closed. Returns how many went. */
export async function purgeExpiredEntities<T extends SyncableEntity>(
  table: Table<T>,
  tableName: SyncableTableName,
  now = Date.now()
): Promise<number> {
  const all = await table.toArray()
  const expired = all.filter(
    (e) => e.deletedAt != null && !isWithinRetention(e.deletedAt, now, DELETED_RETENTION_MS)
  )
  for (const e of expired) await purgeEntity(table, tableName, e.id)
  return expired.length
}

/**
 * Generic silent delete operation (no sync queue)
 * Used for server-initiated deletes
 * Includes fallback filter for data inconsistency handling
 */
export async function silentDeleteEntity<T extends SyncableEntity>(
  table: Table<T>,
  id: string
): Promise<boolean> {
  const existing = await table.get(id)

  if (!existing) {
    // Fallback: try filter-based lookup for data inconsistencies
    const byFilter = await table.filter((item: T) => item.id === id).first()
    if (byFilter) {
      await table.delete(byFilter.id)
      return true
    }
    return false
  }

  await table.delete(id)
  return true
}

/**
 * Generic upsert from server operation
 * Handles conflict resolution using last-write-wins strategy
 */
export async function upsertFromServer<T extends SyncableEntity>(
  table: Table<T>,
  serverData: T,
  normalizer: (data: T) => T
): Promise<void> {
  const normalized = normalizer(serverData)

  // Double lookup pattern for reliability
  let existing: T | undefined
  if (normalized.id) {
    existing = await table.where("id").equals(normalized.id).first()
  }
  if (!existing && normalized.id) {
    existing = await table.get(normalized.id)
  }

  if (existing) {
    // Deterministic last-write-wins by (updatedAt, deviceId). A locally-newer
    // PENDING edit (higher updatedAt) is preserved — the server version is only
    // applied when it wins the comparison, so unsynced local edits are never
    // clobbered by an older server record.
    if (compareAuthorship(normalized, existing) >= 0) {
      await table.put({
        ...normalized,
        id: existing.id,
      })
    }
  } else {
    await table.put(normalized)
  }
}
