import { diffFields } from "@/lib/sync/changes"

/**
 * Keys the sync writes back onto a row without anyone editing it: the ack of
 * a push stamps these, and they must not make a blank row count as edited.
 * (`diffFields` already skips the envelope — ids, stamps, seqs.)
 */
const SYNC_STAMPS = new Set(["mongoId", "lastSyncedAt"])

/**
 * Is `current` still the record as it was `created` — nothing typed, picked
 * or calculated into it since? Null, undefined, absent and an empty list all
 * count as the same nothing, as the sync counts them.
 */
export function isUntouchedSince(created: object, current: object): boolean {
  return diffFields(created as Record<string, unknown>, current as Record<string, unknown>).every((k) => SYNC_STAMPS.has(k))
}
