/** The last import, kept so that it can be taken back; what that means is `plan.ts`. Per device: the one that ran it. */

import type { Table } from "dexie"
import { catchUpBeforeImport } from "@/lib/sync/before-import"
import { userDb } from "@/lib/db/user-db"
import { purgeEntity, putManyWithSync, updateEntity } from "@/lib/db/stores/user/crud-helpers"
import { getDeviceId, getMetaValue, setMetaValue } from "@/lib/db/stores/user/sync-queue.store"
import { IMPORT_META_KEYS } from "@/lib/utils/roster/report-tracking"
import { IMPORT_UNDO_MS, planUndo, readChanges, UNDO_COLLECTIONS, type ImportUndo, type Row, type Tables, type UndoCollection } from "./plan"

const KEY = "lastImportUndo"
const table = (c: UndoCollection) => userDb[c] as unknown as Table<Row, string>

async function everything(): Promise<Tables> {
  const read = await Promise.all(UNDO_COLLECTIONS.map(async (c) => [c, await table(c).toArray()] as const))
  return Object.fromEntries(read)
}

/** Run an import so that it can be taken back. Keeping the record never fails the import. */
export async function undoable<T>(run: () => Promise<T>): Promise<T> {
  const since = Date.now()
  const before = await everything().catch(() => null)
  const meta: Record<string, unknown> = {}
  for (const k of IMPORT_META_KEYS) meta[k] = await getMetaValue(k).catch(() => undefined)
  try {
    return await run()
  } finally {
    // Even one that failed half way: what it did write is what most wants taking back.
    try {
      const changes = before ? readChanges(before, await everything(), { deviceId: await getDeviceId(), since }) : []
      // A report that changed nothing leaves the one before it to be undone.
      if (changes.length) await setMetaValue(KEY, { at: since, changes, meta } satisfies ImportUndo)
    } catch (err) {
      console.error("[Import] couldn't keep what it changed:", err)
    }
  }
}

/** The import that can still be taken back, if there is one. */
export async function getImportUndo(now = Date.now()): Promise<ImportUndo | null> {
  const kept = await getMetaValue<ImportUndo>(KEY)
  if (!kept) return null
  if (now - kept.at <= IMPORT_UNDO_MS) return kept
  await userDb.syncMeta.delete(KEY)
  return null
}

/** Take it back. What another device did since is heard first, so that it stands. Answers how many flights and days were left. */
export async function undoImport(): Promise<{ kept: number } | null> {
  await catchUpBeforeImport()
  const undo = await getImportUndo()
  if (!undo) return null
  const plan = planUndo(undo, await everything())
  for (const c of UNDO_COLLECTIONS) {
    const rows = plan.restore.filter((r) => r.collection === c).map((r) => r.row)
    if (rows.length) await putManyWithSync(table(c) as never, c, rows as never, "create", { restored: true })
  }
  for (const p of plan.patch) await updateEntity(table(p.collection) as never, p.collection, p.id, p.fields as never)
  for (const d of plan.drop) await purgeEntity(table(d.collection) as never, d.collection, d.id, { asSeen: true })
  for (const [k, v] of Object.entries(undo.meta)) {
    if (v === undefined) await userDb.syncMeta.delete(k)
    else await setMetaValue(k, v)
  }
  await userDb.syncMeta.delete(KEY)
  return { kept: plan.kept }
}
