/**
 * GATE CHANGES — what a gate was before it moved (the owner, Dec 2026, after
 * a boarding-pass experiment: a changed field lifts on a plate with the old
 * value struck through).
 *
 * Every published gate the deck sees is remembered by leg and end. When a
 * later answer names ANOTHER gate, the one it replaced is kept beside it for
 * `CHANGE_SHOWN_MS`, so the ticket can say "B14, was B12" instead of quietly
 * swapping one for the other. An EXPECTED gate (taken across a short turn) is
 * a guess, not a publication: it is neither remembered nor called a change.
 */

export interface SeenGate {
  /** The gate as last published. */
  gate: string
  /** The gate it replaced, while the change is fresh. */
  was?: string
  /** When the change was seen. */
  changedAt?: number
  /** When this end was last seen — old entries are dropped. */
  at: number
}

export type SeenGates = Record<string, SeenGate>

/** How long a change is shown after it is seen. */
export const CHANGE_SHOWN_MS = 6 * 3600_000
/**
 * How long an end is remembered after it was last seen — long enough that a
 * flown leg keeps its gates on the deck (the owner, 22 Dec 2026: old flights'
 * gates were gone after three days), and the newest `SEEN_KEEP_MAX` at most.
 */
export const SEEN_KEEP_MS = 120 * 86_400_000
export const SEEN_KEEP_MAX = 1000

/** The key of one end of one leg. */
export const gateKey = (legId: string, end: "dep" | "arr") => `${legId}:${end}`

/**
 * The record after seeing `gate` at `key` (published, not expected). The SAME
 * object back when nothing changed, so a caller can tell there is nothing to
 * write.
 */
export function noteGate(seen: SeenGates, key: string, gate: string, now: number): SeenGates {
  const g = gate.trim()
  if (!g) return seen
  const prev = seen[key]
  if (prev && prev.gate === g) {
    // Seen again: kept fresh, the change (if any) left as it was. Touched at
    // most hourly, so a deck refreshing every few minutes writes nothing.
    return now - prev.at < 3600_000 ? seen : { ...seen, [key]: { ...prev, at: now } }
  }
  if (!prev) return { ...seen, [key]: { gate: g, at: now } }
  return { ...seen, [key]: { gate: g, was: prev.gate, changedAt: now, at: now } }
}

/** What the ticket shows as the gate it replaced — while the change is fresh, and only for the gate still showing. */
export function gateWas(seen: SeenGates, key: string, gate: string | undefined, now: number): string | null {
  const s = seen[key]
  if (!s || !gate || s.gate !== gate.trim() || !s.was || s.changedAt == null) return null
  return now - s.changedAt <= CHANGE_SHOWN_MS ? s.was : null
}

/** The record without ends not seen for `SEEN_KEEP_MS`, and only the newest `SEEN_KEEP_MAX`. */
export function pruneGates(seen: SeenGates, now: number): SeenGates {
  let out: SeenGates | null = null
  for (const [k, v] of Object.entries(seen)) {
    if (now - v.at > SEEN_KEEP_MS) {
      out ??= { ...seen }
      delete out[k]
    }
  }
  const kept = out ?? seen
  const keys = Object.keys(kept)
  if (keys.length <= SEEN_KEEP_MAX) return kept
  const newest = keys.sort((a, b) => kept[b].at - kept[a].at).slice(0, SEEN_KEEP_MAX)
  return Object.fromEntries(newest.map((k) => [k, kept[k]]))
}
