/** The backup's reading and writing; what goes where is `backup.ts`. */

import { userDb } from "@/lib/db/user-db"
import { putManyWithSync, updateEntity } from "@/lib/db/stores/user/crud-helpers"
import { getLastSyncTime, getRoundTripSyncState } from "@/lib/db/stores/user/sync-queue.store"
import { writeSettings } from "@/lib/db/stores/user/settings.store"
import { SYNC_SCHEMA_VERSION } from "@/lib/sync/schema"
import type { Table } from "dexie"
import { BACKUP_COLLECTIONS, makeBackup, planRestore, type BackupFile, type RestorePlan, type Row, type Rows } from "./backup"

const table = (c: (typeof BACKUP_COLLECTIONS)[number]) => userDb[c] as unknown as Table<Row, string>

async function everything(): Promise<Rows> {
  const read = await Promise.all(BACKUP_COLLECTIONS.map(async (c) => [c, await table(c).toArray()] as const))
  return Object.fromEntries(read)
}

export async function takeBackup(callsign?: string): Promise<BackupFile> {
  return makeBackup(await everything(), { madeAt: Date.now(), schema: SYNC_SCHEMA_VERSION, callsign })
}

/** What restoring would do here. Refused before this device has heard the whole account: it cannot tell yet what is missing. */
export async function readyRestore(file: BackupFile): Promise<RestorePlan> {
  // An account with nothing in it has no seq for ever: having finished a sync at all is what counts there.
  if ((await getRoundTripSyncState()).knownSeq === 0 && !(await getLastSyncTime())) throw new Error("Let this device sync once first, so it knows what is missing.")
  return planRestore(file, await everything())
}

export async function applyRestore(plan: RestorePlan): Promise<void> {
  const at = Date.now()
  for (const c of BACKUP_COLLECTIONS) {
    const rows = plan.add[c]
    // `lastSyncedAt` is now, or an import would take the restore for an edit by hand.
    if (rows?.length) await putManyWithSync(table(c) as never, c, rows.map((r) => (c === "flights" ? { ...r, lastSyncedAt: at } : r)) as never, "create", { restored: true })
  }
  for (const p of plan.patch) {
    if (p.collection === "settings") await writeSettings(p.fields)
    else await updateEntity(table(p.collection) as never, p.collection, p.id, p.fields as never)
  }
}
