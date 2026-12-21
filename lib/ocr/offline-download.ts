/**
 * When the device may fetch the offline photo reader's files (~27MB: the two
 * models and the engine's runtime) on its own — Muse audit, Dec 2026. The
 * service worker used to fetch them as it installed, for every visitor, the
 * sign-in page's included. Now the SIGNED-IN app asks, at idle, and only when:
 *
 * - the browser does not say the connection is metered or data-saving
 *   (`navigator.connection` — Chromium only; elsewhere unknown counts as fine),
 * - the storage has room for them several times over.
 *
 * Settings › Storage & Offline offers the same download by hand, whatever the
 * network, and says whether it is done.
 */

/** What the files weigh, give or take (measured Dec 2026). */
export const OFFLINE_OCR_BYTES = 28_000_000

/** Room the storage must have left, as a multiple of the files. */
const ROOM_FACTOR = 4

interface ConnectionLike {
  saveData?: boolean
  type?: string
  effectiveType?: string
}

/** The network as the browser describes it: metered (or saving data), or not known to be. */
export function connectionIsMetered(connection: ConnectionLike | undefined | null): boolean {
  if (!connection) return false
  if (connection.saveData) return true
  if (connection.type === "cellular") return true
  // A slow link is metered in effect: 27MB at 2G speeds is most of an hour.
  return connection.effectiveType === "slow-2g" || connection.effectiveType === "2g"
}

/** Whether `usage` of `quota` leaves room for the files. Unknown storage counts as room. */
export function storageHasRoom(usage: number | null | undefined, quota: number | null | undefined): boolean {
  if (usage == null || quota == null || quota <= 0) return true
  return quota - usage >= OFFLINE_OCR_BYTES * ROOM_FACTOR
}

/** Whether now is a time to fetch the files without asking. */
export async function mayFetchOfflineOcr(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.onLine) return false
  const connection = (navigator as Navigator & { connection?: ConnectionLike }).connection
  if (connectionIsMetered(connection)) return false
  try {
    const est = await navigator.storage?.estimate?.()
    return storageHasRoom(est?.usage ?? null, est?.quota ?? null)
  } catch {
    return true
  }
}
