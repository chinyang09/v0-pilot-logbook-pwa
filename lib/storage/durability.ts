/**
 * Keeping the offline app on the device.
 *
 * IndexedDB (the logbook and the sync queue — every edit not yet pushed) and
 * the service worker's caches (the pages, their code, the OCR models) are
 * "best effort" storage unless the browser is asked to keep them: Safari
 * evicts a site's storage it thinks unused, Chrome evicts under pressure.
 * Installed apps are usually granted persistence; asking is free and silent.
 *
 * At launch the app asks (`requestPersistentStorage`), reads how much it
 * holds against the quota, and has the service worker CHECK its caches and
 * put back only what is missing or of another build (`HEAL_CACHES` in sw.js)
 * — a cache the browser emptied is repaired before the pilot is next offline,
 * and an untouched one costs no network at all. A wiped IndexedDB heals by
 * itself: no cursors means the next sync pulls everything again.
 */

/** Storage at this share of the quota or more: the caches are trimmed. */
const TIGHT_SHARE = 0.8

export async function requestPersistentStorage(): Promise<boolean | null> {
  try {
    const storage = typeof navigator !== "undefined" ? navigator.storage : undefined
    if (!storage?.persist) return null
    if (await storage.persisted?.()) return true
    const granted = await storage.persist()
    if (!granted) console.log("[Storage] persistent storage not granted - data may be evicted under pressure")
    return granted
  } catch {
    return null
  }
}

export interface StorageReading {
  persisted: boolean | null
  usage: number | null
  quota: number | null
  /** Usage over quota, 0..1, when both are known. */
  share: number | null
}

export async function readStorage(persisted: boolean | null): Promise<StorageReading> {
  try {
    const est = await navigator.storage?.estimate?.()
    const usage = typeof est?.usage === "number" ? est.usage : null
    const quota = typeof est?.quota === "number" && est.quota > 0 ? est.quota : null
    return { persisted, usage, quota, share: usage != null && quota != null ? usage / quota : null }
  } catch {
    return { persisted, usage: null, quota: null, share: null }
  }
}

/** Whether a reading says the caches should be trimmed now. */
export function storageIsTight(reading: StorageReading): boolean {
  return reading.share != null && reading.share >= TIGHT_SHARE
}

/**
 * The launch's check. `pages` are the routes the app must be able to start
 * on offline, `build` the build this page is running (its pages are kept of
 * that build). Online only — repairing needs the network, and offline the
 * caches are what is serving the app.
 */
export async function checkStorageOnLaunch(pages: readonly string[], build: string | null): Promise<void> {
  if (typeof navigator === "undefined" || !navigator.onLine) return
  const persisted = await requestPersistentStorage()
  const reading = await readStorage(persisted)
  if (reading.usage != null && reading.quota != null) {
    console.log(
      `[Storage] ${(reading.usage / 1e6).toFixed(1)}MB of ${(reading.quota / 1e6).toFixed(0)}MB` +
        (persisted ? ", persistent" : persisted === false ? ", not persistent" : ""),
    )
  }
  if (!("serviceWorker" in navigator)) return
  try {
    const reg = await navigator.serviceWorker.ready
    // The OCR files are put back only on a network that is not metered and
    // with room to spare (`mayFetchOfflineOcr`): 27MB is not a launch's to
    // spend on a phone's data plan.
    const { mayFetchOfflineOcr } = await import("@/lib/ocr/offline-download")
    const models = !storageIsTight(reading) && (await mayFetchOfflineOcr())
    reg.active?.postMessage({ type: "HEAL_CACHES", pages: [...pages], build, trim: storageIsTight(reading), models })
  } catch {
    // Best effort.
  }
}
