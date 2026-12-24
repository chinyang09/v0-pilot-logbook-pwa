import { describe, expect, it } from "vitest"
import { addForRunway, isRunway, noteForRunway, noteFromAnotherRoute, noteParts, noteRunways, saysRunway, staleProcedure } from "@/lib/briefing/runway-notes"

/** Notes as the owner wrote them (production, Dec 2026) — spacing and all. */
const VMR = "VMR\n02: 6A\n20: 9B"
const CGK_SID = "DOLTA\n07L: 2A / 25R: 2D\nFL280"
const CGK_STAR = "BUNIK\n24:2M / 07R: 2F\n25R: 2H"
const CGK_IN = "STAND G12-14\n06:                                              \n24: M7, N7M, N7, NP2, NC4                                              \n07R: S4, SP2, EC1, NP1, NC4\n25L:\n07L: N4, NC4, NP1, NC3\n25R:  N6, NP2, NC4"
const SGN_OUT = "Pushback face E/W,\n07R: V, S6, S, S10\n25L: V, S3, S, S1 (9-15)\n             S5,S,S1 (17-32)"
const KUL_STAR = "GUPTA 1H\n15: Dir KK899\n33: Dir BEGIN, desc 2500'\nGUPTA 1G\n14L: Dir EGURI then KK895\n"
const KUL_IN = "Stand: P1, P3, P5, P7, P9\n15: Y6/Y7, Z, U4/U3             33: Y5, Y, Z2, U4\n14L: A6, A, B8, F, C1, x 14R, P1, P, U3"
const CNX_OUT = "Pushback face N/S\n18:​ P6, P, A\n36: P5, P, H /G/ F"
const CGK_APP = "06: RNP\nAll others: ILS/RNP\n24 or 07R (primary)\n07L, 25R, 25L (rare)"

describe("a note's runways", () => {
  it("cuts the note without losing a character", () => {
    for (const n of [VMR, CGK_SID, CGK_STAR, CGK_IN, SGN_OUT, KUL_STAR, KUL_IN, CNX_OUT, CGK_APP, "", "\n\n", "02: 1A"]) expect(noteParts(n).map((p) => p.text).join("")).toBe(n)
  })
  it("names them, a bare number giving way to the same end said exactly", () => {
    expect(noteRunways([VMR])).toEqual(["02", "20"])
    expect(noteRunways([CGK_SID, CGK_STAR, CGK_IN])).toEqual(["06", "07L", "07R", "24", "25L", "25R"])
    expect(noteRunways(["02: 1A", "02L: 1B", undefined])).toEqual(["02L"])
  })
  it("does not take a frequency, a time or a level for a runway", () => {
    for (const n of ["Freq 121.85: apron", "CTOT 10:15", "DEP Freq: 135.25", "Slot 0210: hold", "1:20: turn", "Stand 402: remote", "00: x", "37: x"]) expect(noteRunways([n]), n).toEqual([])
  })
  it("02 is any of 02L, 02C and 02R; 02L is not 02R", () => {
    expect(isRunway("02", "02L")).toBe(true)
    expect(isRunway("02L", "02")).toBe(true)
    expect(isRunway("02L", "02R")).toBe(false)
    expect(isRunway("20", "02L")).toBe(false)
  })
})

describe("the note for one runway", () => {
  it("reads the line over it and its own", () => {
    expect(noteForRunway(VMR, "02L")).toBe("VMR · 6A")
    expect(noteForRunway(VMR, "20C")).toBe("VMR · 9B")
    expect(noteForRunway(CGK_SID, "25R")).toBe("DOLTA · 2D · FL280")
    expect(noteForRunway(CGK_SID, "07L")).toBe("DOLTA · 2A · FL280")
    expect(noteForRunway(CGK_STAR, "24")).toBe("BUNIK · 2M")
    expect(noteForRunway(CNX_OUT, "18")).toBe("Pushback face N/S · P6, P, A")
    expect(noteForRunway(KUL_IN, "33")).toBe("Stand: P1, P3, P5, P7, P9 · Y5, Y, Z2, U4")
  })
  it("keeps an indented line with the runway it is under", () => {
    expect(noteForRunway(SGN_OUT, "25L")).toBe("Pushback face E/W, V, S3, S, S1 (9-15) S5,S,S1 (17-32)")
  })
  it("runs on past a line that stops at a comma", () => {
    expect(noteForRunway("Pushback face S\nA, A1, B,\n18R: B9\n36L: B1", "36L")).toBe("Pushback face S · A, A1, B, B1")
  })
  it("leaves out the heading of the runways that are not this one", () => {
    expect(noteForRunway(KUL_STAR, "14L")).toBe("GUPTA 1G · Dir EGURI then KK895")
    expect(noteForRunway(KUL_STAR, "15")).toBe("GUPTA 1H · Dir KK899")
  })
  it("says nothing for a runway not written about, or written about with nothing", () => {
    expect(noteForRunway(VMR, "16")).toBeNull()
    expect(noteForRunway(CGK_IN, "25L")).toBeNull()
    expect(saysRunway(CGK_IN, "06")).toBe(false)
    expect(noteForRunway("", "02L")).toBe("")
  })
  it("a note with no runways is every runway's", () => {
    expect(noteForRunway("NUFFA dct MABAL arrival", "02L")).toBe("NUFFA dct MABAL arrival")
  })
})

describe("a designator the OFP no longer plans", () => {
  it("is said, for the runway planned", () => {
    expect(staleProcedure(VMR, "02C", "VMR6A")).toBeNull()
    expect(staleProcedure(VMR, "20C", "VMR6A")).toBe("VMR6A")
    expect(staleProcedure("VMR\n02: 9B\n20: 6A", "02C", "VMR6A")).toBe("VMR6A")
    expect(staleProcedure("MOXUN1A", "25", "MOXUN1A")).toBeNull()
    expect(staleProcedure("MOXUN1A", "25", "MOXUN1B")).toBe("MOXUN1B")
    expect(staleProcedure("MOXUN1D 6000' \n(dct ATETI after airborne)", "25", "MOXUN1D")).toBeNull()
    expect(staleProcedure("LINAO\n05: 2R\n23: 2P", "05", "LINAO2R")).toBeNull()
  })
  it("is not guessed where the note is about another procedure, another runway, or has no designator", () => {
    expect(staleProcedure(VMR, "02C", "ANITO7A")).toBeNull()
    expect(staleProcedure(VMR, "16", "VMR6A")).toBeNull()
    expect(staleProcedure("VMR as filed", "02C", "VMR6A")).toBeNull()
    expect(staleProcedure(VMR, "02C", undefined)).toBeNull()
    expect(staleProcedure(VMR, "02C", "RADAR VECTORS")).toBeNull()
  })
})

describe("the same procedure noted for another route", () => {
  const n = (ref: string, sid: string, star: string, updatedAt: number) => ({ ref, updatedAt, createdAt: 1, procedures: { sid: { plan: "", sector: sid }, star: { plan: "", sector: star } } })
  const notes = [n("WSSS-VTCC", "VMR\n02: 9B\n20: 6A", "MARNI", 10), n("WSSS-VVTS", VMR, "ANBOV\n07L: 5E", 20), n("WSSS-WADD", "", "KOLTA", 90), n("VVTS-WSSS", "NIXIV", "ELALO\n02: 1A\n20: 1B", 30)]
  it("is the newest that names its fix, from the same airport", () => {
    expect(noteFromAnotherRoute(notes, "WSSS-ZLXY", "sid", "VMR6A")).toEqual({ route: "WSSS-VVTS", text: VMR })
    expect(noteFromAnotherRoute(notes, "ZLXY-WSSS", "star", "ELALO1A")?.route).toBe("VVTS-WSSS")
  })
  it("is nothing for another airport's, another fix, the route's own, or no plan", () => {
    expect(noteFromAnotherRoute(notes, "WMKK-WIII", "sid", "VMR6A")).toBeNull()
    expect(noteFromAnotherRoute(notes, "WSSS-WIII", "sid", "ANITO7A")).toBeNull()
    expect(noteFromAnotherRoute(notes.slice(1, 2), "WSSS-VVTS", "sid", "VMR6A")).toBeNull()
    expect(noteFromAnotherRoute(notes, "WSSS-ZLXY", "sid", undefined)).toBeNull()
  })
})

describe("the runway the OFP plans and the note lacks", () => {
  const add = (note: string, rwy: string, plan: string | undefined, others?: string[]) => addForRunway(note, rwy, plan, others)
  it("is offered as the pilot writes one, over what is everybody's", () => {
    expect(add("RUSBU\n14R: 1B 6000'\n15: 1C 5000' (4000)\n33: 1F 4000’\nDEP Freq: 135.25", "32L", "RUSBU1E")).toEqual({
      line: "32L: 1E",
      text: "RUSBU\n14R: 1B 6000'\n15: 1C 5000' (4000)\n33: 1F 4000’\n32L: 1E\nDEP Freq: 135.25",
    })
    expect(add(CGK_SID, "25L", "DOLTA2C")?.text).toBe("DOLTA\n07L: 2A / 25R: 2D\n25L: 2C\nFL280")
  })
  it("starts an empty note, with Changi's runways as the other notes write them", () => {
    expect(add("", "02C", "IDBUD1A", [VMR, "TOMAN\n02: 3A\n20: 5B"])).toEqual({ line: "IDBUD 02: 1A", text: "IDBUD\n02: 1A" })
    expect(add(" \n", "18L", "MEX1W")).toEqual({ line: "MEX 18L: 1W", text: "MEX\n18L: 1W" })
  })
  it("is not offered where the note speaks of it, of another procedure, of every runway, or names it already", () => {
    expect(add(VMR, "02C", "VMR6A")).toBeNull()
    expect(add(VMR, "02C", "VMR6B")).toBeNull()
    expect(add("BUNIK\n25R: 2H", "25L", "ESALA1A")).toBeNull()
    expect(add("MOXUN1D 6000'", "07", "MOXUN1E")).toBeNull()
    expect(add(KUL_STAR, "32L", "GUPTA1G")).toBeNull()
    expect(add("", "25L", "DCT")).toBeNull()
    expect(add("", "25L", undefined)).toBeNull()
  })
})
