import { describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"

vi.mock("@/lib/db", () => ({}))

import { parseBriefing } from "../parse"
import { intamAsks, namesOf, notamAsks, plainWords } from "../plain"
import { fieldsShut } from "../field-shut"
import { significantNotams } from "../significant"
import type { Briefing, Notam } from "../types"

const tr552 = parseBriefing(JSON.parse(readFileSync(path.join(__dirname, "fixtures/tr552-wsss-vvts.pages.json"), "utf8")))
const intam = (body: string) => ({ id: "1", title: "", body, auth: "" })
const asks = (text: string, runway = "", location = "WIDD") => notamAsks({ text, location }, runway)

describe("a bulletin in plain words", () => {
  it("spells out the abbreviations and leaves names, codes and designators as printed", () => {
    expect(plainWords("THE ILS APCH MODE SHALL NOT BE ACT TIL PSG WPT TOPUN.")).toBe("The ILS approach mode shall not be active until passing waypoint TOPUN.")
    expect(plainWords("PAPI RIGHT SIDE RWY 21 U/S")).toBe("PAPI right side runway 21 out of service")
    expect(plainWords("RWY03L DME 'IQT' CH22X U/S DUE TO FLTCK.")).toBe("Runway 03L DME 'IQT' CH22X out of service due to flight check.")
    expect(plainWords("DVOR/DME VKB 112.3MHZ U/S")).toBe("DVOR/DME VKB 112.3 MHz out of service")
    expect(plainWords("TREES EXCEEDING 230FT AMSL LOCATED 0.6NM NORTH OF RWY 20 THR")).toBe("Trees exceeding 230 ft AMSL located 0.6 nm north of runway 20 threshold")
    expect(plainWords("TWY A CLSD, A CRANE AT WMKJ")).toBe("Taxiway A closed, a crane at WMKJ")
    expect(plainWords("REF AIP HONG KONG AD 2.24")).toBe("Reference AIP Hong Kong AD 2.24")
    // A name it does not know stays in capitals; one this flight's papers use, whatever it looks like.
    expect(plainWords("FM RIVMI TO TOWER")).toBe("From RIVMI to tower")
    expect(plainWords("DIRECT TO TOWER", new Set(["TOWER"]))).toBe("Direct to TOWER")
  })

  it("loses no number, on any NOTAM of a real package", () => {
    const digits = (s: string) => (s.match(/\d+/g) ?? []).join(" ")
    for (const n of tr552.notams.items) {
      const line = n.text.replace(/\s+/g, " ")
      expect(digits(plainWords(line, namesOf(tr552)))).toBe(digits(line))
    }
  })
})

describe("what it asks of the crew", () => {
  it("finds it under the title: Hong Kong's waypoint, Vietnam's docking speeds", () => {
    expect(
      intamAsks(
        intam('IN HKG (25 MAR 26)\n\nSEVERAL AIRBUS OPERATORS HAVE REPORTED INSTANCES OF MISSED ALTITUDE\nCONSTRAINTS AT WAYPOINT VH515 DURING THE ILS 25R APPROACH.\nFLIGHT CREW SHALL MODIFY WAYPOINT VH515 FROM "AT OR ABOVE 4300FT"\nTO "AT 4500FT" IN THE FMS.\nIF THE AIRCRAFT DEVIATES FROM THE INTENDED FLIGHT PATH, APPROPRIATE\nCORRECTIVE ACTIONS MUST BE TAKEN.'),
      ),
    ).toEqual({ text: 'Modify waypoint VH515 from "at or above 4300 ft" to "at 4500 ft" in the FMS', more: 1 })
    expect(
      intamAsks(
        intam("FLIGHT CREW SHALL EXERCISE EXTREME CAUTION WHEN TAXIING IN DURING\nDOCKING AT AIRPORTS IN VIETNAM AND ADHERE STRICTLY TO THE\nFOLLOWING:\n1. MAINTAIN TAXI-IN SPEED OF 3 KNOTS OR LESS WITHIN 10M TO THE STOP\nLINE.\n2. NOT TO EXCEED 1 KNOT WITHIN 1M TO THE STOP LINE."),
      )?.text,
    ).toBe("Maintain taxi-in speed of 3 knots or less within 10 m to the stop line; not to exceed 1 knot within 1 m to the stop line")
  })

  it("keeps the NOT over a list: procedures not to be used are never read as ones to use", () => {
    expect(asks("DUE TO FRNG ACT, DO NOT USE THE FLT PROCEDURES AS FLW:\n- SID RWY 07L/R: MATGI 7A\n- STAR RWY 07L/R: MATGI 7C")?.text).toMatch(/do not use the flight procedures as following: SID runway 07L\/R: MATGI 7A; STAR/)
  })

  it("passes over what is said to others, to another runway, or only of the paper", () => {
    expect(asks("RWY 04/22 LIMITED DUE TO PAVEMENT DISTRESS\nRMK: - ALL ACFT WIDE BODY SHALL USE FULLY RWY 22 FOR TAKE OFF\n- ALL ACFT MUST FOLLOW YELLOW LINE GUIDANCE", "22")).toEqual({ text: "Follow yellow line guidance", more: 0 })
    expect(asks("CRANE ERECTED. PILOTS SHALL EXERCISE CTN ON RWY 07L.", "25R")).toBeNull()
    expect(asks("NEW CHARTS. FLT CREW SHALL FAMILIARIZE THEMSELVES WITH THE INFO.")).toBeNull()
    expect(asks("RWY RESURFACED TO ENSURE BRAKING. THE SIGNS DO NOT HAVE LGT.")).toBeNull()
  })
})

describe("the airports of the flight, off the packages held (31 Dec 2026)", () => {
  const n = (location: string, text: string, schedule = "", from = "2026-01-01T00:00Z", to: string | null = null): Notam => ({ ...tr552.notams.items[0], key: text, id: "1A1/26", location, category: "AIRPORT", text, schedule, limits: "", fromMs: Date.parse(from), toMs: to ? Date.parse(to) : null })
  const said = (o: { dep?: string; depRunway?: string; arr: string; arrRunway: string; out: string; in: string; date?: string; alternate?: [string, string, string, string] }, ...items: Notam[]) =>
    significantNotams({
      ...tr552,
      flight: { ...tr552.flight, dep: o.dep ?? "WSSS", arr: o.arr, date: o.date ?? "2026-12-20" },
      route: { ...tr552.route, depRunway: o.depRunway ?? "02C", arrRunway: o.arrRunway, schedDep: o.out, schedArr: o.in },
      sid: null,
      star: null,
      alternates: o.alternate ? [{ ...tr552.alternates[0], icao: o.alternate[0], runway: o.alternate[1], approach: o.alternate[2], time: o.alternate[3] }] : [],
      notams: { ...tr552.notams, items },
    } as Briefing).map((s) => [s.severity, s.headline])

  it("gives a slot only to those it is for", () => {
    const slot = n("WMKK", "TRIAL IMPLEMENTATION OF ATFM MEASURE WITH CALCULATED TKOF TIME (CTOT) FOR DEP FM KOTA KINABALU (KK) FIR TO KUALA LUMPUR INTL AP (WMKK).")
    const to = (dep: string) => said({ dep, arr: "WMKK", arrRunway: "32R", out: "01:00", in: "02:15" }, slot)
    expect(to("WSSS")).toEqual([])
    expect(to("WBKK")).toEqual([["caution", "CTOT applies"]])
    expect(said({ arr: "WMKJ", arrRunway: "16", out: "01:00", in: "02:15", alternate: ["WMKK", "32R", "ILS", "0:20"] }, n("WMKK", "CTOT WILL BE ISSUED FOR ALL ARRIVALS."))).toEqual([])
  })

  it("reads an airport's hours against the flight's: Subang's jets, Lombok's night", () => {
    const jets = n("WMSA", "SCHEDULED COMMERCIAL JETS OPERATIONS HOURS ARE BETWEEN 2200 - 1400 ONLY.")
    const at = (out: string, inn: string) => said({ arr: "WMKK", arrRunway: "32R", out, in: inn, alternate: ["WMSA", "15", "RNAV GPS", "0:15"] }, jets)
    expect(at("01:00", "02:15")).toEqual([])
    expect(at("20:40", "21:55")).toEqual([["caution", "Jet operations closed until 2200Z"]])
    expect(at("17:00", "18:15")).toEqual([["stop", "Jet operations closed, opens 2200Z"]])
    // The fuel's hours are not the aerodrome's.
    expect(said({ arr: "WMKK", arrRunway: "32R", out: "17:00", in: "18:15", alternate: ["WMSA", "15", "RNAV GPS", "0:15"] }, n("WMSA", "FUEL OPR HR 2200 - 1400.")).map((x) => x[0])).not.toContain("stop")
    const field = n("WADL", "THE DETAILED INFO RELATED TO TEMPO CHANGES OF OPR HR PUBLISHED IN AIP ARE BLW:\nAD OPR                  2300 - 1300\nATS                     2300 - 1300")
    expect(said({ arr: "WADD", arrRunway: "27", out: "12:25", in: "15:25", alternate: ["WADL", "31", "RNAV GPS", "0:23"] }, field)).toEqual([["stop", "Aerodrome closed, opens 2300Z"]])
  })

  it("says when the runway shut at the ETA opens: Davao, five minutes after TR560 is due", () => {
    const shut = n("RPMD", "RWY 05/23 CLSD DUE WIP (REPAINTING OF RWY MARKINGS).", "NOV 05-12 19-30 DEC 01-06 1800-2100", "2026-11-05T18:00Z", "2026-12-06T21:00Z")
    expect(said({ arr: "RPMD", arrRunway: "05", out: "16:55", in: "20:55", date: "2026-11-27" }, shut)).toEqual([["stop", "Runway 05/23 closed, opens 2100Z · planned"]])
  })

  it("finds the caution given for the runway planned, wherever it stands, and the climb gradient past a crane", () => {
    const crane = n("RPMD", "OBST (TOWER CRANE) ERECTED WITH THE FLW DATA:\nTS-078-24/TC-1    070552.4N          227\nRMK: EXER EXTREME CTN DRG LDG/TKOF RWY 05/23.")
    expect(said({ arr: "RPMD", arrRunway: "05", out: "16:55", in: "20:55" }, crane)).toEqual([["caution", "Crane by runway 05/23 · planned"]])
    const pdg = n("VVTS", "TEMPO CRANE ERECTED. CRANES ASSESSED AS CLOSE-IN OBST FOR SID VOR AND RNP 1 RWY 25L/R. ACFT OPERATOR SHALL CALCULATE PDG FOR TAKING OFF.")
    const off = (depRunway: string) => said({ dep: "VVTS", depRunway, arr: "WSSS", arrRunway: "02L", out: "02:05", in: "04:05" }, pdg)
    expect(off("25R")).toEqual([["note", "Crane off runway 25R · climb gradient"]])
    expect(off("07L")).toEqual([])
  })
})

describe("an airport shut when the flight is now expected there", () => {
  const shut = (text: string, from: string, to: string): Notam => ({ ...tr552.notams.items[0], key: text, id: "1A1/26", location: "VVTS", category: "RUNWAY", text, schedule: "", limits: "", fromMs: Date.parse(from), toMs: Date.parse(to) })
  // Due at Ho Chi Minh City 0745Z on the 25th, on 07L.
  const at = (items: Notam[], runways: string[] = ["07L/25R", "07R/25L"], done = { dep: false, arr: false }) => fieldsShut({ ...tr552, notams: { ...tr552.notams, items } } as Briefing, { VVTS: runways }, done).map((f) => [f.end, f.short, f.atMs === null ? f.text : `${f.text} ${new Date(f.atMs).toISOString().slice(0, 16)}`, f.stop])
  const one = "RWY 07L/25R CLSD DUE WIP."

  it("says so, and whether there is another runway", () => {
    expect(at([shut(one, "2026-11-25T07:00Z", "2026-11-25T09:00Z")])).toEqual([["arr", "07L shut", "Runway 07L/25R closed, opens 2026-11-25T09:00", false]])
    expect(at([shut(one, "2026-11-25T07:00Z", "2026-11-25T09:00Z")], ["07L/25R"])).toEqual([["arr", "07L shut", "Runway 07L/25R closed, opens 2026-11-25T09:00", true]])
    expect(at([shut("AD CLSD DUE WIP.", "2026-11-25T08:10Z", "2026-11-25T12:00Z")])).toEqual([["arr", "AD closing", "Aerodrome closes 2026-11-25T08:10", false]])
  })

  it("says nothing of one open by then, of another runway, or of an end behind", () => {
    expect(at([shut(one, "2026-11-25T05:00Z", "2026-11-25T07:20Z")])).toEqual([])
    expect(at([shut("RWY 07R/25L CLSD DUE WIP.", "2026-11-25T07:00Z", "2026-11-25T09:00Z")])).toEqual([])
    expect(at([shut(one, "2026-11-25T07:00Z", "2026-11-25T09:00Z")], undefined, { dep: true, arr: true })).toEqual([])
  })
})
