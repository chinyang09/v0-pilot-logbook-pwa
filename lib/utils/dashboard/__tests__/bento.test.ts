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
  type TilePos,
} from "../bento"
import {
  DEFAULT_ENABLED,
  DEFAULT_TALL_TILE_POSITIONS,
  DEFAULT_TILE_POSITIONS,
  DEFAULT_WIDE_TILE_POSITIONS,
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

describe("the wide grid (a desktop's full width)", () => {
  it("is twelve columns from 760px", () => {
    expect(gridKindFor(759)).toBe("narrow")
    expect(gridKindFor(760)).toBe("wide")
    // An iPad upright is the TALL grid: more rows.
    expect(gridKindFor(820, 1050)).toBe("tall")
    expect(gridKindFor(1180, 700)).toBe("wide")
  })

  it("reads a narrow grid's face as before, and a wide one's off its real width", () => {
    expect(faceSizeOn({ cols: 3, rows: 4 }, "narrow", 366)).toEqual(faceSize({ cols: 3, rows: 4 }))
    // Half of a 760px grid is about a phone's row; half of 1,150px half again more.
    expect(faceSizeOn({ cols: 6, rows: 2 }, "wide", 760).cols).toBeCloseTo(3, 0)
    expect(faceSizeOn({ cols: 6, rows: 2 }, "wide", 1150).cols).toBeGreaterThanOrEqual(4.25)
  })

  it("keeps a wide place apart from a narrow one, clamped to twelve columns", () => {
    expect(normaliseTilePositions({ flight: { col: 0, row: 0, cols: 10, rows: 2 } }, "wide").flight).toEqual({ col: 0, row: 0, cols: 10, rows: 2 })
    expect(normaliseTilePositions({ flight: { col: 0, row: 0, cols: 10, rows: 2 } }, "narrow").flight).toEqual({ col: 0, row: 0, cols: 6, rows: 2 })
    expect(normaliseTilePositions({ flight: { col: 0, row: 0, cols: 20, rows: 2 } }, "wide").flight.cols).toBe(12)
  })
})

describe("square cells (the owner, Dec 2026: rows and columns the same size)", () => {
  it("makes a row as tall as a column is wide", () => {
    // A Pixel 10's grid: 387px less five 8px gaps, over six columns.
    const m = deckMetrics(387, 700)
    expect(m.grid).toBe("narrow")
    expect(m.cellPx).toBeCloseTo((387 - 40) / 6, 5)
  })

  it("gives the timeline two cells on a phone and one where a cell is tall enough", () => {
    const phone = deckMetrics(387, 700)
    expect(phone.timelinePx).toBe(Math.round(2 * phone.cellPx + 8))
    const ipad = deckMetrics(1150, 700)
    expect(ipad.timelinePx).toBe(Math.round(ipad.cellPx))
  })

  it("fits as many rows under the timeline as the screen holds, never fewer than four", () => {
    const m = deckMetrics(387, 700)
    expect(m.rows).toBe(Math.floor((700 - m.timelinePx) / (m.cellPx + 8)))
    expect(m.rows).toBeGreaterThanOrEqual(8)
    // A phone on its side: the rows scroll.
    expect(deckMetrics(387, 200).rows).toBe(4)
  })

  it("reads a face's rows off its real height, in quarters", () => {
    // 2, 3 and 4 of a phone's ~58px cells.
    expect(faceSizeOn({ cols: 3, rows: 2 }, "narrow", 387, 58).rows).toBe(0.75)
    expect(faceSizeOn({ cols: 3, rows: 3 }, "narrow", 387, 58).rows).toBe(1.25)
    expect(faceSizeOn({ cols: 3, rows: 4 }, "narrow", 387, 58).rows).toBe(1.5)
  })

  it("counts the cells a size in px takes", () => {
    expect(cellsFor(104, 58)).toBe(2)
    expect(cellsFor(160, 58)).toBe(3)
    expect(cellsFor(84, 88)).toBe(1)
  })
})

describe("the home screen (the owner: a fixed grid, tiles placed freely in it)", () => {
  it("lays the defaults out apart and filling the screen, on every grid", () => {
    const placed = arrangeTiles(DEFAULT_ORDER, DEFAULT_TILE_POSITIONS, GRID_COLUMNS, PHONE_ROWS)
    expect(at(placed)).toEqual({ flight: "0,0 6x3", duty: "0,3 3x2", currency: "3,3 3x2", airport: "0,5 3x3", limits: "3,5 3x3" })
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
    const next = placeTileOnScreen(DEFAULT_ORDER, DEFAULT_TILE_POSITIONS, "duty", P(0, 3, 3, 3), GRID_COLUMNS, PHONE_ROWS)
    expect(next).toBeNull()
    const roomy = { ...DEFAULT_TILE_POSITIONS, airport: P(0, 5, 3, 2), limits: P(3, 5, 3, 2) }
    const grown = placeTileOnScreen(DEFAULT_ORDER, roomy, "duty", P(0, 3, 3, 3), GRID_COLUMNS, PHONE_ROWS)!
    expect(grown.airport).toEqual(P(0, 6, 3, 2))
    expect(grown.currency).toEqual(DEFAULT_TILE_POSITIONS.currency)
  })

  it("falls back to the nearest place when bumping down would run off the screen", () => {
    const ids = ["a", "b"] as const
    const next = placeTile(ids, { a: P(0, 0, 3, 3), b: P(0, 3, 3, 2) }, "a", P(0, 0, 3, 4), GRID_COLUMNS, ROWS)
    expect(next.b).toEqual(P(3, 3, 3, 2))
  })

  it("swaps two tiles of one size", () => {
    const moved = placeTileOnScreen(DEFAULT_ORDER, DEFAULT_TILE_POSITIONS, "limits", P(0, 5, 3, 3), GRID_COLUMNS, PHONE_ROWS)
    expect(moved?.limits).toEqual(P(0, 5, 3, 3))
    expectApart(DEFAULT_ORDER.map((id) => moved![id]))
  })

  it("keeps every other tile where it was when it is not in the way", () => {
    const next = placeTile(DEFAULT_ORDER, DEFAULT_TILE_POSITIONS, "limits", P(3, 5, 3, 2), GRID_COLUMNS, PHONE_ROWS)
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
    const n = normaliseTilePositions({ flight: P(0, 0, 6, 2), airport: P(0, 0, 3, 2) })
    expectApart(DEFAULT_ENABLED.map((id) => n[id]))
    expect(n.flight).toEqual(P(0, 0, 6, 2))
  })

  it("places the tiles a pilot added after the defaults, in the first room they find", () => {
    const d = defaultPositions("narrow", [...DEFAULT_ENABLED, "sun"])
    // The defaults fill the screen: the added tile goes below it.
    expect(d.sun.row).toBeGreaterThanOrEqual(PHONE_ROWS)
    expectApart([...DEFAULT_ENABLED, "sun"].map((id) => d[id as keyof typeof d]))
    const wide = defaultPositions("wide", ["flight", "duty", "sun"])
    expect(wide.sun.row).toBe(3)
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
