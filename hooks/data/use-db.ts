"use client"

import { useSyncExternalStore } from "react"
import { mutate } from "swr"
import { cache as swrCache } from "swr/_internal"
import { shareUnchanged } from "@/lib/utils/structural-share"
import { keyNeedsRefresh } from "@/lib/utils/refresh-keys"
// Not from "@/lib/db": that brings every store, and the sign-in page loads this.
import { initializeDB } from "@/lib/db/init"
import { userDb } from "@/lib/db/user-db"
import type { FlightLog } from "@/types/entities/flight.types"
import { patchFlightList } from "@/lib/utils/flight-sort"

/**
 * SWR cache keys for data hooks
 */
/**
 * A list read back from IndexedDB with every unchanged row kept as the object
 * already in the cache (`shareUnchanged`), so a sync or a write that touched
 * one row redraws that row's card and nothing else.
 */
export function keepUnchangedRows<T extends { id: string }>(key: string, next: T[]): T[] {
  const prev = (swrCache.get(key) as { data?: unknown } | undefined)?.data
  return shareUnchanged(Array.isArray(prev) ? (prev as T[]) : null, next)
}

export const CACHE_KEYS = {
  flights: "idb:flights",
  aircraft: "idb:aircraft",
  referenceAircraft: "idb:referenceAircraft",
  airports: "idb:airports",
  personnel: "idb:personnel",
  stats: "idb:stats",
  dbReady: "idb:ready",
  // Roster
  schedule: "idb:schedule",
  currencies: "idb:currencies",
  discrepancies: "idb:discrepancies",
}

// ── DB readiness, as a module store ──────────────────────────────────────────
//
// One process-wide answer, published through useSyncExternalStore rather than
// held per-hook.
//
// It used to be a `useState(false)` + effect in every consumer, which meant
// every page that reads data rendered ONCE as "not ready" and then again as
// ready — even when the database had been open since the first page. That
// first render is what put a skeleton on screen for a frame on every mount of
// every list, and there are five of them mounted at once. A store makes the
// answer available during the FIRST render of a page that mounts after init,
// so those pages paint their data straight away and never flash.
//
// Snapshots must be referentially stable, so the returned object is cached and
// only rebuilt on an actual transition.
let dbInitialized = false
let dbInitPromise: Promise<boolean> | null = null
interface DBSnapshot {
  isReady: boolean
  isLoading: boolean
  /** The database could not be opened (yet) — NOT an empty logbook. */
  failed?: boolean
}
let dbSnapshot: DBSnapshot = { isReady: false, isLoading: true }
const dbListeners = new Set<() => void>()

const SERVER_SNAPSHOT: DBSnapshot = { isReady: false, isLoading: true }

function setDBSnapshot(next: DBSnapshot) {
  if (
    next.isReady === dbSnapshot.isReady &&
    next.isLoading === dbSnapshot.isLoading &&
    !!next.failed === !!dbSnapshot.failed
  ) {
    return
  }
  dbSnapshot = next
  dbListeners.forEach((l) => l())
}

/**
 * A failed open is retried, not final. It was final: a database slow to open
 * (a resumed iOS app, another tab mid-upgrade) missed the 10s deadline once
 * and every page showed its EMPTY state for the rest of the session — the
 * dashboard read "NO FLIGHTS YET" over a full logbook. `failed` lets the shell
 * say what is actually wrong while the retries run.
 */
const DB_RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000]
let dbRetryCount = 0

function scheduleDBRetry() {
  if (dbRetryCount >= DB_RETRY_DELAYS_MS.length) return
  const delay = DB_RETRY_DELAYS_MS[dbRetryCount++]
  setTimeout(() => {
    dbInitPromise = null
    void checkDBReady()
  }, delay)
}

/** Try to open the database again now (the "Retry" in the storage notice). */
export function retryDBOpen() {
  if (dbInitialized) return
  dbRetryCount = 0
  dbInitPromise = null
  setDBSnapshot({ isReady: false, isLoading: true })
  void checkDBReady()
}

/**
 * Reset DB initialization state (called on logout so re-login re-initializes)
 */
export function resetDBState() {
  dbInitialized = false
  dbInitPromise = null
  dbRetryCount = 0
  setDBSnapshot({ isReady: false, isLoading: true })
}

/**
 * Check if the database is ready
 * Used internally by data hooks
 */
export async function checkDBReady(): Promise<boolean> {
  if (typeof window === "undefined") return false

  if (dbInitialized) return true

  if (!dbInitPromise) {
    dbInitPromise = initializeDB()
      .then((ready) => {
        dbInitialized = ready
        if (ready) dbRetryCount = 0
        setDBSnapshot({ isReady: ready, isLoading: false, failed: !ready })
        if (!ready) scheduleDBRetry()
        return ready
      })
      .catch((error) => {
        // Stop reporting "loading", report FAILED, and retry on a backoff.
        console.error("[UserDB] Initialization failed:", error)
        setDBSnapshot({ isReady: false, isLoading: false, failed: true })
        scheduleDBRetry()
        return false
      })
  }

  return dbInitPromise
}

function subscribeDBReady(onChange: () => void) {
  dbListeners.add(onChange)
  // Mounting a consumer is what opens the database — same trigger as the
  // effect this replaced, just without the extra render it cost.
  void checkDBReady()
  return () => {
    dbListeners.delete(onChange)
  }
}

const getDBSnapshot = () => dbSnapshot
const getDBServerSnapshot = () => SERVER_SNAPSHOT

/**
 * Hook for DB ready state
 */
export function useDBReady() {
  return useSyncExternalStore(subscribeDBReady, getDBSnapshot, getDBServerSnapshot)
}

/** Coalesces overlapping refreshes — see `refreshAllData`. */
let refreshInFlight: Promise<unknown> | null = null

/**
 * Refresh what a sync changed: the lists of the collections it wrote, and
 * every derived key. A pull of one crew card no longer re-reads six hundred
 * flights (and, before `keepUnchangedRows`, redrew every card showing one).
 */
export async function refreshChangedData(
  changed: ReadonlySet<string> | null,
  ids?: ReadonlyMap<string, ReadonlySet<string> | null>,
): Promise<void> {
  if (!changed) {
    await refreshAllData()
    return
  }
  // The flights the sync wrote, read and put in place; the other ~600 rows
  // stay as they are (re-reading the table to find one changed flight was
  // most of a background pull's main-thread time: the read's deserialising
  // and the garbage after it). Falls back to the whole read when it cannot.
  const flightIds = ids?.get("flights")
  const patched = changed.has("flights") && flightIds ? await patchCachedRows(CACHE_KEYS.flights, flightIds) : false
  await mutate((key) => (patched && key === CACHE_KEYS.flights ? false : keyNeedsRefresh(key, changed)))
}

/**
 * Put the given flights, as now stored, into the cached flight list, in list
 * order; a row now binned or gone leaves it. False when there is no list to
 * patch (nothing has read it) or the read failed — the caller re-reads it.
 */
async function patchCachedRows(key: string, ids: ReadonlySet<string>): Promise<boolean> {
  const prev = (swrCache.get(key) as { data?: unknown } | undefined)?.data
  if (!Array.isArray(prev)) return false
  try {
    const rows = await userDb.flights.bulkGet([...ids])
    const next = patchFlightList(prev as FlightLog[], ids, rows)
    if (next !== prev) await mutate(key, next, { revalidate: false })
    return true
  } catch {
    return false
  }
}

/**
 * Refresh every cached IndexedDB-backed collection.
 *
 * A KEY FILTER, not a hardcoded list. `mutate(fn)` revalidates only the keys
 * actually present in the SWR cache, so this costs one Dexie read per
 * collection a mounted page is really showing — and it can't go stale the way
 * the old four-key list had: the roster, currencies and discrepancies caches
 * were never in it, so those pages kept showing pre-sync numbers until they
 * remounted.
 *
 * Concurrent callers share ONE pass. `onDataChanged` fires once per sync
 * cycle but several always-mounted subscribers can land on the same tick (the
 * provider plus a keep-alive page's own re-activation refresh), and each
 * duplicate was a full re-read of every table plus the re-render it triggers.
 * Callers still get a promise that resolves when the data is actually in.
 */
export async function refreshAllData() {
  if (refreshInFlight) return refreshInFlight
  console.log("[Data] Refreshing all data from IndexedDB...")
  // No data argument — a background revalidation that keeps the existing cache
  // visible during the re-fetch. Passing `undefined` as data would clear it,
  // flipping isLoading true and flashing a skeleton while Dexie resolves.
  refreshInFlight = mutate(
    (key) => typeof key === "string" && key.startsWith("idb:"),
  ).finally(() => {
    refreshInFlight = null
  })
  await refreshInFlight
  console.log("[Data] All data refreshed")
}
