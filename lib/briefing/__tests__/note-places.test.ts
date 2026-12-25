import { describe, expect, it } from "vitest"
import { listedPlaces, notePlaces, searchPlaces } from "@/lib/briefing/note-places"
import type { BriefingNoteRecord } from "@/types/entities/briefing.types"

const note = (scope: "route" | "airport" | "aircraft", ref: string, at: number, x: Partial<BriefingNoteRecord> = {}) =>
  ({ id: `note:${scope}:${ref}`, scope, ref, procedures: null, frequencies: [], company: "", community: "", notes: "", createdAt: at, updatedAt: at, ...x }) as BriefingNoteRecord
const sid = (t: string) => ({ procedures: { sid: { plan: "", sector: t } } })
const HOME = ["WSSS"]

const NOTES = [
  note("route", "WADD-WSSS", 3, sid("UDONO\n09: 2A")),
  note("route", "WSSS-WADD", 5, sid("KOLTA")),
  note("airport", "WADD", 9, { community: "2. RWY Centre Line Lights not available" }),
  note("route", "WSSS-VTCC", 2, sid("VMR\n02: 6A")),
  note("airport", "WMKP", 1, { company: "Unreliable glideslope" }),
  note("route", "WSSS-RPLC", 7),
  note("aircraft", "9V-NCA", 8, { notes: "APU U/S" }),
]

describe("notes by place", () => {
  const places = notePlaces(NOTES, [{ date: "2026-12-26", flightNumber: "TR536", departureIcao: "WSSS", arrivalIcao: "VVTS" }, { date: "2026-12-26", flightNumber: "TR537", departureIcao: "VVTS", arrivalIcao: "WSSS" }, { date: "2026-12-29", flightNumber: "TR438", departureIcao: "WSSS", arrivalIcao: "WADD" }], HOME)
  it("puts the way out, the way back and the airport under the end away from home", () => {
    const wadd = places.find((p) => p.icao === "WADD")!
    expect(wadd.kept).toEqual(["Out", "Back", "Airport"])
    expect(wadd.routes).toEqual(["WSSS-WADD", "WADD-WSSS"])
    expect(wadd.editedAt).toBe(9)
  })
  it("leads with where the pilot flies next, a place with nothing written included", () => {
    expect(places.map((p) => p.icao)).toEqual(["VVTS", "WADD", "VTCC", "WMKP"])
    expect(places[0]).toMatchObject({ kept: [], routes: ["WSSS-VVTS", "VVTS-WSSS"], next: { flightNumber: "TR536" } })
  })
  it("lists a blank place only where it is flown within a fortnight", () => {
    const at = (today: string) => listedPlaces(places, today).map((p) => p.icao)
    expect(at("2026-12-25")).toEqual(["VVTS", "WADD", "VTCC", "WMKP"])
    expect(at("2026-12-11")).toEqual(["WADD", "VTCC", "WMKP"])
  })
  it("leaves out an empty note and an aeroplane's", () => {
    expect(places.some((p) => p.icao === "RPLC" || p.icao === "9V-NCA")).toBe(false)
  })
  it("finds a place by its code, its name, or what is written about it", () => {
    const name = (i: string) => (i === "WADD" ? "Denpasar/Ngurah Rai" : "")
    const find = (q: string) => searchPlaces(places, q, name).map((x) => [x.place.icao, x.line])
    expect(find("denpasar")).toEqual([["WADD", ""]])
    expect(find("glideslope")).toEqual([["WMKP", "Unreliable glideslope"]])
    expect(find("wadd lights")).toEqual([["WADD", "2. RWY Centre Line Lights not available"]])
    expect(find("nothing here")).toEqual([])
    expect(find("")).toHaveLength(4)
  })
})
