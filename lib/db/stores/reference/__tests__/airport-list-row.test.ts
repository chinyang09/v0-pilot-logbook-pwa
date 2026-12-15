/**
 * The airports list holds each of ~29k airports in a slim shape
 * (`toAirportListRow`): the codes it is searched by and the two lines its card
 * shows, with the repeated city and country strings shared. It must carry
 * those fields exactly as stored, and nothing the list does not read.
 */

import { describe, it, expect, vi } from "vitest"

vi.mock("../../../reference-db", () => ({
  referenceDb: {
    airports: {},
    getMetadata: async () => undefined,
    setMetadata: async () => undefined,
  },
}))

import { toAirportListRow, searchAirports, getAirportByICAO, type AirportListRow } from "../airports.store"
import type { Airport } from "@/types/entities/airport.types"

const stored = (icao: string, iata: string, name: string, city: string, country: string, isFavorite?: boolean): Airport => ({
  id: 1,
  icao,
  iata,
  name,
  city,
  state: "",
  country,
  latitude: 1.35,
  longitude: 103.99,
  elevation: 22,
  tz: "Asia/Singapore",
  ...(isFavorite === undefined ? {} : { isFavorite }),
})

describe("toAirportListRow", () => {
  it("keeps the listed fields exactly, and only those", () => {
    expect(toAirportListRow(stored("WSSS", "SIN", "Changi", "Singapore", "SG"))).toEqual({
      icao: "WSSS",
      iata: "SIN",
      name: "Changi",
      city: "Singapore",
      country: "SG",
    })
  })

  it("marks a favourite, and leaves the key out otherwise", () => {
    expect(toAirportListRow(stored("WSSS", "SIN", "Changi", "Singapore", "SG", true)).isFavorite).toBe(true)
    expect("isFavorite" in toAirportListRow(stored("WSSS", "SIN", "Changi", "Singapore", "SG", false))).toBe(false)
  })

  it("reads a missing text field as empty", () => {
    const row = toAirportListRow({ ...stored("ZZZZ", "", "", "", ""), iata: undefined as unknown as string })
    expect(row).toEqual({ icao: "ZZZZ", iata: "", name: "", city: "", country: "" })
  })

  it("shares the repeated strings without changing a value", () => {
    const seen = new Map<string, string>()
    const a = toAirportListRow(stored("WSSS", "SIN", "Changi", "Singapore", "SG"), seen)
    const b = toAirportListRow(stored("WSSL", "XSP", "Seletar", "Singapore".slice(0), "SG"), seen)
    expect([a.city, a.country, b.city, b.country]).toEqual(["Singapore", "SG", "Singapore", "SG"])
    expect([...seen.keys()].sort()).toEqual(["SG", "Singapore"])
  })

  it("is enough for the list's search and code lookup", () => {
    const rows: AirportListRow[] = [
      toAirportListRow(stored("WSSS", "SIN", "Changi", "Singapore", "SG")),
      toAirportListRow(stored("VTBS", "BKK", "Suvarnabhumi", "Bangkok", "TH")),
    ]
    expect(searchAirports(rows, "bkk").map((a) => a.icao)).toEqual(["VTBS"])
    expect(searchAirports(rows, "chan").map((a) => a.icao)).toEqual(["WSSS"])
    expect(getAirportByICAO(rows, "wsss")?.name).toBe("Changi")
  })
})
