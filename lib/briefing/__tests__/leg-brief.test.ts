/** The logbook's TR533 and the package's TR553, one leg (the owner, 26 Dec 2026: "nothing was saved and i cant access the brief"). */
import { describe, expect, it } from "vitest"
import { flightsOfBrief, legBrief, otherNumber, otherSchedule } from "../leg-brief"
import type { FlightLog } from "@/types/entities/flight.types"

const flight = (flightNumber: string, dep: string, arr: string, scheduledOut: string, x: Partial<FlightLog> = {}) => ({ id: flightNumber, flightNumber, date: "2026-11-25", departureIcao: dep, arrivalIcao: arr, scheduledOut, outTime: "", entryType: "flight" as const, isSimulator: false, ...x }) as unknown as FlightLog
const brief = (n: number, dep: string, arr: string) => ({ id: `brief:${n}:2026-11-25:${dep}`, date: "2026-11-25", dep, arr, data: null, flightNumber: `TR${n}` })
const out = flight("TR552", "WSSS", "VVTS", "05:30")
const back = flight("TR533", "VVTS", "WSSS", "08:45")
const book = [out, back]
const briefs = [brief(552, "WSSS", "VVTS"), brief(553, "VVTS", "WSSS")]

describe("a brief under another number than the logbook's", () => {
  it("is the flight's that flew its leg", () => {
    expect(legBrief(back, briefs, book)?.id).toBe("brief:553:2026-11-25:VVTS")
    expect(flightsOfBrief(briefs[1], book)).toEqual([back])
    expect(otherNumber(back, briefs[1])).toBe("TR553")
    expect(otherNumber(out, briefs[0])).toBeNull()
  })
  it("never another flight's own, another route's, or a simulator's", () => {
    const right = flight("TR553", "VVTS", "WSSS", "10:45")
    expect(legBrief(back, briefs, [...book, right])).toBeNull()
    expect(flightsOfBrief(briefs[1], [...book, right])).toEqual([right])
    expect(flightsOfBrief(brief(554, "VVTS", "WMKK"), book)).toEqual([])
    expect(flightsOfBrief(briefs[1], [flight("TR533", "VVTS", "WSSS", "08:45", { entryType: "positioning" })])).toEqual([])
  })
  it("is a diverted flight's by where it was going", () => {
    const diverted = flight("TR533", "VVTS", "WMKK", "08:45", { diversion: { icao: "WSSS" } as FlightLog["diversion"] })
    expect(flightsOfBrief(briefs[1], [diverted])).toEqual([diverted])
  })
})

describe("a schedule the OFP has otherwise", () => {
  const ofp = (date: string, schedDep: string, schedArr: string) => ({ data: { flight: { date }, route: { schedDep, schedArr } } }) as unknown as Parameters<typeof otherSchedule>[1]
  it("the arrival a photo had put in place of the company's", () => {
    const f = flight("TR124", "WSSS", "ZGHA", "10:15", { date: "2026-12-23", scheduledIn: "14:46", outTime: "11:09" })
    expect(otherSchedule(f, ofp("2026-12-23", "10:15", "15:05"))).toEqual({ dep: null, arr: { logged: Date.UTC(2026, 11, 23, 14, 46), ofp: Date.UTC(2026, 11, 23, 15, 5) }, patch: { scheduledOut: "10:15", scheduledIn: "15:05" } })
    expect(otherSchedule({ ...f, scheduledIn: "15:05" }, ofp("2026-12-23", "10:15", "15:05"))).toBeNull()
  })
  it("a retime across midnight UTC dates the flight again, until it is off blocks", () => {
    const f = flight("TR536", "WSSS", "VVTS", "23:30", { date: "2026-12-26", scheduledIn: "01:45" })
    expect(otherSchedule(f, ofp("2026-12-27", "00:20", "02:35"))?.patch).toEqual({ date: "2026-12-27", scheduledOut: "00:20", scheduledIn: "02:35" })
  })
  it("a red-eye off blocks after midnight, on its schedule, is no difference", () => {
    const f = flight("TR274", "WSSS", "WIII", "23:55", { date: "2026-11-19", outTime: "00:28", scheduledIn: "01:50" })
    expect(otherSchedule(f, ofp("2026-11-18", "23:55", "01:50"))).toBeNull()
  })
  it("nothing to say where the logbook has no schedule, or there is no brief", () => {
    expect(otherSchedule(flight("TR1", "WSSS", "VVTS", ""), ofp("2026-11-25", "05:30", "07:45"))).toBeNull()
    expect(otherSchedule(out, null)).toBeNull()
  })
})
