/**
 * Pure sync-queue compaction (no IO) — unit-testable in isolation.
 */

import type { SyncQueueItem } from "@/types/sync/sync.types"
import { earlierBase, unionFields } from "./changes"

/**
 * Compact a sync queue by merging multiple operations on the same record into
 * one:
 * - create (+ later updates) → a single "create" with the latest data
 * - update (+ later updates) → a single "update" with the latest data
 * - … delete → a single "delete", after a create too: "never synced" is only
 *   what this device has HEARD, and a purge dropped with a create whose answer
 *   was lost left the record on the server, to come back at the next pull
 *
 * Field sets are UNIONED across the merged rows and the base is the EARLIEST
 * one, so the compacted push still says exactly what changed since the
 * version this device started from. Any row whose fields are unknown makes the
 * result a whole-record write. A create is sent whole, WITH the fields edited
 * since it was made: if it had landed already and its answer was lost, those
 * are all the server takes from it (`decidePush`).
 */
export function compactSyncQueue(queue: SyncQueueItem[]): SyncQueueItem[] {
  const recordOps = new Map<string, SyncQueueItem[]>()
  for (const item of queue) {
    const recordId = (item.data as { id?: string })?.id
    if (!recordId) continue
    const key = `${item.collection}:${recordId}`
    if (!recordOps.has(key)) recordOps.set(key, [])
    recordOps.get(key)!.push(item)
  }

  const compacted: SyncQueueItem[] = []
  for (const operations of recordOps.values()) {
    operations.sort((a, b) => a.timestamp - b.timestamp)
    const latest = operations[operations.length - 1]

    if (latest.type === "delete") {
      compacted.push(latest)
      continue
    }

    const finalType = operations.some((op) => op.type === "create") ? "create" : latest.type
    const writes = operations.filter((op) => op.type !== "delete")
    let changedFields: string[] | undefined = writes[0]?.changedFields
    let baseSeq: number | undefined = writes[0]?.baseSeq
    for (const op of writes.slice(1)) {
      changedFields = unionFields(changedFields, op.changedFields)
      baseSeq = earlierBase(baseSeq, op.baseSeq)
    }
    const { changedFields: _c, baseSeq: _b, ...rest } = latest
    compacted.push({
      ...rest,
      type: finalType,
      ...(changedFields !== undefined ? { changedFields } : {}),
      ...(baseSeq !== undefined ? { baseSeq } : {}),
      ...(operations.some((op) => op.restored) ? { restored: true } : {}),
    })
  }
  return compacted
}
