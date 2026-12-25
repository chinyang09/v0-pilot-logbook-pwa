/**
 * Schedule Entry store operations
 */

import { userDb } from "../../user-db"
import type {
  ScheduleEntry,
  ScheduleEntryCreate,
} from "@/types/entities/roster.types"
import { addToSyncQueue, enqueueMany, getDeviceId } from "./sync-queue.store"
import { diffFields } from "@/lib/sync/changes"
import { asRostered } from "@/lib/utils/roster/duty-runs"
import { isSameDutyByHand } from "@/lib/utils/roster/accepted-duty"
import type { SyncChangeMeta } from "@/types/sync/sync.types"
import {
  updateEntity,
  deleteEntity,
  restoreEntity,
  purgeEntity,
  purgeExpiredEntities,
  silentDeleteEntity,
  isLiveEntity,
} from "./crud-helpers"

/**
 * Add new schedule entry
 */
export async function addScheduleEntry(entry: ScheduleEntryCreate): Promise<ScheduleEntry> {
  const newEntry: ScheduleEntry = {
    ...entry,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    deviceId: await getDeviceId(),
    syncStatus: "pending",
  }

  await userDb.scheduleEntries.put(newEntry)
  await addToSyncQueue("create", "scheduleEntries", newEntry, { changedFields: [] })

  return newEntry
}

/**
 * Update existing schedule entry
 */
export async function updateScheduleEntry(
  id: string,
  updates: Partial<ScheduleEntry>
): Promise<ScheduleEntry | null> {
  return updateEntity<ScheduleEntry>(userDb.scheduleEntries, "scheduleEntries", id, updates)
}

/**
 * Delete a schedule entry — SOFT, into Recently Deleted.
 *
 * This used to be a hard delete, on the reasoning that schedule rows are
 * import bookkeeping the next report regenerates wholesale, so a holding area
 * for them would only be noise. That held while the roster was import-only.
 * It stopped holding the moment duties became hand-editable: a standby you
 * typed in yourself is a record you authored, and a mis-tap on it should be as
 * recoverable as a mis-tap on a flight.
 */
export async function deleteScheduleEntry(id: string): Promise<boolean> {
  return deleteEntity<ScheduleEntry>(userDb.scheduleEntries, "scheduleEntries", id)
}

/** Take a schedule entry back out of Recently Deleted. */
export async function restoreScheduleEntry(id: string): Promise<boolean> {
  return restoreEntity<ScheduleEntry>(userDb.scheduleEntries, "scheduleEntries", id)
}

/** Delete a schedule entry for good, tombstone and all. */
export async function purgeScheduleEntry(id: string): Promise<boolean> {
  return purgeEntity<ScheduleEntry>(userDb.scheduleEntries, "scheduleEntries", id)
}

/** Destroy schedule entries whose 30-day holding period has run out. */
export async function purgeExpiredDeletedScheduleEntries(now = Date.now()): Promise<number> {
  return purgeExpiredEntities<ScheduleEntry>(
    userDb.scheduleEntries,
    "scheduleEntries",
    now
  )
}

/** The binned entries, for Recently Deleted. */
export async function getDeletedScheduleEntries(): Promise<ScheduleEntry[]> {
  const all = await userDb.scheduleEntries.orderBy("date").toArray()
  return all.filter((e) => !isLiveEntity(e)).map(asRostered)
}

/**
 * Delete schedule entry without enqueuing (server-initiated)
 */
export async function silentDeleteScheduleEntry(id: string): Promise<boolean> {
  return silentDeleteEntity<ScheduleEntry>(userDb.scheduleEntries, id)
}

/**
 * Get all schedule entries
 */
export async function getAllScheduleEntries(): Promise<ScheduleEntry[]> {
  const all = await userDb.scheduleEntries.orderBy("date").toArray()
  return all.filter(isLiveEntity).map(asRostered)
}

/**
 * Get schedule entries by date range
 */
export async function getScheduleEntriesByDateRange(
  startDate: string,
  endDate: string
): Promise<ScheduleEntry[]> {
  const rows = await userDb.scheduleEntries
    .where("date")
    .between(startDate, endDate, true, true)
    .toArray()
  return rows.filter(isLiveEntity).map(asRostered)
}

/**
 * The id an IMPORTED duty is created under — derived from what identifies it
 * (its date and duty code), not random. Two devices importing the same report
 * before either has synced each matched against their own table, found
 * nothing and created the duty under a random id, so every standby arrived
 * twice. Under one derived id the second create lands on the first as the
 * same record. Hand-added duties keep random ids; a re-import still matches
 * any live row by date + code first, whatever its id.
 */
export function importedDutyId(date: string, dutyCode: string | undefined): string {
  return `duty:${date}:${dutyCode ?? ""}`
}

/**
 * Bulk upsert schedule entries
 */
export async function bulkUpsertScheduleEntries(
  entries: ScheduleEntryCreate[]
): Promise<{
  created: number
  updated: number
}> {
  let created = 0
  let updated = 0
  const deviceId = await getDeviceId()
  const toEnqueue: ({ type: "create" | "update"; collection: "scheduleEntries"; data: ScheduleEntry } & SyncChangeMeta)[] = []

  await userDb.transaction("rw", [userDb.scheduleEntries], async () => {
    for (const entry of entries) {
      // A BINNED row must not be matched. Updating one would silently
      // resurrect a duty the user deleted — the same rule the flight
      // reconciler follows. A re-import re-creates it instead, which is right:
      // if the company report still carries the duty, the report is the
      // authority on whether it exists.
      const day = (await userDb.scheduleEntries.where("date").equals(entry.date).toArray()).filter(isLiveEntity)
      // By its code — else the same duty put on by hand (`isSameDutyByHand`),
      // which the report's copy takes the place of.
      const existing = day.find((e) => e.dutyCode === entry.dutyCode) ?? day.find((e) => isSameDutyByHand(e, entry))

      if (existing) {
        const merged: ScheduleEntry = {
          ...existing,
          ...entry,
          updatedAt: Date.now(),
          deviceId,
          syncStatus: "pending",
        }
        const changedFields = diffFields(existing as never, merged as never)
        // `importedAt` is stamped fresh on every import, so on its own it is
        // not a change. Counting it rewrote and re-queued EVERY duty on every
        // re-upload of the same report — 22 sync rows for nothing, and an
        // import summary claiming "22 standby/ground duties" changed.
        if (changedFields.every((field) => field === "importedAt")) continue
        // Nor is hearing the same from a newer report: written — it is what
        // stops an older one undoing this day — but not counted as a change.
        const restamped = changedFields.every((field) => field === "importedAt" || field === "reportAt")
        await userDb.scheduleEntries.put(merged)
        toEnqueue.push({
          type: "update",
          collection: "scheduleEntries",
          data: merged,
          changedFields,
          baseSeq: existing.serverSeq ?? 0,
        })
        if (!restamped) updated++
      } else {
        const newEntry: ScheduleEntry = {
          ...entry,
          id: importedDutyId(entry.date, entry.dutyCode),
          createdAt: Date.now(),
          updatedAt: Date.now(),
          deviceId,
          syncStatus: "pending",
        }
        // `put`, not `add`: the derived id can belong to a BINNED copy of
        // this duty, which the live-only match above deliberately skipped.
        // The report says the duty exists, so the new row takes its place.
        await userDb.scheduleEntries.put(newEntry)
        toEnqueue.push({ type: "create", collection: "scheduleEntries", data: newEntry, changedFields: [] })
        created++
      }
    }
  })

  // Enqueue AFTER the data transaction commits (syncQueue is a separate table).
  await enqueueMany(toEnqueue)

  return { created, updated }
}

/**
 * Normalize a server schedule entry (fill required defaults).
 */
export function normalizeScheduleEntryFromServer(server: ScheduleEntry): ScheduleEntry {
  return {
    ...server,
    sectors: server.sectors || [],
    crew: server.crew || [],
    importedAt: server.importedAt || server.createdAt || Date.now(),
    createdAt: server.createdAt || Date.now(),
    updatedAt: server.updatedAt,
    syncStatus: "synced",
  }
}
