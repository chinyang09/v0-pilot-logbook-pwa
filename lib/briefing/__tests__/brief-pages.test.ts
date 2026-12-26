import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parseBriefing } from "../parse"
import { taxiSteps, taxiwayClosures, waysClosed, waysText } from "../taxi"
import { contactsOf, flightProfile } from "../profile"
import { flightProgress } from "../progress"
import { optiClimbPlan } from "../opti-climb"
import { frequencyPlan } from "../frequencies"
import { flightClock } from "../significant"

const load = (f: string) => parseBriefing(JSON.parse(readFileSync(join(__dirname, "fixtures", `${f}.pages.json`), "utf8")))
const tr124 = load("tr124-wsss-zgha")
const tr125 = load("tr125-zgha-wsss")
const tr438 = load("tr438-wsss-wbgg")
const HOUR = 3_600_000

describe("a taxi route in its steps", () => {
  const say = (t: string) => taxiSteps(t)?.map((s) => (s.kind === "cross" ? `[${s.text}]` : s.text)).join(" ") ?? null
  it("reads the owner's own", () => {
    expect(say(" C11/C13, C, C14/C16, CROSS R/W 36L B9, B, A1, \n")).toBe("C11/C13 C C14/C16 [cross 36L] B9 B A1")
    expect(say(" A6, A, B8, F, C1, x 14R, P1, P, U3")).toBe("A6 A B8 F C1 [cross 14R] P1 P U3")
    expect(say(" M7, N7M, N7, NP2, NC4   \n")).toBe("M7 N7M N7 NP2 NC4")
  })
  it("leaves words as words", () => {
    for (const t of ["Pushback face S", "Stand: 234 - 238", " E, Q or P, P5", "B9", " V, S3, S, S1 (9-15)\n     S5,S,S1 (17-32)", ""]) expect(say(t)).toBeNull()
  })
})

describe("the taxiways closed while the flight is there", () => {
  const closed = (text: string) => waysText(waysClosed({ text }))
  it("names them, a stretch by its ends", () => {
    expect(closed("TWY S2 CLSD")).toBe("S2")
    expect(closed("TWY W BTN TWY W5 SOUTHBOUND AND TWY P, INCLUDING JUNCTION OF TWY W/TWY W5 NORTHBOUND/TWY Q CLSD DUE WIP")).toBe("W (W5–P)")
    expect(closed("FLW TWY CLSD DUE TO MAINT:\n1.TWY N,M,D1,D2,D7,D8,D9.\n2.TWY D BTN TWY D8 AND TWY D9.\n3.TWY D BTN TWY M AND TWY D1.")).toBe("N, M, D1, D2, D7–D9, D (D8–D9), D (M–D1)")
    expect(closed("TWY T BTN TWY P5 AND TXL R3, INCLUDING JUNCTIONS OF TWY T/TWY T5 CLSD DUE WIP")).toBe("T (P5–R3)")
    // Part of one is never the whole of it.
    expect(closed("TWY L FM ACFT STAND F32 TIL ACFT STAND F34 CLSD")).toBe("L (part)")
  })
  it("reads a supplement by its heading alone", () => {
    expect(closed("SX0183/26 AIP SUPPLEMENT\nWSSS/SINGAPORE CHANGI\nVALIDITY:26NOV26 1730-18MAR27 2359\nLONG TERM CLOSURE OF TWY C AND K")).toBe("C, K")
    expect(closed("SX0174/24 AIP SUPPLEMENT\nSINGAPORE CHANGI AP CLOSURE OF TWY ASSOCIATED WITH RWY02R/20L\nTWY A1, A2, A3, A4 AND B1")).toBe("A1–A4, B1…")
  })
  it("for the flight's own time: Changi's W is shut for the return, not on the way out", () => {
    const at = (b: typeof tr124, icao: string, ms: number) => taxiwayClosures(b, icao, ms - HOUR, ms + HOUR)
    const out = at(tr124, "WSSS", flightClock(tr124)!.depMs)
    const back = at(tr125, "WSSS", flightClock(tr125)!.arrMs)
    const names = (x: typeof out) => x.now.map((c) => waysText(c.ways))
    expect(names(out)).toContain("S2")
    expect(names(out).some((n) => n.startsWith("W ("))).toBe(false)
    expect(out.later.length).toBe(3)
    expect(names(back)).toEqual(expect.arrayContaining(["S2", "W (W5–P)", "W (W5–V6)", "W (V2–N)"]))
    // A runway's own closure is no taxiway's.
    expect(out.now.some((c) => /RWY 02R\/20L WILL BE CLOSED/.test(c.notam.text))).toBe(false)
  })
})

describe("the flight as a picture", () => {
  it("TR124: its FIRs, its levels, its fuel", () => {
    const p = flightProfile(tr124)!
    expect(p.total).toBe(251)
    expect(p.firs.map((f) => `${f.fir}:${f.from}-${f.to}`)).toEqual(["WSJC:0-1", "WMFC:1-19", "WSJC:19-56", "VVHM:56-128", "ZJSA:128-151", "VHHK:151-197", "ZGZU:197-251"])
    expect(p.cruise.map((c) => c.fl)).toEqual([350, 340, 331, 351])
    const at = (n: string) => p.points.find((x) => x.name === n)!
    expect(at("DOLOX")).toMatchObject({ min: 36, fl: 350, level: 350, fuelKg: 11700 })
    // On the way up the OFP gives no level: it is drawn between, and says so.
    expect(at("VMR").level).toBe("Climb")
    expect(at("VMR").fl).toBeGreaterThan(100)
    expect(at("VANPI").level).toBe("Descent")
    expect(p.points[0]).toMatchObject({ name: "WSSS", fl: 0, fuelKg: 14162 })
    expect(p.points.at(-1)).toMatchObject({ name: "ZGHA", fl: 0, level: "Ground" })
  })
  it("knows who the flight is talking to", () => {
    const { points } = frequencyPlan(tr124, [{ fir: "WSJC", wp: "", freq: "133.8" }, { fir: "WSJC", wp: "DUBSA", freq: "123.7" }, { fir: "VVHM", wp: "DUDIS", freq: "133.05" }])
    expect(contactsOf(points)).toEqual([{ min: 0, freq: "133.8" }, { min: 26, freq: "123.7" }, { min: 56, freq: "133.05" }])
  })
  it("the cruise begins at the top of climb, whatever the climb is held to", () => {
    for (const b of [tr125, tr438, load("tr439-wbgg-wsss"), load("tr552-wsss-vvts")]) {
      const p = flightProfile(b)!
      expect(p.cruise[0].fl).toBe(b.route.cruiseFl)
      expect(p.points.every((x, i) => i === 0 || x.min >= p.points[i - 1].min)).toBe(true)
    }
  })
})

describe("OptiClimb", () => {
  it("TR438: what is keyed, then what is done on the way up", () => {
    expect(optiClimbPlan(tr438, 60802)).toEqual({
      vertRev: "IAS 244 / FL154",
      climb: [
        { at: "FL154", what: "Select IAS 279 on the FCU" },
        { at: "FL290", what: "SPD/MACH, then CRZ Mach on the FCU" },
      ],
      maxTowKg: 62802,
      over: false,
      topFl: 290,
    })
    // The pilot's own block takes it past the weight it was worked out for.
    expect(optiClimbPlan(tr438, 62803)!.over).toBe(true)
  })
  it("none where the package has none", () => expect(optiClimbPlan(tr124, 84337)).toBeNull())
})

describe("where the flight is", () => {
  const clock = flightClock(tr124)!
  const plan = { total: 251 }
  const f = (o: object) => ({ date: "2026-12-23", outTime: "", offTime: "", onTime: "", inTime: "", ...o })
  const at = (hm: string, day = 23) => Date.parse(`2026-12-${day}T${hm}:00Z`)
  it("opens on what is needed next", () => {
    expect(flightProgress(f({}), plan, clock, at("08:00")).page).toBe("brief")
    expect(flightProgress(f({ outTime: "11:09" }), plan, clock, at("11:12")).page).toBe("departure")
    expect(flightProgress(f({ outTime: "11:09", offTime: "11:28" }), plan, clock, at("12:28"))).toEqual({ page: "route", offMs: at("11:28"), about: false, elapsedMin: 60 })
    expect(flightProgress(f({ outTime: "11:09", offTime: "11:28" }), plan, clock, at("15:00")).page).toBe("arrival")
    expect(flightProgress(f({ outTime: "11:09", offTime: "11:28", onTime: "15:45" }), plan, clock, at("15:47"))).toMatchObject({ page: "arrival", elapsedMin: null })
    expect(flightProgress(f({ outTime: "11:09", offTime: "11:28", onTime: "15:45", inTime: "15:59" }), plan, clock, at("16:10")).page).toBe("brief")
  })
  it("a time worked out from OUT is only about right", () => {
    expect(flightProgress(f({ outTime: "11:09" }), plan, clock, at("12:24"))).toMatchObject({ about: true, elapsedMin: 60, page: "route" })
  })
  it("a take-off after midnight UTC is the next day's", () => {
    expect(flightProgress(f({ outTime: "23:52", offTime: "00:07" }), plan, null, at("01:07", 24)).elapsedMin).toBe(60)
  })
  it("with nothing logged it makes no time up, and does not fly for ever", () => {
    expect(flightProgress(f({}), plan, clock, at("12:00"))).toEqual({ page: "route", offMs: null, about: false, elapsedMin: null })
    expect(flightProgress(f({ outTime: "11:09" }), plan, clock, at("11:09", 25)).page).toBe("brief")
  })
})
