import { describe, expect, it, vi } from "vitest"
import airports from "../../../public/airports.min.json"

vi.mock("@/lib/db/reference-db", () => ({ referenceDb: {} }))
import { searchAirports } from "@/lib/db/stores/reference/airports.store"

const all = Object.values(airports) as { icao: string; iata: string; name: string; city: string; country: string }[]
const first = (q: string) => searchAirports(all, q, 5)[0]?.icao

describe("finding an airport by what it is called", () => {
  it("takes the name a pilot uses, not only the register's", () => {
    for (const [q, icao] of [
      ["bali", "WADD"], ["xian", "ZLXY"], ["Xi'an", "ZLXY"], ["okinawa", "ROAH"], ["clark", "RPLC"], ["johor", "WMKJ"], ["kota bharu", "WMKC"],
      ["saigon", "VVTS"], ["trichy", "VOTR"], ["solo", "WAHQ"], ["macau", "VMMC"], ["phu quoc", "VVPQ"], ["medan", "WIMM"], ["semarang", "WAHS"],
    ]) expect([q, first(q)]).toEqual([q, icao])
  })
  it("puts an airport an airline goes to before a strip that shares the word, and a code before any name", () => {
    expect(searchAirports(all, "perth", 3).map((a) => a.icao)).toContain("YPPH")
    expect(first("KNO")).toBe("WIMM")
    expect(searchAirports(all, "  ")).toEqual([])
  })
})
