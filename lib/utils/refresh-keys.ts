/**
 * The base lists and the collection each is read from. A key that is one of
 * these, or starts with one and a ":", is re-read after a sync only when its
 * collection changed; every other `idb:` key (derived figures, lookups keyed
 * on what is on screen) is re-read after every sync, as before.
 */
const KEY_COLLECTIONS: readonly (readonly [string, string])[] = [
  ["idb:flights", "flights"],
  ["idb:personnel", "personnel"],
  ["idb:aircraft", "aircraft"],
  ["idb:schedule", "scheduleEntries"],
  ["idb:currencies", "currencies"],
  ["idb:discrepancies", "discrepancies"],
  ["idb:briefing", "briefings"],
  ["idb:notams", "notams"],
  ["idb:experience-before", "settings"],
  ["idb:note", "briefingNotes"],
  ["idb:referenceAircraft", "aircraftReference"],
  ["idb:aircraft-reference", "aircraftReference"],
  // Not synced: a sync never moves them, local writes refresh them themselves.
  ["idb:airports", "airports"],
]

/** Whether a sync that wrote `changed` (null: unknown) has to re-read `key`. */
export function keyNeedsRefresh(key: unknown, changed: ReadonlySet<string> | null): boolean {
  if (typeof key !== "string" || !key.startsWith("idb:")) return false
  if (!changed) return true
  for (const [base, collection] of KEY_COLLECTIONS) {
    if (key === base || key.startsWith(base + ":")) return changed.has(collection)
  }
  return true
}
