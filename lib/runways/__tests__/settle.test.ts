import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { parseCurrentCodes, parseRunwaysCsv, type RunwayGeo } from "../parse"
import { listedEnds, reciprocal, settleRunways } from "../settle"

// Real rows of both OurAirports files, and what the live source listed, 27 Dec 2026.
const read = (name: string) => readFileSync(join(__dirname, "fixtures", name), "utf8")
const FILE = parseRunwaysCsv(read("runways-2026-12-27.csv"), parseCurrentCodes(read("airports-2026-12-27.csv")))
const list = (rows: Record<string, number>) => listedEnds(Object.entries(rows).map(([name, ft]) => ({ name, length: { ft } })))
const settled = (icao: string, rows: Record<string, number>) => settleRunways(FILE.get(icao)?.runways, list(rows))!
const show = (rs: RunwayGeo[]) => rs.map((r) => `${r.id} ${r.lengthFt}`)

describe("which runways an airport has", () => {
  it("leaves out the one still being built: Xi'an has three", () => {
    expect(FILE.get("ZLXY")!.runways.map((r) => r.id)).toContain("05R/23L")
    const xian = settled("ZLXY", { "05L": 12467, "06L": 12467, "06R": 9843, "23R": 12467, "24L": 9843, "24R": 12467 })
    expect(show(xian)).toEqual(["05L/23R 12467", "06L/24R 12467", "06R/24L 9843"])
    expect(xian.every((r) => r.ends.every((e) => e?.lat != null))).toBe(true)
  })

  it("calls Clark's 02/20, as its AIP supplements and the OFP do, on the strip filed as 02R/20L", () => {
    const [clark] = settled("RPLC", { "02": 10499, "20": 10499 })
    expect(clark.id).toBe("02/20")
    expect(clark.ends[0]).toMatchObject({ ident: "02", lat: 15.1744 })
    expect(clark.ends[1]).toMatchObject({ ident: "20", lat: 15.2014 })
  })

  it("takes the length as it is now", () => {
    expect(show(FILE.get("VOCB")!.runways)).toEqual(["05/23 8480"])
    expect(show(settled("VOCB", { "05": 9810, "23": 9810 }))).toEqual(["05/23 9810"])
    expect(show(settled("VHHH", { "07C": 13862, "07L": 12467, "07R": 12467, "25C": 13862, "25L": 12467, "25R": 12467 }))[0]).toBe("07C/25C 13862")
  })

  it("agrees with Thailand's AIP at Suvarnabhumi", () => {
    expect(show(settled("VTBS", { "01": 13123, "02L": 13123, "02R": 12139, "19": 13123, "20L": 12139, "20R": 13123 }))).toEqual([
      "01/19 13123",
      "02L/20R 13123",
      "02R/20L 12139",
    ])
  })

  it("finds an airport's runways under the code it has now, and under the old one", () => {
    expect(show(FILE.get("WAHS")!.runways)).toEqual(show(FILE.get("WARS")!.runways))
    expect(FILE.get("YSWS")!.runways[0].id).toBe("05/23")
    expect(FILE.has("AU-0539")).toBe(false)
  })
})

describe("settling two lists", () => {
  const strip = (a: string, b: string, placed = true): RunwayGeo => {
    const end = (ident: string, lat: number) => ({ ident, lat: placed ? lat : null, lon: placed ? 100 : null, headingDeg: 20 })
    return { id: `${a}/${b}`, lengthFt: 9000, widthFt: 150, surface: "ASP", lighted: true, ends: [end(a, 1), end(b, 2)] }
  }
  const ends = (...idents: string[]) => idents.map((ident) => ({ ident, lengthFt: 10000 }))

  it("stands on the geometry where nothing is listed, and the other way round", () => {
    expect(settleRunways([strip("02", "20")], null)).toHaveLength(1)
    expect(settleRunways(null, null)).toBeNull()
    const [only] = settleRunways(null, ends("02", "20"))!
    expect(only).toMatchObject({ id: "02/20", lengthFt: 10000, ends: [{ ident: "02", lat: null, approx: true }, { ident: "20", headingDeg: 200 }] })
  })

  it("follows a runway renumbered since, unless the old number is still another's", () => {
    const [r] = settleRunways([strip("03", "21")], ends("04", "22"))!
    expect(r.ends.map((e) => [e?.ident, e?.lat])).toEqual([["04", 1], ["22", 2]])
    // 05R became 06L beside a new 06R: the strip is not guessed at.
    const two = settleRunways([strip("05L", "23R"), strip("05R", "23L")], ends("05L", "23R", "06R", "24L"))!
    expect(two.find((x) => x.id === "06R/24L")!.ends[0].lat).toBeNull()
  })

  it("keeps a strip that is surveyed and not on the list", () => {
    expect(settleRunways([strip("02", "20"), strip("07", "25")], ends("02", "20"))!.map((r) => r.id).sort()).toEqual(["02/20", "07/25"])
    expect(settleRunways([strip("02", "20"), strip("07", "25", false)], ends("02", "20"))!.map((r) => r.id)).toEqual(["02/20"])
  })

  it("leaves out a runway being built before the list is in, unless none is placed", () => {
    expect(settleRunways([strip("02", "20"), strip("07", "25", false)], undefined)!.map((r) => r.id)).toEqual(["02/20"])
    expect(settleRunways([strip("07", "25", false)], undefined)!.map((r) => r.id)).toEqual(["07/25"])
  })

  it("reads only runway ends off a list", () => {
    expect(listedEnds([{ name: "2" }, { name: "H1" }, null, { name: "20C", length: { ft: 13123.4 } }])).toEqual([
      { ident: "02", lengthFt: null },
      { ident: "20C", lengthFt: 13123 },
    ])
    expect(listedEnds("<html>")).toEqual([])
    expect([reciprocal("02L"), reciprocal("18"), reciprocal("36C")]).toEqual(["20R", "36", "18C"])
  })
})
