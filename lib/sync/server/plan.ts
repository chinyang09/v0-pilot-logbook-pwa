/**
 * Pure halves of the server sync engine — no MongoDB import, so they are
 * unit-testable on their own. `engine.ts` does the IO around them.
 */

import type { SyncCollection } from "@/types/sync/sync.types"
import { compareAuthorship, toTimestamp } from "../authorship"
import { isSyncCollection } from "../schema"
import { diffFields, sameValue } from "../changes"
import { mergeParts } from "../merge-parts"

export interface PushItem {
  id: string
  type: "create" | "update" | "delete"
  timestamp: number
  collection: SyncCollection
  data: Record<string, unknown> & { id: string }
  retryCount?: number
  /** Fields this push changes; absent = the whole record (last-write-wins). */
  changedFields?: string[]
  /** The server version the edit was made against. */
  baseSeq?: number
  /** Put back from the pilot's own backup (`lib/backup/`). */
  restored?: boolean
}

export interface PushItemResult {
  queueItemId: string
  success: boolean
  /** The record was purged on another device — delete it locally. */
  rejected?: boolean
  /** The server already holds a NEWER version; `record` carries it. */
  stale?: boolean
  /**
   * The record as it now stands, when it differs from what the client sent —
   * another device changed other fields, or a field conflict went the other
   * way. The client rebases its copy onto it.
   */
  record?: Record<string, unknown>
  /** The seq this push was written at (absent when nothing was written). */
  serverSeq?: number
  /** Fields edited on two devices since their common base. */
  conflicts?: { field: string; winner: "incoming" | "server" }[]
  reason?: string
}

const MAX_ID_LENGTH = 200
const MAX_FIELDS = 500

/**
 * Validate and bucket a pushed batch by collection. An invalid item is poison:
 * reported as a failure (the client keeps it, and sends it again alone) rather
 * than silently dropped.
 */
export function validatePushItems(raw: unknown[]): {
  byCollection: Map<SyncCollection, PushItem[]>
  invalid: PushItemResult[]
} {
  const byCollection = new Map<SyncCollection, PushItem[]>()
  const invalid: PushItemResult[] = []
  for (const item of raw as Partial<PushItem>[]) {
    const data = item?.data as { id?: unknown } | undefined
    const ok =
      !!item &&
      typeof item.id === "string" &&
      (item.type === "create" || item.type === "update" || item.type === "delete") &&
      isSyncCollection(item.collection) &&
      !!data &&
      typeof data === "object" &&
      typeof data.id === "string" &&
      data.id.length > 0 &&
      data.id.length <= MAX_ID_LENGTH
    const fields = (item as { changedFields?: unknown } | null)?.changedFields
    const fieldsOk =
      fields === undefined ||
      (Array.isArray(fields) && fields.length <= MAX_FIELDS && fields.every((f) => typeof f === "string" && f.length <= 100))
    const base = (item as { baseSeq?: unknown } | null)?.baseSeq
    const baseOk = base === undefined || (typeof base === "number" && Number.isFinite(base) && base >= 0)
    if (!ok || !fieldsOk || !baseOk) {
      invalid.push({
        queueItemId: typeof item?.id === "string" ? item.id : "unknown",
        success: false,
        reason: "Invalid sync item",
      })
      continue
    }
    const list = byCollection.get(item.collection as SyncCollection) ?? []
    list.push(item as PushItem)
    byCollection.set(item.collection as SyncCollection, list)
  }
  return { byCollection, invalid }
}

/**
 * Ids derived from content, so a purged one can legitimately come back: every
 * comparison (`mismatch:<flight>:<field>`), and an IMPORTED duty
 * (`duty:<date>:<code>`, see `importedDutyId`). Random ids never recur.
 */
function isRecreatable(item: PushItem): boolean {
  if (item.collection === "discrepancies") return true
  // Briefings, NOTAMs and notes are keyed on what they are about (lib/briefing/ids.ts).
  if (item.collection === "briefings" || item.collection === "notams" || item.collection === "briefingNotes") return true
  return item.collection === "scheduleEntries" && item.data.id.startsWith("duty:")
}

/** One creation, not two that share a derived id: the moment it was made is the writer's own. */
function isSameCreation(item: PushItem, existing: Record<string, unknown>): boolean {
  const made = toTimestamp((item.data as Record<string, unknown>).createdAt)
  return made !== undefined && made === toTimestamp(existing.createdAt)
}

export type PushDecision = "insert" | "update" | "patch" | "delete" | "stale" | "rejected"

/**
 * What to do with one pushed item, given what the server holds.
 *
 * - a delete applies (tombstone first, then the record) — unless it is a
 *   purge of a record another device has since RESTORED, which is `stale`
 * - a write for a TOMBSTONED id is rejected — it was purged elsewhere, and
 *   re-creating it would resurrect it on every device (a DERIVED id made anew
 *   is inserted, see below)
 * - a write for a record the server doesn't have is an insert
 * - an update that says which fields it changed is a PATCH (field-level
 *   merge, `applyFieldPatch`) — the normal case for a current client, and so
 *   is a CREATE whose first sending landed without this device hearing
 * - otherwise (a whole-record write from an older build) last-write-wins by
 *   (updatedAt, deviceId); an equal or older version is `stale`
 */
export function decidePush(
  item: PushItem,
  existing: Record<string, unknown> | undefined,
  tombstoned: boolean
): PushDecision {
  if (item.type === "delete") {
    // A purge says "destroy what I saw binned at baseSeq". If the record is
    // LIVE on the server and has moved on since, another device restored it
    // and this one never heard — purging would delete the restored record
    // everywhere. Answer with the record instead. A delete without a base (an
    // older build, or a record this device never saw synced) applies as ever.
    if (
      existing &&
      typeof item.baseSeq === "number" &&
      existing.deletedAt == null &&
      typeof existing.serverSeq === "number" &&
      existing.serverSeq > item.baseSeq
    ) {
      return "stale"
    }
    return "delete"
  }
  if (tombstoned) {
    // A comparison's id is DERIVED (`mismatch:<flight>:<field>`), so a
    // re-import within the tombstone's 30 days recreates the same id on
    // purpose. Rejecting it deleted the new comparison — the licence record
    // — on every device, silently. A CREATE of such an id is a new record,
    // not a stale write; the engine clears the tombstone in the same
    // transaction. Random-id collections keep the rejection.
    // A briefing, a NOTAM and a note are written as an UPDATE from base 0 — the
    // writer held no row — so that is a creation too. Taken for a stale edit,
    // a NOTAM cleared a week after it lapsed and re-issued in the same words
    // was refused and deleted again on the device: it read NEW for ever and
    // its bookmark did nothing. A device that HAD the record (base > 0) and
    // missed its purge is still turned away.
    const created = item.type === "create" || (item.type === "update" && item.baseSeq === 0)
    // Put back from the pilot's backup: asked for by name, so the tombstone is
    // what is out of date. Refused, the restored record was deleted again here.
    if (created && (isRecreatable(item) || item.restored === true)) return "insert"
    return "rejected"
  }
  if (!existing) return "insert"
  if (item.type === "update" && Array.isArray(item.changedFields)) return "patch"
  // The SAME creation sent again: it landed, and its answer was lost on the way
  // back. Sent whole, it took back everything another device had put on the
  // record since — an iPad's remarks on a flight the phone had just made on a
  // poor signal. Only what this device has changed since making it is an edit.
  if (item.type === "create" && Array.isArray(item.changedFields) && isSameCreation(item, existing)) return "patch"
  return compareAuthorship(item.data as never, existing as never) > 0 ? "update" : "stale"
}

/** Who last changed a field, at which seq and when (server bookkeeping). */
export interface FieldVersion {
  seq: number
  at: number
  by: string
}
export type FieldVersions = Record<string, FieldVersion>

export interface FieldConflict {
  field: string
  winner: "incoming" | "server"
  /** The value that LOST — kept in `syncConflicts` so it can be put back. */
  discarded: unknown
  kept: unknown
  serverBy: string
  serverAt: number
  incomingBy: string
  incomingAt: number
}

/** Fields a patch may never touch — identity and server bookkeeping. */
const UNPATCHABLE = new Set([
  "id", "userId", "createdAt", "updatedAt", "deviceId", "syncStatus",
  "serverSeq", "syncedAt", "schemaVersion", "fieldVersions", "_id",
])

export function readFieldVersions(doc: Record<string, unknown> | undefined): FieldVersions {
  const raw = doc?.fieldVersions
  return raw && typeof raw === "object" && !Array.isArray(raw) ? { ...(raw as FieldVersions) } : {}
}

/**
 * Apply a field-level edit onto the stored document.
 *
 * For each field the client changed:
 * - nobody else changed it since the client's base → take the client's value
 * - ANOTHER device changed it since that base, to a different value → a
 *   genuine conflict: the later edit wins (device id breaks a tie), and the
 *   losing value is returned so it can be recorded. The pilot's NOTES keep
 *   both sides instead (`mergeParts`)
 *
 * A change since the base made by the SAME device is its own history (an edit
 * whose push was confirmed before this one was queued), not a conflict.
 *
 * Every other field keeps the stored value — which is the whole point: a
 * device that had not caught up no longer reverts what it never saw.
 */
export function applyFieldPatch(args: {
  existing: Record<string, unknown>
  incoming: Record<string, unknown>
  fields: string[]
  baseSeq: number
  deviceId: string
  editedAt: number
  seq: number
  collection?: SyncCollection
}): {
  doc: Record<string, unknown>
  fieldVersions: FieldVersions
  applied: string[]
  conflicts: FieldConflict[]
  /** Another device changed SOMETHING since the base — the client's copy is behind. */
  concurrent: boolean
} {
  const { existing, incoming, baseSeq, deviceId, editedAt, seq } = args
  const doc: Record<string, unknown> = { ...existing }
  const fieldVersions = readFieldVersions(existing)
  const applied: string[] = []
  const conflicts: FieldConflict[] = []

  const concurrent = Object.values(fieldVersions).some((v) => v && v.seq > baseSeq && v.by !== deviceId)

  for (const field of [...new Set(args.fields)]) {
    if (UNPATCHABLE.has(field)) continue
    let next = incoming[field]
    if (sameValue(existing[field], next)) continue

    const version = fieldVersions[field]
    const contested = !!version && version.seq > baseSeq && version.by !== deviceId
    let take = true
    if (contested) {
      const incomingWins = editedAt !== version.at ? editedAt > version.at : deviceId > version.by
      take = incomingWins
      conflicts.push({
        field,
        winner: incomingWins ? "incoming" : "server",
        discarded: incomingWins ? existing[field] ?? null : next ?? null,
        kept: incomingWins ? next ?? null : existing[field] ?? null,
        serverBy: version.by,
        serverAt: version.at,
        incomingBy: deviceId,
        incomingAt: editedAt,
      })
      const both = mergeParts(args.collection, field, incomingWins ? next : existing[field], incomingWins ? existing[field] : next)
      if (both !== undefined) {
        if (sameValue(existing[field], both)) continue
        next = both
        take = true
      }
    }
    if (!take) continue
    if (next === undefined) delete doc[field]
    else doc[field] = next
    fieldVersions[field] = { seq, at: editedAt, by: deviceId }
    applied.push(field)
  }

  return { doc, fieldVersions, applied, conflicts, concurrent }
}

/**
 * Field versions after a whole-record write (insert or last-write-wins
 * update): every field whose value moved is stamped with this write.
 */
export function stampChangedFields(
  existing: Record<string, unknown> | undefined,
  next: Record<string, unknown>,
  stamp: FieldVersion
): FieldVersions {
  const versions = readFieldVersions(existing)
  if (!existing) return versions
  for (const field of diffFields(existing, next)) versions[field] = stamp
  return versions
}

/** How far ahead of the server a device's clock is believed for a tiebreak. */
export const MAX_CLOCK_LEAD_MS = 5 * 60 * 1000

/**
 * The authoring device's edit time for a pushed item — used only to settle a
 * same-field conflict. Capped a few minutes past the server's clock: a device
 * whose clock runs hours fast would otherwise win every conflict it is part
 * of until real time caught up.
 */
export function editTime(item: PushItem, now: number): number {
  const at = toTimestamp(item.data.updatedAt) ?? now
  return Math.min(at, now + MAX_CLOCK_LEAD_MS)
}

/**
 * If a batch carries more than one item for the same record (it shouldn't —
 * the client compacts — but a hand-rolled or older client might), keep only
 * the LAST, and report the earlier ones as succeeded without writing them.
 * Two writes to one document in one bulkWrite would otherwise race on the
 * same seq block.
 */
export function dedupeByRecord(items: PushItem[]): { kept: PushItem[]; superseded: PushItem[] } {
  const lastIndex = new Map<string, number>()
  items.forEach((item, i) => lastIndex.set(item.data.id, i))
  const kept: PushItem[] = []
  const superseded: PushItem[] = []
  items.forEach((item, i) => (lastIndex.get(item.data.id) === i ? kept : superseded).push(item))
  return { kept, superseded }
}

/** Key for "this request wrote this record at this seq". */
/**
 * The stored documents for a set of record ids, ONE per id — and the copies
 * that should not exist.
 *
 * `{ userId, id }` is meant to be unique, but the unique index can only be
 * built once the collection holds no duplicates, and until then two concurrent
 * first pushes of one record each insert a copy. Production carried two such
 * pairs. Left alone they defeat the engine: a write's `replaceOne` lands on
 * whichever copy the server finds first (the OLDER one, in insertion order),
 * and a purge's `deleteOne` removes one copy and leaves the other standing.
 *
 * The record is the copy with the highest `serverSeq` — the last write the
 * cursor delivered, which is what every device already holds — with `_id` as
 * the tie-break. The others are superseded versions of the same record.
 */
export function newestCopies<T extends Record<string, unknown>>(
  docs: T[]
): { byId: Map<string, T>; superseded: T[] } {
  const seqOf = (d: T) => (typeof d.serverSeq === "number" ? d.serverSeq : 0)
  const byId = new Map<string, T>()
  const superseded: T[] = []
  for (const doc of docs) {
    const id = doc.id as string
    const held = byId.get(id)
    if (!held) {
      byId.set(id, doc)
      continue
    }
    const newer = seqOf(doc) > seqOf(held) || (seqOf(doc) === seqOf(held) && String(doc._id) > String(held._id))
    if (newer) {
      superseded.push(held)
      byId.set(id, doc)
    } else {
      superseded.push(doc)
    }
  }
  return { byId, superseded }
}

export const writtenKey = (collection: SyncCollection, id: string) => `${collection}:${id}`
