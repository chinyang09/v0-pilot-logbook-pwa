/**
 * A bound on the answers SWR keeps for keys nobody is showing.
 *
 * SWR's cache never forgets a key. Most of the app's keys are fixed (`idb:
 * flights`, `idb:crew` …), but some are made from what is on screen — the
 * Flight Deck's weather, runways, airport data, gates and alternates are keyed
 * by the duty's airports (`lookup:…`), a briefing by its id (~65KB each) — so
 * a long session of scrolling the timeline through duties, or opening
 * briefings, left every answer it had ever had in memory.
 *
 * Only keys no mounted hook is reading are ever dropped (a paused hook behind
 * another tab is still mounted), and the most recently FIRST-asked of them are
 * kept, so stepping back to a duty just looked at still answers at once.
 */

import { cache, SWRGlobalState } from "swr/_internal"

/** Keys made from what is on screen — the ones that can pile up. */
const VARIABLE_PREFIXES = ["lookup:", "idb:briefing:", "idb:aircraft-records:"]

/** How many answers for keys nobody is reading are kept. */
export const KEEP_IDLE_ENTRIES = 24

/**
 * Which keys to drop: of `keys` (oldest first, as the cache holds them), the
 * variable ones nobody is reading, all but the newest `keep`.
 */
export function idleKeysToDrop(keys: Iterable<string>, inUse: (key: string) => boolean, keep = KEEP_IDLE_ENTRIES): string[] {
  const idle: string[] = []
  for (const key of keys) {
    if (typeof key !== "string" || !VARIABLE_PREFIXES.some((p) => key.startsWith(p))) continue
    if (!inUse(key)) idle.push(key)
  }
  return idle.slice(0, Math.max(0, idle.length - keep))
}

/** Drop the answers `idleKeysToDrop` names from SWR's default cache. Returns how many. */
export function trimIdleSWRCache(keep = KEEP_IDLE_ENTRIES): number {
  try {
    const state = SWRGlobalState.get(cache)
    if (!state) return 0
    // [EVENT_REVALIDATORS, MUTATION, FETCH, PRELOAD]: a mounted hook has a
    // revalidator under its key; a request in flight is under FETCH.
    const [revalidators, , fetching] = state as unknown as [
      Record<string, unknown[] | undefined>,
      unknown,
      Record<string, unknown>,
    ]
    const drop = idleKeysToDrop(cache.keys() as IterableIterator<string>, (key) => (revalidators[key]?.length ?? 0) > 0 || key in fetching, keep)
    for (const key of drop) cache.delete(key)
    return drop.length
  } catch {
    return 0 // best-effort: a change in SWR's internals must never break the app
  }
}
