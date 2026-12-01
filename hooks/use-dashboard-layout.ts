"use client"

import { useSyncExternalStore } from "react"
import { DESIGN_CELL_PX, arrangeTiles, cellsFor, clampPos, columnsOf, findFreePlace, rowsOf, type GridKind, type TilePos } from "@/lib/utils/dashboard/bento"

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

export function setTileOrder(next: DashboardTile[]): void {
  const normal = normaliseTileOrder(next)
  if (normal.join() === order.join()) return
  order = normal
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(order))
  } catch {
    // Kept for this session only.
  }
  emit()
}

export function setArranging(on: boolean): void {
  if (arranging === on) return
  arranging = on
  emit()
}

const DEFAULT_ORDER: DashboardTile[] = [...DASHBOARD_TILES]

/* ── Places ─────────────────────────────────────────────────────────────── */

/**
 * Each tile's PLACE by default on a phone's home screen — six columns of
 * SQUARE cells, eight rows of them under the timeline at the least (a Pixel 10
 * has ten): the flights across the top three rows, the duty beside the
 * currency (2 rows each), the airport station beside the limits, each 3 × 3 —
 * a square.
 */
export const DEFAULT_TILE_POSITIONS: Record<DashboardTile, TilePos> = {
  flight: { col: 0, row: 0, cols: 6, rows: 3 },
  duty: { col: 0, row: 3, cols: 3, rows: 2 },
  currency: { col: 3, row: 3, cols: 3, rows: 2 },
  airport: { col: 0, row: 5, cols: 3, rows: 3 },
  limits: { col: 3, row: 5, cols: 3, rows: 3 },
  // The tiles a pilot adds: their SIZE when added (`addTile` finds the place).
  sun: { col: 0, row: 8, cols: 3, rows: 2 },
  daysOff: { col: 3, row: 8, cols: 3, rows: 2 },
  briefing: { col: 0, row: 10, cols: 6, rows: 2 },
  logbook: { col: 0, row: 12, cols: 3, rows: 2 },
}

/**
 * The WIDE grid's (twelve columns of ~90px cells, six rows under the timeline
 * — an iPad on its side, a desktop): the flights and the duty across the top,
 * the airport on the left, the currency and the limits squares on the right.
 */
export const DEFAULT_WIDE_TILE_POSITIONS: Record<DashboardTile, TilePos> = {
  flight: { col: 0, row: 0, cols: 8, rows: 3 },
  duty: { col: 8, row: 0, cols: 4, rows: 3 },
  airport: { col: 0, row: 3, cols: 6, rows: 3 },
  currency: { col: 6, row: 3, cols: 3, rows: 3 },
  limits: { col: 9, row: 3, cols: 3, rows: 3 },
  sun: { col: 0, row: 6, cols: 4, rows: 2 },
  daysOff: { col: 4, row: 6, cols: 4, rows: 2 },
  briefing: { col: 0, row: 8, cols: 8, rows: 2 },
  logbook: { col: 8, row: 6, cols: 4, rows: 2 },
}

/** An iPad held upright: twelve columns of ~60px cells, eleven rows at the least — the same tiles, taller; the airport a 6 × 6 square. */
export const DEFAULT_TALL_TILE_POSITIONS: Record<DashboardTile, TilePos> = {
  flight: { col: 0, row: 0, cols: 8, rows: 5 },
  duty: { col: 8, row: 0, cols: 4, rows: 5 },
  airport: { col: 0, row: 5, cols: 6, rows: 6 },
  currency: { col: 6, row: 5, cols: 6, rows: 3 },
  limits: { col: 6, row: 8, cols: 6, rows: 3 },
  sun: { col: 0, row: 11, cols: 6, rows: 3 },
  daysOff: { col: 6, row: 11, cols: 6, rows: 3 },
  briefing: { col: 0, row: 14, cols: 12, rows: 3 },
  logbook: { col: 0, row: 17, cols: 6, rows: 3 },
}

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

/** The screen each grid was last measured at: its cell and its rows (`setCurrentGrid`). */
const measured: Record<GridKind, { cellPx: number; rows: number } | null> = { narrow: null, wide: null, tall: null }

/** A cell on `grid`, px — as measured, else a typical one. */
export function cellPxOf(grid: GridKind): number {
  return measured[grid]?.cellPx ?? DESIGN_CELL_PX[grid]
}

/** The rows of tiles the screen holds on `grid` — as measured, else the rows the defaults are laid out for. */
export function screenRowsOf(grid: GridKind): number {
  return measured[grid]?.rows ?? rowsOf(grid)
}

/** The fewest cells a tile takes each way on `grid` (`TILE_MIN_PX` at its cell). */
export function minSizeOf(id: DashboardTile, grid: GridKind, cellPx = cellPxOf(grid)): { cols: number; rows: number } {
  const [w, h] = TILE_MIN_PX[id]
  return { cols: Math.min(columnsOf(grid), cellsFor(w, cellPx)), rows: cellsFor(h, cellPx) }
}

export function minColsOf(id: DashboardTile, grid: GridKind): number {
  return minSizeOf(id, grid).cols
}

export function minRowsOf(id: DashboardTile, grid: GridKind): number {
  return minSizeOf(id, grid).rows
}

// v8: SQUARE cells — a row is a column's width, so a v7 place (five rows of
// ~110px under the timeline) means a different size; it is not carried
// across: the defaults stand, the tiles the pilot added placed after them.
const KEYS: Record<GridKind, string> = {
  narrow: "ooo:dashboard-places:v8",
  wide: "ooo:dashboard-places-wide:v8",
  tall: "ooo:dashboard-places-tall:v8",
}

/**
 * Stored places, put right: an unknown tile, or a place it may not take, falls
 * back to its default; overlaps among the tiles ON the deck (`shown`) are
 * pushed apart — a tile not on it keeps its place without pushing anything.
 */
export function normaliseTilePositions(stored: unknown, grid: GridKind = "narrow", shown: readonly DashboardTile[] = DEFAULT_ENABLED): Record<DashboardTile, TilePos> {
  const out = { ...DEFAULTS[grid] }
  if (stored && typeof stored === "object") {
    for (const id of DASHBOARD_TILES) {
      const v = (stored as Record<string, unknown>)[id]
      if (v && typeof v === "object") out[id] = clampPos(v as Partial<TilePos>, minColsOf(id, grid), columnsOf(grid), screenRowsOf(grid), true, minRowsOf(id, grid))
    }
  }
  const placed = arrangeTiles(shown, out, columnsOf(grid), screenRowsOf(grid))
  for (const p of placed) out[p.id] = { col: p.col, row: p.row, cols: p.cols, rows: p.rows }
  return out
}

/**
 * The defaults with the tiles the pilot ADDED (`shown`, beyond the defaults'
 * own) each put in the first free place that holds it — where the grid has
 * none, below it, and the grid scrolls until the pilot makes room.
 */
export function defaultPositions(grid: GridKind, shown: readonly DashboardTile[]): Record<DashboardTile, TilePos> {
  const out = { ...DEFAULTS[grid] }
  const columns = columnsOf(grid)
  const rows = screenRowsOf(grid)
  const placed: TilePos[] = shown.filter((id) => DEFAULT_ENABLED.includes(id)).map((id) => out[id])
  for (const id of shown) {
    if (DEFAULT_ENABLED.includes(id)) continue
    const d = out[id]
    const at = findFreePlace(placed, { cols: d.cols, rows: d.rows }, minColsOf(id, grid), columns, rows, minRowsOf(id, grid))
    if (at) out[id] = at
    placed.push(out[id])
  }
  return normaliseTilePositions(out, grid, shown)
}

const positions: Record<GridKind, Record<DashboardTile, TilePos>> = { ...DEFAULTS }
let positionsHydrated = false

function hydratePositions(): void {
  if (positionsHydrated) return
  positionsHydrated = true
  hydrate()
  hydrateEnabled()
  try {
    for (const grid of ["narrow", "wide", "tall"] as const) {
      const raw = window.localStorage.getItem(KEYS[grid])
      positions[grid] = raw ? normaliseTilePositions(JSON.parse(raw), grid, enabled) : defaultPositions(grid, enabled)
    }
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

/** The layout on `grid` replaced by `next` (every tile's place, the moved one's and those it pushed). */
export function setTilePositions(next: Partial<Record<DashboardTile, TilePos>>, grid: GridKind = "narrow"): void {
  const cur = positions[grid]
  const merged = { ...cur, ...next }
  const same = DASHBOARD_TILES.every((id) => {
    const a = cur[id]
    const b = merged[id]
    return a.col === b.col && a.row === b.row && a.cols === b.cols && a.rows === b.rows
  })
  if (same) return
  positions[grid] = merged
  try {
    window.localStorage.setItem(KEYS[grid], JSON.stringify(merged))
  } catch {
    // Kept for this session only.
  }
  emit()
}

export function useTilePositions(grid: GridKind = "narrow"): Record<DashboardTile, TilePos> {
  return useSyncExternalStore(subscribePositions, () => positions[grid], () => DEFAULTS[grid])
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
export function setCurrentGrid(grid: GridKind, cellPx?: number, rows?: number): void {
  currentGrid = grid
  if (cellPx && rows) measured[grid] = { cellPx, rows }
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
  const columns = columnsOf(grid)
  const rows = screenRowsOf(grid)
  const placed = arrangeTiles(enabled, positions[grid], columns, rows)
  const want = DEFAULTS[grid][id]
  const place = findFreePlace(placed, { cols: want.cols, rows: want.rows }, minColsOf(id, grid), columns, rows, minRowsOf(id, grid))
  if (!place) return false
  enabled = [...enabled, id]
  saveEnabled()
  setTilePositions({ [id]: place }, grid)
  emit()
  return true
}

/** A tile taken off the deck: its cells are left empty, the others where they are. */
export function removeTile(id: DashboardTile): void {
  hydrateEnabled()
  if (!enabled.includes(id)) return
  enabled = enabled.filter((t) => t !== id)
  saveEnabled()
  emit()
}
