/** The packages of TR982 / TR983 of 30 Dec 2026, taken to prepare the owner's own of the 31st: whose they are, and what they hold for one runway. */
import { describe, expect, it } from "vitest"
import { firstContactElsewhere } from "../frequencies"
import { flightAhead } from "../leg-brief"
import { aboutRunway, relevantIntams, significantNotams } from "../significant"
import { cruiseSteps, flightProfile, topOfDescent } from "../profile"
import type { Briefing, NavPoint, Notam } from "../types"
import type { FlightLog } from "@/types/entities/flight.types"

const flight = (flightNumber: string, date: string, dep: string, arr: string, scheduledOut: string, x: Partial<FlightLog> = {}) => ({ id: flightNumber + date, flightNumber, date, departureIcao: dep, arrivalIcao: arr, scheduledOut, outTime: "", entryType: "flight", isSimulator: false, ...x }) as unknown as FlightLog
const brief = (n: number, date: string, dep: string, arr: string) => ({ id: `brief:${n}:${date}:${dep}`, flightNumber: `TR${n}`, date, dep, arr, data: null })
const now = Date.UTC(2026, 11, 30, 10, 40)

describe("another day's package", () => {
  const mine = flight("TR982", "2026-12-31", "WSSS", "VHHH", "08:00")
  const today = brief(982, "2026-12-30", "WSSS", "VHHH")
  it("is for the pilot's own flight on that route", () => {
    expect(flightAhead(today, [mine], now)).toBe(mine)
    // The same number before a sooner one under another.
    expect(flightAhead(today, [flight("TR980", "2026-12-31", "WSSS", "VHHH", "02:00"), mine], now)).toBe(mine)
    expect(flightAhead(brief(980, "2026-12-30", "WSSS", "VHHH"), [mine], now)).toBe(mine)
  })
  it("never where somebody flew it, nor for one gone, on another route or weeks away", () => {
    expect(flightAhead(today, [flight("TR982", "2026-12-30", "WSSS", "VHHH", "08:00"), mine], now)).toBeNull()
    expect(flightAhead(today, [{ ...mine, outTime: "08:02" }], now)).toBeNull()
    expect(flightAhead(today, [flight("TR983", "2026-12-31", "VHHH", "WSSS", "14:00")], now)).toBeNull()
    expect(flightAhead(today, [flight("TR982", "2027-01-20", "WSSS", "VHHH", "08:00")], now)).toBeNull()
  })
})

describe("the call after take-off", () => {
  const n = (ref: string, updatedAt: number, frequencies: { fir: string; wp: string; freq: string }[]) => ({ ref, updatedAt, createdAt: 0, frequencies })
  const notes = [
    n("WSSS-VVTS", 1, [{ fir: "WSJC", wp: "", freq: "120.3" }, { fir: "WMFC", wp: "MOXIB", freq: "133.8" }]),
    n("WSSS-ZLXY", 2, [{ fir: "WSJC", wp: "", freq: "120.3" }]),
    n("WSSS-ZGHA", 9, [{ fir: "WSJC (SG)", wp: "", freq: "133.8" }]),
    n("WSSS-WADD", 9, [{ fir: "WMFC", wp: "MOXIB", freq: "133.0" }, { fir: "WSJC", wp: "", freq: "120.7" }]),
    n("ZLXY-WSSS", 9, [{ fir: "ZLHW", wp: "", freq: "119.6" }]),
  ]
  it("is the one most of the routes out of there have", () => {
    expect(firstContactElsewhere(notes, "WSSS-VHHH", "WSJC")).toEqual({ route: "WSSS-ZLXY", freq: "120.3" })
  })
  it("none off a route from elsewhere, nor this route's own", () => {
    expect(firstContactElsewhere(notes, "VHHH-WSSS", "VHHK")).toBeNull()
    expect(firstContactElsewhere([notes[4]], "ZLXY-WSSS", "ZLHW")).toBeNull()
  })
})

const DAY = Date.UTC(2026, 11, 30)
const notam = (id: string, location: string, category: string, text: string): Notam => ({ key: id, id, location, locationName: "", section: "Destination Airport", category, fromMs: DAY - 86_400_000, toMs: DAY + 40 * 86_400_000, schedule: "", limits: "", text }) as unknown as Notam
const point = (name: string, elapsedMin: number, level: string, toGoNm: number, fir?: string): NavPoint => ({ name, elapsedMin, level, toGoNm, fir, lat: 10, lon: 110, fuelRemainingKg: null }) as unknown as NavPoint
const tr982 = {
  flight: { dep: "WSSS", arr: "VHHH", depIata: "SIN", arrIata: "HKG", date: "2026-12-30", aircraftType: "A321-271NX" },
  route: { text: "WSSS/02C VMR M771 DOSUT M771 DULOP Q1 CARSO V551 BETTY VHHH/07R", atc: "", schedDep: "08:00", schedArr: "12:35", depRunway: "02C", arrRunway: "07R", cruiseFl: 350, levels: [] },
  fuel: { inTanks: { kg: null }, taxi: { kg: null } },
  sid: null,
  star: null,
  alternates: [],
  stations: [],
  sigmets: [],
  navlog: [point("TOC", 27, "CLB", 1300), point("DAMOG", 29, "350", 1280), point("DOSUT", 150, "360", 340, ""), point("-VHHK", 150, "", 340, "VHHK"), point("CARSO", 168, "360", 220), point("SUKER", 173, "340", 188), point("HOCKY", 180, "260", 130), point("CYBER", 182, "260", 116), point("BETTY", 188, "170", 79), point("TOD", 190, "170", 64), point("VHHH", 205, "", 0)],
  notams: {
    items: [
      notam("AX30/24", "VHHH", "APPROACH PROCEDURE", "OPR RQMNTS FOR RWY 25R ILS APCH. PILOTS ARE STRONGLY CAUTIONED TO ADHERE TO ALL PUBLISHED ALT RESTRICTIONS."),
      notam("1A2944/26", "VHHH", "APPROACH PROCEDURE", "REF AIP HONG KONG IAC RNP X RWY 07R (AR), NOTE 1 SHOULD READ: 1. RNP AR APCH."),
      notam("1A1/26", "VHHH", "RUNWAY", "RWY 25R CLSD DUE WIP."),
      notam("1A2/26", "VHHH", "AIRPORT", "TWY E NEAR RWY 25R CLSD"),
      notam("1A2996/26", "VHHK", "", "DUE TO TRAFFIC, FLIGHTS TRANSITING HONG KONG FIR, OTHER THAN ZSAM VIA THE FOLLOWING ROUTE IS SUBJECT TO FLOW CONTROL: A461 NOMAN - DOTMI A470, 10 MINUTES RMK: FLOW CONTROL MAY BE ADJUSTED."),
    ],
  },
  intams: [
    { id: "26025", title: "POTENTIAL FOR MISSED ALTITUDE CONSTRAINTS DURING ILS 25R APPROACH", body: "IN HKG (25 MAR 26)\nFLIGHT CREW SHALL MODIFY WAYPOINT VH515.", auth: "" },
    { id: "25114", title: "OBSTRUCTION IN THE VICINITY OF HONG KONG", body: "INTERNATIONAL AIRPORT VHHH\nWHEN TAKING OFF FROM RUNWAY 07L, SELECT THE RUNWAY SUFFIX.", auth: "" },
    { id: "1", title: "WHAT CREW CAN DO", body: "IN SIN AND ELSEWHERE", auth: "" },
  ],
} as unknown as Briefing
const [from, to] = [DAY + 11.5 * 3_600_000, DAY + 13.5 * 3_600_000]

describe("one runway there", () => {
  it("has its circulars and the company's bulletin, by whichever code it names the airport", () => {
    expect(relevantIntams(tr982).map((x) => [x.intam.id, x.why])).toEqual([["26025", "VHHH"]])
    // The way back: what is said of taking off there, and not of the approach.
    const back = { ...tr982, flight: { ...tr982.flight, dep: tr982.flight.arr, arr: tr982.flight.dep, depIata: tr982.flight.arrIata, arrIata: tr982.flight.depIata } } as Briefing
    expect(relevantIntams(back).map((x) => x.intam.id)).toEqual(["25114"])
    const about = aboutRunway(tr982, "arr", "25R", from, to)
    expect(about.notams.map((n) => n.id)).toEqual(["AX30/24"])
    expect(about.intams.map((i) => i.id)).toEqual(["26025"])
    // The planned one: a chart's correction is no news, and the take-off's bulletin is not the landing's.
    expect(aboutRunway(tr982, "arr", "07R", from, to)).toEqual({ notams: [], intams: [] })
    expect(aboutRunway(tr982, "arr", "07L", from, to).intams).toEqual([])
  })
  it("and the picked NOTAMs hold no chart correction, nor a flow restriction on other airways", () => {
    const ids = (b: Briefing) => significantNotams(b, { VHHH: ["07L/25R", "07C/25C", "07R/25L"] }).map((s) => s.id)
    expect(ids(tr982)).toEqual(["1A1/26"])
    expect(ids({ ...tr982, route: { ...tr982.route, text: "WSSS NOMAN A461 DOTMI A470 VHHH" } })).toContain("1A2996/26")
  })
})

describe("the top of descent", () => {
  it("is where the filed steps down begin, not the last of them", () => {
    expect(topOfDescent(tr982, flightProfile(tr982))).toEqual({ min: 173, toGoNm: 188, at: "SUKER" })
    // What is keyed on STEP ALTS stops where the way down starts.
    expect(cruiseSteps(tr982, flightProfile(tr982)).map((c) => c.at)).not.toContain("SUKER")
  })
  it("the plan's own where the last step is a change of level", () => {
    const b = { ...tr982, navlog: tr982.navlog.map((p) => (/^(260|170)$/.test(p.level) ? { ...p, level: "340" } : p)) } as Briefing
    expect(topOfDescent(b, flightProfile(b))).toEqual({ min: 190, toGoNm: 64, at: "" })
  })
})
