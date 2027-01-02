import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parseBriefing } from "../parse"
import { stepClosed, taxiSteps, taxiwayClosures, waysClosed, waysText } from "../taxi"
import { contactsOf, flightProfile, metresAt, withCruiseLevels } from "../profile"
import { flightProgress } from "../progress"
import { optiClimbPlan } from "../opti-climb"
import { firstContact, frequencyPlan, withFirstContact } from "../frequencies"
import { flightClock } from "../flight-clock"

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
    // The stands a route is for, after it.
    expect(say(" V, S3, S, S1 (9-15)")).toBe("V S3 S S1 (9-15)")
    expect(say("S5,S,S1 (17-32)")).toBe("S5 S S1 (17-32)")
    for (const t of ["Pushback face S", "Pushback face E/W,", "P/B face W/E", "Stand: 234 - 238", "Stand: P1, P3, P5, P7, P9", "STAND: 6-16 (7, 8 likely)", "BACKTRACK RWY VIA", "(Follow Me Car to park)", "Expect A or B, then hold short", "B9", ""]) expect(say(t)).toBeNull()
    // Under its runway one taxiway is the route.
    expect(taxiSteps("B9", 1)).toEqual([{ kind: "way", text: "B9" }])
  })
  it("words among the taxiways do not undo the route (the owner's 25R beside 07L)", () => {
    expect(say("Exit P3, P2, x RWY07R, S5, V")).toBe("Exit P3 P2 [cross 07R] S5 V")
    expect(say("Exit P5, x RWY25L, S, std taxi route (S8, S, S6, V)")).toBe("Exit P5 [cross 25L] S std taxi route S8 S S6 V")
    expect(say(" E, Q or P, P5")).toBe("E Q or P P5")
    expect(say(" P5, P, H /G/ F")).toBe("P5 P H/G/F")
    expect(say("  B/H/(G,C), A, A1 intersection T/O")).toBe("B/H/(G,C) A A1 intersection T/O")
    expect(say("via A3, A")).toBe("via A3 A")
    const q = taxiSteps(" E, Q or P, P5")!
    expect(q.map((s) => stepClosed(s, ["P (P1–P4)"]))).toEqual([false, true, false])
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
  it("reads a run of them, and a part by the side of another (Xi'an, 28 Dec 2026)", () => {
    expect(closed("FLW TWY CLSD DUE TO MAINT:\n1.TWY A1-A10,A,J2.\n2.TWY P5,J3 CLSD NORTH OF TWY P1.\n3.TWY P BTN TWY J2 AND TWY J3.")).toBe("A1–A10, A, J2, P5 (part), J3 (part), P (J2–J3)")
    expect(closed("TWY A BTN A1-A4 CLSD")).not.toContain("A2")
  })
  it("says when, for one open as the flight is due", () => {
    const n = { ...tr124.notams.items[0], location: "WSSS", text: "TWY S2 CLSD", schedule: "1700-2200", fromMs: 0, toMs: null }
    const at = (hhmm: string) => {
      const ms = Date.parse(`2026-12-28T${hhmm}:00Z`)
      return taxiwayClosures({ ...tr124, notams: { ...tr124.notams, items: [n] } }, "WSSS", ms - HOUR, ms + HOUR).now.map((c) => c.when)
    }
    expect(at("16:31")).toEqual(["closes 1700Z"])
    expect(at("17:30")).toEqual([null])
    expect(at("22:30")).toEqual(["closed until 2200Z"])
    expect(at("12:00")).toEqual([])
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

describe("the pilot's taxi route against what is closed", () => {
  const shut = (route: string, ways: string[]) => taxiSteps(route)!.filter((s) => stepClosed(s, ways)).map((s) => s.text)
  it("a taxiway shut, or a stretch of it, and never one that only begins like it", () => {
    expect(shut("C11/C13, C, C2, CROSS RWY 18R, B1, B, A1", ["B1", "C (C2–C4)"])).toEqual(["C", "B1"])
    expect(shut("C11/C13, C, B", ["C13"])).toEqual(["C11/C13"])
    expect(shut("Exit P3, P2, S5, V", ["P3"])).toEqual(["Exit P3"])
    expect(shut("A, A1, B", [])).toEqual([])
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
  it("a step is taken up where the plan files it, in metres where it is filed so", () => {
    const steps = (b: typeof tr124) => flightProfile(b)!.cruise.map((c) => `${c.at}/${c.fl}${c.metres ? `/${c.metres}` : ""}@${c.from}`)
    // The nav log prints 331 at IDUMA and 351 at BUBDA; the clearances are for BEKOL and YIN.
    expect(steps(tr124)).toEqual(["/350@34", "DUMOL/340@168", "BEKOL/331/10100@197", "YIN/351/10700@212"])
    expect(steps(tr125)).toEqual(["/246/7500@16", "IDAXI/311/9500@21", "NNX/321/9800@34", "NLG/331/10100@55", "TAMOT/320@57", "EXOTO/350@119", "ESPOB/360@196"])
    // Drawn as the few minutes a step takes, not sloped over the leg to the next point.
    for (const b of [tr124, tr125]) {
      const { line, cruise } = flightProfile(b)!
      const inCruise = line.filter((k) => k.min >= cruise[0].from && k.min <= cruise[cruise.length - 1].to)
      const climbs = inCruise.slice(1).map((k, i) => ({ min: k.min - inCruise[i].min, up: (k.fl - inCruise[i].fl) / 10 })).filter((x) => x.up !== 0)
      expect(climbs.length).toBeGreaterThanOrEqual(cruise.length - 1)
      for (const c of climbs) expect(c.min).toBeLessThanOrEqual(Math.abs(c.up) * 2 + 0.01)
    }
    for (const b of [tr124, tr125]) expect(flightProfile(b)!.cruise.map(({ at, fl }) => ({ at, fl }))).toEqual(b.route.levels)
    const p = flightProfile(tr125)!
    // Reaching NNX it is still at 9,500 m; past it, 9,800.
    expect([metresAt(p, 34), metresAt(p, 40), metresAt(p, 67)]).toEqual([9500, 9800, null])
    expect(p.firs[0]).toEqual({ fir: "ZGZU", from: 0, to: 57 })
  })
  it("knows who the flight is talking to", () => {
    const { points } = frequencyPlan(tr124, [{ fir: "WSJC", wp: "", freq: "133.8" }, { fir: "WSJC", wp: "DUBSA", freq: "123.7" }, { fir: "VVHM", wp: "DUDIS", freq: "133.05" }])
    expect(contactsOf(points)).toEqual([{ min: 0, freq: "133.8" }, { min: 26, freq: "123.7" }, { min: 56, freq: "133.05" }])
  })
  it("the first call has a place of its own, and is not the first frequency on the plan", () => {
    const kept = [{ fir: "VHHK", wp: "TAMOT", freq: "135.6" }]
    expect(firstContact(frequencyPlan(tr125, kept).points)).toBeUndefined()
    const next = withFirstContact(kept, "ZGZU", " 119.65 ")
    expect(next).toEqual([{ fir: "ZGZU", wp: "", freq: "119.65" }, ...kept])
    const { points } = frequencyPlan(tr125, next)
    expect(points[0]).toMatchObject({ wp: "", fir: "ZGZU", elapsedMin: null, freq: "119.65" })
    expect(firstContact(points)?.freq).toBe("119.65")
    expect(withFirstContact(kept, "ZGZU", " ")).toEqual(kept)
  })
  it("a step whose points have no level printed is the one the route files (TR134 over Sichuan)", () => {
    // Every point from IDAXI's next to TAMOT blanked, as an MSA of 10,000 ft left them.
    const log = tr125.navlog
    const from = log.findIndex((p) => p.name === "IDAXI") + 1
    const to = log.findIndex((p) => p.name === "TAMOT")
    const blank = { ...tr125, navlog: log.map((p, i) => (i >= from && i <= to && p.level !== "CLB" ? { ...p, level: "" } : p)) }
    expect(blank.navlog.filter((p) => !p.level).length).toBeGreaterThan(4)
    expect(flightProfile(blank)!.cruise).toEqual(flightProfile(tr125)!.cruise)
    expect(withCruiseLevels(blank).map((p) => p.level)).toEqual(log.map((p) => p.level))
    // One level all the way: held, never "Climb".
    const mid = tr438.navlog.findIndex((p) => p.level === "290") + 1
    const flat = { ...tr438, navlog: tr438.navlog.map((p, i) => (i === mid ? { ...p, level: "" } : p)) }
    expect(withCruiseLevels(flat)[mid].level).toBe("290")
    // Nothing missing, nothing touched.
    expect(withCruiseLevels(tr124)).toBe(tr124.navlog)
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
  it("seen off blocks by a source, nothing logged: the logbook's own time still leads", () => {
    expect(flightProgress(f({}), plan, clock, at("11:15"), at("11:09")).page).toBe("departure")
    expect(flightProgress(f({}), plan, clock, at("12:24"), at("11:09"))).toMatchObject({ about: true, elapsedMin: 60, page: "route" })
    expect(flightProgress(f({ outTime: "11:09", offTime: "11:28" }), plan, clock, at("12:28"), at("10:00")).elapsedMin).toBe(60)
  })
  it("a take-off after midnight UTC is the next day's", () => {
    expect(flightProgress(f({ outTime: "23:52", offTime: "00:07" }), plan, null, at("01:07", 24)).elapsedMin).toBe(60)
  })
  it("with nothing logged it makes no time up, and does not fly for ever", () => {
    expect(flightProgress(f({}), plan, clock, at("12:00"))).toEqual({ page: "route", offMs: null, about: false, elapsedMin: null })
    expect(flightProgress(f({ outTime: "11:09" }), plan, clock, at("11:09", 25)).page).toBe("brief")
    // Seen down by a source, 25 minutes ahead of the plan: no descent still to come. A day on, it is not taxying in.
    expect(flightProgress(f({ outTime: "11:09", offTime: "11:28" }), plan, clock, at("15:00"), undefined, undefined, true)).toMatchObject({ page: "arrival", elapsedMin: null, offMs: at("11:28") })
    expect(flightProgress(f({ outTime: "11:09" }), plan, clock, at("11:09", 25), undefined, undefined, true).page).toBe("brief")
  })
})
