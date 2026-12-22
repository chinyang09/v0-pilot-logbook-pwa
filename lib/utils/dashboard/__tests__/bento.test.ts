import { describe, expect, it } from "vitest"
import {
  GRID_COLUMNS,
  WIDE_GRID_COLUMNS,
  arrangeTiles,
  clampPos,
  clampSize,
  faceSize,
  fillLayout,
  faceSizeOn,
  findFreePlace,
  gridKindFor,
  moveTile,
  nudgeTile,
  placeTile,
  placeTileOnScreen,
  pushTilesDown,
  resizeFrom,
  deckMetrics,
  cellsFor,
  rowsOf,
  rowsUsed,
  columnsFor,
  rescalePlaces,
  splitRows,
  deckCapacity,
  DECK_SCREENS,
  type TilePos,
} from "../bento"
import {
  DEFAULT_ENABLED,
  DEFAULT_TALL_TILE_POSITIONS,
  DEFAULT_TILE_POSITIONS,
  DEFAULT_WIDE_TILE_POSITIONS,
  defaultPlaces,
  defaultPositions,
  normaliseTileOrder,
  normaliseTilePositions,
} from "@/hooks/use-dashboard-layout"

type Id = "flight" | "duty" | "airport" | "currency" | "limits"
const DEFAULT_ORDER: Id[] = ["flight", "duty", "airport", "currency", "limits"]
/** A five-row screen, for the placement rules on their own. */
const ROWS = 5
/** The rows a phone's defaults are laid out for. */
const PHONE_ROWS = rowsOf("narrow")

const P = (col: number, row: number, cols: number, rows: number): TilePos => ({ col, row, cols, rows })
const at = (placed: Array<{ id: string } & TilePos>) => Object.fromEntries(placed.map((p) => [p.id, `${p.col},${p.row} ${p.cols}x${p.rows}`]))
/** No cell is held by two tiles. */
function expectApart(placed: TilePos[]) {
  const seen = new Set<string>()
  for (const p of placed)
    for (let r = p.row; r < p.row + p.rows; r++)
      for (let c = p.col; c < p.col + p.cols; c++) {
        expect(seen.has(`${r},${c}`)).toBe(false)
        seen.add(`${r},${c}`)
      }
}

describe("sizes and the grid", () => {
  it("clamps a size to the grid", () => {
    expect(clampSize({ cols: 9, rows: 9 })).toEqual({ cols: 6, rows: 5 })
  })

  it("reads a size as a face does, in thirds of the row", () => {
    expect(faceSize({ cols: 6, rows: 2 })).toEqual({ cols: 3, rows: 1 })
    expect(faceSize({ cols: 3, rows: 4 })).toEqual({ cols: 1.5, rows: 2 })
  })
})

describe("moveTile / nudgeTile", () => {
  it("moves a tile to where another is", () => {
    expect(moveTile(DEFAULT_ORDER, "limits", "flight")).toEqual(["limits", "flight", "duty", "airport", "currency"])
  })

  it("nudges by one, clamped to the ends", () => {
    expect(nudgeTile(DEFAULT_ORDER, "flight", -1)).toEqual(DEFAULT_ORDER)
    expect(nudgeTile(DEFAULT_ORDER, "flight", 1).slice(0, 2)).toEqual(["duty", "flight"])
  })
})

describe("normaliseTileOrder", () => {
  it("puts the airport tile where the weather or destination tile was", () => {
    expect(normaliseTileOrder(["flight", "weather", "destination", "limits", "currency"]).slice(0, 4)).toEqual(["flight", "airport", "limits", "currency"])
  })

  it("keeps the duty a tile of its own (round 50 split it from the flights again)", () => {
    expect(normaliseTileOrder(["limits", "duty", "flight"]).slice(0, 3)).toEqual(["limits", "duty", "flight"])
  })
})

describe("past a phone the grid's columns are COUNTED (the owner, Dec 2026: like an iPad's home screen)", () => {
  it("keeps a phone at six columns whatever its width, and counts the columns past one", () => {
    // 360 to 430px phones less their gutters.
    for (const w of [336, 366, 388, 406, 416]) expect(gridKindFor(w, 700)).toBe("narrow")
    // An iPad mini upright, an iPad Air upright, on its side; a desktop.
    expect(columnsFor(720)).toBe(11)
    expect(columnsFor(796)).toBe(12)
    expect(columnsFor(1156)).toBe(17)
    expect(columnsFor(1400)).toBe(21)
    expect(gridKindFor(796, 1000)).toBe("tall")
    expect(gridKindFor(1156, 700)).toBe("wide")
  })

  it("reads a narrow grid's face as before, and a wide one's off its real column", () => {
    expect(faceSizeOn({ cols: 3, rows: 4 }, "narrow", 54)).toEqual(faceSize({ cols: 3, rows: 4 }))
    // Six ~60px columns are about a phone's row; nine half again more.
    expect(faceSizeOn({ cols: 6, rows: 2 }, "wide", 60).cols).toBeCloseTo(3, 0)
    expect(faceSizeOn({ cols: 9, rows: 2 }, "wide", 60).cols).toBeGreaterThanOrEqual(4.25)
  })

  it("keeps a place on the screen's own columns", () => {
    const dims = { cols: 17, rows: 9 }
    expect(normaliseTilePositions({ flight: { col: 0, row: 0, cols: 10, rows: 2 } }, "wide", DEFAULT_ENABLED, dims).flight).toEqual({ col: 0, row: 0, cols: 10, rows: 2 })
    expect(normaliseTilePositions({ flight: { col: 0, row: 0, cols: 10, rows: 2 } }, "narrow", DEFAULT_ENABLED, { cols: 6, rows: 9 }).flight).toEqual({ col: 0, row: 0, cols: 6, rows: 2 })
    expect(normaliseTilePositions({ flight: { col: 0, row: 0, cols: 30, rows: 2 } }, "wide", DEFAULT_ENABLED, dims).flight.cols).toBe(17)
  })
})

/** Devices the deck was sized for: its box (the Flight Deck, timeline included), CSS px. */
const DEVICES: Array<[string, number, number]> = [
  ["360 × 780 phone", 336, 640],
  ["iPhone 15 (393 × 852, installed)", 369, 705],
  ["Pixel 10 (412 × 915)", 388, 783],
  ["iPhone Pro Max (440 × 956)", 416, 818],
  ["iPad mini upright (744 × 1133)", 720, 940],
  ["iPad Air upright (820 × 1180)", 796, 990],
  ["iPad Air on its side (1180 × 820)", 1156, 712],
  ["iPad Pro 13 on its side (1366 × 1024)", 1342, 916],
  ["a desktop (1440 × 900, sidebar open)", 1217, 820],
]

describe("one cell size, the screen's own count, stretched to the edges (the owner, Dec 2026)", () => {
  it.each(DEVICES)("%s: the rows end on the foot, the columns on the edge, cells near square", (_, w, h) => {
    const m = deckMetrics(w, h)
    // The timeline, the gap under it and every row end on the box's foot — to under a pixel.
    const used = m.timelinePx + 8 + m.rows * m.cellPx + (m.rows - 1) * 8
    expect(h - used).toBeGreaterThanOrEqual(0)
    expect(h - used).toBeLessThan(1)
    // The columns fill the width.
    expect(m.columns * m.colPx + (m.columns - 1) * 8).toBeCloseTo(w, 5)
    // Square to the eye: a row within 10% of a column.
    expect(m.cellPx / m.colPx).toBeGreaterThan(0.9)
    expect(m.cellPx / m.colPx).toBeLessThan(1.1)
    // About the target cell everywhere.
    expect(m.colPx).toBeGreaterThan(48)
    expect(m.colPx).toBeLessThan(64)
  })

  it("gives an iPad more columns on its side and more rows upright, the same cells", () => {
    const up = deckMetrics(796, 990)
    const side = deckMetrics(1156, 712)
    expect(side.columns).toBeGreaterThan(up.columns)
    expect(up.rows).toBeGreaterThan(side.rows)
    expect(Math.abs(up.colPx - side.colPx)).toBeLessThan(3)
  })

  it("keeps the timeline's height as the width moves — dragging the iPad's split", () => {
    // The owner's recording, 22 Dec 2026: the timeline grew and shrank, an
    // open card under it the other way, as the deck's side was narrowed.
    for (const h of [712, 820, 990]) {
      const heights = new Set<number>()
      for (let w = 240; w <= 1200; w += 3) heights.add(deckMetrics(w, h).timelinePx)
      expect(heights.size).toBe(1)
    }
  })

  it("gives the timeline two rows of ~60px cells", () => {
    const phone = deckMetrics(388, 783)
    expect(phone.timelinePx).toBeGreaterThan(110)
    expect(phone.timelinePx).toBeLessThan(140)
  })

  it("keeps square cells and scrolls when the screen is too short for four rows of tiles", () => {
    const m = deckMetrics(388, 200)
    expect(m.rows).toBe(4)
    expect(m.cellPx).toBe(m.colPx)
  })

  it("reads a face's rows off its real height, in quarters", () => {
    // 2, 3 and 4 of a phone's ~58px cells.
    expect(faceSizeOn({ cols: 3, rows: 2 }, "narrow", 58, 58).rows).toBe(0.75)
    expect(faceSizeOn({ cols: 3, rows: 3 }, "narrow", 58, 58).rows).toBe(1.25)
    expect(faceSizeOn({ cols: 3, rows: 4 }, "narrow", 58, 58).rows).toBe(1.5)
  })

  it("counts the cells a size in px takes", () => {
    expect(cellsFor(104, 58)).toBe(2)
    expect(cellsFor(160, 58)).toBe(3)
    expect(cellsFor(84, 88)).toBe(1)
  })

  it.each(DEVICES)("%s: the defaults fill every cell, apart", (_, w, h) => {
    const m = deckMetrics(w, h)
    const dims = { cols: m.columns, rows: m.rows }
    const d = defaultPositions(m.grid, DEFAULT_ENABLED, dims)
    const placed = arrangeTiles(DEFAULT_ORDER, d, dims.cols, dims.rows)
    expectApart(placed)
    expect(rowsUsed(placed, 0)).toBe(dims.rows)
    expect(placed.reduce((n, p) => n + p.cols * p.rows, 0)).toBe(dims.cols * dims.rows)
  })
})

describe("an arrangement on another screen of its kind is SCALED to it", () => {
  it("scales every edge, so tiles that met still meet and none overlaps", () => {
    const phone = defaultPlaces("narrow", { cols: 6, rows: 8 })
    const taller = rescalePlaces(phone, { cols: 6, rows: 8 }, { cols: 6, rows: 10 })
    const placed = arrangeTiles(DEFAULT_ORDER, taller, 6, 10)
    expectApart(placed)
    expect(rowsUsed(placed, 0)).toBe(10)
    const ipad = rescalePlaces(defaultPlaces("tall", { cols: 12, rows: 13 }), { cols: 12, rows: 13 }, { cols: 11, rows: 12 })
    const p2 = arrangeTiles(DEFAULT_ORDER, ipad, 11, 12)
    expectApart(p2)
    expect(p2.reduce((n, p) => n + p.cols * p.rows, 0)).toBe(11 * 12)
  })

  it("hands the same arrangement back for the same screen", () => {
    const p = defaultPlaces("tall", { cols: 12, rows: 13 })
    expect(rescalePlaces(p, { cols: 12, rows: 13 }, { cols: 12, rows: 13 })).toBe(p)
  })

  it("splits rows among bands in proportion, each at least its least", () => {
    // The phone's bands: 8, 9, 10 and 11 rows.
    expect(splitRows(8, [3, 2.5, 3.5], [2, 2, 2])).toEqual([3, 2, 3])
    expect(splitRows(9, [3, 2.5, 3.5], [2, 2, 2])).toEqual([3, 3, 3])
    expect(splitRows(10, [3, 2.5, 3.5], [2, 2, 2])).toEqual([3, 3, 4])
    expect(splitRows(11, [3, 2.5, 3.5], [2, 2, 2])).toEqual([4, 3, 4])
    expect(splitRows(9, [3, 2, 3], [2, 2, 2])).toEqual([4, 2, 3])
    expect(splitRows(10, [3, 2, 3], [2, 2, 2])).toEqual([4, 2, 4])
    expect(splitRows(11, [3, 2, 3], [2, 2, 2])).toEqual([4, 3, 4])
    expect(splitRows(6, [3, 2, 3], [2, 2, 2])).toEqual([2, 2, 2])
    expect(splitRows(13, [5, 6], [2, 4])).toEqual([6, 7])
  })
})

describe("the home screen (the owner: a fixed grid, tiles placed freely in it)", () => {
  it("lays the defaults out apart and filling the screen, on every grid", () => {
    const placed = arrangeTiles(DEFAULT_ORDER, DEFAULT_TILE_POSITIONS, GRID_COLUMNS, PHONE_ROWS)
    expect(at(placed)).toEqual({ flight: "0,0 6x3", duty: "0,3 3x3", currency: "3,3 3x3", airport: "0,6 3x3", limits: "3,6 3x3" })
    expectApart(placed)
    expect(rowsUsed(placed, PHONE_ROWS)).toBe(PHONE_ROWS)
    for (const [grid, d] of [["wide", DEFAULT_WIDE_TILE_POSITIONS], ["tall", DEFAULT_TALL_TILE_POSITIONS]] as const) {
      const p = arrangeTiles(DEFAULT_ORDER, d, WIDE_GRID_COLUMNS, rowsOf(grid))
      expectApart(p)
      expect(rowsUsed(p, rowsOf(grid))).toBe(rowsOf(grid))
    }
  })

  it("leaves empty cells empty — nothing grows to fill them", () => {
    const sparse = { flight: P(0, 0, 4, 1), duty: P(0, 4, 2, 1), airport: P(0, 2, 2, 2), currency: P(4, 3, 2, 1), limits: P(3, 1, 3, 1) }
    expect(at(arrangeTiles(DEFAULT_ORDER, sparse, GRID_COLUMNS, ROWS))).toEqual({
      flight: "0,0 4x1",
      duty: "0,4 2x1",
      airport: "0,2 2x2",
      currency: "4,3 2x1",
      limits: "3,1 3x1",
    })
  })

  it("bumps the tiles under an enlarged tile down a row each, not to the foot of the screen", () => {
    const ids = ["a", "b", "c", "d"] as const
    const start = { a: P(0, 0, 3, 1), b: P(0, 1, 3, 1), c: P(0, 2, 3, 1), d: P(3, 0, 3, 3) }
    const next = placeTile(ids, start, "a", P(0, 0, 3, 2), GRID_COLUMNS, ROWS)
    expect(next.a).toEqual(P(0, 0, 3, 2))
    expect(next.b).toEqual(P(0, 2, 3, 1))
    expect(next.c).toEqual(P(0, 3, 3, 1))
    // Beside it, untouched.
    expect(next.d).toEqual(P(3, 0, 3, 3))
    expect(pushTilesDown(ids, { ...start, a: P(0, 0, 6, 1) }, "a", GRID_COLUMNS, ROWS).d).toEqual(P(3, 1, 3, 3))
  })

  it("bumps the phone's duty and currency down a row when the flights grow", () => {
    // The duty grown down a row: the airport under it would go off the foot — refused, as a home screen does.
    const next = placeTileOnScreen(DEFAULT_ORDER, DEFAULT_TILE_POSITIONS, "duty", P(0, 3, 3, 4), GRID_COLUMNS, PHONE_ROWS)
    expect(next).toBeNull()
    const roomy = { ...DEFAULT_TILE_POSITIONS, airport: P(0, 6, 3, 2), limits: P(3, 6, 3, 2) }
    const grown = placeTileOnScreen(DEFAULT_ORDER, roomy, "duty", P(0, 3, 3, 4), GRID_COLUMNS, PHONE_ROWS)!
    expect(grown.airport).toEqual(P(0, 7, 3, 2))
    expect(grown.currency).toEqual(DEFAULT_TILE_POSITIONS.currency)
  })

  it("falls back to the nearest place when bumping down would run off the screen", () => {
    const ids = ["a", "b"] as const
    const next = placeTile(ids, { a: P(0, 0, 3, 3), b: P(0, 3, 3, 2) }, "a", P(0, 0, 3, 4), GRID_COLUMNS, ROWS)
    expect(next.b).toEqual(P(3, 3, 3, 2))
  })

  it("swaps two tiles of one size", () => {
    const moved = placeTileOnScreen(DEFAULT_ORDER, DEFAULT_TILE_POSITIONS, "limits", P(0, 6, 3, 3), GRID_COLUMNS, PHONE_ROWS)
    expect(moved?.limits).toEqual(P(0, 6, 3, 3))
    expectApart(DEFAULT_ORDER.map((id) => moved![id]))
  })

  it("keeps every other tile where it was when it is not in the way", () => {
    const next = placeTile(DEFAULT_ORDER, DEFAULT_TILE_POSITIONS, "limits", P(3, 6, 3, 2), GRID_COLUMNS, PHONE_ROWS)
    for (const id of ["flight", "duty", "airport", "currency"] as const) expect(next[id]).toEqual(DEFAULT_TILE_POSITIONS[id])
  })

  it("pushes past the screen's foot only when the screen has no room, and the grid then scrolls", () => {
    const full = { flight: P(0, 0, 6, 2), duty: P(0, 2, 6, 1), airport: P(0, 3, 6, 2), currency: P(0, 0, 6, 1), limits: P(0, 0, 6, 1) }
    const placed = arrangeTiles(DEFAULT_ORDER, full, GRID_COLUMNS, ROWS)
    expectApart(placed)
    expect(rowsUsed(placed, ROWS)).toBe(7)
  })

  it("resizes from any edge, the far edge fixed when the near one moves", () => {
    const start = P(2, 2, 2, 2)
    expect(resizeFrom(start, "r", 1, 2, 6, 5)).toEqual(P(2, 2, 3, 2))
    expect(resizeFrom(start, "l", 2, 2, 6, 5)).toEqual(P(0, 2, 4, 2))
    expect(resizeFrom(start, "l", -1, 2, 6, 5)).toEqual(P(2, 2, 2, 2))
    expect(resizeFrom(start, "t", 1, 2, 6, 5)).toEqual(P(2, 1, 2, 3))
    expect(resizeFrom(start, "b", 9, 2, 6, 5)).toEqual(P(2, 2, 2, 3))
  })

  it("never makes a tile shorter than its least rows", () => {
    expect(resizeFrom(P(0, 0, 3, 3), "b", -5, 2, 6, 8, 2)).toEqual(P(0, 0, 3, 2))
    expect(resizeFrom(P(0, 2, 3, 3), "t", -5, 2, 6, 8, 2)).toEqual(P(0, 3, 3, 2))
    expect(clampPos(P(0, 0, 3, 1), 2, 6, 8, false, 2)).toEqual(P(0, 0, 3, 2))
  })

  it("keeps a place on the grid", () => {
    expect(clampPos(P(5, 5, 3, 3), 1, 6, 5)).toEqual(P(3, 2, 3, 3))
    expect(clampPos(P(-2, -1, 1, 1), 4, 6, 5)).toEqual(P(0, 0, 4, 1))
  })

  it("pushes overlapping stored places apart on load", () => {
    const n = normaliseTilePositions({ flight: P(0, 0, 6, 2), airport: P(0, 0, 3, 2) }, "narrow", DEFAULT_ENABLED, { cols: 6, rows: PHONE_ROWS })
    expectApart(DEFAULT_ENABLED.map((id) => n[id]))
    expect(n.flight).toEqual(P(0, 0, 6, 2))
  })

  it("places the tiles a pilot added after the defaults, in the first room they find", () => {
    const d = defaultPositions("narrow", [...DEFAULT_ENABLED, "sun"], { cols: 6, rows: PHONE_ROWS })
    // The defaults fill the screen: the added tile goes below it.
    expect(d.sun.row).toBeGreaterThanOrEqual(PHONE_ROWS)
    expectApart([...DEFAULT_ENABLED, "sun"].map((id) => d[id as keyof typeof d]))
    // With room on the screen it takes the first place that holds it.
    const wide = defaultPositions("wide", ["flight", "duty", "sun"], { cols: 12, rows: 9 })
    expect(wide.sun.row).toBe(4)
  })
})

describe("findFreePlace — where an added tile goes", () => {
  const placed = [
    { col: 0, row: 0, cols: 6, rows: 2 },
    { col: 0, row: 2, cols: 3, rows: 3 },
    { col: 3, row: 2, cols: 3, rows: 1 },
  ]
  it("takes the first free place that holds it at its size", () => {
    expect(findFreePlace(placed, { cols: 3, rows: 2 }, 2, 6, 5)).toEqual({ col: 3, row: 3, cols: 3, rows: 2 })
  })
  it("shrinks to fit — fewer rows, then fewer columns — rather than refuse", () => {
    const full = [...placed, { col: 3, row: 3, cols: 3, rows: 1 }]
    expect(findFreePlace(full, { cols: 3, rows: 2 }, 2, 6, 5)).toEqual({ col: 3, row: 4, cols: 3, rows: 1 })
  })
  it("refuses when no cell is free", () => {
    const full = [...placed, { col: 3, row: 3, cols: 3, rows: 2 }]
    expect(findFreePlace(full, { cols: 3, rows: 2 }, 2, 6, 5)).toBeNull()
  })
})

describe("fillLayout — a standby's deck has no gaps (the owner, round 52)", () => {
  const P = (id: string, col: number, row: number, cols: number, rows: number) => ({ id, col, row, cols, rows })
  const covered = (tiles: { col: number; row: number; cols: number; rows: number }[], columns: number, rows: number) => {
    let n = 0
    for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) if (tiles.some((t) => x >= t.col && x < t.col + t.cols && y >= t.row && y < t.row + t.rows)) n++
    return n
  }
  it("a phone: the duty takes the flights' place, the currency grows into the duty's", () => {
    const placed = [P("flight", 0, 0, 6, 2), P("duty", 0, 2, 3, 1), P("currency", 3, 2, 3, 1), P("airport", 0, 3, 3, 2), P("limits", 3, 3, 3, 2)]
    const out = fillLayout(placed, ["duty", "currency", "airport", "limits"], 6, 5, [["flight", "duty"]])
    const by = Object.fromEntries(out.map((p) => [p.id, p]))
    expect(by.duty).toMatchObject({ col: 0, row: 0, cols: 6, rows: 2 })
    expect(by.currency).toMatchObject({ col: 0, row: 2, cols: 6, rows: 1 })
    expect(by.airport).toMatchObject({ col: 0, row: 3, cols: 3, rows: 2 })
    expect(covered(out, 6, 5)).toBe(30)
  })
  it("the wide grid: the duty spans the top", () => {
    const placed = [P("flight", 0, 0, 8, 2), P("duty", 8, 0, 4, 2), P("airport", 0, 2, 6, 3), P("currency", 6, 2, 6, 1), P("limits", 6, 3, 6, 2)]
    const out = fillLayout(placed, ["duty", "airport", "currency", "limits"], 12, 5, [["flight", "duty"]])
    expect(out.find((p) => p.id === "duty")).toMatchObject({ col: 0, row: 0, cols: 12, rows: 2 })
    expect(covered(out, 12, 5)).toBe(60)
  })
  it("no tile moves away or shrinks; tiles never overlap", () => {
    const placed = [P("flight", 0, 0, 6, 2), P("sun", 0, 2, 3, 1), P("duty", 3, 2, 3, 1), P("limits", 0, 3, 6, 2)]
    const out = fillLayout(placed, ["duty", "limits"], 6, 5, [["flight", "duty"]])
    for (const t of out) {
      const was = placed.find((p) => p.id === t.id)!
      expect(t.cols * t.rows).toBeGreaterThanOrEqual(was.cols * was.rows)
    }
    expect(covered(out, 6, 5)).toBe(out.reduce((n, t) => n + t.cols * t.rows, 0))
    expect(covered(out, 6, 5)).toBe(30)
  })
  it("the flight duty's deck is left as it is", () => {
    const placed = [P("flight", 0, 0, 6, 2), P("duty", 0, 2, 3, 1)]
    const out = fillLayout(placed, ["flight", "duty"], 6, 5, [["flight", "duty"]])
    expect(out.find((p) => p.id === "flight")).toMatchObject({ col: 0, row: 0, cols: 6 })
    expect(out.find((p) => p.id === "duty")).toMatchObject({ row: 2 })
  })
})

describe("the deck scrolls: tiles have more than one screen of room (the owner, Dec 2026)", () => {
  it("gives DECK_SCREENS screens of rows", () => {
    expect(deckCapacity(9)).toBe(9 * DECK_SCREENS)
    expect(deckCapacity(0)).toBe(DECK_SCREENS)
  })
  it("keeps a tile placed on the second screen where it is", () => {
    const dims = { cols: 6, rows: 9 }
    const n = normaliseTilePositions({ sun: { col: 0, row: 12, cols: 3, rows: 2 } }, "narrow", [...DEFAULT_ENABLED, "sun"], dims)
    expect(n.sun).toEqual({ col: 0, row: 12, cols: 3, rows: 2 })
  })
  it("moves a tile onto the second screen, pushing nothing off it", () => {
    const pos = { a: { col: 0, row: 0, cols: 6, rows: 3 }, b: { col: 0, row: 3, cols: 6, rows: 3 } }
    const next = placeTileOnScreen(["a", "b"] as const, pos, "a", { col: 0, row: 10, cols: 6, rows: 3 }, 6, deckCapacity(9))
    expect(next?.a.row).toBe(10)
  })
})
