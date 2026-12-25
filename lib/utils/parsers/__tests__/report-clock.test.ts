/**
 * Everything stored is UTC, so a crew logbook report in another clock has to
 * be recognised and converted — and one in UTC never touched.
 */
import { describe, expect, it } from "vitest"
import { logbookFrame, rowToUtc, statedFrame, type FrameRow, type FrameWitness } from "../shared/report-clock"

const Z = { SIN: 8, BKK: 7, PEN: 8, CJB: 5.5 } as Record<string, number>
/** Real sectors in UTC: Bangkok and back, Penang and back, Coimbatore over midnight UTC. */
const UTC_ROWS: [string, string, string, string, string, string][] = [
  ["2026-04-02", "SIN", "04:49", "BKK", "07:22", "02:33"],
  ["2026-04-02", "BKK", "08:24", "SIN", "10:56", "02:32"],
  ["2026-04-03", "SIN", "13:02", "CJB", "17:13", "04:11"],
  ["2026-04-04", "CJB", "18:20", "SIN", "22:31", "04:11"],
  ["2026-04-06", "SIN", "23:10", "PEN", "00:31", "01:21"],
  ["2026-04-07", "PEN", "01:15", "SIN", "02:40", "01:25"],
]
const shift = (date: string, t: string, h: number) => {
  const d = new Date(Date.parse(`${date}T${t}:00Z`) + h * 3_600_000).toISOString()
  return [d.slice(0, 10), d.slice(11, 16)] as const
}
/** The same report printed in another clock; its date is that clock's day of OUT. */
const printed = (frame: "UTC" | "LOCAL_BASE" | "LOCAL_STATION"): FrameRow[] =>
  UTC_ROWS.map(([date, dep, out, arr, inn, blockT]) => {
    const [d, a] = frame === "UTC" ? [0, 0] : frame === "LOCAL_BASE" ? [8, 8] : [Z[dep], Z[arr]]
    const [day, outT] = shift(date, out, d)
    return { date: day, outT, inT: shift(date, inn, a)[1], blockT, dep, arr, depOffset: Z[dep], arrOffset: Z[arr] }
  })
const logged: FrameWitness[] = UTC_ROWS.map(([date, dep, out, arr]) => ({ date, outTime: out, departureIata: dep, arrivalIata: arr }))

describe("which clock a crew logbook report is in", () => {
  it("leaves one in UTC alone, logged before or not", () => {
    expect(logbookFrame("", printed("UTC"), []).frame).toBe("UTC")
    expect(logbookFrame("", printed("UTC"), logged)).toEqual({ frame: "UTC", evidence: "" })
  })

  it("knows station time by its block times, with nothing logged", () => {
    expect(logbookFrame("", printed("LOCAL_STATION"), []).frame).toBe("LOCAL_STATION")
  })

  it("knows the base's clock by the flights already logged, since its blocks add up", () => {
    expect(logbookFrame("", printed("LOCAL_BASE"), logged).frame).toBe("LOCAL_BASE")
    expect(logbookFrame("", printed("LOCAL_BASE"), []).frame).toBe("UTC")
  })

  it("does not turn a whole report on one or two flights", () => {
    expect(logbookFrame("", printed("LOCAL_BASE").slice(0, 2), logged).frame).toBe("UTC")
    expect(logbookFrame("", printed("LOCAL_STATION").slice(0, 2), []).frame).toBe("UTC")
  })

  it("takes the report's word where it says", () => {
    expect(statedFrame("01/04/2026 - 30/04/2026 (All times in Local Base)")).toBe("LOCAL_BASE")
    expect(statedFrame("Crew Logbook Report")).toBeNull()
    expect(logbookFrame("(All times in Local Station)", printed("LOCAL_STATION").slice(0, 1), []).frame).toBe("LOCAL_STATION")
  })

  for (const frame of ["UTC", "LOCAL_BASE", "LOCAL_STATION"] as const) {
    it(`stores the same UTC dates and times from ${frame}`, () => {
      const stored = printed(frame).map((r) => rowToUtc(r, frame, { dep: r.depOffset, arr: r.arrOffset }))
      expect(stored).toEqual(UTC_ROWS.map(([date, , outT, , inT]) => ({ date, outT, inT })))
    })
  }
})
