/** The values that lost when two devices changed one field, for the pilot to look at (`lib/sync/lost-values.ts`). */

import { ObjectId, type Db } from "mongodb"
import type { ConflictRow } from "@/lib/sync/lost-values"
import { SYNC_CONFLICTS } from "./engine"

/** The newest this many: the rest of the ninety days is for whoever has to work out what happened. */
const LIMIT = 100

export async function listConflicts(db: Db, userId: string): Promise<ConflictRow[]> {
  const rows = await db.collection(SYNC_CONFLICTS).find({ userId, settled: { $ne: true } }).sort({ createdAt: -1 }).limit(LIMIT).toArray()
  return rows.map((r) => ({
    id: String(r._id),
    collection: r.collection,
    recordId: r.recordId,
    field: r.field,
    kept: r.kept,
    lost: r.discarded,
    at: r.createdAt instanceof Date ? r.createdAt.getTime() : Number(r.createdAt),
  }))
}

/** Looked at (or, with `settled` false, put back on the list). Only ever this pilot's own. */
export async function settleConflicts(db: Db, userId: string, ids: readonly unknown[], settled: boolean): Promise<void> {
  const own = ids.filter((id): id is string => typeof id === "string" && ObjectId.isValid(id)).slice(0, LIMIT)
  if (own.length) await db.collection(SYNC_CONFLICTS).updateMany({ userId, _id: { $in: own.map((id) => new ObjectId(id)) } }, { $set: { settled } })
}
