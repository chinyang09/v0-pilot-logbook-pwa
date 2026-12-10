import { describe, expect, it } from "vitest"
import { addDays, addMonths, currencyFacePlan, daysBetween, dotAt, dotLayout, lookAheadDays, lookAheadFor } from "../currency-dots"

describe("the currency dot calendar", () => {
  it("looks 90 days or six months ahead by the tile's width — never a year", () => {
    expect([1, 1.5, 2, 3, 4.5].map(lookAheadFor)).toEqual(["90d", "90d", "6m", "6m", "6m"])
    expect(lookAheadDays("2026-11-20", "90d")).toBe(91)
    expect(lookAheadDays("2026-11-20", "6m")).toBe(daysBetween("2026-11-20", "2027-05-20"))
    expect(lookAheadDays("2026-11-20", "1y")).toBe(365)
  })

  it("counts a leap day in range", () => {
    expect(lookAheadDays("2027-03-01", "1y")).toBe(366) // 29 Feb 2028
    expect(lookAheadDays("2028-03-01", "1y")).toBe(365)
    expect(addMonths("2028-02-29", 12)).toBe("2029-03-01")
  })

  it("lays the days out a week to a column, Monday at the top", () => {
    // Fri 20 Nov 2026: row 4 of its week; 91 days need 14 columns from there.
    const l = dotLayout("2026-11-20", "90d")
    expect(l.offset).toBe(4)
    expect(l.weeks).toBe(14)
    expect(dotAt(l, "2026-11-20")).toEqual({ week: 0, row: 4, index: 0 })
    expect(dotAt(l, "2026-11-23")).toEqual({ week: 1, row: 0, index: 3 }) // the Monday after
    expect(dotAt(l, "2027-02-18")?.index).toBe(90)
    expect(dotAt(l, "2027-02-19")).toBeNull()
    // A year ahead takes up to 54 columns — the most it can need, so the grid
    // keeps its size whichever day the timeline's pointer starts it on.
    expect(dotLayout("2026-11-20", "1y").weeks).toBe(54)
  })

  it("keeps the same number of columns whatever day it starts on", () => {
    for (const ahead of ["90d", "6m", "1y"] as const) {
      const widths = new Set(Array.from({ length: 400 }, (_, i) => dotLayout(addDays("2026-01-01", i), ahead).weeks))
      expect(widths.size).toBe(1)
      // …and every day it draws fits in them.
      for (let i = 0; i < 400; i += 13) {
        const l = dotLayout(addDays("2026-01-01", i), ahead)
        expect(Math.ceil((l.offset + l.days) / 7)).toBeLessThanOrEqual(l.weeks)
      }
    }
  })

  it("puts a day already gone on today, and names each month where it starts", () => {
    const l = dotLayout("2026-11-20", "90d")
    expect(dotAt(l, "2026-10-01")).toEqual({ week: 0, row: 4, index: 0 })
    expect(l.months.map((m) => m.label)).toEqual(["Dec", "Jan", "Feb"])
    expect(l.months[0].week).toBe(dotAt(l, "2026-12-01")!.week)
  })

  it("lays the tile out in the room it has, from a phone's 2 × 2 up", () => {
    // 2 × 2: 90 days of dots across, one name under them.
    expect(currencyFacePlan(102, 86, 5)).toMatchObject({ mode: "dots", ahead: "90d", list: "below", rows: 1 })
    // 6 × 2: six months, the list beside them — as many names as its height holds.
    expect(currencyFacePlan(360, 86, 5)).toMatchObject({ mode: "dots", ahead: "6m", list: "beside", rows: 4 })
    // A tall tile (an iPad's 4 × 4): every currency named under the dots, no empty band over them.
    expect(currencyFacePlan(330, 260, 5)).toMatchObject({ mode: "dots", ahead: "6m", list: "below", rows: 5 })
    // 3 × 3: 90 days, two names under.
    expect(currencyFacePlan(168, 150, 5)).toMatchObject({ mode: "dots", ahead: "90d", list: "below", rows: 2 })
    // Too little for dots and a name: the figures.
    expect(currencyFacePlan(102, 50, 5)).toEqual({ mode: "figures", n: 1 })
    // Never more rows than currencies, never a dot under the smallest pitch.
    const p = currencyFacePlan(360, 300, 1)
    expect(p.mode === "dots" && p.rows).toBe(1)
    for (let w = 80; w <= 420; w += 17)
      for (let h = 40; h <= 320; h += 13) {
        const q = currencyFacePlan(w, h, 4)
        if (q.mode !== "dots") continue
        expect(q.pitch).toBeGreaterThanOrEqual(6.5)
        const weeks = q.ahead === "6m" ? 27 : 14
        // It fits: the dots and the list inside the box.
        if (q.list === "below") {
          expect(weeks * q.pitch).toBeLessThanOrEqual(w + 0.01)
          expect(7 * q.pitch + 14 + 4 + q.rows * 18).toBeLessThanOrEqual(h + 0.01)
        } else {
          expect(weeks * q.pitch + 12 + 140).toBeLessThanOrEqual(w + 0.01)
          expect(7 * q.pitch + 14).toBeLessThanOrEqual(h + 0.01)
        }
      }
  })
})
