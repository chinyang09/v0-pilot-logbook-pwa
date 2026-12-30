/**
 * When this device last had everything the server has (the server's clock).
 *
 * A flight with no times is only "not logged" as far as THIS device knows: an
 * iPad with no Wi-Fi at the hotel said it, in amber, of a sector logged on the
 * phone eleven hours before (29 Dec 2026). It may as well be logged nowhere
 * (the owner), so neither is assumed: "not logged here", log it or sync.
 */

import { useSyncExternalStore } from "react"

let heard: number | null = null
let asked = false
const listeners = new Set<() => void>()

/** Told by the sync service as a round finishes. */
export function noteHeard(ms: number): void {
  asked = true
  if (heard === ms) return
  heard = ms
  listeners.forEach((l) => l())
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  if (!asked) {
    asked = true
    // Kept from the last session: the first sync of this one may be hours off.
    void import("@/lib/db").then(async ({ getLastSyncTime }) => {
      const kept = await getLastSyncTime()
      if (heard === null && kept !== null) noteHeard(kept)
    }).catch(() => {})
  }
  return () => {
    listeners.delete(cb)
  }
}

/** The last word from the server, where that was before `ms`; null when it was after, or none is known. */
export const unheardSince = (last: number | null, ms: number | null): number | null => (last !== null && ms !== null && last < ms ? last : null)

/** `unheardSince` for this device. Re-renders only as that answer changes, not on every sync. */
export function useUnheardSince(ms: number | null): number | null {
  return useSyncExternalStore(subscribe, () => unheardSince(heard, ms), () => null)
}
