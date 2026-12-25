import { describe, expect, it } from "vitest"
import { atFrequencies, lineFor, noteLayout } from "@/lib/briefing/note-layout"

/** Notes as the owner typed them (production, Dec 2026). */
const SGN_OUT = "Pushback face E/W,\n07R: V, S6, S, S10\n25L: V, S3, S, S1 (9-15)\n             S5,S,S1 (17-32)"
const CGK_SID = "DOLTA\n07L: 2A / 25R: 2D\nFL280"
const CGK_IN = "STAND G12-14\n06:                      \n24: M7, N7M\n25L:\n25R:  N6, NP2"
const WADD = "1. On arrival, Crossing High Mountain Ridges\n2. \u2060RWY Centre Line Lights not available"
const RPMD = "\n- ATIS received late (~115nm)\n- DAVAO approach Radars U/S (NOTAM)\n\n- Dep Clr >15m before PB\n\u200b- DEP CLR: “LATIA W10A”"
const KUL_IN = "Stand: P1, P3\n15: Y6/Y7, Z, U4/U3             33: Y5, Y, Z2, U4"
const KUL_APP = "AL RWY: ILS / RNP Y / RNP X\n14L / 32R\n15 / 33"
const ALL = [SGN_OUT, CGK_SID, CGK_IN, WADD, RPMD, KUL_IN, KUL_APP, "VMR\n02: 6A\n20: 9B", "MOXUN1D 6000' \n(dct ATETI after airborne)", ""]
const read = (n: string) => noteLayout(n).map((l) => `${l.gap ? "¶" : ""}${l.mark ? `[${l.mark}] ` : ""}${l.text.replace(/\s+/g, " ")}`)

describe("a note laid out to read", () => {
  it("sets each runway on its own line, with what is under it", () => {
    expect(read(SGN_OUT)).toEqual(["Pushback face E/W,", "[07R] V, S6, S, S10", "[25L] V, S3, S, S1 (9-15)", "S5,S,S1 (17-32)"])
    expect(read(CGK_SID)).toEqual(["DOLTA", "[07L] 2A", "[25R] 2D", "FL280"])
    expect(read(KUL_IN)).toEqual(["Stand: P1, P3", "[15] Y6/Y7, Z, U4/U3", "[33] Y5, Y, Z2, U4"])
  })
  it("keeps a runway with nothing written, and leaves a list of runways as words", () => {
    expect(read(CGK_IN)).toEqual(["STAND G12-14", "[06] ", "[24] M7, N7M", "[25L] ", "[25R] N6, NP2"])
    expect(read(KUL_APP)).toEqual(["AL RWY: ILS / RNP Y / RNP X", "14L / 32R", "15 / 33"])
  })
  it("hangs lists, characters nobody can see aside, and keeps the breaks between", () => {
    expect(read(WADD)).toEqual(["[1] On arrival, Crossing High Mountain Ridges", "[2] RWY Centre Line Lights not available"])
    expect(read(RPMD)).toEqual(["[•] ATIS received late (~115nm)", "[•] DAVAO approach Radars U/S (NOTAM)", "¶[•] Dep Clr >15m before PB", "[•] DEP CLR: “LATIA W10A”"])
  })
  it("every piece is where it says it is in the note, and no word is lost", () => {
    for (const n of ALL) {
      const lines = noteLayout(n)
      for (const l of lines) expect(n.slice(l.at, l.at + l.text.length)).toBe(l.text)
      let bare = n
      for (const l of [...lines].reverse()) bare = bare.slice(0, l.at) + bare.slice(l.at + l.text.length)
      expect(bare.replace(/(?:0[1-9]|[12]\d|3[0-6])[LRC]?\s*:|\d[.)]|[-/\s\u200b\u2060]/g, ""), n).toBe("")
    }
  })
  it("names the subject of a line, not every dash", () => {
    const subject = (n: string) => noteLayout(n).map((l) => l.text.slice(0, l.subject))
    expect(subject("Terrain - NW @ 2723ft\nRWY 22 - VOR or RNAV\nDEP Freq: 135.25\n- Terrain: High E of A/P")).toEqual(["Terrain", "RWY 22", "DEP Freq", "Terrain"])
    expect(subject("1. May - Nov (Typhoon)")).toEqual([""])
    expect(subject("Taxi lines Faint\n30mins additional fuel - less\nVMR\nUnreliable glideslope\n4. 30mins fuel - RA")).toEqual(["", "", "", "", ""])
  })
  it("lights the runway asked for, and nothing where the note does not speak of it", () => {
    const whose = (r: string | null) => noteLayout(SGN_OUT).map((l) => lineFor(l, SGN_OUT, r))
    expect(whose("25L")).toEqual([null, "other", "mine", "mine"])
    expect(whose("16")).toEqual([null, null, null, null])
    expect(whose(null)).toEqual([null, null, null, null])
  })
  it("finds the frequencies", () => {
    expect(atFrequencies("Terminal 3. Apron Freq 121.9, then 119.75.")).toEqual(["Terminal 3. Apron Freq ", "121.9", ", then ", "119.75", "."])
    expect(atFrequencies("64,864kg at 7.4% to FL130")).toHaveLength(1)
  })
})
