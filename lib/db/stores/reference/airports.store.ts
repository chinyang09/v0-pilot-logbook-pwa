/**
 * Airports store operations (reference data)
 *
 * Combines:
 * - Local JSON loading and caching
 * - Search functionality
 * - Favorites and recents management
 * - Timezone utilities
 */

import { referenceDb } from "../../reference-db"
import {
  AIRPORT_DATA_VERSION,
  AIRPORT_SOURCE_URL,
  writeAirportRows,
  type AirportSeedMessage,
} from "./airport-seed"
import type { Airport } from "@/types/entities/airport.types"
import { tzFormatter, tzOffsetName, offsetHoursFromName } from "@/lib/utils/tz-format"
import { icaoForIataAt } from "@/lib/airports/code-changes"
import { otherNames } from "@/lib/airports/place-name"
import { nearestZone } from "@/lib/airports/nearest-zone"
import type { LatLon } from "@/lib/utils/geo"

// ============================================
// Configuration
// ============================================

const DATA_VERSION = AIRPORT_DATA_VERSION

// ============================================
// Public API - Data Loading
// ============================================

/**
 * Bumped by every write to the airports table, so a cached in-memory copy can
 * tell whether it is still current.
 *
 * `useAirportDatabase` used to re-read the WHOLE table from IndexedDB on every
 * mount — ten thousand records deserialised each time the flight form opened,
 * i.e. on every flight tap — because a blind reload was the only way it could
 * notice an airport added by the import enricher (which writes to Dexie
 * directly, not through the hook). A counter says the same thing precisely:
 * the hook reloads when something actually changed and skips otherwise.
 *
 * Every write to `referenceDb.airports` starts in THIS FILE — the seed (which
 * may run in `airport-seed.worker.ts`, and is counted when it reports done),
 * add-custom and toggle-favorite — so this stays trustworthy as long as new
 * writers bump it too.
 */
let airportsRevision = 0

/** The current airports-table revision. See `airportsRevision`. */
export function getAirportsRevision(): number {
  return airportsRevision
}


/**
 * How far a seed has got, 0..1, for anyone waiting on it.
 *
 * A first seed takes seconds on a fresh device, and the import awaits it
 * before parsing — so a new user's first import (a LogTen migration, very
 * often) sat on an unmoving "Reading 5%" for ~14s. The import dialog
 * subscribes and shows it; nothing else needs to.
 */
const seedListeners = new Set<(fraction: number) => void>()
export function onAirportSeedProgress(listener: (fraction: number) => void): () => void {
  seedListeners.add(listener)
  return () => {
    seedListeners.delete(listener)
  }
}

let rebuildInFlight: Promise<Airport[]> | null = null

function rebuildAirportsTable(rawData: Record<string, any>): Promise<Airport[]> {
  // Two hooks mounting together used to seed the table twice over.
  rebuildInFlight ??= seedAirportsTable(rawData).finally(() => {
    rebuildInFlight = null
  })
  return rebuildInFlight
}

async function seedAirportsTable(rawData: Record<string, any>): Promise<Airport[]> {
  const airports = await writeAirportRows(rawData, (done) => seedListeners.forEach((listener) => listener(done)))
  airportsRevision++
  return airports
}

/**
 * Whether the table is known to hold the whole bundled dataset. Until it does,
 * a lookup that finds nothing means "not written YET", not "no such airport" —
 * a new install seeds ~29k rows over ~15s, and a flight opened in that window
 * read its airports as missing and saved its night time and landings as zeros.
 */
let airportsSeeded = false
export function isAirportTableSeeded(): boolean {
  return airportsSeeded
}

/**
 * Seed from the bundled file — in a WORKER where one can be started.
 *
 * The file is 5.7MB of JSON, and `response.json()` parses it on the calling
 * thread: on the main thread that was a ~500ms task (4× CPU throttle) on the
 * tap that opened a new install's first flight, followed by ~120 chunked
 * writes each serialising its rows on the main thread too. The worker does the
 * fetch, the parse, the mapping and every write, so the page only hears the
 * progress and the end. The table, the chunking and the version stamp are the
 * same code either way (`writeAirportRows`). With no worker (or one that will
 * not start) it runs here, as it always did.
 */
let sourceSeedInFlight: Promise<void> | null = null

function seedFromSource(): Promise<void> {
  sourceSeedInFlight ??= (async () => {
    try {
      if (!(await seedInWorker())) {
        const response = await fetch(AIRPORT_SOURCE_URL)
        if (!response.ok) throw new Error(`Failed to fetch: ${response.status}`)
        await rebuildAirportsTable(await response.json())
      }
      airportsSeeded = true
    } finally {
      sourceSeedInFlight = null
    }
  })()
  return sourceSeedInFlight
}

/** True when the worker seeded the table; false when no worker could run it. */
function seedInWorker(): Promise<boolean> {
  if (typeof Worker === "undefined") return Promise.resolve(false)
  let worker: Worker
  try {
    worker = new Worker(new URL("./airport-seed.worker.ts", import.meta.url), { type: "module" })
  } catch {
    return Promise.resolve(false)
  }
  return new Promise<boolean>((resolve, reject) => {
    let started = false
    worker.onmessage = ({ data }: MessageEvent<AirportSeedMessage>) => {
      started = true
      if (data.type === "progress") {
        seedListeners.forEach((listener) => listener(data.done))
        return
      }
      worker.terminate()
      if (data.type === "done") {
        airportsRevision++
        resolve(true)
      } else {
        reject(new Error(data.error))
      }
    }
    // A worker that never got going (its script would not load) is not an
    // answer about the data: run the seed here instead.
    worker.onerror = (event) => {
      event.preventDefault()
      worker.terminate()
      if (started) reject(new Error(event.message || "Airport seed worker failed"))
      else resolve(false)
    }
    worker.postMessage({ type: "seed" })
  })
}

/**
 * Make sure the bundled airport dataset is in IndexedDB, WITHOUT reading it
 * back. The table is otherwise only seeded by the hooks that list airports
 * (the airports page, the flight form), so a pilot who opened the app on the
 * logbook and imported a report straight away ran every lookup against an
 * empty table: a Local Base report could not resolve its own base, every
 * sector failed to convert to UTC and was dropped in silence, and the review
 * then offered to delete the flights it should have matched. Anything that
 * resolves airports in bulk (the report imports) calls this first.
 *
 * Concurrent callers share one load. Never throws — a failed load leaves the
 * table as it was, and the caller's own lookups decide what that means.
 */
let ensureAirportsInFlight: Promise<void> | null = null

export function ensureAirportDatabase(): Promise<void> {
  if (!ensureAirportsInFlight) {
    ensureAirportsInFlight = (async () => {
      try {
        const [storedVersion, count] = await Promise.all([
          referenceDb.getMetadata("airport_version"),
          referenceDb.airports.count(),
        ])
        if (storedVersion === DATA_VERSION && count > 0) {
          airportsSeeded = true
          return
        }
        await seedFromSource()
      } catch (error) {
        console.error("[Airport DB] Could not seed the airports table:", error)
      }
    })().finally(() => {
      ensureAirportsInFlight = null
    })
  }
  return ensureAirportsInFlight
}

/**
 * What the airports LIST holds per airport: the code it is listed and
 * searched by, and the two lines its card shows.
 *
 * The page used to hold the whole stored row — id, state, coordinates,
 * elevation and time zone too — for ~29k airports, about 5MB, to draw cards
 * that read five of them. Nothing on the list needs the rest: the detail
 * panel, the flight form and every lookup ask the table by key
 * (`getAirportByIcao`). Measured in the browser: 5.0MB → 3.2MB for the table.
 */
export type AirportListRow = {
  icao: string
  iata: string
  name: string
  city: string
  country: string
  /** Absent, not `false`, when not a favourite — a key costs a slot per row. */
  isFavorite?: true
}

/**
 * One row in the list's shape. A fresh literal, so every row shares one
 * hidden class with its properties in the object (a row read from IndexedDB
 * keeps them in a separate backing store), and city and country — repeated
 * across thousands of rows, and a fresh copy in every row IndexedDB returns —
 * are pointed at one copy each through `seen`.
 */
export function toAirportListRow(a: Airport, seen?: Map<string, string>): AirportListRow {
  const shared = (v: string) => {
    if (!seen || !v) return v
    const kept = seen.get(v)
    if (kept !== undefined) return kept
    seen.set(v, v)
    return v
  }
  const row: AirportListRow = {
    icao: a.icao,
    iata: a.iata || "",
    name: a.name || "",
    city: shared(a.city || ""),
    country: shared(a.country || ""),
  }
  if (a.isFavorite) row.isFavorite = true
  return row
}

/** Every stored airport in the list's shape (seeding the table first if it never was). */
export async function getAirportList(): Promise<AirportListRow[]> {
  try {
    const storedVersion = await referenceDb.getMetadata("airport_version")
    const count = await referenceDb.airports.count()
    if (storedVersion === DATA_VERSION && count > 0) {
      airportsSeeded = true
    } else {
      console.log("[Airport DB] Cache miss or update. Loading local file...")
      await seedFromSource()
    }
    const seen = new Map<string, string>()
    // The stored rows are garbage once mapped: only the slim ones stay.
    return (await referenceDb.airports.toArray()).map((a) => toAirportListRow(a, seen))
  } catch (error) {
    console.error("[Airport DB] Critical failure:", error)
    return []
  }
}

// ============================================
// Public API - Search
// ============================================

/**
 * Search airports with scoring
 */
type Searchable = Pick<Airport, "icao" | "iata" | "name" | "city">

export function searchAirports<T extends Searchable>(airports: T[], query: string, limit = 10): T[] {
  const q = foldName(query.trim())
  if (!q) return []
  const matches: Array<{ airport: T; score: number }> = []

  for (const airport of airports) {
    let score = 0
    const icao = airport.icao.toLowerCase()
    const iata = airport.iata ? airport.iata.toLowerCase() : ""

    // Code matches (ICAO/IATA) — highest priority
    if (icao === q) score = 1000
    else if (iata === q) score = 950
    else if (icao.startsWith(q)) score = 900
    else if (iata.startsWith(q)) score = 800
    else {
      // Name/city matches — lower priority. What a pilot calls the place
      // ("Bali", "Okinawa") leads what the register does.
      const name = foldName(airport.name)
      const city = foldName(airport.city)
      if (otherNames(airport.icao).some((n) => foldName(n).startsWith(q))) score = 350
      else if (name.startsWith(q)) score = 300
      else if (city.startsWith(q)) score = 250
      else if (q.length >= 3 && name.includes(q)) score = 100
      else if (q.length >= 3 && city.includes(q)) score = 50
      // An airport with an IATA code is one an airline goes to: before every
      // farm strip that shares the word — the international one first.
      if (score > 0 && iata) score += name.includes("international") ? 420 : 400
    }

    if (score > 0) matches.push({ airport, score })
  }

  // Sort by score descending — preserves ICAO/IATA matches above name matches
  return matches
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((m) => m.airport)
}

/** Lower case, "Xi'an" as "xian", hyphens as spaces — run over ~29k rows a keystroke, so a plain name costs one test. */
function foldName(text: string): string {
  const s = text.toLowerCase()
  return /['’-]/.test(s) ? s.replace(/['’]/g, "").replace(/-/g, " ") : s
}

/**
 * Check if any airport has an exact ICAO or IATA code match for the query.
 * Used to determine if FR24 online search should be triggered.
 */
export function hasExactAirportCodeMatch(airports: Pick<Airport, "icao" | "iata">[], query: string): boolean {
  if (!query) return false
  const q = query.toUpperCase().trim()
  return airports.some((a) => a.icao === q || (a.iata && a.iata === q))
}

// ============================================
// Public API - CRUD Operations
// ============================================

/**
 * Get all airports
 */
export async function getAllAirports(): Promise<Airport[]> {
  return referenceDb.airports.toArray()
}

/**
 * Get airport by ICAO code
 */
export async function getAirportByIcao(icao: string): Promise<Airport | undefined> {
  if (!icao) return undefined
  return referenceDb.airports.get(icao.toUpperCase())
}

/** The timezone at a position with no server to ask: the nearest airport's (`nearestZone`). Null where the table is empty or cannot be read. */
export async function zoneAt(at: LatLon): Promise<string | null> {
  try {
    const near = nearestZone(at)
    await referenceDb.airports.each((a) => near.add(a))
    return near.zone()
  } catch {
    return null
  }
}

/**
 * Airports already read, by ICAO (`null` — read, and not in the table), for
 * a screen that must DRAW an airport in the frame its code changes. The
 * Flight Deck re-read its duty's airports each time the timeline chose
 * another duty, and for the frames between the code and the read every
 * city, name and local time on its cards was blank (the owner, Dec 2026:
 * "airports in flight card flash"). An entry outlives a write to the table —
 * a stale answer drawn for one read is better than none — and is replaced
 * when that read lands. A handful of rows per duty; bounded by the logbook.
 */
const airportMemo = new Map<string, Airport | null>()

/** The airport as last read, without waiting: undefined when never read. */
export function peekAirport(icao: string): Airport | null | undefined {
  return airportMemo.get(icao.toUpperCase())
}

/** Read airports by ICAO in one `bulkGet`, remembering each for `peekAirport`. */
export async function readAirportsByIcao(icaos: readonly string[]): Promise<Map<string, Airport>> {
  const codes = [...new Set(icaos.filter(Boolean).map((c) => c.toUpperCase()))]
  const rows = codes.length ? await referenceDb.airports.bulkGet(codes) : []
  const out = new Map<string, Airport>()
  rows.forEach((a, i) => {
    airportMemo.set(codes[i], a ?? null)
    if (a) out.set(codes[i], a)
  })
  return out
}

/**
 * Get airport by IATA code, as the code stood at `atMs` (epoch ms; now when
 * omitted). A code that has moved between airports (`lib/airports/code-changes.ts`
 * — VTZ, VOVZ → VOVI) is answered by the airport it meant THEN, and by nothing
 * if that airport is not on the device: the other row still carrying the code
 * is not an answer for that instant. Any other code is its one airport.
 */
export async function getAirportByIata(iata: string, atMs?: number): Promise<Airport | undefined> {
  if (!iata) return undefined
  const dated = icaoForIataAt(iata, atMs)
  if (dated) return referenceDb.airports.get(dated)
  return referenceDb.airports.where("iata").equals(iata.toUpperCase()).first()
}

/**
 * Add custom airport
 * Returns the airport with a generated submissionId for server submission
 */
export async function addCustomAirport(airport: Omit<Airport, "id"> & { icao: string }): Promise<Airport> {
  const { createId } = await import("@/lib/auth/shared/cuid")
  const existingCount = await referenceDb.airports.count()
  const submissionId = airport.submissionId || createId()
  const newAirport: Airport = {
    ...airport,
    id: existingCount + 1,
    isCustom: true,
    submissionId,
  }
  await referenceDb.airports.put(newAirport)
  airportsRevision++
  return newAirport
}

// ============================================
// Public API - Favorites
// ============================================

/**
 * Mark the given airports as favourites, and others as not. The list itself is
 * the pilot's settings (`lib/db/stores/user/favorite-airports.ts`); a row only
 * carries the mark, so the airports list reads it with everything else.
 */
export async function markAirportFavorites(on: readonly string[], off: readonly string[]): Promise<void> {
  if (on.length + off.length === 0) return
  await referenceDb.transaction("rw", referenceDb.airports, async () => {
    for (const icao of on) await referenceDb.airports.update(icao, { isFavorite: true })
    for (const icao of off) await referenceDb.airports.update(icao, { isFavorite: false })
  })
  airportsRevision++
}

/** The rows marked, by reading the table: only for a device that never kept the list. */
export async function markedAirportFavorites(): Promise<string[]> {
  return (await referenceDb.airports.filter((a) => a.isFavorite === true).toArray()).map((a) => a.icao)
}

// ============================================
// Public API - Timezone Utilities
// ============================================

/**
 * Get numeric timezone offset for an airport timezone
 * Returns offset in hours (e.g., +8 for Singapore, -5 for New York, +5.5 for
 * India), as at `at` (default now — pass the flight's instant where DST could
 * differ).
 */
export function getAirportTimeInfo(tz: string, at: Date = new Date()): { offset: number; offsetStr: string } {
  try {
    const offset = offsetHoursFromName(tzOffsetName(tz, "longOffset", at))
    const offsetStr = tzOffsetName(tz, "shortOffset", at) || "UTC"

    return { offset, offsetStr }
  } catch {
    return { offset: 0, offsetStr: "UTC" }
  }
}

/**
 * Build, at idle, the offset formatters a flight's airports will need.
 *
 * Opening a flight resolves both of its airports' offsets
 * (`getAirportTimeInfo`), and the FIRST `Intl.DateTimeFormat` for a zone is
 * the expensive part — it loads that zone's data (~15ms at a 4× throttle on a
 * flight open). `tzFormatter` caches the formatter, never the answer, so
 * building it early changes nothing but when the cost lands. Called once per
 * session with the airports the pilot has flown most recently.
 */
let clocksWarmed = false
export async function prewarmAirportClocks(icaos: string[]): Promise<void> {
  if (clocksWarmed) return
  clocksWarmed = true
  const codes = [...new Set(icaos.filter(Boolean).map((c) => c.toUpperCase()))]
  if (codes.length === 0) return
  try {
    const airports = await referenceDb.airports.bulkGet(codes)
    for (const tz of new Set(airports.map((a) => a?.tz).filter(Boolean) as string[])) getAirportTimeInfo(tz)
  } catch {
    // Warming is an optimisation; a read that fails costs the first open, nothing more.
  }
}

// ============================================
// Legacy API - kept for backward compatibility
// ============================================

/**
 * Code → airport indexes, built once per ARRAY and cached against it.
 *
 * Both lookups below used to be `airports.find(a => a.code.toUpperCase() === …)`
 * over the whole reference table — roughly ten thousand rows, each one
 * allocating an uppercased string, for a single hit. The flight form does FOUR
 * of these every time it opens (two memos for the departure/arrival airport and
 * two more in the timezone effect), and again whenever either ICAO changes, so
 * opening one flight burned about forty thousand string allocations.
 *
 * A `WeakMap` keyed on the array itself means no call site changes and no
 * invalidation to get wrong: a new array (a reload, or `mutate` adding a custom
 * airport) is simply a different key, and the old index is collected with the
 * old array.
 *
 * `find` returns the FIRST match, so a duplicate code must not overwrite the
 * entry already in the map.
 */
type Coded = { icao: string; iata?: string }
const icaoIndexes = new WeakMap<Coded[], Map<string, Coded>>()
const iataIndexes = new WeakMap<Coded[], Map<string, Coded>>()

function codeIndex<T extends Coded>(
  cache: WeakMap<Coded[], Map<string, Coded>>,
  airports: T[],
  code: (a: T) => string | undefined,
): Map<string, T> {
  let index = cache.get(airports)
  if (!index) {
    index = new Map()
    for (const airport of airports) {
      const value = code(airport)
      if (!value) continue
      const key = value.toUpperCase()
      if (!index.has(key)) index.set(key, airport)
    }
    cache.set(airports, index)
  }
  return index as Map<string, T>
}

/**
 * @deprecated Use getAirportByIcao instead
 */
export const getAirportByICAO = <T extends Coded>(airports: T[], icao: string) =>
  codeIndex(icaoIndexes, airports, (a) => a.icao).get(icao.toUpperCase())

/**
 * @deprecated Use getAirportByIata instead
 */
export const getAirportByIATA = <T extends Coded>(airports: T[], iata: string) =>
  codeIndex(iataIndexes, airports, (a) => a.iata).get(iata.toUpperCase())
