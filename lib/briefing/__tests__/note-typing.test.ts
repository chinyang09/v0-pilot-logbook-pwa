import { describe, expect, it } from "vitest"
import { cleanPaste, continueList, passingLines, runwayLabels, withListMark, withRunway } from "@/lib/briefing/note-typing"
import { differsElsewhere } from "@/lib/briefing/runway-notes"
import { frequencyElsewhere } from "@/lib/briefing/frequencies"

/** Type a line break at the caret marked "|" and say what comes of it, caret marked. */
const enter = (marked: string) => {
  const at = marked.indexOf("|")
  const before = marked.replace("|", "")
  const typed = continueList(before, `${before.slice(0, at)}\n${before.slice(at)}`, at + 1)
  return typed && `${typed.text.slice(0, typed.caret)}|${typed.text.slice(typed.caret)}`
}

describe("a list goes on by itself", () => {
  it("numbers and bullets as the line above has them", () => {
    expect(enter("1) DCL via PDC available.|")).toBe("1) DCL via PDC available.\n2) |")
    expect(enter("1. May - Nov (Typhoon)|")).toBe("1. May - Nov (Typhoon)\n2. |")
    expect(enter("- High Terrain 18NM S|")).toBe("- High Terrain 18NM S\n- |")
    expect(enter("9)Bay 7|")).toBe("9)Bay 7\n10) |")
  })
  it("the items under it move up, for as long as they count on", () => {
    expect(enter("1) A|\n2) B\n3) C\nRWY 25")).toBe("1) A\n2) |\n3) B\n4) C\nRWY 25")
    expect(enter("1) A|\n5) B")).toBe("1) A\n2) |\n5) B")
  })
  it("ends on an empty item", () => {
    expect(enter("1) A\n2) |")).toBe("1) A\n|")
    expect(enter("- A\n- |\nB")).toBe("- A\n|\nB")
  })
  it("leaves an ordinary line alone", () => {
    for (const n of ["VMR|", "02: 6A|", "3.5 deg|", "1200m|", "-5C|", "TR 24. A|"]) expect(enter(n), n).toBeNull()
  })
  it("only for a line break that was typed", () => {
    expect(continueList("1) A", "1) A\nB", 6)).toBeNull()
    expect(continueList("1) A", "1) Ab", 5)).toBeNull()
  })
})

describe("a list begun by a tap", () => {
  const tap = (marked: string, kind: "number" | "bullet") => {
    const at = marked.indexOf("|")
    const t = withListMark(marked.replace("|", ""), at, kind)
    return `${t.text.slice(0, t.caret)}|${t.text.slice(t.caret)}`
  }
  it("marks the line the caret is in, counting on from the one above", () => {
    expect(tap("|", "number")).toBe("1. |")
    expect(tap("NADP 1|", "bullet")).toBe("- NADP 1|")
    expect(tap("1) DCL\nNADP| 1", "number")).toBe("1) DCL\n2) NADP| 1")
  })
  it("takes the mark off a line that has one", () => {
    expect(tap("- NADP 1|", "bullet")).toBe("NADP 1|")
    expect(tap("1. A\n2. |B", "number")).toBe("1. A\n|B")
  })
})

describe("a runway's label", () => {
  it("goes on a line of its own, with what was after the caret under it", () => {
    expect(withRunway("", 0, "02")).toEqual({ text: "02: ", caret: 4 })
    expect(withRunway("VMR", 3, "02")).toEqual({ text: "VMR\n02: ", caret: 8 })
    expect(withRunway("VMR\n02: 6A ", 11, "20")).toEqual({ text: "VMR\n02: 6A\n20: ", caret: 15 })
    expect(withRunway("VMR\nFL280", 3, "02")).toEqual({ text: "VMR\n02: \nFL280", caret: 8 })
  })
  it("offers the numbers, then the ends, less those written", () => {
    const wsss = ["02C", "02L", "02R", "20C", "20L", "20R"]
    expect(runwayLabels(wsss, "")).toEqual(["02", "20", ...wsss])
    expect(runwayLabels(wsss, "VMR\n02: 6A")).toEqual(["20", "20C", "20L", "20R"])
    expect(runwayLabels(["07L", "07R", "25L", "25R"], "07L: 5E")).toEqual(["25", "07R", "25L", "25R"])
    expect(runwayLabels(["05", "23"], "")).toEqual(["05", "23"])
  })
  it("falls back on what the airport's other notes name", () => {
    expect(runwayLabels([], "", ["MEX\n18L: 1W\n36R: 1X", undefined])).toEqual(["18", "36", "18L", "36R"])
    expect(runwayLabels([], "")).toEqual([])
  })
})

describe("what is pasted", () => {
  it("loses what cannot be seen, and no word", () => {
    expect(cleanPaste("2. \u2060RWY Centre\u00a0Line   \r\n\u200bExpect\t")).toBe("2. RWY Centre Line\nExpect")
    expect(cleanPaste("👨‍✈️ ok")).toBe("👨‍✈️ ok")
  })
})

describe("a line that may have lapsed", () => {
  const edited = Date.UTC(2026, 10, 23)
  const day = 24 * 3600_000
  const WMKP = "TWY C closed due WIP\nTWY E open\nRWY 04 takeoff surface uneven"
  it("is named after a cycle, not before, and only the passing ones", () => {
    expect(passingLines(WMKP, edited, edited + 27 * day)).toEqual([])
    expect(passingLines(WMKP, edited, edited + 31 * day)).toEqual(["TWY C closed due WIP"])
    expect(passingLines("- DAVAO approach Radars U/S (NOTAM)", edited, edited + 31 * day)).toEqual(["DAVAO approach Radars U/S (NOTAM)"])
    expect(passingLines("D-ATIS Avail\nTemperature inversion", edited, edited + 99 * day)).toEqual([])
    expect(passingLines(WMKP, undefined, edited)).toEqual([])
  })
})

const route = (ref: string, sid: string, at: number, frequencies: { fir: string; wp: string; freq: string }[] = []) => ({ ref, procedures: { sid: { plan: "", sector: sid } }, frequencies, updatedAt: at, createdAt: at })

describe("two of the pilot's notes on one procedure", () => {
  const notes = [route("WSSS-VVTS", "VMR\n02: 6A\n20: 9B", 1), route("WSSS-ZGHA", "VMR\n02: 6A\n20: 9B", 2), route("WSSS-WMKK", "MASBO\n02: 3A\n20: 5B", 3), route("VTCC-WSSS", "VMR\n02: 1Z", 4)]
  it("the one kept the wrong way round is set beside the newest other", () => {
    expect(differsElsewhere(notes, "WSSS-VTCC", "sid", "VMR\n02: 9B\n20: 6A")).toEqual({ route: "WSSS-ZGHA", runways: [{ runway: "02", designator: "6A" }, { runway: "20", designator: "9B" }] })
  })
  it("nothing where they agree, or are about something else", () => {
    expect(differsElsewhere(notes, "WSSS-VTCC", "sid", "VMR\n02: 6A\n20: 9B")).toBeNull()
    expect(differsElsewhere(notes, "WSSS-WIII", "sid", "ANITO\n02: 7A\n20: 8B")).toBeNull()
    expect(differsElsewhere(notes, "WSSS-VTCC", "sid", "VMR, FL280")).toBeNull()
    expect(differsElsewhere(notes, "WSSS-VTCC", "sid", "")).toBeNull()
  })
})

describe("a frequency kept on another route", () => {
  const notes = [route("WSSS-WADD", "", 1, [{ fir: "WSJC", wp: "HOSBA", freq: "134.4" }, { fir: "WMFC", wp: "MOXIB", freq: "" }])]
  it("at the same waypoint into the same FIR", () => {
    expect(frequencyElsewhere(notes, "WSSS-WIII", { wp: "HOSBA", fir: "WSJC" })).toEqual({ route: "WSSS-WADD", freq: "134.4" })
  })
  it("not into another FIR, not a blank one, not this route's own", () => {
    expect(frequencyElsewhere(notes, "WSSS-WIII", { wp: "HOSBA", fir: "WIIF" })).toBeNull()
    expect(frequencyElsewhere(notes, "WSSS-WIII", { wp: "MOXIB", fir: "WMFC" })).toBeNull()
    expect(frequencyElsewhere(notes, "WSSS-WADD", { wp: "HOSBA", fir: "WSJC" })).toBeNull()
  })
})
