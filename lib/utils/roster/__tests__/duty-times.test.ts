import { describe, expect, it, vi } from "vitest"
vi.mock("@/lib/db", () => ({}))
import type { FlightLog } from "@/types/entities/flight.types"
import { DEFAULT_DUTY_TIME_DEFAULTS, type DutyTimeDefaults } from "@/types/db/stores.types"
import { changesOf, checkTimesOf, underRegulation } from "@/lib/utils/roster/duty-times"
import { runFDPPipeline } from "@/lib/utils/roster/fdp-pipeline"
import { buildDutyTimeline } from "@/lib/utils/roster/duty-timeline"
import { fdpMinutesOf } from "@/lib/utils/roster/fdp-calculator"

const settings = (p: Partial<DutyTimeDefaults>): DutyTimeDefaults => ({ ...DEFAULT_DUTY_TIME_DEFAULTS, ...p })

describe("the times in force on a date", () => {
  it("is the regulation's hour and half hour when nothing is set", () => {
    expect(checkTimesOf(undefined)("2026-12-24")).toEqual({ report: 60, debrief: 30 })
    expect(checkTimesOf(settings({}))("2026-12-24")).toEqual({ report: 60, debrief: 30 })
  })

  it("changes on its day and not before, whatever order the changes are kept in", () => {
    const on = checkTimesOf(settings({ changes: [{ from: "2027-06-01", report: 90, debrief: 30 }, { from: "2027-01-01", report: 75, debrief: 45 }] }))
    expect(on("2026-12-31").report).toBe(60)
    expect(on("2027-01-01")).toEqual({ report: 75, debrief: 45 })
    expect(on("2027-05-31").report).toBe(75)
    expect(on("2027-06-01")).toEqual({ report: 90, debrief: 30 })
  })

  it("does not take a figure it cannot read", () => {
    const bad = { ...settings({ minutesBeforeOut: NaN }), changes: [{ from: "soon", report: 10, debrief: 1 }] } as DutyTimeDefaults
    expect(changesOf(bad)).toEqual([])
    expect(checkTimesOf(bad)("2027-01-01").report).toBe(60)
  })

  it("says what is short of para 7(2)", () => {
    expect(underRegulation({ report: 60, debrief: 30 })).toBe("")
    expect(underRegulation({ report: 75, debrief: 15 })).toBe("")
    expect(underRegulation({ report: 45, debrief: 60 })).toContain("60 min")
    expect(underRegulation({ report: 60, debrief: 15 })).toContain("90 min")
  })
})

const leg = (id: string, date: string, dep: string, arr: string, out: string, inn: string): FlightLog =>
  ({
    id, date, flightNumber: id, departureIcao: dep, arrivalIcao: arr, departureTimezone: 8, arrivalTimezone: 8,
    scheduledOut: out, scheduledIn: inn, outTime: out, offTime: "", onTime: "", inTime: inn, blockTime: "02:00", flightTime: "02:00",
    additionalCrew: [], approaches: [], syncStatus: "synced", createdAt: 0, updatedAt: 0,
  }) as unknown as FlightLog

describe("a duty takes the times of its own date", () => {
  const flights = [
    leg("A1", "2026-12-20", "WSSS", "WMKP", "02:00", "04:00"),
    leg("A2", "2026-12-20", "WMKP", "WSSS", "05:00", "07:00"),
    leg("B1", "2027-01-10", "WSSS", "WMKP", "02:00", "04:00"),
    leg("B2", "2027-01-10", "WMKP", "WSSS", "05:00", "07:00"),
  ]
  const now = Date.parse("2027-01-12T00:00:00Z")
  const on = checkTimesOf(settings({ changes: [{ from: "2027-01-01", report: 90, debrief: 45 }] }))
  const [before, after] = runFDPPipeline(flights, [], new Map(), now, on).allDutyPeriods

  it("leaves the duty before the change exactly as it was", () => {
    const [plain] = runFDPPipeline(flights, [], new Map(), now).allDutyPeriods
    expect(before).toEqual(plain)
    expect(before).toMatchObject({ reportTime: "01:00", debriefTime: "07:30", dutyMinutes: 390 })
  })

  it("moves the report, the debrief, the duty, the FDP and its table entry after it", () => {
    expect(after).toMatchObject({ reportTime: "00:30", debriefTime: "07:45", dutyMinutes: 435, fdpStartLocal: "08:30", preFlightMin: 90, postFlightMin: 45 })
    expect(fdpMinutesOf(before)).toBe(360)
    expect(fdpMinutesOf(after)).toBe(390)
  })

  it("draws the rostered duty with the same times", () => {
    const [a, b] = buildDutyTimeline([before, after], new Map(flights.map((f) => [f.id, f])))
    expect(a.planned).toEqual({ startMs: a.startMs, endMs: a.endMs })
    expect(b.planned).toEqual({ startMs: b.startMs, endMs: b.endMs })
  })

  it("still puts a stated report first", () => {
    const stated = flights.map((f) => (f.id === "B1" ? { ...f, reportTime: "01:15" } : f))
    expect(runFDPPipeline(stated, [], new Map(), now, on).allDutyPeriods[1].reportTime).toBe("01:15")
  })
})
