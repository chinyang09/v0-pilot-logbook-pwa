/**
 * The flight dashboard's BENTO — a phone's HOME SCREEN (the owner, Nov 2026:
 * "6 column by 6 row on the Google Pixel 10 … behave like a mobile phone
 * where you can add widget and then change their size … it doesn't have to
 * fit to the bottom and there can be spaces between widgets … a fixed number
 * of grids and it's free and easy to be placed within the grids").
 *
 * The screen is a FIXED grid of cells (`columnsOf` × `rowsOf`: a phone six by
 * six), and every tile has a PLACE in it the pilot chose — its top-left cell
 * and its size (`TilePos`). Nothing is packed and nothing is grown to fill:
 * an empty cell stays empty. A tile dropped or resized over others BUMPS
 * them down a row at a time (`pushTilesDown`), else each to the nearest place
 * it fits (`placeTile`); a place that leaves no room is refused.
 *
 * Pure, so the placement is tested without the page.
 */

export const GRID_COLUMNS = 6
export const MAX_ROWS_SPAN = 5

/**
 * The deck SCROLLS (the owner, Dec 2026: "we can now scroll flight deck
 * meaning we can accommodate more widgets"): its tiles have this many
 * screens of rows to be placed in, under a timeline that stays at the top.
 * The arrangement is still stored and scaled by ONE screen's cells; only
 * where a tile may go reaches further.
 */
export const DECK_SCREENS = 2

/** The rows a tile may be placed in, on a screen of `screenRows`. */
export function deckCapacity(screenRows: number): number {
  return Math.max(1, Math.round(screenRows)) * DECK_SCREENS
}

/**
 * Columns on a grid wider than a phone's are COUNTED off its width, not fixed
 * (the owner, Dec 2026: "just like native iphone and ipad. Each grid are of
 * the same size just that ipad has more grids … ipad on portrait has more
 * rows and landscape has more columns"). `WIDE_GRID_COLUMNS` is only the
 * count the wide grid is designed around before it has been measured.
 */
export const WIDE_GRID_COLUMNS = 12

/**
 * Which grid a screen has: `narrow` (a phone — six columns), `wide` (more,
 * held LANDSCAPE) or `tall` (more, held PORTRAIT — an iPad upright). Each
 * keeps its own arrangement; within a kind the columns and rows are the
 * screen's own (`deckMetrics`), and an arrangement made on one screen is
 * scaled to another's (`rescalePlaces`).
 */
export type GridKind = "narrow" | "wide" | "tall"

/** The columns a grid of `kind` is DESIGNED around, before the screen is measured (`deckMetrics` has the screen's own). */
export function columnsOf(grid: GridKind): number {
  return grid === "narrow" ? GRID_COLUMNS : WIDE_GRID_COLUMNS
}

/**
 * ONE CELL SIZE ON EVERY SCREEN, the screen's own COUNT of them (the owner,
 * Dec 2026, after iOS's home screen: the same icon grid on an iPhone and an
 * iPad, the iPad holding more of it). A cell is about `TARGET_CELL_PX`
 * square; the screen's width says how many COLUMNS it holds and its height
 * how many ROWS, and each is then STRETCHED a little so the last column
 * meets the edge and the last row meets the nav — no band of empty screen
 * (the owner: "slight row and column height difference is fine so that we
 * don't have ugly white space"). So a cell is square to within half a cell
 * over the count (a phone's 11 rows: ±5%), and a tile N × N is square to the
 * eye.
 *
 * A PHONE keeps six columns whatever its width (360 to 430px: cells 49 to
 * 60px), as an iPhone keeps its four — its arrangement is the same on every
 * phone. Past a phone the columns are counted: an iPad mini upright 11, an
 * iPad Air upright 12 and on its side 17, a desktop's full width 20 or more.
 */
export const TARGET_CELL_PX = 60

/** The rows the defaults are designed around before the screen is measured — a phone's 9, an iPad's. */
export const GRID_ROWS: Record<GridKind, number> = { narrow: 9, wide: 9, tall: 13 }

/** The rows of tiles `grid` is designed around (the screen's own count is `deckMetrics`'). */
export function rowsOf(grid: GridKind): number {
  return GRID_ROWS[grid]
}

/** The columns a grid `widthPx` wide holds: six on a phone, else as many `TARGET_CELL_PX` cells as fit, rounded. */
export function columnsFor(widthPx: number): number {
  if (!(widthPx > 0)) return GRID_COLUMNS
  return Math.max(GRID_COLUMNS, Math.round((widthPx + GRID_GAP_PX) / (TARGET_CELL_PX + GRID_GAP_PX)))
}

/** The box the Flight Deck's tiles have, `heightPx` its height where known: a phone's six columns, else `tall` when taller than wide. */
export function gridKindFor(widthPx: number, heightPx = 0): GridKind {
  if (columnsFor(widthPx) <= GRID_COLUMNS) return "narrow"
  return heightPx > widthPx ? "tall" : "wide"
}

/** The least height the timeline is drawn at, px: a cell this tall holds it alone. */
export const TIMELINE_MIN_PX = 84

/** The cells the timeline takes: one where a cell is tall enough for it, two where not (a ~60px cell). */
export function timelineRowsFor(cellPx: number): 1 | 2 {
  return cellPx >= TIMELINE_MIN_PX ? 1 : 2
}

/** The fewest rows of tiles a screen is given: a phone on its side scrolls them. */
const MIN_SCREEN_ROWS = 4

export interface DeckMetrics {
  grid: GridKind
  /** The grid's width, px. */
  widthPx: number
  /** Its columns: six on a phone, counted off the width past one (`columnsFor`). */
  columns: number
  /** A column's width, px. */
  colPx: number
  /** A row's height, px: the column's width stretched (or squeezed) so the rows meet the foot. */
  cellPx: number
  /** The rows of cells under the timeline that fit the screen. */
  rows: number
  /** The timeline's height, px: `timelineRowsFor` rows and the gap between. */
  timelinePx: number
}

/**
 * The timeline's rows are this tall, about, WHATEVER the deck's width: their
 * height is the screen's height divided into rows of about this, so it never
 * moves as the width does.
 */
export const TIMELINE_ROW_PX = 58

/**
 * The deck in a box `widthPx` × `heightPx` (the whole Flight Deck, the
 * timeline included): its columns at the screen's width, and its rows.
 *
 * The TIMELINE's height is read off the HEIGHT alone — the screen divided
 * into rows of about `TIMELINE_ROW_PX`, the timeline taking one or two. It
 * used to be one of the tiles' rows, and those are a column's width, which
 * the columns' rounding saws up and down as the width moves: dragging the
 * iPad's split made the timeline taller, shorter, taller, with an open card
 * under it going the other way (the owner's recording, 22 Dec 2026).
 *
 * The TILES' rows are as many about a column's width as the rest of the
 * height holds, ROUNDED, then each stretched so they end on the box's foot to
 * the pixel. A screen too short for four rows of tiles (a phone on its side)
 * keeps square cells and scrolls.
 */
export function deckMetrics(widthPx: number, heightPx: number): DeckMetrics {
  const grid = gridKindFor(widthPx, heightPx)
  const columns = grid === "narrow" ? GRID_COLUMNS : columnsFor(widthPx)
  const colPx = widthPx > 0 ? Math.max(1, (widthPx - GRID_GAP_PX * (columns - 1)) / columns) : DESIGN_CELL_PX[grid]
  if (!(heightPx > 0)) {
    const t = timelineRowsFor(colPx)
    return { grid, widthPx, columns, colPx, cellPx: colPx, rows: rowsOf(grid), timelinePx: Math.round(t * colPx + (t - 1) * GRID_GAP_PX) }
  }
  // The timeline: rows of about TIMELINE_ROW_PX dividing the height evenly.
  const n = Math.max(1, Math.round((heightPx + GRID_GAP_PX) / (TIMELINE_ROW_PX + GRID_GAP_PX)))
  const tRow = (heightPx - GRID_GAP_PX * (n - 1)) / n
  const t = timelineRowsFor(tRow)
  const timelinePx = Math.round(t * tRow + (t - 1) * GRID_GAP_PX)
  // Under it (and the gap under it), the tiles' rows.
  const rest = heightPx - timelinePx - GRID_GAP_PX
  const fits = Math.round((rest + GRID_GAP_PX) / (colPx + GRID_GAP_PX))
  if (fits < MIN_SCREEN_ROWS) {
    const rows = Math.max(MIN_SCREEN_ROWS, Math.floor((rest + GRID_GAP_PX) / (colPx + GRID_GAP_PX)))
    return { grid, widthPx, columns, colPx, cellPx: colPx, rows, timelinePx }
  }
  // The tiles' rows take what is left: they end on the foot. Floored to a
  // hundredth, so their sum never runs a hair past it (and scrolls).
  const rows = fits
  const cellPx = Math.floor(((rest - GRID_GAP_PX * (rows - 1)) / rows) * 100) / 100
  return { grid, widthPx, columns, colPx, cellPx, rows, timelinePx }
}

/** A typical cell on each grid, px — what a size is read against before the screen has been measured. */
export const DESIGN_CELL_PX: Record<GridKind, number> = { narrow: 58, wide: 60, tall: 60 }

/** The cells `px` takes on a grid of `cellPx` cells (gaps included between them). */
export function cellsFor(px: number, cellPx: number): number {
  return Math.max(1, Math.ceil((px + GRID_GAP_PX) / (cellPx + GRID_GAP_PX)))
}

export interface TileSize {
  /** Columns of the 6 it spans. */
  cols: number
  /** Rows it spans: 1 to 6. */
  rows: number
}

export interface PlacedTile<T extends string> {
  id: T
  /** 0-based column and row of its top-left cell. */
  col: number
  row: number
  cols: number
  rows: number
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)))

export function clampSize(size: Partial<TileSize> | undefined, minCols = 1, columns = GRID_COLUMNS, maxRows = MAX_ROWS_SPAN): TileSize {
  return {
    cols: clamp(size?.cols ?? columns, minCols, columns),
    rows: clamp(size?.rows ?? 1, 1, maxRows),
  }
}

/**
 * A size as a FACE reads it: in thirds of the row and in the rows of the
 * grid before (two of these rows each). Faces were written for a three-column
 * grid — "a third of the row looks 90 days ahead", "a tile two rows tall
 * stacks" — and the grid's finer steps fall between them (3 of 6 columns is
 * a face 1.5 wide).
 */
export function faceSize(size: TileSize): TileSize {
  return { cols: size.cols / 2, rows: size.rows / 2 }
}

/** The grid's gap, px (`gap-2`). */
export const GRID_GAP_PX = 8
/**
 * A third of a phone's row, px, gap included: a 366px grid (a 390 phone less
 * its gutters) is three of these. A face reads its width in these units.
 */
const PHONE_THIRD_PX = (366 + GRID_GAP_PX) / 3

/**
 * A size as a face reads it on either grid. The narrow (phone) grid is
 * `faceSize` exactly, so a phone lays out as it always has. On a wider grid
 * the columns are read off the tile's real width — in thirds of a phone's
 * row — so a tile a phone's width is a face 3 wide, and one half again as
 * wide is a face 4.5 wide, which lays out more (every leg side by side,
 * several airports, the limits in pairs). Rows are read off the real height.
 * `colPx` is the grid's column width (`DeckMetrics.colPx`), `rowPx` its row.
 */
export function faceSizeOn(size: TileSize, grid: GridKind, colPx: number, rowPx = 0): TileSize {
  // Rows as a face reads them: its real height in the old grid's rows.
  // In quarters: square cells are a finer step than the old rows (a phone's
  // 2, 3 and 4 cells read 0.75, 1.25 and 1.5), and halves made 2 and 3 alike.
  const rows = rowPx > 0 ? Math.max(0.5, Math.round(((size.rows * rowPx + size.rows * GRID_GAP_PX) / FACE_ROW_PX) * 4) / 4) : size.rows / 2
  if (grid === "narrow" || !(colPx > 0)) return { cols: size.cols / 2, rows }
  const px = size.cols * colPx + (size.cols - 1) * GRID_GAP_PX
  return { cols: Math.round(((px + GRID_GAP_PX) / PHONE_THIRD_PX) * 4) / 4, rows }
}

/**
 * The height of one of the old grid's rows, px, gap included — what a face
 * means by "a row": two of the six-row grid's ~78px rows and their gap.
 */
const FACE_ROW_PX = 164

/** A face this wide (in thirds of a phone's row) has room for more than a phone shows. */
export const FACE_WIDE_COLS = 4.25

/** A grid's size in cells — what an arrangement was made on. */
export interface GridDims {
  cols: number
  rows: number
}

/**
 * An arrangement made on one screen, put on another of the same kind with a
 * different count of cells (an iPad mini and an iPad Air upright, a window
 * resized, a layout from before the count was the screen's own): every
 * tile's EDGES scaled by the ratio and rounded, so tiles that met still meet
 * and none overlaps — the pilot's arrangement, at the new screen's size, with
 * no band of empty cells where the screen grew. The same dims hand it back
 * untouched.
 */
export function rescalePlaces<T extends string>(places: Record<T, TilePos>, from: GridDims, to: GridDims): Record<T, TilePos> {
  if (from.cols === to.cols && from.rows === to.rows) return places
  const fc = to.cols / Math.max(1, from.cols)
  const fr = to.rows / Math.max(1, from.rows)
  const out = {} as Record<T, TilePos>
  for (const id of Object.keys(places) as T[]) {
    const p = places[id]
    const c0 = Math.round(p.col * fc)
    const r0 = Math.round(p.row * fr)
    out[id] = {
      col: c0,
      row: r0,
      cols: Math.max(1, Math.round((p.col + p.cols) * fc) - c0),
      rows: Math.max(1, Math.round((p.row + p.rows) * fr) - r0),
    }
  }
  return out
}

/**
 * Rows split among bands in proportion to `weights`, each at least its
 * `least`, the remainder going to the bands that lost most to rounding —
 * how a default arrangement takes whatever rows a screen has.
 */
export function splitRows(rows: number, weights: readonly number[], least: readonly number[] = []): number[] {
  const total = weights.reduce((a, b) => a + b, 0)
  const exact = weights.map((w) => (rows * w) / total)
  const out = exact.map((e, i) => Math.max(least[i] ?? 1, Math.floor(e)))
  let left = rows - out.reduce((a, b) => a + b, 0)
  const byLoss = exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (let k = 0; left > 0 && byLoss.length > 0; k = (k + 1) % byLoss.length, left--) out[byLoss[k][1]]++
  // Too few rows for every band's least: take from the largest, never below its least.
  while (left < 0) {
    let at = -1
    for (let i = 0; i < out.length; i++) if (out[i] > (least[i] ?? 1) && (at < 0 || out[i] > out[at])) at = i
    if (at < 0) break
    out[at]--
    left++
  }
  return out
}

/* ── Places: the home screen ─────────────────────────────────────────────── */

/** A tile's PLACE: its top-left cell (0-based) and the cells it spans. */
export interface TilePos {
  col: number
  row: number
  cols: number
  rows: number
}

/**
 * A place put inside the grid: at least `minCols` wide, no wider or taller
 * than the grid, wholly on it — or, `below`, allowed under its foot, where a
 * push with no room on the screen sends a tile (a stored layout keeps it there).
 */
export function clampPos(pos: Partial<TilePos> | undefined, minCols = 1, columns = GRID_COLUMNS, rows = MAX_ROWS_SPAN, below = false, minRows = 1): TilePos {
  const cols = clamp(pos?.cols ?? columns, Math.min(minCols, columns), columns)
  const height = clamp(pos?.rows ?? 1, Math.min(minRows, rows), Math.max(rows, below ? Math.round(pos?.rows ?? 1) : rows))
  return {
    cols,
    rows: height,
    col: clamp(pos?.col ?? 0, 0, columns - cols),
    row: below ? Math.max(0, Math.round(pos?.row ?? 0)) : clamp(pos?.row ?? 0, 0, rows - height),
  }
}

/**
 * The first free place on the screen (top to bottom, left to right) that
 * holds a tile of `size` without touching any of `placed` — else the same at
 * a smaller size: fewer rows first, then fewer columns down to `minCols`.
 * Null when nothing fits: an added tile is refused rather than pushing
 * another off the screen.
 */
export function findFreePlace(
  placed: readonly TilePos[],
  size: TileSize,
  minCols: number,
  columns = GRID_COLUMNS,
  rows = MAX_ROWS_SPAN,
  minRows = 1,
): TilePos | null {
  const busy = (c: number, r: number) => placed.some((p) => c >= p.col && c < p.col + p.cols && r >= p.row && r < p.row + p.rows)
  const fits = (col: number, row: number, cols: number, h: number) => {
    if (col + cols > columns || row + h > rows) return false
    for (let r = row; r < row + h; r++) for (let c = col; c < col + cols; c++) if (busy(c, r)) return false
    return true
  }
  for (let cols = Math.min(size.cols, columns); cols >= Math.min(minCols, columns); cols--) {
    for (let h = Math.min(size.rows, rows); h >= Math.min(minRows, rows); h--) {
      for (let row = 0; row < rows; row++)
        for (let col = 0; col < columns; col++) if (fits(col, row, cols, h)) return { col, row, cols, rows: h }
    }
  }
  return null
}

/**
 * Every tile in a cell of its own. `first` keep the place they ask for (the
 * tile being moved or resized); every other tile keeps its own where it is
 * still free (taken top to bottom), and the rest go, each, to the NEAREST free
 * place their size fits in the grid — below the grid only where it has none.
 * Returned in `ids` order.
 */
export function arrangeTiles<T extends string>(
  ids: readonly T[],
  positions: Record<T, TilePos>,
  columns = GRID_COLUMNS,
  rows = MAX_ROWS_SPAN,
  first: readonly T[] = [],
): PlacedTile<T>[] {
  const pos = (id: T) => clampPos(positions[id], 1, columns, rows, true)
  const rest = ids.filter((id) => !first.includes(id))
  rest.sort((a, b) => pos(a).row - pos(b).row || pos(a).col - pos(b).col || ids.indexOf(a) - ids.indexOf(b))
  const order = [...first.filter((id) => ids.includes(id)), ...rest]
  const taken: boolean[][] = []
  const fits = (p: TilePos) => {
    if (p.col < 0 || p.row < 0 || p.col + p.cols > columns) return false
    for (let y = p.row; y < p.row + p.rows; y++) for (let x = p.col; x < p.col + p.cols; x++) if (taken[y]?.[x]) return false
    return true
  }
  const take = (p: TilePos) => {
    for (let y = p.row; y < p.row + p.rows; y++) {
      taken[y] ??= []
      for (let x = p.col; x < p.col + p.cols; x++) taken[y][x] = true
    }
  }
  const nearest = (p: TilePos): TilePos => {
    let best: TilePos | null = null
    let bestD = Infinity
    for (let r = 0; r + p.rows <= rows; r++)
      for (let c = 0; c + p.cols <= columns; c++) {
        const q = { ...p, row: r, col: c }
        if (!fits(q)) continue
        const d = (r - p.row) ** 2 + (c - p.col) ** 2
        if (d < bestD) {
          best = q
          bestD = d
        }
      }
    if (best) return best
    // No room on the screen: the first place below it (the grid scrolls).
    for (let r = Math.max(0, rows - p.rows + 1); ; r++)
      for (let c = 0; c + p.cols <= columns; c++) if (fits({ ...p, row: r, col: c })) return { ...p, row: r, col: c }
  }
  // Every tile whose place is still free keeps it; only then are the ones
  // in the way moved, each to the nearest place left — so a drop disturbs
  // the tiles it lands on and no others.
  const at = new Map<T, TilePos>()
  for (const id of order) {
    const want = pos(id)
    if (!fits(want)) continue
    take(want)
    at.set(id, want)
  }
  for (const id of order) {
    if (at.has(id)) continue
    const p = nearest(pos(id))
    take(p)
    at.set(id, p)
  }
  return ids.map((id) => ({ id, ...at.get(id)! }))
}

/** The rows the placed tiles reach down to — the fixed rows, or more where a push sent a tile below them. */
export function rowsUsed(placed: readonly TilePos[], rows: number): number {
  return placed.reduce((m, p) => Math.max(m, p.row + p.rows), rows)
}

/**
 * The tiles BUMPED DOWN out of the way of `id` at its new place (the owner,
 * round 50: enlarging a tile sent the one under it "all the way down to the
 * bottom"; a home screen bumps each one down a row). Every other tile keeps
 * its column and moves down only as far as it must to clear what is already
 * placed above it — taken top to bottom, so a tile bumped down bumps the one
 * under it in turn. A tile nothing lands on stays where it was.
 */
export function pushTilesDown<T extends string>(
  ids: readonly T[],
  positions: Record<T, TilePos>,
  id: T,
  columns = GRID_COLUMNS,
  rows = MAX_ROWS_SPAN,
): Record<T, TilePos> {
  const pos = (k: T) => clampPos(positions[k], 1, columns, rows, true)
  const out = {} as Record<T, TilePos>
  const placed: TilePos[] = []
  const hits = (p: TilePos) =>
    placed.some((q) => p.col < q.col + q.cols && q.col < p.col + p.cols && p.row < q.row + q.rows && q.row < p.row + p.rows)
  if (ids.includes(id)) {
    out[id] = pos(id)
    placed.push(out[id])
  }
  const rest = ids.filter((k) => k !== id).sort((a, b) => pos(a).row - pos(b).row || pos(a).col - pos(b).col)
  for (const k of rest) {
    const p = { ...pos(k) }
    while (hits(p)) p.row += 1
    out[k] = p
    placed.push(p)
  }
  return out
}

/**
 * The layout with `id` at `want` (moved, or resized from any edge): it takes
 * that place, and the tiles it lands on are BUMPED DOWN (`pushTilesDown`) —
 * or, where that would run past the screen's foot and room is left elsewhere,
 * each moved to the nearest place it fits (`arrangeTiles`). Every tile in
 * `ids` comes back with its place.
 */
export function placeTile<T extends string>(
  ids: readonly T[],
  positions: Record<T, TilePos>,
  id: T,
  want: TilePos,
  columns = GRID_COLUMNS,
  rows = MAX_ROWS_SPAN,
  minCols = 1,
  minRows = 1,
): Record<T, TilePos> {
  const next = { ...positions, [id]: clampPos(want, minCols, columns, rows, false, minRows) } as Record<T, TilePos>
  const pushed = pushTilesDown(ids, next, id, columns, rows)
  if (rowsUsed(ids.map((k) => pushed[k]), rows) <= rows) return { ...positions, ...pushed }
  const out = { ...positions }
  for (const p of arrangeTiles(ids, next, columns, rows, [id])) out[p.id] = { col: p.col, row: p.row, cols: p.cols, rows: p.rows }
  return out
}

/**
 * The layout `placeTile` gives, or null where it would push a tile off the
 * foot of a screen that held them all — a home screen refuses a drop it has
 * no room for rather than sending a tile out of sight; the tile in hand stays
 * where it last could go.
 */
export function placeTileOnScreen<T extends string>(
  ids: readonly T[],
  positions: Record<T, TilePos>,
  id: T,
  want: TilePos,
  columns = GRID_COLUMNS,
  rows = MAX_ROWS_SPAN,
  minCols = 1,
  minRows = 1,
): Record<T, TilePos> | null {
  const next = placeTile(ids, positions, id, want, columns, rows, minCols, minRows)
  const before = rowsUsed(arrangeTiles(ids, positions, columns, rows), rows)
  const after = rowsUsed(ids.map((k) => next[k]), rows)
  return after > rows && after > before ? null : next
}

/**
 * A resize from one EDGE: `dCols` / `dRows` cells out (positive) or in. The
 * right and bottom edges move the far side; the left and top move the near
 * side and keep the far one where it was.
 */
export function resizeFrom(start: TilePos, edge: "l" | "r" | "t" | "b", d: number, minCols: number, columns: number, rows: number, minRows = 1): TilePos {
  const p = { ...start }
  if (edge === "r") p.cols = Math.min(columns - p.col, Math.max(minCols, start.cols + d))
  if (edge === "b") p.rows = Math.max(Math.min(minRows, start.rows), Math.min(rows - p.row, Math.max(minRows, start.rows + d)))
  if (edge === "l") {
    const right = start.col + start.cols
    p.col = Math.max(0, Math.min(right - minCols, start.col - d))
    p.cols = right - p.col
  }
  if (edge === "t") {
    const bottom = start.row + start.rows
    p.row = Math.max(0, Math.min(bottom - minRows, start.row - d))
    p.rows = bottom - p.row
  }
  return p
}

/** "2 × 1" — a size as Arrange says it. */
export function sizeLabel(size: TileSize): string {
  return `${size.cols} × ${size.rows}`
}

/** `order` with `id` moved to where `target` is. */
export function moveTile<T extends string>(order: readonly T[], id: T, target: T): T[] {
  const from = order.indexOf(id)
  const to = order.indexOf(target)
  if (from < 0 || to < 0 || from === to) return [...order]
  const next = [...order]
  next.splice(from, 1)
  next.splice(to, 0, id)
  return next
}

/** `order` with `id` moved `by` places (a keyboard's arrow), clamped to the ends. */
export function nudgeTile<T extends string>(order: readonly T[], id: T, by: number): T[] {
  const from = order.indexOf(id)
  if (from < 0) return [...order]
  const to = Math.min(order.length - 1, Math.max(0, from + by))
  return moveTile(order, id, order[to])
}

/**
 * The deck for a duty that leaves tiles out (a standby: no legs, no OFP, no
 * sunrise to fly through) — the owner, round 52: "many of the widgets
 * disappear and it leaves ugly gaps in the grid". Worked out from the pilot's
 * OWN arrangement, never stored, so the flight duty's deck is untouched:
 *
 * 1. a tile that stands in for one left out takes its place where that place
 *    is the larger (`standIn`: the duty takes the flights' — the standby IS
 *    the duty), and its own place is freed;
 * 2. every gap is then filled by the tiles around it GROWING into it — a
 *    tile takes a whole row or column of free cells along one of its edges,
 *    again and again, in reading order — so nothing moves away from where the
 *    pilot put it, it only gets bigger.
 *
 * A gap no tile borders along a whole edge stays (it cannot be filled without
 * moving one); every tile keeps at least the size it had.
 */
export function fillLayout<T extends string>(
  placed: readonly PlacedTile<T>[],
  shown: readonly T[],
  columns: number,
  rows: number,
  standIn: ReadonlyArray<readonly [hidden: T, by: T]> = [],
): PlacedTile<T>[] {
  const byId = new Map(placed.map((p) => [p.id, { ...p }]))
  for (const [hidden, by] of standIn) {
    const h = byId.get(hidden)
    const b = byId.get(by)
    if (!h || !b || shown.includes(hidden) || !shown.includes(by)) continue
    if (h.cols * h.rows > b.cols * b.rows) Object.assign(b, { col: h.col, row: h.row, cols: h.cols, rows: h.rows })
  }
  const tiles = placed.map((p) => byId.get(p.id)!).filter((p) => shown.includes(p.id) && p.row + p.rows <= rows)
  tiles.sort((a, b) => a.row - b.row || a.col - b.col)
  const free = (col: number, row: number) =>
    col >= 0 && row >= 0 && col < columns && row < rows && !tiles.some((t) => col >= t.col && col < t.col + t.cols && row >= t.row && row < t.row + t.rows)
  const strip = (t: PlacedTile<T>, dir: "l" | "r" | "u" | "d"): boolean => {
    if (dir === "l" || dir === "r") {
      const x = dir === "l" ? t.col - 1 : t.col + t.cols
      for (let y = t.row; y < t.row + t.rows; y++) if (!free(x, y)) return false
      return true
    }
    const y = dir === "u" ? t.row - 1 : t.row + t.rows
    for (let x = t.col; x < t.col + t.cols; x++) if (!free(x, y)) return false
    return true
  }
  for (let grew = true; grew; ) {
    grew = false
    for (const t of tiles) {
      // Sideways first: a phone's tiles are short, and a row of free cells
      // beside a tile reads as the tile's own.
      for (const dir of ["r", "l", "d", "u"] as const) {
        while (strip(t, dir)) {
          if (dir === "l") (t.col--, t.cols++)
          else if (dir === "r") t.cols++
          else if (dir === "u") (t.row--, t.rows++)
          else t.rows++
          grew = true
        }
      }
    }
  }
  const out = tiles.map((t) => ({ ...t }))
  // Anything below the foot keeps its place.
  for (const p of placed) if (shown.includes(p.id) && p.row + p.rows > rows) out.push({ ...byId.get(p.id)! })
  return out
}
