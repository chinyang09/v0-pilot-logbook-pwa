import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parseBriefing } from "../parse"
import { procedureNamed, procedureText } from "../procedure"
import { fuelPlan, fuelReasons, fuelVerdict } from "../fuel"
import { initB } from "../mcdu"
import { lastBulletin, runwaysShut, shutEnd } from "../runways-shut"
import { applies, atTimes, enrouteWindow, relevantIntams, runwayClosures, scheduleTouches, shutEnRoute, significantNotams } from "../significant"
import { flightClock } from "../flight-clock"
import { routeSigmets, sigmetArea, sigmetDrift } from "../sigmet"
import { firOfAirport, firsOf } from "../firs"
import type { Briefing, Notam } from "../types"
import { frequencyPlan, withFrequency } from "../frequencies"
import { endsWeather, flightWeather } from "../flight-wx"
import { aeroplaneAnswer } from "../aeroplane"
import { briefStations } from "@/lib/weather/brief"
import { airportCodes } from "@/lib/airports/airport-codes"

const load = (f: string) => parseBriefing(JSON.parse(readFileSync(join(__dirname, "fixtures", `${f}.pages.json`), "utf8")))
const tr124 = load("tr124-wsss-zgha")
const tr125 = load("tr125-zgha-wsss")
const tr438 = load("tr438-wsss-wbgg")
const tr552 = load("tr552-wsss-vvts")
const HOUR = 3_600_000
const z = (s: string) => Date.parse(`${s}:00Z`)

describe("EXTRA, as INIT B works it out", () => {
  it("agrees with the owner's photo of the page, slot by slot", () => {
    // 57.3 ZFW, 10.8 block, 0.2 taxi, 3.8 trip, 0.2 reserve, 1.3 alternate, 1.3 final → 4.0/0131.
    const photo = {
      ...tr438,
      fuel: {
        ...tr438.fuel,
        taxi: { kg: 200, time: null },
        trip: { kg: 3800, time: "1:22" },
        contingency: { kg: 200, time: "0:04" },
        contingencyPct: 5,
        alternate: { kg: 1300, time: null },
        finalReserve: { kg: 1300, time: "0:30" },
        mdf: 2600,
        inTanks: { kg: 10800, time: null },
      },
      weights: { ...tr438.weights, zfw: { planned: 57300, max: 64300 } },
    }
    const cell = (label: string) => initB(photo).rows.flat().find((s) => s?.label === label)?.value
    expect(cell("TOW/LW")).toBe("67.9/64.1")
    expect(cell("MIN DEST FOB")).toBe("2.6")
    expect(cell("RTE RSV/%")).toBe("0.2/5.2")
    expect(cell("EXTRA/TIME")?.slice(0, 4)).toBe("4.0/")
    // The FMS holds unrounded figures: its 0131 against 0132 off the rounded ones.
    expect(Math.abs(fuelPlan(photo).extraMin! - 91)).toBeLessThanOrEqual(1)
  })

  it("is what the dispatcher added, not the captain's blank line", () => {
    // TR124: 200kg FTL buffer. TR125: that and a 491kg 60-minute top-up.
    expect(fuelPlan(tr124)).toMatchObject({ extraKg: 200, extraMin: 5 })
    expect(fuelPlan(tr125)).toMatchObject({ extraKg: 691, extraMin: 20 })
    expect(fuelPlan(tr438)).toMatchObject({ extraKg: 0, extraMin: 0, towKg: 60802, lwKg: 58236 })
    expect(tr125.fuel.additionalReasons.find((r) => r.kg)).toEqual({ reason: "Others", kg: 200, note: "FTL BUFFER" })
  })

  it("follows the pilot's block: the trip burns more, and the tightest limit is named", () => {
    const p = fuelPlan(tr438, { blockKg: 8125, zfwKg: null })
    expect(p.tripKg).toBe(2566 + 50)
    expect(p.extraKg).toBe(2000 - 50)
    expect(p.towKg).toBe(62802)
    // Max LW 67,400 against RTOW 69,966: 7,164 left on the RTOW, 7,214 on the landing.
    expect(p).toMatchObject({ spareLimit: "RTOW", spareKg: 69966 - 62802 })
  })
})

describe("a NOTAM's schedule against the flight's time", () => {
  const n = { fromMs: z("2026-12-02T17:30"), toMs: z("2026-12-30T21:30") }
  const touches = (s: string, a: string, b: string) => scheduleTouches(s, n, z(a), z(b))
  it("reads the bulletin's forms", () => {
    expect(touches("DEC 02 09 16 23 30 1730-2130", "2026-12-23T20:00", "2026-12-23T21:00")).toBe(true)
    expect(touches("DEC 02 09 16 23 30 1730-2130", "2026-12-24T20:00", "2026-12-24T21:00")).toBe(false)
    expect(touches("DAILY 1010-1025 2300-2345", "2026-12-24T22:30", "2026-12-24T23:10")).toBe(true)
    expect(touches("DAILY 1010-1025 2300-2345", "2026-12-24T12:00", "2026-12-24T14:00")).toBe(false)
    expect(touches("1700-2230", "2026-12-24T18:00", "2026-12-24T19:00")).toBe(true)
    expect(touches("21 23 25 1830-2200", "2026-12-23T19:00", "2026-12-23T20:00")).toBe(true)
    expect(touches("DEC 17 1300-1700 1800-2300, 18-23 1300-2300, 24 1300-1700", "2026-12-22T14:00", "2026-12-22T15:00")).toBe(true)
    expect(touches("", "2026-12-22T14:00", "2026-12-22T15:00")).toBe(true)
  })
  it("runs past midnight, and into the next month", () => {
    expect(touches("DAILY 2200-0200", "2026-12-23T01:00", "2026-12-23T01:30")).toBe(true)
    expect(scheduleTouches("30 31 01 1000-1100", { fromMs: z("2026-12-30T10:00"), toMs: z("2027-01-01T11:00") }, z("2027-01-01T10:00"), z("2027-01-01T10:30"))).toBe(true)
  })
  it("never calls what it cannot read clear", () => {
    expect(touches("SR-SS", "2026-12-22T14:00", "2026-12-22T15:00")).toBeNull()
    expect(applies({ ...tr124.notams.items[0], schedule: "SR-SS", fromMs: 0, toMs: null }, 1, 2)).toBe("check")
  })
})

describe("what matters to the flight", () => {
  it("reads Changi's weekly closures off the supplement", () => {
    const sup = tr125.notams.items.find((n) => n.id === "SX184/26")!
    // Wednesday 23 Dec: 02L/20R is shut 1730–2130Z, 02C/20C (Tuesday, Friday) is not.
    const wed = runwayClosures(sup, z("2026-12-23T19:50"), z("2026-12-23T21:50"))
    expect(wed).toContainEqual({ runway: "02L/20R", applies: "yes" })
    expect(wed).toContainEqual({ runway: "02C/20C", applies: "no" })
    expect(wed).toContainEqual({ runway: "02R/20L", applies: "yes" })
    const fri = runwayClosures(sup, z("2026-12-25T18:00"), z("2026-12-25T19:00"))
    expect(fri).toContainEqual({ runway: "02C/20C", applies: "yes" })
  })

  it("TR125 home at 2050Z on a Wednesday: one runway open, and the slot over Sanya", () => {
    const list = significantNotams(tr125, { WSSS: ["02L/20R", "02C/20C", "02R/20L"] })
    const dest = list.filter((s) => s.why === "Destination")
    expect(dest[0].headline).toContain("only 02C/20C open")
    expect(dest[0].fuel).toBe(true)
    expect(list.some((s) => /CTOT/.test(s.notam.text) && s.why === "On route" && s.slot)).toBe(true)
    expect(list.some((s) => s.location === "WYN")).toBe(true)
    // Seventy-odd in the bulletin; a list to read, not another bulletin.
    expect(list.length).toBeLessThanOrEqual(14)
    // Nothing about taxiways, stands or cranes.
    expect(list.some((s) => /^TWY|STAND|CRANE/.test(s.headline))).toBe(false)
  })

  it("reads the ways a closure is written, and never passes one over", () => {
    const n = (text: string) => ({ ...tr125.notams.items[0], text, schedule: "", fromMs: 0, toMs: null })
    const shut = (text: string) => runwayClosures(n(text), 1, 2).map((c) => `${c.runway}:${c.applies}`)
    expect(shut("RWY 07L/R CLSD DUE WIP.")).toEqual(["07L/25R:yes", "07R/25L:yes"])
    expect(shut("RWY 16/34 AND 17/35 CLSD")).toEqual(["16/34:yes", "17/35:yes"])
    expect(shut("RWY04/22 CLSD DUE TO MAINT.")).toEqual(["04/22:yes"])
    expect(shut("CLOSURE OF RWY 34 AT MACAU INTL AP")).toEqual(["16/34:check"])
    expect(shut("TWY A BTN RWY 02L AND TWY B CLSD")).toEqual([])
    expect(shut("RWY 02C/20C RAPID EXIT TWY A CLSD")).toEqual([])
    // TR536's two alternates, each down to one runway in words that were not read.
    expect(shut("SX0070/26 AIP SUPPLEMENT\nRWY 10R/28L, TWYS S1, S2, S4, S5, S6, S8, S9 WILL BE UNAVAILABLE\nDUE TO LONG TERM REHABILITATION MAINTENANCE WORKS AND\nILS/LOC, ILS/GP-DME SYSTEMS RWY 10R/28L.")).toEqual(["10R/28L:yes"])
    expect(shut("CONSTRUCTION OF RWY 17L/35R\n2.3 TEMPO CLSD AREAS:\n- RWY 17L/35R FOR ACFT TAKING OFF/LDG AND TAX")).toEqual(["17L/35R:yes"])
    expect(shut("RWY 02L NOT AVBL FOR TKOF")).toEqual([])
    expect(shut("ILS RWY 02L NOT AVBL")).toEqual([])
    expect(shut("RWY 10R/28L SHALL BE USED FOR TAKE-OFF OPERATIONS ONLY WHEN\nRWY 10L/28R IS UNAVAILABLE FOR TAKE-OFF AND LANDING OPERATIONS")).toEqual([])
    expect(shut("EXPECT DELAYS WHEN RWY 07L CLSD")).toEqual(["07L/25R:check"])
    expect(shut("PAPI RWY 33 UNAVAILABLE")).toEqual([])
  })

  it("says works that affect the runway planned, asking for nothing", () => {
    const crane = { ...tr125.notams.items[0], key: "c", id: "SX25/26", location: "WSSS", text: "SX0025/26 AIP SUPPLEMENT\nWSSS/SINGAPORE CHANGI\nVALIDITY: 01APR26 1701UTC - 15JAN27 1659UTC\nCRANE ERECTION AFFECTING OPERATIONS OF RWY 02C THR", schedule: "", fromMs: 0, toMs: null }
    const one = (rwy: string) => significantNotams({ ...tr125, route: { ...tr125.route, arrRunway: rwy }, notams: { ...tr125.notams, items: [crane] } })
    expect(one("02C")).toMatchObject([{ severity: "note", why: "Destination", headline: "Crane erection affecting operations of runway 02C threshold" }])
    expect(one("20R")).toEqual([])
  })

  it("calls the planned runway closed a stop", () => {
    const friday = { ...tr125, flight: { ...tr125.flight, date: "2026-12-25" } }
    expect(significantNotams(friday).find((s) => s.why === "Destination")).toMatchObject({ severity: "stop" })
    expect(significantNotams(friday).find((s) => s.why === "Destination")!.headline).toBe("Runway 02C/20C closed, opens 2130Z · planned")
  })

  it("says when it shuts, where it is open as the flight is due there (TR134's Changsha)", () => {
    const base = tr125.notams.items[0]
    const item = (id: string, location: string, text: string, from: string, to: string, category = "RUNWAY") => ({ ...base, key: `${location}${id}`, id, location, category, text, schedule: "", fromMs: z(from), toMs: z(to) })
    // Due at WSSS 2050Z on the 23rd.
    const at = (items: (typeof base)[], rwys = {}) => significantNotams({ ...tr125, notams: { ...tr125.notams, items } }, rwys).filter((s) => s.why === "Destination").map((s) => [s.headline, s.severity])
    const C = "RWY 02C/20C CLSD DUE TO MAINT."
    expect(at([item("1", "WSSS", C, "2026-12-23T21:15", "2026-12-24T01:00")])).toEqual([["Runway 02C/20C closes 2115Z · planned", "caution"]])
    expect(at([item("1", "WSSS", C, "2026-12-23T12:00", "2026-12-23T20:32")])).toEqual([["Runway 02C/20C closed until 2032Z · planned", "caution"]])
    expect(at([item("1", "WSSS", C, "2026-12-23T12:00", "2026-12-23T21:15")])).toEqual([["Runway 02C/20C closed, opens 2115Z · planned", "stop"]])
    expect(at([item("1", "WSSS", "AD CLSD DUE WIP", "2026-12-23T21:15", "2026-12-24T01:00")])).toEqual([["Aerodrome closes 2115Z", "caution"]])
    // Two NOTAMs, a runway each, the same hour: there is nowhere left, and either alone never said so.
    const both = (from: string) => [item("1", "WSSS", C, from, "2026-12-24T01:00"), item("2", "WSSS", "RWY 02L/20R CLSD DUE TO MAINT.", from, "2026-12-24T01:00")]
    expect(at(both("2026-12-23T21:15"), { WSSS: ["02L/20R", "02C/20C"] })).toEqual([["All runways close 2115Z", "caution"]])
    expect(at(both("2026-12-23T18:00"), { WSSS: ["02L/20R", "02C/20C"] })).toEqual([["All runways closed, open 0100Z", "stop"]])
    // In turns there is always one.
    const turns = [item("1", "WSSS", C, "2026-12-23T18:00", "2026-12-23T20:10"), item("2", "WSSS", "RWY 02L/20R CLSD DUE TO MAINT.", "2026-12-23T21:15", "2026-12-24T01:00")]
    expect(at(turns, { WSSS: ["02L/20R", "02C/20C"] }).map((x) => x[1])).not.toContain("stop")
    expect(at(turns, { WSSS: ["02L/20R", "02C/20C"] })[0][0]).toBe("Runway 02C/20C closed until 2010Z · planned")
  })

  it("picks what names the route's airway or the planned runway's approach (TR134)", () => {
    const base = tr125.notams.items[0]
    const one = (location: string, text: string, category = "") => significantNotams({ ...tr125, notams: { ...tr125.notams, items: [{ ...base, key: "k", id: "1A1/26", location, category, text, schedule: "", fromMs: 0, toMs: null }] } }).map((s) => [s.why, s.severity, s.fuel])
    const airway = tr125.route.text.split(" ").find((t) => /^[A-Z]\d{3}$/.test(t))!
    const over = [...firsOf(tr125)].find((f) => f !== "WSJC")!
    const call = (a: string) => `ALL ACFT VIA RTE ${a}, R474 ADZ CTC ACC PRI FREQ 126.500MHZ DUE TO RADIO FREQ INTERFERENCE`
    expect(one(over, call(airway))).toEqual([["On route", "caution", false]])
    expect(one(over, call("B999"))).toEqual([])
    // The frequency itself, not a sentence cut before it.
    const said = (text: string) => significantNotams({ ...tr125, notams: { ...tr125.notams, items: [{ ...base, key: "k", id: "1A1/26", location: over, category: "", text, schedule: "", fromMs: 0, toMs: null }] } })[0].headline
    expect(said(`ALL ACFT VIA RTE ${airway}, R474, W21 AND G473\nADZ CTC BANGKOK ACC PRI FREQ 126.500MHZ AND SRY FREQ 122.000MHZ\nDUE TO RADIO FREQ INTERFERENCE`)).toBe(`${airway}: Bangkok ACC 126.5, secondary 122.0`)
    expect(said(`AIRWAY ${airway} SEGMENT CLSD BLW FL200`)).toBe(`Airway ${airway} segment closed below FL200`)
    expect(one("RPHI", call(airway))).toEqual([])
    // The planned runway's DME out, and the approach flown on another: not the other runway's.
    const AP = "APPROACH PROCEDURE"
    expect(one("WSSS", "RWY02C DME 'IOW' CH36X U/S.", AP)).toEqual([["Destination", "caution", false]])
    expect(one("WSSS", "RWY20R DME 'IAQ' CH48X U/S DUE TO WIP.", AP)).toEqual([])
    expect(one("WSSS", "ILS/DME Y RWY02C,RNAV ILS/DME Z RWY02C APPROACH PROCEDURE USE LONGZAOCUN DME 'LCZ'CH27X PROVIDES DISTANCE INFORMATION.", AP)).toEqual([["Destination", "note", false]])
  })

  it("reads an airport along the way over the hour it is passed", () => {
    const clock = flightClock(tr124)!
    const first = tr124.navlog.find((p) => !p.fir && p.elapsedMin > 30)!
    const [from, to] = enrouteWindow(tr124, clock, { lat: first.lat, lon: first.lon })
    expect([from, to]).toEqual([clock.depMs, clock.depMs + (first.elapsedMin + 60) * 60_000])
    expect(enrouteWindow(tr124, clock, undefined)).toEqual([clock.depMs, clock.arrMs])
    // Shut for the night two hours after it is passed: no news for this flight.
    const night = { ...tr124.notams.items[0], key: "k", id: "1A4861/26", location: "WMKD", category: "AIRPORT", section: "Enroute Airport(s)", text: "AD CLSD.", schedule: "", fromMs: to + HOUR, toMs: clock.arrMs + 12 * HOUR }
    const at = { WMKD: { lat: first.lat, lon: first.lon } }
    const shut = (n: Partial<typeof night>) => shutEnRoute({ ...tr124, notams: { ...tr124.notams, items: [{ ...night, ...n }] } }, { WMKD: ["18/36"] }, at)
    expect(shut({})).toEqual([])
    const due = clock.depMs + first.elapsedMin * 60_000
    expect(shut({ fromMs: 0, toMs: due + 2 * HOUR })).toEqual([{ icao: "WMKD", what: "Aerodrome", untilMs: due + 2 * HOUR }])
  })

  it("says which airports along the way are shut as they are passed (TR135, three in the morning)", () => {
    const clock = flightClock(tr125)!
    const p = tr125.navlog.find((x) => !x.fir && x.elapsedMin > 120)!
    const due = clock.depMs + p.elapsedMin * 60_000
    const hm = (ms: number) => new Date(ms).toISOString().slice(11, 16).replace(":", "")
    const near = { VTCT: { lat: p.lat, lon: p.lon } }
    const shut = (text: string, runways: string[] = ["03/21"], schedule = "") =>
      shutEnRoute({ ...tr125, notams: { ...tr125.notams, items: [{ ...tr125.notams.items[0], key: "k", id: "SX31/26", location: "VTCT", category: "RUNWAY", text, schedule, fromMs: 0, toMs: null }] } }, { VTCT: runways }, near).map((x) => [x.what, x.untilMs])
    const [from, to, before] = [hm(due - 2 * HOUR), hm(due + 2 * HOUR), hm(due - HOUR)]
    const opens = Date.parse(new Date(due + 2 * HOUR).toISOString().slice(0, 16) + ":00Z")
    // Chiang Rai's own words: a row a day, not the whole of the three months it is in force.
    const table = (a: string, z: string) =>
      `TEMPORARY CLOSURE OF RUNWAY 03/21 FOR REHABILITATION WORKS\nRUNWAY 03/21 IS NOT AVAILABLE FOR LANDING AND TAKE-OFF\nOPERATIONS DURING THE PERIODS SPECIFIED BELOW:\n${["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"].map((d) => `${d} ${a} - ${z}`).join("\n")}`
    expect(shut(table(from, to))).toEqual([["Runway 03/21", opens]])
    expect(shut(table(from, before))).toEqual([])
    // One of two is no closed airport, and one of nobody-knows-how-many is not said to be.
    expect(shut(table(from, to), ["03/21", "04/22"])).toEqual([])
    expect(shut(table(from, to), [])).toEqual([])
    // Outside its hours, as Malaysia writes them.
    expect(shut(`AD OPS HOURS\nVALIDITY:26DEC24 - UFN\nAD OPS HR CHANGED TO ${to} - ${from} UTC`)).toEqual([["Aerodrome", opens]])
    expect(shut(`AERODROME OPERATION: ${from} UTC - ${to} UTC`)).toEqual([])
    expect(shut(`RWY 03/21 CLOSURE CHG TO ${from}-${to}. REFER AIRAC AIP SUP 71/24`)).toEqual([["Runway 03/21", opens]])
  })

  it("reads what a NOTAM does to the approach planned, whatever its title is about (Paya Lebar's trees)", () => {
    const trees =
      "TREES EXCEEDING 230FT AMSL LOCATED BTN 0.6NM TO 1.0NM NORTH OF\nRWY20 THR, ALONG EXTENDED RCL TO 300M WEST OF EXTENDED RCL.\nRWY02 TODA REDUCED BY 152.4M TO 3931.9M RWY02 DEPARTURES: 5\nPERCENT\nCLIMB GRADIENT REQUIRED UNTIL PASSING 300FT.\nRWY02 RNP APPROACHES, RWY20 RNP APPROACHES AND RWY20 VOR/DME\nAPPROACHES NOT ALLOWED.\nRWY20 APPROACHES: DECISION ALT PUBLISHED IN SINGAPORE AIP-WSAP AD\n2.10, IS INCREASED BY 200FT. PILOTS SHALL NOT DESCEND BELOW 3\nDEGREES\nGLIDE PATH."
    const at = (runway: string, approach: string) =>
      significantNotams({ ...tr125, alternates: [{ ...tr125.alternates[0], icao: "WSAP", runway, approach }], notams: { ...tr125.notams, items: [{ ...tr125.notams.items[0], key: "k", id: "1A3616/26", location: "WSAP", category: "RUNWAY", text: trees, schedule: "", fromMs: 0, toMs: null }] } }).map((s) => [s.headline, s.severity])
    expect(at("20", "LOCDME")).toEqual([["Runway 20 minima up 200 ft · planned", "caution"]])
    expect(at("20", "RNAV GPS")).toEqual([["RNP approach runway 20 not allowed · planned", "caution"]])
    expect(at("02", "RNAV GPS")).toEqual([["RNP approach runway 02 not allowed · planned", "caution"]])
    expect(at("02", "VORDME")).toEqual([])
  })

  it("says one ILS out on three NOTAMs once, and asks for nothing where the plan is on another aid (Macau, 31 Dec 2026)", () => {
    const texts = ["LOC ILS RWY34 MCN 109.700MHZ U/S DUE TO WIP.", "GP ILS RWY34 MCN 333.200MHZ U/S DUE TO WIP.", "DME ASSOCIATED WITH ILS RWY34 MCN CH34X U/S DUE TO WIP."]
    const at = (approach: string, said = texts) =>
      significantNotams({ ...tr125, alternates: [{ ...tr125.alternates[0], icao: "VMMC", runway: "34", approach }], notams: { ...tr125.notams, items: said.map((text, i) => ({ ...tr125.notams.items[0], key: `k${i}`, id: `1A39${i}/26`, location: "VMMC", category: "APPROACH PROCEDURE", text, schedule: "", fromMs: 0, toMs: null })) } }).map((s) => [s.id, s.headline, s.severity])
    expect(at("RNAV GPS")).toEqual([["1A390/26", "ILS 34 out · RNAV GPS planned", "note"]])
    expect(at("CAT1")).toEqual([["1A390/26", "ILS 34 out", "caution"]])
    expect(at("LOCDME", texts.slice(1))).toEqual([["1A390/26", "ILS 34 partly out", "caution"]])
    // One NOTAM is the part it names; a localiser approach does without the glide path.
    expect(at("CAT1", ["ILS/GP RWY 34 FREQ 334.4MHZ U/S"])).toEqual([["1A390/26", "ILS 34 glide path out", "caution"]])
    expect(at("LOCDME", ["ILS/GP RWY 34 FREQ 334.4MHZ U/S"])).toEqual([["1A390/26", "ILS 34 glide path out · LOC planned", "note"]])
    // Limited, or its CAT II, is not out.
    expect(at("CAT1", ["ILS GP RWY 34 U/S BEYOND 8DEG RIGHT OF RCL"])[0][1]).toBe("ILS glide path runway 34 out of service beyond 8 deg right of centreline")
  })

  it("says how to leave the runway landed on, and works beside the one planned", () => {
    const one = (text: string, arrRunway: string) => significantNotams({ ...tr125, route: { ...tr125.route, arrRunway }, notams: { ...tr125.notams, items: [{ ...tr125.notams.items[0], key: "k", id: "1A3717/26", location: "WSSS", category: "RUNWAY", text, schedule: "", fromMs: 0, toMs: null }] } }).map((s) => [s.headline, s.severity])
    const exits = "ARRIVALS ON RWY 02L SHALL PLAN TO VACATE VIA RAPID EXIT TWY W5 AND\nARRIVALS ON RWY 20R SHALL PLAN TO VACATE VIA RAPID EXIT TWY W7.\nINFORM ATC IF UNABLE."
    expect(one(exits, "02L")).toEqual([["Vacate 02L via W5", "note"]])
    expect(one(exits, "20R")).toEqual([["Vacate 20R via W7", "note"]])
    expect(one(exits, "02C")).toEqual([])
    const works = "WIP WI FLW AREA WITH MARKINGS AND RED LGTS:\n1. 301M-618.8M EAST OF RWY24R THR,124.2M NORTH- 120.1M SOUTH OF\nRWY06L/24R CL."
    expect(one(works, "06L")).toEqual([["Works near runway 06L/24R · planned", "note"]])
    expect(one(works, "02L")).toEqual([])
  })

  it("has a place for Singapore where Jakarta's corner is clipped on the way in (TR135)", () => {
    const at = (name: string, fir: string | null, elapsedMin: number) => ({ ...tr125.navlog[0], name, fir, elapsedMin })
    const b = { ...tr125, navlog: [at("EMPUR", null, 288), at("POSUB", null, 329), at("-WSJC", "WSJC", 330), at("-WIIF", "WIIF", 331), at("SANAT", null, 333), at("-WSJC", "WSJC", 336), at("WSSS", null, 339)] }
    expect(frequencyPlan(b, []).points.filter((p) => p.boundary).map((p) => `${p.fir}@${p.wp}`)).toEqual(["WSJC@SANAT"])
  })

  it("leaves a navaid's limits by radial to the bulletin, and says one that is out", () => {
    const aid = tr125.navlog.find((p) => /^[A-Z]{3}$/.test(p.name))!.name
    const one = (text: string) => significantNotams({ ...tr125, notams: { ...tr125.notams, items: [{ ...tr125.notams.items[0], key: "k", id: "1U5906/26", location: aid, category: "", text, schedule: "", fromMs: 0, toMs: null }] } }).length
    expect(one(`JINTANG VOR/DME '${aid}' 115.4MHZ/CH101X LIMITATION CHANGED TO:\n1. VOR U/S BTN RADIAL 170DEG-205DEG.`)).toBe(0)
    expect(one(`JINTANG VOR/DME '${aid}' 115.4MHZ/CH101X U/S DUE TO MAINT.`)).toBe(1)
  })

  it("leaves a closure outside the flight's time out", () => {
    // Batam's runway inspection 2300–2345Z: TR438's alternates are needed 0105Z.
    expect(significantNotams(tr438).some((s) => s.location === "WIDD" && /closed/i.test(s.headline))).toBe(false)
  })

  it("picks the company bulletins that name this flight", () => {
    expect(relevantIntams(tr552).map((x) => [x.intam.id, x.why])).toEqual(
      expect.arrayContaining([
        ["26026", "VVTS"],
        ["26100", "WSSS"],
      ]),
    )
    // The border bulletin names VTBB and VDPF; TR124 crosses neither.
    expect(relevantIntams(tr124).some((x) => x.intam.id === "25148")).toBe(false)
    expect(relevantIntams(tr124).find((x) => x.intam.id === "26090")?.why).toMatch(/A321|WSSS/)
  })
})

describe("an alternate planned on two aids", () => {
  it("is read like any other: TR698's CAT1DME+VOR broke the whole brief", () => {
    for (const approach of ["CAT1DME+VOR", "CIRC NDB@36", "(LOC)"]) {
      const b = { ...tr438, alternates: tr438.alternates.map((a) => ({ ...a, approach })) }
      expect(() => significantNotams(b)).not.toThrow()
    }
  })
})

describe("SIGMETs of the package", () => {
  it("reads the message, its FIR, its times and its area", () => {
    const s = tr124.sigmets![0]
    expect(s).toMatchObject({ fir: "WIIF", fromMs: z("2026-12-23T08:45"), toMs: z("2026-12-23T11:45") })
    expect(s.text).toContain("EMBD TS")
    const area = sigmetArea("EMBD TS OBS WI S0355 E11023 - S0558 E11023 - S0618 E10935 - S0355 E11023 TOP FL490")!
    expect(area[0][0]).toBeCloseTo(-3.917, 2)
    expect(area[0][1]).toBeCloseTo(110.383, 2)
    expect(tr438.sigmets).toEqual([])
    expect(tr552.sigmets!.map((x) => x.fir)).toEqual(["WMFC", "WMFC", "WSJC"])
  })
  it("keeps what is in force over a FIR of the route, and drops an area the route misses", () => {
    const t = flightClock(tr552)!
    const mine = routeSigmets(tr552, z("2026-11-25T01:30"), z("2026-11-25T03:30"))
    expect(mine.length).toBeGreaterThan(0)
    expect(mine[0]).toMatchObject({ phenomenon: "EMBD TS" })
    expect(routeSigmets(tr124, t.depMs, t.arrMs)).toEqual([])
  })
})

describe("the FIRs a flight goes through", () => {
  it("counts the one it departs in, which the plan never names", () => {
    expect(tr125.navlog.some((p) => p.fir === "ZGZU")).toBe(false)
    const sigmet = { fir: "ZGZU", text: "ZGZU GUANGZHOU FIR SEV TURB FCST N OF N23 FL260/380", fromMs: z("2026-12-23T00:00"), toMs: z("2026-12-24T23:00") }
    const b = { ...tr125, sigmets: [sigmet] }
    expect(firsOf(b).has("ZGZU")).toBe(true)
    const t = flightClock(b)!
    expect(routeSigmets(b, t.depMs, t.arrMs)).toEqual([expect.objectContaining({ phenomenon: "SEV TURB", where: "ZGZU FIR", onRoute: false })])
    expect(firsOf(tr124).has("VTBB")).toBe(false)
    // Out of Coimbatore and Yogyakarta nothing named the FIR, or the wrong one.
    expect(["VOCB", "VOVI", "WAHI", "WADD", "WSSS"].map(firOfAirport)).toEqual(["VOMF", "VOMF", "WIIF", "WAAF", "WSJC"])
  })
})

describe("a SIGMET's area against the track", () => {
  // Two points a hundred and twenty miles apart, due north; the flight takes twenty minutes between them.
  const pt = (name: string, lat: number, elapsedMin: number) => ({ ...tr124.navlog[0], name, fir: name === "A" ? "WMFC" : null, lat, lon: 104, elapsedMin })
  const flight = (text: string): Briefing => ({
    ...tr124,
    navlog: [pt("A", 2, 60), pt("B", 4, 80)],
    sigmets: [{ fir: "WMFC", text, fromMs: z("2026-12-23T08:00"), toMs: z("2026-12-23T12:00") }],
  })
  const over = (text: string) => routeSigmets(flight(text), z("2026-12-23T09:00"), z("2026-12-23T11:00"))

  it("counts between two points of the plan, where neither is inside it", () => {
    const [s] = over("EMBD TS OBS WI N0240 E10330 - N0320 E10330 - N0320 E10430 - N0240 E10430 - N0240 E10330 TOP FL490 STNR")
    expect(s).toMatchObject({ onRoute: true, phenomenon: "EMBD TS", top: "TOP FL490" })
    expect(s.where).toMatch(/^near (?:B|the WMFC boundary)$/)
  })
  it("counts where it will have drifted to, and says how far off one beside the track is", () => {
    const beside = (mov: string) => over(`EMBD TS OBS WI N0240 E10430 - N0320 E10430 - N0320 E10500 - N0240 E10500 - N0240 E10430 TOP FL490 ${mov}`)
    expect(beside("STNR")[0]).toMatchObject({ onRoute: false, where: expect.stringMatching(/^30 NM off/) })
    // Two hours at 15kt brings its edge over the track.
    expect(beside("MOV W 15KT NC")[0].onRoute).toBe(true)
    expect(sigmetDrift("MOV SW 20KMH NC").eastKt).toBeCloseTo(-7.6, 1)
  })
  it("leaves one well clear of the track out", () => {
    expect(over("EMBD TS OBS WI N0240 E10530 - N0320 E10530 - N0320 E10600 - N0240 E10600 - N0240 E10530 TOP FL490 STNR")).toEqual([])
  })
})

describe("frequencies along the plan", () => {
  it("puts each note at its waypoint, in the order flown, and expects a change past each FIR", () => {
    const { points, others } = frequencyPlan(tr124, [
      { fir: "", wp: "DUDIS", freq: "120.9" },
      { fir: "", wp: "vmr", freq: "133.25" },
      { fir: "", wp: "ELALO", freq: "124.05" },
    ])
    const names = points.map((p) => p.wp)
    expect(names.indexOf("VMR")).toBeLessThan(names.indexOf("DUDIS"))
    expect(names).not.toContain("TOC")
    expect(points.find((p) => p.wp === "VMR")!.freq).toBe("133.25")
    expect(points.find((p) => p.wp === "RAXIM")).toMatchObject({ fir: "WSJC", boundary: true })
    expect(points.find((p) => p.wp === "DAGAG")).toMatchObject({ fir: "VVHM", boundary: false })
    // Another day's route: kept, and listed apart.
    expect(others).toEqual([{ fir: "", wp: "ELALO", freq: "124.05" }])
  })
  it("one with no waypoint is where the pilot wrote it, by its FIR's own code", () => {
    // TR124 leaves Singapore into WMFC: the first is Singapore's own, before any waypoint.
    const notes = [
      { fir: "WSJC (SG)", wp: "", freq: "133.8" },
      { fir: "WMFC", wp: "VMR", freq: "133.25" },
      { fir: "WSJC", wp: "RAXIM", freq: "134.4" },
      { fir: "VVHM (HCM)", wp: "DUDIS", freq: "120.9" },
      { fir: "VVHM", wp: "", freq: "128.175" },
      { fir: "", wp: "ZGHA", freq: "119.65" },
      { fir: "", wp: "", freq: "121.85" },
    ]
    const { points, others } = frequencyPlan(tr124, notes)
    expect(others).toEqual([])
    const kept = points.filter((p) => p.freq).map((p) => [p.fir, p.wp, p.freq])
    expect(kept.map((k) => k[2])).toEqual(["133.8", "133.25", "134.4", "120.9", "128.175", "119.65", "121.85"])
    expect(points[0]).toMatchObject({ fir: "WSJC", wp: "", freq: "133.8", elapsedMin: null })
    expect(kept[4].slice(0, 2)).toEqual(["VVHM", ""])
    // Changing RAXIM's leaves Singapore's own alone.
    const order = points.filter((p) => !p.note).map((p) => p.wp)
    const next = withFrequency(notes, { wp: "RAXIM", fir: "WSJC", freq: "134.4" }, "134.9", order)
    expect(next.filter((n) => n.fir.startsWith("WSJC")).map((n) => n.freq)).toEqual(["133.8", "134.9"])
  })
  it("a FIR alone still marks the boundary into it, and goes when that is changed", () => {
    const notes = [{ fir: "VVHM", wp: "", freq: "120.9" }]
    const { points } = frequencyPlan(tr124, notes)
    const into = points.find((p) => p.boundary && p.fir === "VVHM")!
    expect(into.freq).toBe("120.9")
    expect(withFrequency(notes, into, "120.7", [into.wp])).toEqual([{ fir: "VVHM", wp: into.wp, freq: "120.7" }])
    // The FIR it leaves from is not the boundary back into it.
    expect(frequencyPlan(tr124, [{ fir: "WSJC", wp: "", freq: "133.8" }]).points[0].freq).toBe("133.8")
  })
  it("adds a missed one where the plan flies it, and takes a blank one off", () => {
    const order = ["VMR", "RAXIM", "DUDIS"]
    const kept = [
      { fir: "WMFC", wp: "VMR", freq: "133.25" },
      { fir: "VVHM", wp: "DUDIS", freq: "120.9" },
    ]
    const next = withFrequency(kept, { wp: "RAXIM", fir: "WSJC" }, " 134.4 ", order)
    expect(next.map((n) => n.wp)).toEqual(["VMR", "RAXIM", "DUDIS"])
    expect(withFrequency(next, { wp: "RAXIM", fir: "WSJC" }, "", order)).toEqual(kept)
    // Waypoints another plan had stay.
    expect(withFrequency([{ fir: "", wp: "ELALO", freq: "1" }], { wp: "VMR", fir: "" }, "2", order)).toHaveLength(2)
  })
})

describe("the weather and the fuel together", () => {
  const wx = (icao: string, taf: string) => briefStations([icao], [], { fetchedAt: 0, checkedAt: 0, stale: false, metar: {}, taf: { [icao]: { raw: taf, issued: z("2026-12-23T17:00") } } } as never)
  const storm = wx("WSSS", "TAF WSSS 231700Z 2318/2424 35008KT 9999 SCT020 TEMPO 2319/2323 3000 TSRA FEW012CB BKN015")

  it("says a storm at the arrival, and what the extra holds", () => {
    const v = flightWeather(tr125, storm).find((x) => x.role === "destination")!
    expect(v).toMatchObject({ taf: "covers", tone: "caution" })
    const plan = fuelPlan(tr125)
    const r = fuelReasons(tr125, plan, { destination: { text: "TEMPO TSRA", belowMinima: false }, alternates: [], others: [] })
    expect(r[0].text).toBe("TEMPO TSRA at arrival. Extra holds 0:20 before going to WIDD.")
  })
  it("never calls an airport clear when its TAF does not reach the flight", () => {
    const early = wx("WSSS", "TAF WSSS 230500Z 2306/2312 35008KT 9999 SCT020")
    expect(flightWeather(tr125, early).find((x) => x.role === "destination")!.taf).toBe("outside")
    // Not yet written the evening before, and said so; once its time has come and gone, only that it does not reach.
    expect(flightWeather(tr125, early, {}, 0).find((x) => x.role === "destination")!.tafDueMs).toBeGreaterThan(0)
    expect(flightWeather(tr125, early, {}, Number.MAX_SAFE_INTEGER).find((x) => x.role === "destination")!.tafDueMs).toBeNull()
    expect(flightWeather(tr125, []).find((x) => x.role === "destination")!.taf).toBe("none")
    // With no brief in yet, the two ends read the same.
    const ends = flightWeather(tr125, storm).filter((x) => x.role === "departure" || x.role === "destination")
    const at = (role: string) => ends.find((x) => x.role === role)!.fromMs + 3_600_000
    expect(endsWeather({ dep: tr125.flight.dep, arr: tr125.flight.arr, depMs: at("departure"), arrMs: at("destination") }, storm, Date.now())).toEqual(ends)
  })
  it("says a planned alternate whose own report is below its minima, whatever is forecast", () => {
    const alt = { ...tr125.alternates[0], minima: "720FT/3700M" }
    const b = { ...tr125, alternates: [alt] }
    const read = (raw: string, at: string, taf = true) =>
      flightWeather(b, briefStations([alt.icao], [], { fetchedAt: 0, checkedAt: 0, stale: false, metar: { [alt.icao]: { raw, at: z(at), category: "" } }, taf: taf ? { [alt.icao]: { raw: `TAF ${alt.icao} 231700Z 2318/2424 VRB03KT 8000 SCT015`, issued: z("2026-12-23T17:00") } } : {} } as never)).find((v) => v.role === "alternate")!
    const mist = `METAR ${alt.icao} 231200Z 36005KT 1800 BR FEW009 SCT020 20/18 Q1016`
    expect(read(mist, "2026-12-23T12:00")).toMatchObject({ concerns: [], tone: null, reported: { text: "1800m, minima 3700m", close: false } })
    // Close to being there, it is a reason to look again.
    expect(read(mist, "2026-12-23T19:00")).toMatchObject({ tone: "caution", reported: { close: true } })
    // With no TAF it is all there is.
    expect(read(mist, "2026-12-23T12:00", false)).toMatchObject({ taf: "none", reported: { text: "1800m, minima 3700m" } })
    expect(read(`METAR ${alt.icao} 231200Z 36005KT 9999 BKN006 20/18 Q1016`, "2026-12-23T12:00").reported?.text).toBe("Ceiling 600ft, minima 720ft")
    expect(read(`METAR ${alt.icao} 231200Z 36005KT CAVOK 20/18 Q1016`, "2026-12-23T12:00").reported).toBeNull()
  })
  it("prices the next alternate when the planned one cannot be used", () => {
    const r = fuelReasons(tr125, fuelPlan(tr125), {
      destination: null,
      alternates: [{ icao: "WIDD", unusable: "Below minima", caution: null }],
      others: [],
    })
    // WSAP 951 against WIDD 569: 382 more, inside the 691 extra.
    expect(r[0].text).toBe("Below minima. WSAP takes 382kg more, inside the extra.")
    expect(r[0]).toMatchObject({ moreKg: undefined, severity: "caution" })
    // 691 less those 382 leaves 309kg: nine minutes.
    expect(fuelVerdict(tr125, fuelPlan(tr125), [{ icao: "WIDD", unusable: "Below minima", caution: null }], r)).toEqual({ text: "Covers WSAP with 0:09 of holding first", covered: true })
    expect(fuelVerdict(tr125, fuelPlan(tr125), [], [])).toMatchObject({ text: "Covers WIDD with 0:20 of holding first" })
    expect(fuelVerdict(tr438, fuelPlan(tr438), [], [])).toEqual({ text: "Covers WSSS, no holding on top", covered: true })
    const none = ["WIDD", "WSAP", "WMKK"].map((icao) => ({ icao, unusable: "Below minima", caution: null }))
    expect(fuelVerdict(tr125, fuelPlan(tr125), none, [])).toMatchObject({ covered: false })
  })
  it("puts a block short of its reserves first", () => {
    const plan = fuelPlan(tr438, { blockKg: 5900, zfwKg: null })
    expect(fuelReasons(tr438, plan, { destination: null, alternates: [], others: [] })[0]).toMatchObject({ about: "Block", severity: "stop" })
  })
})

describe("the aeroplane", () => {
  const inbound = { flightNumber: "TR289", origin: { icao: "WADD", iata: "DPS" }, destination: { icao: "WSSS", iata: "SIN" }, scheduledDeparture: null, scheduledArrival: null, actualDeparture: null, estimatedArrival: null }
  const w = (status: "landed" | "airborne", arrival: string) => ({ registration: "9V-NCA", typecode: "A21N", at: "", next: null, inbound: { ...inbound, actualArrival: null, status, arrival, arrivalGate: "D41", arrivalTerminal: "" } }) as never
  it("says where it is and how long its engines will have been off", () => {
    const offMs = z("2026-12-23T10:15")
    // Where it came from is written as the pilot reads airports.
    const at = { dep: "WSSS", nowMs: z("2026-12-23T09:10") }
    expect(aeroplaneAnswer({ ...at, whereabouts: w("landed", "2026-12-23T09:05:00Z"), own: null, offMs, code: airportCodes("iata").short }).flight).toBe("TR289 from DPS")
    expect(aeroplaneAnswer({ ...at, whereabouts: w("landed", "2026-12-23T09:05:00Z"), own: null, offMs })).toMatchObject({ state: "ground", offMin: 70, late: false, flight: "TR289 from WADD", gate: "D41" })
    expect(aeroplaneAnswer({ ...at, whereabouts: w("airborne", "2026-12-23T10:00:00Z"), own: null, offMs })).toMatchObject({ state: "air", offMin: 15, late: true })
    // Late, they stay off until we go; it still cannot make the schedule.
    expect(aeroplaneAnswer({ ...at, whereabouts: w("airborne", "2026-12-23T10:00:00Z"), own: null, offMs, leavesMs: z("2026-12-23T10:40") })).toMatchObject({ offMin: 40, late: true })
    // The evening before, it flies a day's sectors first: nothing is said of its engines.
    expect(aeroplaneAnswer({ ...at, nowMs: offMs - 5 * 3600_000, whereabouts: w("landed", "2026-12-23T04:05:00Z"), own: null, offMs })).toMatchObject({ state: "ground", mayFly: true, offMin: null })
    expect(aeroplaneAnswer({ ...at, whereabouts: w("landed", "2026-12-23T04:05:00Z"), own: null, offMs })).toMatchObject({ mayFly: false, offMin: 370 })
    // Down somewhere else, it is not on the ground here (9V-TNC at Subang, 27 Dec 2026).
    expect(aeroplaneAnswer({ ...at, dep: "WMSA", whereabouts: w("landed", "2026-12-23T09:05:00Z"), own: null, offMs })).toMatchObject({ headline: "At WSSS", offMin: null })
    expect(aeroplaneAnswer({ ...at, whereabouts: null, own: null, offMs })).toMatchObject({ state: "unknown", offMin: null })
    expect(aeroplaneAnswer({ ...at, whereabouts: null, own: { flightNumber: "TR124", inMs: z("2026-12-23T09:15"), landed: true }, offMs })).toMatchObject({ state: "ours", offMin: 60 })
  })
})

describe("a plan with no STAR filed", () => {
  // TR308 into Jakarta and TR699 into Changi, Nov and Dec 2026: the OFP prints "DCT" for its name.
  const direct = { ...tr125, star: { ...tr125.star!, name: "DCT" } }
  const nylon = {
    ...tr125.notams.items.find((n) => n.location === "WSSS")!,
    key: "wsss-dct",
    category: "ROUTE",
    fromMs: 0,
    toMs: null,
    schedule: "",
    text: "ARR VIA NYLON EXPECT DCT POSUB. NYLON HOLDING NOT AVBL",
  }
  it("is no procedure a NOTAM can take away", () => {
    const b = { ...direct, notams: { ...direct.notams, items: [nylon] } }
    expect(significantNotams(b).map((n) => n.headline).join()).not.toMatch(/DCT not available/)
    const real = { ...tr125, notams: { ...tr125.notams, items: [{ ...nylon, text: `STAR ${tr125.star!.name} NOT AVBL` }] } }
    expect(significantNotams(real)[0]).toMatchObject({ headline: `${tr125.star!.name} not available · planned`, severity: "stop" })
  })
  it("is said as none", () => {
    expect(procedureNamed(direct.star)).toBeUndefined()
    expect(procedureText(direct.star, "STAR")).toBe("No STAR")
    expect(procedureText(direct.star, "STAR", true)).toBe(`No STAR, from ${tr125.star!.waypoints[0].name}`)
    expect(procedureText(tr125.sid, "SID")).toBe("UBM9X")
  })
})

describe("the most fuel it can take", () => {
  it("counts what the OFP has added itself: its MAX FUEL AVAIL is without it", () => {
    // TR308, 22 Dec 26: tankering 3,694 on a block of 10,199, MAX FUEL AVAIL 7,150, EXCESS 645.
    // Read bare it was 3,049 "over tanks", in red.
    const b = {
      ...tr438,
      fuel: { ...tr438.fuel, inTanks: { ...tr438.fuel.inTanks, kg: 10199 }, additional: { ...tr438.fuel.additional, kg: 3694 } },
      weights: { ...tr438.weights, zfw: { ...tr438.weights.zfw, planned: 40000 } },
      rtow: { ...tr438.rtow!, maxFuelAvailKg: 7150 },
    }
    expect(fuelPlan(b)).toMatchObject({ spareLimit: "Tanks", spareKg: 645 })
  })
})

describe("a plan flown late", () => {
  it("is read at the hours it is flown, across midnight too", () => {
    const planned = flightClock(tr124)!
    const late = { depMs: planned.depMs + 15 * 3_600_000, arrMs: planned.arrMs + 15 * 3_600_000 }
    expect(flightClock(atTimes(tr124, late))).toEqual(late)
    expect(flightClock(tr124)).toEqual(planned)
  })
})

describe("the hours a runway closure is for", () => {
  const n = (text: string, schedule = "", from = "2026-01-01T00:00", to: string | null = "2027-12-31T00:00") => ({ id: "X", key: "X", location: "XXXX", locationName: "", section: "", category: "RUNWAY", text, schedule, limits: "", toText: "", fromMs: z(from), toMs: to ? z(to) : null }) as Notam
  const at = (x: Notam, t: string) => runwayClosures(x, z(t), z(t) + 60_000).filter((c) => c.applies !== "no").map((c) => `${c.runway}${c.applies === "check" ? "?" : ""}`)
  const HKG = n("SX0027/25 AIP SUPPLEMENT\nVHHH/HONG KONG INTL\nRUNWAY CLOSURE PROGRAMME\n2.4 FULL DETAILS OF THE RWY CLOSURE SKED ARE GIVEN BLW.\n- RWY 07L/25R:\nSDBY  1800-2259 EV MON, WED AND SAT\nMAINT 1800-2359 EV TUE AND THU\n- RWY 07C/25C:\nMAINT 1800-2359 EV SUN AND FRI\n- RWY 07R/25L:\nSDBY  1800-2259 EV SUN, TUE, THU AND FRI\nMAINT 1800-2359 EV MON, WED AND SAT\n3 RWY AVAILABILITY DRG CLOSURE PERIODS\n3.1 IN THE EVENT THAT THE OPR RWY BECOMES UNAVAILABLE, THE CLSD\nRWY ON SDBY WILL BE AVBL WI 20 MIN.")

  it("Hong Kong's programme, runway by runway: nothing shut as TR982 lands", () => {
    expect(at(HKG, "2026-12-31T12:35")).toEqual([])
    expect(at(HKG, "2026-12-31T14:00")).toEqual([])
    expect(at(HKG, "2026-12-31T19:00")).toEqual(["07L/25R", "07R/25L"]) // a Thursday
    expect(at(HKG, "2027-01-01T19:00")).toEqual(["07C/25C", "07R/25L"])
  })
  it("a schedule that runs over New Year", () => {
    const vtbu = n("RWY 18/36 CLSD DUE TO CONST", "DEC 28 1400-2300, DEC 29-30 1300-2300, DEC 31 1300-1700 1800-2300,     JAN 01-31 1300-2300", "2026-12-28T14:00", "2027-01-31T23:00")
    expect(at(vtbu, "2027-01-01T19:00")).toEqual(["18/36"])
    expect(at(vtbu, "2027-01-01T06:00")).toEqual([])
    const days = n("RWY 18/36 CLSD", "29-31 1600-2200, 01-05 1500-2000", "2026-12-29T16:00", "2027-01-05T20:00")
    expect(at(days, "2027-01-03T17:00")).toEqual(["18/36"])
  })
  it("hours given beside the closure", () => {
    const night = (text: string, shut: string, open: string, name: string) => {
      expect(at(n(text), shut), text).toEqual([name])
      expect(at(n(text), open), text).toEqual([])
    }
    night("RWY 10/28 CLSD DUE TO WIP DAILY 1700-2159\nRMK:\n- HEAVY EQUIPMENT PRESENT", "2026-12-30T18:00", "2026-12-30T10:00", "10/28")
    night("THE ACTIVITY OF RUNWAY INSPECTION\nRUNWAY 11/29 IS CLSD DUE TO RUNWAY INSPECTION DAILY AT 0550-0615.", "2026-12-30T06:00", "2026-12-30T10:00", "11/29")
    night("RUNWAY CLOSURE SCHEDULE\n1.1 THE FLW RWY CLOSURE WILL TAKE PLACE AS FLW:\nI. RWY 07/25. BTN 1700 - 2100 UTC DLY.\nII. CLOSURE IS DUE TO PREVENTIVE MAINT WORK", "2026-12-30T18:00", "2026-12-30T10:00", "07/25")
    night("RUNWAY CLOSURE SCHEDULE\nI. RWY 04/22\nA)BTN 1800 - 2130 UTC.\nII. CLOSURE IS DUE TO PREVENTIVE MAINTENANCE WORK.", "2026-12-30T18:30", "2026-12-30T10:00", "04/22")
    night("2.1. RWY 16/34 WILL BE CLSD NGT FM 1600UTC TO 2359UTC DRG THE FLW\nPERIODS (UTC):\n24OCT26-28JAN27 1600 0000 (+1) 8HRS\n3.1. THE RWY 16/34\nWILL BE UNAVAILABLE FOR ALL AIR TFC DRG THE SPECIFIED\nCLOSURE PERIODS.", "2026-12-30T18:00", "2026-12-30T10:00", "16/34")
    night("EVERY MON TUE WED 1700-2200\nRWY12L/30R CLSD DUE TO MAINT.", "2026-12-30T18:00", "2026-12-31T18:00", "12L/30R")
  })
  it("a day left out", () => {
    const x = n("RWY 04R/22L CLSD DUE WIP", "2230-0830 EXC SAT")
    expect(at(x, "2026-12-30T23:00")).toEqual(["04R/22L"])
    expect(at(x, "2027-01-02T23:00")).toEqual([]) // Saturday
    expect(at(x, "2026-12-30T12:00")).toEqual([])
  })

  it("which are shut, and when each opens again", () => {
    const long = n("FULL CLOSURE OF RWY 02R/20L", "", "2026-10-01T00:00", "2027-04-14T23:59")
    const night = n("RWY 02C/20C CLSD", "DAILY 1730-2130")
    const shut = runwaysShut([long, night], z("2026-12-30T18:00"))
    expect(shut.get("02R/20L")).toEqual({ untilMs: z("2027-04-14T23:59"), long: true })
    expect(shut.get("02C/20C")).toEqual({ untilMs: z("2026-12-30T21:30"), long: false })
    expect(shutEnd(shut, "20l")?.long).toBe(true)
    expect(shutEnd(shut, "02L")).toBeUndefined()
    expect(runwaysShut([night], z("2026-12-30T12:00")).size).toBe(0)
    // Shut one night after another by two NOTAMs, end to end.
    expect(runwaysShut([night, n("RWY 02C/20C CLSD", "DAILY 2130-2300")], z("2026-12-30T18:00")).get("02C/20C")?.untilMs).toBe(z("2026-12-30T23:00"))
  })
  it("a NOTAM the last bulletin dropped is over", () => {
    expect(lastBulletin([{ lastSeenAt: 2, id: "a" }, { lastSeenAt: 1, id: "b" }]).map((r) => r.id)).toEqual(["a"])
    expect(lastBulletin([])).toEqual([])
  })
})
