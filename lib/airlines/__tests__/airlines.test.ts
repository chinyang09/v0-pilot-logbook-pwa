/**
 * Naming an airline: a designator or a name, spelt any way, resolves to one
 * airline; a partial text lists what it could be, the designator first.
 */

import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { matchAirlines, mergeAirlines, resolveAirline } from "../airlines"

const ROWS = [
  { name: "Scoot", iata: "TR", icao: "TGW" },
  { name: "Singapore Airlines", iata: "SQ", icao: "SIA" },
  { name: "Scoot Charter", iata: "", icao: "SCX" },
  { name: "Air Asia", iata: "AK", icao: "AXM" },
  { name: "Two Codes A", iata: "XX", icao: "XXA" },
  { name: "Two Codes B", iata: "XX", icao: "XXB" },
]

describe("airlines", () => {
  it("resolves a designator or a name, spelt any way", () => {
    expect(resolveAirline(ROWS, "tr")?.name).toBe("Scoot")
    expect(resolveAirline(ROWS, "TGW")?.name).toBe("Scoot")
    expect(resolveAirline(ROWS, " singapore  AIRLINES ")?.iata).toBe("SQ")
    expect(resolveAirline(ROWS, "AirAsia")?.iata).toBe("AK")
    expect(resolveAirline(ROWS, "XX")).toBeNull()
    expect(resolveAirline(ROWS, "Scoo")).toBeNull()
    expect(resolveAirline(ROWS, "")).toBeNull()
  })

  it("lists what a partial text could be, the designator first", () => {
    expect(matchAirlines(ROWS, "sc").map((a) => a.name)).toEqual(["Scoot", "Scoot Charter"])
    expect(matchAirlines(ROWS, "SQ")[0].name).toBe("Singapore Airlines")
    expect(matchAirlines(ROWS, "asia").map((a) => a.name)).toEqual(["Air Asia"])
    expect(matchAirlines(ROWS, "s")).toEqual([])
  })

  it("lays the online list over the bundled one: a code to the one airline flying under it", () => {
    const bundled = [
      { name: "MASwings", iata: "MY", icao: "MWG" },
      { name: "Alaska Airlines", iata: "AS", icao: "ASA" },
      { name: "Azur Air", iata: "", icao: "KTK" },
      { name: "Scoot", iata: "TR", icao: "TGW" },
    ]
    const online = [
      { name: "AirBorneo", iata: "MY", icao: "BNE" },
      { name: "Alaska", iata: "AS", icao: "ASA" },
      { name: "AlphaSky", iata: "AS", icao: "JAG" },
      { name: "Azur Air", iata: "ZF", icao: "AZV" },
    ]
    expect(mergeAirlines(bundled, online)).toEqual([
      { name: "MASwings", iata: "", icao: "MWG" },
      // Two hold AS: the bundle's own answer stands.
      { name: "Alaska Airlines", iata: "AS", icao: "ASA" },
      // Not on the online list at all: as it was.
      { name: "Scoot", iata: "TR", icao: "TGW" },
      { name: "AirBorneo", iata: "MY", icao: "BNE" },
      { name: "AlphaSky", iata: "", icao: "JAG" },
      { name: "Azur Air", iata: "ZF", icao: "AZV" },
    ])
  })

  it("ships a list that names the airlines a designator is read for", () => {
    const rows = (JSON.parse(readFileSync("public/airlines.min.json", "utf8")) as [string, string, string][]).map(([name, iata, icao]) => ({ name, iata, icao }))
    const known = { TR: "TGW", SQ: "SIA", "3K": "JSA", AK: "AXM", MH: "MAS", BA: "BAW", QF: "QFA", CX: "CPA", VJ: "VJC", "5J": "CEB", UA: "UAL" }
    for (const [iata, icao] of Object.entries(known)) expect([iata, resolveAirline(rows, iata)?.icao]).toEqual([iata, icao])
    expect(resolveAirline(rows, "British Airways")?.iata).toBe("BA")
    expect(new Set(rows.map((r) => r.icao)).size).toBe(rows.length)
  })
})
