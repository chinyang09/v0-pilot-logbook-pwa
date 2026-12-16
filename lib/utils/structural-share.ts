/**
 * Keep what did not change.
 *
 * A list read back from IndexedDB is a set of NEW objects every time, even
 * when one row of six hundred changed — so every memoised row (a logbook card,
 * a crew row) and every memo keyed on a row saw a new value and redrew. A
 * sync from another device that edited one flight redrew every visible
 * flight card (measured: ~340 components at 4× for a one-row change).
 *
 * `shareUnchanged` hands back the PREVIOUS object for every row that is
 * deep-equal to it, and the previous ARRAY itself when nothing moved, so a
 * row's identity changes exactly when its content does. Records are plain
 * data (what IndexedDB stores: objects, arrays, primitives), which is all
 * `deepEqual` has to know about.
 */

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    // NaN is the one primitive not equal to itself.
    return a !== a && b !== b
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false
    return true
  }
  if (Array.isArray(b)) return false
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
  }
  const ka = Object.keys(a as object)
  const kb = Object.keys(b as object)
  if (ka.length !== kb.length) return false
  const ob = b as Record<string, unknown>
  const oa = a as Record<string, unknown>
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(ob, k) || !deepEqual(oa[k], ob[k])) return false
  }
  return true
}

/**
 * `next` with every row deep-equal to its previous self (by `id`) replaced by
 * that previous object; `prev` itself when the two lists are the same rows in
 * the same order.
 */
export function shareUnchanged<T extends { id: string }>(prev: readonly T[] | undefined | null, next: T[]): T[] {
  if (!prev || prev.length === 0) return next
  const byId = new Map<string, T>()
  for (const row of prev) byId.set(row.id, row)
  let same = prev.length === next.length
  const out = new Array<T>(next.length)
  for (let i = 0; i < next.length; i++) {
    const row = next[i]
    const old = byId.get(row.id)
    const kept = old !== undefined && deepEqual(old, row) ? old : row
    out[i] = kept
    if (same && kept !== prev[i]) same = false
  }
  return same ? (prev as T[]) : out
}
