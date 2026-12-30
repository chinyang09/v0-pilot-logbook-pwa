import { describe, expect, it } from "vitest"
import { favouredRunway, runwayEndsFromGeo, windOn } from "../runway-wind"

describe("windOn", () => {
  it("splits the wind into head and cross, with the side it comes from", () => {
    // Addison's picture: 050°/14kt on runway 34 is a tail, on 16 a head.
    const on16 = windOn({ ident: "16", headingDeg: 160 }, 50, 14)
    expect(on16.headKt).toBe(-5)
    expect(on16.crossKt).toBe(13)
    expect(on16.crossFrom).toBe("L")
    const straight = windOn({ ident: "02", headingDeg: 20 }, 20, 15)
    expect(straight).toMatchObject({ headKt: 15, crossKt: 0, crossFrom: null })
    expect(windOn({ ident: "02", headingDeg: 20 }, 110, 10)).toMatchObject({ headKt: 0, crossKt: 10, crossFrom: "R" })
  })
})

describe("favouredRunway", () => {
  const ends = runwayEndsFromGeo([
    { ends: [{ ident: "02L", headingDeg: 20 }, { ident: "20R", headingDeg: 200 }] },
    { ends: [{ ident: "15", headingDeg: 150 }, { ident: "33", headingDeg: 330 }, null] },
  ])

  it("takes the end with the most headwind", () => {
    expect(favouredRunway(ends, 340, 20)?.end.ident).toBe("33")
    expect(favouredRunway(ends, 190, 12)?.end.ident).toBe("20R")
  })

  it("takes the parallel the OFP plans, and only a parallel", () => {
    const xian = runwayEndsFromGeo([
      { ends: [{ ident: "05L", headingDeg: 52 }, { ident: "23R", headingDeg: 232 }] },
      { ends: [{ ident: "06R", headingDeg: 53 }, { ident: "24L", headingDeg: 233 }] },
    ])
    expect(favouredRunway(xian, 100, 4, ["06R"])).toMatchObject({ ident: "06R", any: ["06R"] })
    // The wind has gone round since the plan: its answer stands.
    expect(favouredRunway(xian, 230, 12, ["06R"])?.ident).toBe("23/24")
  })

  it("names no one of parallels nothing tells apart: their direction", () => {
    const changi = runwayEndsFromGeo(["L/20R", "C/20C", "R/20L"].map((s) => ({ ends: [{ ident: `02${s.split("/")[0]}`, headingDeg: 23 }, { ident: s.split("/")[1], headingDeg: 203 }] as [never, never] })))
    expect(favouredRunway(changi, 30, 9)).toMatchObject({ ident: "02", any: ["02L", "02C", "02R"], headKt: 9 })
    expect(favouredRunway(ends, 190, 12)).toMatchObject({ ident: "20R", any: ["20R"] })
  })

  it("says nothing for a calm or variable wind, or no runways", () => {
    expect(favouredRunway(ends, null, 5)).toBeNull()
    expect(favouredRunway(ends, 90, 0)).toBeNull()
    expect(favouredRunway([], 90, 10)).toBeNull()
  })
})
