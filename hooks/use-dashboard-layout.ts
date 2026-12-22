"use client"

import { useSyncExternalStore } from "react"
import { DESIGN_CELL_PX, arrangeTiles, cellsFor, clampPos, columnsOf, deckCapacity, findFreePlace, rescalePlaces, rowsOf, rowsUsed, splitRows, type GridDims, type GridKind, type TilePos } from "@/lib/utils/dashboard/bento"

/**
 * The flight dashboard's TILES in the pilot's own order, and whether they are
 * being arranged (the owner, Nov 2026: "a sortable bento box"). The order is
 * kept beside each tile's PLACE on the grid (`lib/utils/dashboard/bento.ts`).
 *
 * Per device, like the dashboard's page and the calendar's Duties: how a
 * screen is laid out is the device's look, not the account's logbook. A
 * MODULE STORE read through `useSyncExternalStore` (the `useDashboardView`
 * shape): the stored order arrives in `subscribe`, so the server and the first
 * client render agree.
 */

// The crew is part of the flights tile (the owner's duty-and-crew widget, Nov
// 2026), the airport and its weather are one tile (the owner: "combine
// airport and weather widget"), and so are the flights and the duty (the
// owner, Nov 2026: one tactical tile for today — the legs and the FDP on one
// timeline — beside the limits, the strategic one).
//
// Every tile can be ADDED or REMOVED (the owner, Nov 2026: "the ability to add
// and remove widget from flight deck … that would also mean we need more
// relevant widgets"): the four the deck starts with, and the ones a pilot can
// add — the sun and night on the duty's legs, days off (para 5), the leg's
// OFP from its briefing, and the logbook's month.
// The duty is a tile of its own again (the owner, round 50: "split flight and
// duty widget/card"), the flights tile with its crew on the right.
export const DASHBOARD_TILES = ["flight", "duty", "airport", "currency", "limits", "sun", "daysOff", "briefing", "logbook"] as const
export type DashboardTile = (typeof DASHBOARD_TILES)[number]

/** The tiles a new device's deck shows. */
export const DEFAULT_ENABLED: readonly DashboardTile[] = ["flight", "duty", "airport", "currency", "limits"]

const STORAGE_KEY = "ooo:dashboard-tiles"

/** Tiles that became another: a stored order keeps the new one where the first of the old ones was. */
const RENAMED: Record<string, string> = { weather: "airport", destination: "airport" }

/** A stored order, put right: unknown ids dropped, duplicates removed, tiles added since appended. */
export function normaliseTileOrder(stored: unknown): DashboardTile[] {
  const known = new Set<string>(DASHBOARD_TILES)
  const seen = new Set<string>()
  const out: DashboardTile[] = []
  if (Array.isArray(stored)) {
    for (const raw of stored) {
      const id = typeof raw === "string" ? (RENAMED[raw] ?? raw) : raw
      if (typeof id === "string" && known.has(id) && !seen.has(id)) {
        seen.add(id)
        out.push(id as DashboardTile)
      }
    }
  }
  for (const id of DASHBOARD_TILES) if (!seen.has(id)) out.push(id)
  return out
}

let order: DashboardTile[] = [...DASHBOARD_TILES]
let arranging = false
let hydrated = false
const listeners = new Set<() => void>()
const emit = () => {
  for (const l of listeners) l()
}

function hydrate(): void {
  if (hydrated) return
  hydrated = true
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const read = normaliseTileOrder(JSON.parse(raw))
      if (read.join() !== order.join()) {
        order = read
        emit()
      }
    }
  } catch {
    // Private mode / storage disabled — the default order stands.
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  hydrate()
  return () => listeners.delete(listener)
}

export function setArranging(on: boolean): void {
  if (arranging === on) return
  arranging = on
  emit()
}

const DEFAULT_ORDER: DashboardTile[] = [...DASHBOARD_TILES]

/* ── Places ─────────────────────────────────────────────────────────────── */

/**
 * Each tile's PLACE by default — GENERATED for the screen's own count of
 * cells (the owner, Dec 2026: the grid's cells one size on every device, the
 * screen holding as many as fit, and no band of empty screen). The tiles
 * take every row the screen has: a band's height is its share of the rows
 * (`splitRows`), its tiles' widths their share of the columns.
 *
 * A phone (six columns): the flights across the top, the duty beside the
 * currency, the airport station beside the limits — on a nine-row phone
 * 3 / 3 / 3 rows, on a ten-row Pixel 10 3 / 3 / 4. Landscape: the flights
 * and the duty over the airport, the currency and the limits. Upright: the
 * flights and the duty over the airport, the currency over the limits beside
 * it.
 */
export function defaultPlaces(grid: GridKind, dims: GridDims = designDims(grid)): Record<DashboardTile, TilePos> {
  const C = Math.max(1, dims.cols)
  const R = Math.max(1, dims.rows)
  const half = Math.round(C / 2)
  if (grid === "narrow") {
    const [a, b, c] = splitRows(R, [3, 2.5, 3.5], [2, 2, 2])
    return {
      flight: { col: 0, row: 0, cols: C, rows: a },
      duty: { col: 0, row: a, cols: half, rows: b },
      currency: { col: half, row: a, cols: C - half, rows: b },
      airport: { col: 0, row: a + b, cols: half, rows: c },
      limits: { col: half, row: a + b, cols: C - half, rows: c },
      // The tiles a pilot adds: their SIZE when added (`addTile` finds the place).
      sun: { col: 0, row: R, cols: half, rows: 2 },
      daysOff: { col: half, row: R, cols: C - half, rows: 2 },
      briefing: { col: 0, row: R + 2, cols: C, rows: 2 },
      logbook: { col: 0, row: R + 4, cols: half, rows: 2 },
    }
  }
  const flightCols = Math.round((C * 2) / 3)
  const third = Math.max(2, Math.round(C / 3))
  const added = {
    sun: { col: 0, row: R, cols: third, rows: 3 },
    daysOff: { col: third, row: R, cols: third, rows: 3 },
    briefing: { col: 0, row: R + 3, cols: flightCols, rows: 3 },
    logbook: { col: 2 * third, row: R, cols: third, rows: 3 },
  }
  if (grid === "wide") {
    const [a, b] = splitRows(R, [4, 5], [2, 2])
    const curCols = Math.round((C - half) / 2)
    return {
      flight: { col: 0, row: 0, cols: flightCols, rows: a },
      duty: { col: flightCols, row: 0, cols: C - flightCols, rows: a },
      airport: { col: 0, row: a, cols: half, rows: b },
      currency: { col: half, row: a, cols: curCols, rows: b },
      limits: { col: half + curCols, row: a, cols: C - half - curCols, rows: b },
      ...added,
    }
  }
  const [a, b] = splitRows(R, [1, 2], [2, 4])
  const [c, d] = splitRows(b, [1, 1], [2, 2])
  return {
    flight: { col: 0, row: 0, cols: flightCols, rows: a },
    duty: { col: flightCols, row: 0, cols: C - flightCols, rows: a },
    airport: { col: 0, row: a, cols: half, rows: b },
    currency: { col: half, row: a, cols: C - half, rows: c },
    limits: { col: half, row: a + c, cols: C - half, rows: d },
    ...added,
  }
}

/** The cells each grid is designed around before the screen is measured. */
function designDims(grid: GridKind): GridDims {
  return { cols: columnsOf(grid), rows: rowsOf(grid) }
}

/** The phone's defaults at the rows they are designed around (nine). */
export const DEFAULT_TILE_POSITIONS = defaultPlaces("narrow")
/** Landscape's, at twelve columns and nine rows. */
export const DEFAULT_WIDE_TILE_POSITIONS = defaultPlaces("wide")
/** Upright's, at twelve columns and thirteen rows. */
export const DEFAULT_TALL_TILE_POSITIONS = defaultPlaces("tall")

const DEFAULTS: Record<GridKind, Record<DashboardTile, TilePos>> = {
  narrow: DEFAULT_TILE_POSITIONS,
  wide: DEFAULT_WIDE_TILE_POSITIONS,
  tall: DEFAULT_TALL_TILE_POSITIONS,
}

/**
 * The SMALLEST a tile can be, px wide × tall — what its face needs to say
 * anything useful (the owner, Dec 2026: with square cells "a 1x1 now would
 * likely not have enough space for information"). In px, not cells, so it is
 * the same tile on a phone's 58px cells and an iPad's 90px ones
 * (`minSizeOf`): on every phone from 360px wide a tile is 2 × 2 at the least
 * (3 × 2 the flights, for a route and its times), on an iPad on its side one
 * of its ~90px cells is tall enough for a face's one-row variant (84px, the
 * old grid's row floor) but two are needed across.
 */
export const TILE_MIN_PX: Record<DashboardTile, readonly [number, number]> = {
  flight: [160, 84],
  duty: [104, 84],
  airport: [104, 84],
  currency: [104, 84],
  limits: [104, 84],
  sun: [104, 84],
  daysOff: [104, 84],
  briefing: [160, 84],
  logbook: [104, 84],
}

/** The screen each grid was last measured at: its cells and their count (`setCurrentGrid`). */
const measured: Record<GridKind, { colPx: number; rowPx: number; cols: number; rows: number } | null> = { narrow: null, wide: null, tall: null }

/** A column on `grid`, px — as measured, else a typical one. */
export function cellPxOf(grid: GridKind): number {
  return measured[grid]?.colPx ?? DESIGN_CELL_PX[grid]
}

/** A row on `grid`, px — as measured, else a typical one. */
export function rowPxOf(grid: GridKind): number {
  return measured[grid]?.rowPx ?? DESIGN_CELL_PX[grid]
}

/** The rows of tiles the screen holds on `grid` — as measured, else the rows the defaults are designed around. */
export function screenRowsOf(grid: GridKind): number {
  return measured[grid]?.rows ?? rowsOf(grid)
}

/** The columns the screen holds on `grid` — as measured (counted off its width), else the design's. */
export function screenColumnsOf(grid: GridKind): number {
  return measured[grid]?.cols ?? columnsOf(grid)
}

/** The screen's cells on `grid`. */
export function screenDimsOf(grid: GridKind): GridDims {
  return { cols: screenColumnsOf(grid), rows: screenRowsOf(grid) }
}

/** The fewest cells a tile takes each way on `grid` (`TILE_MIN_PX` at its column and row). */
export function minSizeOf(id: DashboardTile, grid: GridKind, colPx = cellPxOf(grid), rowPx = rowPxOf(grid), columns = screenColumnsOf(grid)): { cols: number; rows: number } {
  const [w, h] = TILE_MIN_PX[id]
  return { cols: Math.min(columns, cellsFor(w, colPx)), rows: cellsFor(h, rowPx) }
}

export function minColsOf(id: DashboardTile, grid: GridKind): number {
  return minSizeOf(id, grid).cols
}

export function minRowsOf(id: DashboardTile, grid: GridKind): number {
  return minSizeOf(id, grid).rows
}

// v9: the screen's own count of cells (columns counted off the width, rows
// stretched to the foot). Each arrangement is stored WITH the cells it was
// made on and scaled to the screen it is shown on (`rescalePlaces`); a v8
// arrangement (six or twelve columns, square rows) is read as made on its
// grid's columns and the rows it used, and scaled to fill the screen.
const KEYS: Record<GridKind, string> = {
  narrow: "ooo:dashboard-places:v9",
  wide: "ooo:dashboard-places-wide:v9",
  tall: "ooo:dashboard-places-tall:v9",
}
const KEYS_V8: Record<GridKind, string> = {
  narrow: "ooo:dashboard-places:v8",
  wide: "ooo:dashboard-places-wide:v8",
  tall: "ooo:dashboard-places-tall:v8",
}

/**
 * Stored places, put right: an unknown tile, or a place it may not take, falls
 * back to its default; overlaps among the tiles ON the deck (`shown`) are
 * pushed apart — a tile not on it keeps its place without pushing anything.
 */
export function normaliseTilePositions(
  stored: unknown,
  grid: GridKind = "narrow",
  shown: readonly DashboardTile[] = DEFAULT_ENABLED,
  dims: GridDims = screenDimsOf(grid),
): Record<DashboardTile, TilePos> {
  const out = defaultPlaces(grid, dims)
  if (stored && typeof stored === "object") {
    for (const id of DASHBOARD_TILES) {
      const v = (stored as Record<string, unknown>)[id]
      if (v && typeof v === "object") out[id] = clampPos(v as Partial<TilePos>, minColsOf(id, grid), dims.cols, deckCapacity(dims.rows), true, minRowsOf(id, grid))
    }
  }
  // Placed in the deck's whole room (`deckCapacity`): a tile may sit on the
  // second screen, under the first.
  const placed = arrangeTiles(shown, out, dims.cols, deckCapacity(dims.rows))
  for (const p of placed) out[p.id] = { col: p.col, row: p.row, cols: p.cols, rows: p.rows }
  return out
}

/**
 * The defaults with the tiles the pilot ADDED (`shown`, beyond the defaults'
 * own) each put in the first free place that holds it — where the grid has
 * none, below it, and the grid scrolls until the pilot makes room.
 */
export function defaultPositions(grid: GridKind, shown: readonly DashboardTile[], dims: GridDims = screenDimsOf(grid)): Record<DashboardTile, TilePos> {
  const out = defaultPlaces(grid, dims)
  const placed: TilePos[] = shown.filter((id) => DEFAULT_ENABLED.includes(id)).map((id) => out[id])
  for (const id of shown) {
    if (DEFAULT_ENABLED.includes(id)) continue
    const d = out[id]
    const at = findFreePlace(placed, { cols: d.cols, rows: d.rows }, minColsOf(id, grid), dims.cols, deckCapacity(dims.rows), minRowsOf(id, grid))
    if (at) out[id] = at
    placed.push(out[id])
  }
  return normaliseTilePositions(out, grid, shown, dims)
}

/** An arrangement as kept: the places and the cells they were made on. */
interface Arrangement {
  dims: GridDims
  places: Record<DashboardTile, TilePos>
}

/** Each grid's arrangement as the pilot left it — null until they move something (the defaults are then the screen's own). */
const arrangements: Record<GridKind, Arrangement | null> = { narrow: null, wide: null, tall: null }
let positionsHydrated = false
/** Bumped on every change, so a cached answer is known stale. */
let positionsVersion = 0

/** A stored arrangement read back: v9 carries its cells; a v8 one is taken as made on its grid's columns and the rows it used. */
export function readArrangement(raw: unknown, grid: GridKind, legacy = false): Arrangement | null {
  if (!raw || typeof raw !== "object") return null
  if (!legacy) {
    const r = raw as { dims?: Partial<GridDims>; places?: unknown }
    const cols = Number(r.dims?.cols)
    const rows = Number(r.dims?.rows)
    if (!(cols > 0) || !(rows > 0) || !r.places || typeof r.places !== "object") return null
    return { dims: { cols, rows }, places: normaliseTilePositions(r.places, grid, enabled, { cols, rows }) }
  }
  const cols = columnsOf(grid)
  const loose = normaliseTilePositions(raw, grid, enabled, { cols, rows: 99 })
  const used = rowsUsed(arrangeTiles(enabled, loose, cols, 99), 0)
  const rows = Math.max(rowsOf(grid) - 1, used)
  return { dims: { cols, rows }, places: loose }
}

function hydratePositions(): void {
  if (positionsHydrated) return
  positionsHydrated = true
  hydrate()
  hydrateEnabled()
  try {
    for (const grid of ["narrow", "wide", "tall"] as const) {
      const raw = window.localStorage.getItem(KEYS[grid])
      if (raw) arrangements[grid] = readArrangement(JSON.parse(raw), grid)
      else {
        const old = window.localStorage.getItem(KEYS_V8[grid])
        if (old) arrangements[grid] = readArrangement(JSON.parse(old), grid, true)
      }
    }
    positionsVersion++
    emit()
  } catch {
    // The defaults stand.
  }
}

function subscribePositions(listener: () => void): () => void {
  listeners.add(listener)
  hydratePositions()
  return () => listeners.delete(listener)
}

const positionsCache = new Map<string, Record<DashboardTile, TilePos>>()

/**
 * The arrangement on `grid` at `dims` cells: the pilot's, scaled to the
 * screen (`rescalePlaces`), else the defaults generated for it. The same
 * object for the same question until something changes (a store snapshot).
 */
export function positionsFor(grid: GridKind, dims: GridDims = screenDimsOf(grid)): Record<DashboardTile, TilePos> {
  const key = `${positionsVersion}|${grid}|${dims.cols}x${dims.rows}`
  const hit = positionsCache.get(key)
  if (hit) return hit
  if (positionsCache.size > 24) positionsCache.clear()
  const a = arrangements[grid]
  const out = a ? normaliseTilePositions(rescalePlaces(a.places, a.dims, dims), grid, enabled, dims) : defaultPositions(grid, enabled, dims)
  positionsCache.set(key, out)
  return out
}

/** The layout on `grid` replaced by `next` (every tile's place, the moved one's and those it pushed), kept with the screen's cells. */
export function setTilePositions(next: Partial<Record<DashboardTile, TilePos>>, grid: GridKind = "narrow"): void {
  const dims = screenDimsOf(grid)
  const cur = positionsFor(grid, dims)
  const merged = { ...cur, ...next }
  const same = DASHBOARD_TILES.every((id) => {
    const a = cur[id]
    const b = merged[id]
    return a.col === b.col && a.row === b.row && a.cols === b.cols && a.rows === b.rows
  })
  if (same) return
  arrangements[grid] = { dims, places: merged }
  positionsVersion++
  try {
    window.localStorage.setItem(KEYS[grid], JSON.stringify({ dims, places: merged }))
  } catch {
    // Kept for this session only.
  }
  emit()
}

/** The arrangement on `grid` at the screen's `dims` (`DeckMetrics.columns` × `.rows`). */
export function useTilePositions(grid: GridKind = "narrow", dims?: GridDims): Record<DashboardTile, TilePos> {
  const d = dims ?? designDims(grid)
  return useSyncExternalStore(
    subscribePositions,
    () => positionsFor(grid, d),
    () => DEFAULTS[grid],
  )
}

export function useTileOrder(): DashboardTile[] {
  return useSyncExternalStore(subscribe, () => order, () => DEFAULT_ORDER)
}

export function useArranging(): boolean {
  return useSyncExternalStore(subscribe, () => arranging, () => false)
}

/* ── Which tiles are on the deck ─────────────────────────────────────────── */

const ENABLED_KEY = "ooo:dashboard-widgets:v2"
/** The list before the duty was its own tile again: carried across with the duty after the flights. */
const ENABLED_KEY_V1 = "ooo:dashboard-widgets:v1"
let enabled: DashboardTile[] = [...DEFAULT_ENABLED]
let enabledHydrated = false

/** A stored list put right: known tiles, each once. */
export function normaliseEnabled(stored: unknown): DashboardTile[] {
  if (!Array.isArray(stored)) return [...DEFAULT_ENABLED]
  const known = new Set<string>(DASHBOARD_TILES)
  const out: DashboardTile[] = []
  for (const raw of stored) if (typeof raw === "string" && known.has(raw) && !out.includes(raw as DashboardTile)) out.push(raw as DashboardTile)
  return out
}

function hydrateEnabled(): void {
  if (enabledHydrated) return
  enabledHydrated = true
  try {
    const raw = window.localStorage.getItem(ENABLED_KEY)
    if (raw) enabled = normaliseEnabled(JSON.parse(raw))
    else {
      const v1 = window.localStorage.getItem(ENABLED_KEY_V1)
      if (v1) {
        const list = normaliseEnabled(JSON.parse(v1)).filter((id) => id !== "duty")
        const at = list.indexOf("flight")
        enabled = at < 0 ? ["duty", ...list] : [...list.slice(0, at + 1), "duty", ...list.slice(at + 1)]
        saveEnabled()
      }
    }
  } catch {
    // The default set stands.
  }
}

function saveEnabled(): void {
  try {
    window.localStorage.setItem(ENABLED_KEY, JSON.stringify(enabled))
  } catch {
    // Kept for this session only.
  }
}

function subscribeEnabled(listener: () => void): () => void {
  listeners.add(listener)
  hydrateEnabled()
  hydratePositions()
  return () => listeners.delete(listener)
}

export function useEnabledTiles(): readonly DashboardTile[] {
  return useSyncExternalStore(subscribeEnabled, () => enabled, () => DEFAULT_ENABLED)
}

/** The grid the deck is drawn on now — where an added tile looks for room. */
let currentGrid: GridKind = "narrow"
/** The grid on screen, and its cell and rows as measured — what a size's minimum and the screen's foot are read against. */
export function setCurrentGrid(grid: GridKind, m?: { colPx: number; rowPx: number; cols: number; rows: number }): void {
  currentGrid = grid
  if (m && m.colPx > 0 && m.rowPx > 0) measured[grid] = m
}

/**
 * A tile put on the deck, in the first free place on the grid in use that
 * holds it — at its usual size, else smaller (down to one row, and its least
 * columns). False when no cell is free for it: a home screen with no room
 * says so rather than pushing a tile off it.
 */
export function addTile(id: DashboardTile, grid: GridKind = currentGrid): boolean {
  hydrateEnabled()
  hydratePositions()
  if (enabled.includes(id)) return true
  const dims = screenDimsOf(grid)
  const columns = dims.cols
  // Anywhere in the deck's room: the first screen first, else the second.
  const rows = deckCapacity(dims.rows)
  const placed = arrangeTiles(enabled, positionsFor(grid, dims), columns, rows)
  const want = defaultPlaces(grid, dims)[id]
  const place = findFreePlace(placed, { cols: want.cols, rows: want.rows }, minColsOf(id, grid), columns, rows, minRowsOf(id, grid))
  if (!place) return false
  enabled = [...enabled, id]
  saveEnabled()
  positionsVersion++
  setTilePositions({ [id]: place }, grid)
  emit()
  return true
}

/**
 * The deck back to its defaults — the tiles and their places on every grid
 * (the re-audit, 22 Dec 2026: edit mode had no way back from a layout gone
 * wrong). Answers the way back to the deck as it was, for the toast's Undo:
 * a destructive action here is recoverable, not confirmed.
 */
export function resetDeck(): () => void {
  hydrateEnabled()
  hydratePositions()
  const was = { enabled: [...enabled], arrangements: { ...arrangements } }
  const write = (list: DashboardTile[], places: Record<GridKind, Arrangement | null>) => {
    enabled = [...list]
    saveEnabled()
    for (const grid of ["narrow", "wide", "tall"] as const) {
      arrangements[grid] = places[grid]
      try {
        const a = places[grid]
        if (a) window.localStorage.setItem(KEYS[grid], JSON.stringify(a))
        else window.localStorage.removeItem(KEYS[grid])
        // An older arrangement is read when the current one is missing: gone too.
        window.localStorage.removeItem(KEYS_V8[grid])
      } catch {
        // Kept for this session only.
      }
    }
    positionsVersion++
    emit()
  }
  write([...DEFAULT_ENABLED], { narrow: null, wide: null, tall: null })
  return () => write(was.enabled, was.arrangements)
}

/** A tile taken off the deck: its cells are left empty, the others where they are. */
export function removeTile(id: DashboardTile): void {
  hydrateEnabled()
  if (!enabled.includes(id)) return
  enabled = enabled.filter((t) => t !== id)
  saveEnabled()
  positionsVersion++
  emit()
}
