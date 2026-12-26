import { describe, expect, it } from "vitest"
import { cleanPaste, passingLines, runwayLabels } from "@/lib/briefing/note-typing"
import { differsElsewhere } from "@/lib/briefing/runway-notes"
import { frequencyElsewhere } from "@/lib/briefing/frequencies"

describe("a runway's label", () => {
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
