import { describe, expect, it } from "vitest"
import { airportRunways, runwayEnds } from "../ends"
import type { RunwayGeo } from "../parse"

const rwy = (a: string, b: string | null, lengthFt: number | null): RunwayGeo => ({
  id: [a, b].filter(Boolean).join("/"),
  lengthFt,
  widthFt: null,
  surface: "ASP",
  lighted: true,
  ends: [{ ident: a, lat: 0, lon: 0, headingDeg: 0 }, b ? { ident: b, lat: 0, lon: 0, headingDeg: 0 } : null] as RunwayGeo["ends"],
})

describe("an airport's runways to choose from", () => {
  it("names each end once, in order", () => {
    expect(runwayEnds([rwy("02L", "20R", 13123), rwy("02C", "20C", 13123), rwy("02R", "20L", 9022)])).toEqual(["02C", "02L", "02R", "20C", "20L", "20R"])
  })
  it("leaves out a strip too short, unless there is nothing longer", () => {
    expect(runwayEnds([rwy("07", "25", 8000), rwy("16", "34", 2200)])).toEqual(["07", "25"])
    expect(runwayEnds([rwy("16", "34", 2200)])).toEqual(["16", "34"])
  })
  it("has none for an airport it does not know", () => {
    expect(runwayEnds(null)).toEqual([])
    expect(runwayEnds(undefined)).toEqual([])
  })
})

describe("the runways an airport has", () => {
  // Xi'an, 27 Dec 2026: four runways, where the weather source still lists two.
  const xian = [rwy("06R", "24L", 9843), rwy("05L", "23R", 12467), rwy("05R", "23L", 12467), rwy("06L", "24R", 12467)]
  const older = [{ id: "05R/23L", lengthFt: 12470 }, { id: "05L/23R", lengthFt: 9843 }]
  it("are the geometry's, longest first", () => {
    expect(airportRunways(xian, older).map((r) => r.id)).toEqual(["05L/23R", "05R/23L", "06L/24R", "06R/24L"])
  })
  it("are the weather source's only where the geometry has none", () => {
    expect(airportRunways(null, older).map((r) => r.id)).toEqual(["05R/23L", "05L/23R"])
    expect(airportRunways([], older)).toHaveLength(2)
    expect(airportRunways(null, null)).toEqual([])
  })
  it("count no strip an airliner does not use", () => {
    expect(airportRunways([rwy("07", "25", 8000), rwy("16", "34", 2200)], null).map((r) => r.id)).toEqual(["07/25"])
  })
})
