/**
 * Reference database (persists across sessions)
 *
 * Contains read-only reference data that doesn't sync:
 * - Airports (from public JSON)
 * - Aircraft database (MongoDB-synced aircraft references)
 * - Aircraft types (ICAO DOC 8643 type designators)
 * - Metadata (version info, cache timestamps)
 */

import Dexie, { type Table } from "dexie"
import type { Airport } from "@/types/entities/airport.types"
import type { AircraftReference } from "@/types/entities/aircraft.types"
import type { AircraftTypeRaw } from "@/types/entities/aircraft-type.types"

interface ReferenceMetadata {
  key: string
  value: any
  updatedAt: number
}

class ReferenceDatabase extends Dexie {
  airports!: Table<Airport, string>
  aircraftDatabase!: Table<AircraftReference, string>
  aircraftTypes!: Table<AircraftTypeRaw, string>
  metadata!: Table<ReferenceMetadata, string>

  constructor() {
    super("PilotLogbook_Reference")

    this.version(1).stores({
      airports: "icao, iata, name, id, isFavorite",
      aircraftDatabase: "registration",
      metadata: "key",
    })

    this.version(2).stores({
      airports: "icao, iata, name, id, isFavorite",
      aircraftDatabase: "registration",
      aircraftTypes: "d, m, n",
      metadata: "key",
    })

    // v3: Remove model name index from aircraftTypes (compact format no longer has `n`)
    this.version(3).stores({
      airports: "icao, iata, name, id, isFavorite",
      aircraftDatabase: "registration",
      aircraftTypes: "d, m",
      metadata: "key",
    })
  }

  /**
   * Get metadata value by key
   */
  async getMetadata(key: string): Promise<any> {
    const record = await this.metadata.get(key)
    return record?.value
  }

  /**
   * Set metadata value
   */
  async setMetadata(key: string, value: any): Promise<void> {
    await this.metadata.put({
      key,
      value,
      updatedAt: Date.now(),
    })
  }

  /**
   * Check if airports need to be reloaded
   */
  async shouldReloadAirports(currentVersion: string): Promise<boolean> {
    const storedVersion = await this.getMetadata("airport_version")
    return storedVersion !== currentVersion
  }
}

export const referenceDb = new ReferenceDatabase()

/**
 * Initialize the reference database
 */
export async function initializeReferenceDB(): Promise<boolean> {
  try {
    const openPromise = referenceDb.open()
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Reference database open timeout")), 10000)
    )

    await Promise.race([openPromise, timeoutPromise])
    console.log("[ReferenceDB] Database initialized successfully")
    return true
  } catch (error) {
    console.error("[ReferenceDB] Failed to initialize:", error)
    return false
  }
}

const REFERENCE_RETRY_MS = [2_000, 8_000]
/** Launches in a row it would not open: the second throws it away and starts it again. */
const REFERENCE_FAILS_KEY = "ooo:reference-db-failed"
let referenceFailed = false
const referenceListeners = new Set<() => void>()

/** Airport and aircraft details cannot be read on this device: for the notice that says so. */
export const isReferenceDBFailed = () => referenceFailed
export function onReferenceDB(listener: () => void): () => void {
  referenceListeners.add(listener)
  return () => void referenceListeners.delete(listener)
}

/**
 * Open it, trying again a little later. One that fails launch after launch is
 * damaged, and everything in it can be had again (the bundled airports, the
 * shared pool), so it is deleted and made anew. Not on the first: a phone
 * waking up can be slow to open any database.
 */
export async function keepReferenceDBOpen(attempt = 0): Promise<void> {
  const kept = typeof localStorage === "undefined" ? null : localStorage
  const fails = Number(kept?.getItem(REFERENCE_FAILS_KEY)) || 0
  let open = await initializeReferenceDB()
  if (!open && attempt < REFERENCE_RETRY_MS.length) {
    setTimeout(() => void keepReferenceDBOpen(attempt + 1), REFERENCE_RETRY_MS[attempt])
    return
  }
  if (!open && fails > 0) {
    console.error("[ReferenceDB] Would not open on two launches: starting it again")
    await referenceDb.delete().catch((error) => console.error("[ReferenceDB] Could not be deleted:", error))
    open = await initializeReferenceDB()
  }
  if (open) kept?.removeItem(REFERENCE_FAILS_KEY)
  else kept?.setItem(REFERENCE_FAILS_KEY, String(fails + 1))
  referenceFailed = !open
  for (const l of referenceListeners) l()
}
