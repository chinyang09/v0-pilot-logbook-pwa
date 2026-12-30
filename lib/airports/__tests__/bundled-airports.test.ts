import { describe, expect, it } from "vitest"
import airports from "../../../public/airports.min.json"
import { greatCircleNm } from "@/lib/utils/geo"

type Row = { icao: string; iata: string; name: string; lat: number; lon: number; tz: string }
const all = airports as unknown as Record<string, Row>

/* Checked against OurAirports on 25 Dec 2026 (`scripts/update-airports.mjs`): the
   list still had Medan at Polonia, closed in 2013, and lacked the codes
   Semarang, Solo and Sunshine Coast go by now. */
describe("the bundled airports", () => {
  it("are where the airport is now, under its present name", () => {
    const at = (icao: string, lat: number, lon: number) => greatCircleNm(all[icao], { lat, lon })
    expect(all.WIMM.name).toContain("Kualanamu")
    expect(at("WIMM", 3.638, 98.871)).toBeLessThan(1)
    expect(all.ZPPP.name).toContain("Changshui")
    expect(all.VHHH.name).toBe("Hong Kong International Airport")
    expect(all.WSSS.name).toBe("Singapore Changi Airport")
    // The source's own joke, North Pole Santa Airport.
    expect(all.XXXX).toBeUndefined()
    expect(at("ZPPP", 25.11, 102.937)).toBeLessThan(1)
    expect(at("ZGOW", 23.552, 116.503)).toBeLessThan(1)
    expect(at("VVPQ", 10.17, 103.994)).toBeLessThan(1)
  })

  it("answer an IATA code with one airport, the code it has now — but for one that moved on a date", () => {
    const byIata = new Map<string, string[]>()
    for (const a of Object.values(all)) if (a.iata) byIata.set(a.iata, [...(byIata.get(a.iata) ?? []), a.icao])
    expect([...byIata].filter(([, v]) => v.length > 1).map(([k]) => k)).toEqual(["VTZ"])
    expect(byIata.get("SRG")).toEqual(["WAHS"])
    expect(byIata.get("MCY")).toEqual(["YBSU"])
    // The old code stays for the flights logged against it, and says so.
    expect(all.WARS).toMatchObject({ iata: "", name: "Achmad Yani Airport (now WAHS)" })
  })

  it("have a position and a time zone this device knows", () => {
    const zones = new Set(Object.values(all).map((a) => a.tz))
    for (const tz of zones) expect(() => new Intl.DateTimeFormat("en", { timeZone: tz })).not.toThrow()
    expect(Object.values(all).filter((a) => !Number.isFinite(a.lat) || !Number.isFinite(a.lon) || (a.lat === 0 && a.lon === 0))).toEqual([])
  })
})
