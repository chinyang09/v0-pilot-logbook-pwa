/**
 * A new roster is read for what it no longer says, not only for what it adds:
 * a withdrawn standby goes, an older report puts nothing back, a duty of the
 * pilot's own stays, and every changed day can be said.
 */
import { describe, expect, it } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import type { ScheduleEntry } from "@/types/entities/roster.types"
import {
  dutyDay,
  isWithdrawnFlight,
  planRosterDuties,
  rosterByDay,
  rosterChanges,
  speaksFor,
  type ReportDays, markSuperseded, newestScheduleReport } from "../roster-diff"

const REPORT: ReportDays = {
  range: { start: "2026-12-01", end: "2026-12-31" },
  offsetMin: 480,
  read: ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-24", "2026-12-26"],
  unread: ["2026-12-25"],
  flown: ["2026-12-22"],
}
const NEW = Date.UTC(2026, 11, 19)
const OLD = Date.UTC(2026, 10, 28)

const entry = (date: string, dutyCode: string, over: Partial<ScheduleEntry> = {}): ScheduleEntry =>
  ({
    id: `duty:${date}:${dutyCode}`,
    date,
    timeReference: "UTC",
    dutyType: dutyCode === "LOFF" ? "off" : dutyCode === "CSL" ? "leave" : "standby",
    dutyCode,
    sectors: [],
    crew: [],
    importedAt: OLD,
    createdAt: OLD,
    updatedAt: OLD,
    reportAt: OLD,
    syncStatus: "synced",
    ...over,
  }) as ScheduleEntry

const flight = (over: Partial<FlightLog>): FlightLog =>
  ({
    id: "f",
    date: "2026-12-24",
    flightNumber: "TR602",
    departureIcao: "WSSS",
    arrivalIcao: "WIII",
    scheduledOut: "04:00",
    scheduledIn: "05:50",
    outTime: "",
    inTime: "",
    entryType: "flight",
    scheduleReportAt: OLD,
    ...over,
  }) as FlightLog

const duty = (date: string, dutyCode: string, startTime?: string) => ({
  date,
  dutyCode,
  dutyType: (dutyCode === "LOFF" ? "off" : "standby") as "off" | "standby",
  startTime,
})

describe("the days a report speaks for", () => {
  it("a day it read, and the day a flight duty spills into; never one it could not read", () => {
    expect(speaksFor(REPORT, "2026-12-21")).toBe(true)
    expect(speaksFor(REPORT, "2026-12-23")).toBe(true)
    expect(speaksFor(REPORT, "2026-12-25")).toBe(false)
    expect(speaksFor(REPORT, "2026-12-27")).toBe(false)
    expect(speaksFor(REPORT, "2027-01-01")).toBe(false)
  })

  it("a 0600 standby at base is that day's, though it starts the evening before in UTC", () => {
    expect(dutyDay(entry("2026-12-20", "SBYC", { reportTime: "22:00" }), 480)).toBe("2026-12-21")
    expect(dutyDay(entry("2026-12-20", "LOFF", { reportTime: "22:00" }), 480)).toBe("2026-12-20")
  })
})

describe("planRosterDuties", () => {
  const plan = (entries: ScheduleEntry[], duties = [duty("2026-12-21", "LOFF")], over = {}) =>
    planRosterDuties({ report: REPORT, generatedAt: NEW, duties, entries, flights: [], ...over })

  it("withdraws a standby that became a day off", () => {
    const sby = entry("2026-12-20", "SBYC", { reportTime: "22:00" })
    const p = plan([sby, entry("2026-12-21", "LOFF")])
    expect(p.withdraw).toEqual([sby])
    expect(p.write).toHaveLength(1)
  })

  it("leaves what the pilot added, or changed by hand since", () => {
    expect(plan([entry("2026-12-21", "SBYE", { id: "9b1c", reportAt: undefined })]).withdraw).toEqual([])
    expect(plan([entry("2026-12-21", "SBYE", { updatedAt: OLD + 3_600_000 })]).withdraw).toEqual([])
  })

  it("leaves a day it could not read, one outside its range, and one already binned", () => {
    expect(plan([entry("2026-12-25", "SBYE"), entry("2027-01-02", "SBYE"), entry("2026-12-21", "SBYE", { deletedAt: 1 })]).withdraw).toEqual([])
  })

  it("nor over a duty imported since, from before reports were stamped on them", () => {
    const EARLIER = Date.UTC(2026, 10, 18)
    const held = [entry("2026-12-21", "CSL", { reportAt: undefined }), entry("2026-12-20", "SBYC", { reportAt: undefined, importedAt: EARLIER - 1, updatedAt: EARLIER - 1 })]
    const at = (generatedAt: number) => planRosterDuties({ report: REPORT, generatedAt, duties: [], entries: held, flights: [] }).withdraw.map((e) => e.dutyCode)
    expect(at(EARLIER)).toEqual(["SBYC"])
    expect(at(NEW).sort()).toEqual(["CSL", "SBYC"])
  })

  it("an older report neither puts back nor takes away on a day a newer one has read", () => {
    const now = [entry("2026-12-21", "LOFF", { reportAt: NEW }), entry("2026-12-21", "SBYE", { reportAt: NEW, deletedAt: NEW })]
    const p = plan(now, [duty("2026-12-21", "SBYE", "04:00"), duty("2026-12-22", "SBYE", "04:00")], { generatedAt: OLD })
    expect(p.withdraw).toEqual([])
    expect(p.write.map((d) => d.date)).toEqual(["2026-12-22"])
  })

  it("nor on a day a newer one has a flight", () => {
    const p = plan([], [duty("2026-12-24", "SBYE", "04:00")], { generatedAt: OLD, flights: [flight({ scheduleReportAt: NEW })] })
    expect(p.write).toEqual([])
  })

  it("a report with no date of its own withdraws nothing", () => {
    const p = plan([entry("2026-12-21", "SBYE")], undefined, { generatedAt: null })
    expect(p.withdraw).toEqual([])
  })
})

describe("isWithdrawnFlight", () => {
  const today = "2026-12-20"
  it("a flight ahead that an earlier report rostered", () => {
    expect(isWithdrawnFlight(flight({}), REPORT, NEW, today)).toBe(true)
  })
  it("never one flown, signed, past, added by hand, or from a newer report", () => {
    for (const over of [
      { outTime: "04:02" },
      { isLocked: true },
      { date: "2026-12-19" },
      { scheduleReportAt: undefined },
      { scheduleReportAt: NEW + 1 },
      { date: "2026-12-25" },
    ])
      expect(isWithdrawnFlight(flight(over), REPORT, NEW, today)).toBe(false)
  })
})

describe("rosterChanges", () => {
  const by = (flights: FlightLog[], entries: ScheduleEntry[]) => rosterByDay(flights, entries, REPORT)

  it("says what stood there, what does now, and what moved", () => {
    const before = by([flight({})], [entry("2026-12-20", "LOFF"), entry("2026-12-21", "SBYE", { reportTime: "04:00", debriefTime: "15:59" })])
    const after = by([flight({ scheduledOut: "06:00", scheduledIn: "07:50" })], [entry("2026-12-20", "LOFF"), entry("2026-12-21", "CSL")])
    expect(rosterChanges(before, after)).toEqual([
      { day: "2026-12-21", gone: [expect.objectContaining({ label: "SBYE" })], added: [expect.objectContaining({ label: "CSL" })], moved: [] },
      {
        day: "2026-12-24",
        gone: [],
        added: [],
        moved: [
          {
            from: expect.objectContaining({ label: "TR602 WSSS–WIII", startMs: Date.UTC(2026, 11, 24, 4) }),
            to: expect.objectContaining({ startMs: Date.UTC(2026, 11, 24, 6) }),
          },
        ],
      },
    ])
  })

  it("a flown sector's times are its record, not a roster change", () => {
    const before = by([flight({})], [])
    const after = by([flight({ scheduledOut: "04:05", outTime: "04:10", inTime: "06:00" })], [])
    expect(rosterChanges(before, after)).toEqual([])
  })

  it("a new month is a new roster, not a list of changes", () => {
    expect(rosterChanges(by([], []), by([flight({})], [entry("2026-12-20", "LOFF")]))).toEqual([])
    expect(rosterChanges(by([], [entry("2026-12-20", "LOFF")]), by([flight({})], [entry("2026-12-20", "LOFF")]))).toEqual([])
  })
})

describe("an older roster read again", () => {
  const OCT7 = Date.parse("2026-10-07T00:00:00Z")
  const OCT16 = Date.parse("2026-10-16T09:00:00Z")
  const swapped = { id: "f", date: "2026-10-16", scheduledOut: "07:25", scheduleReportAt: OCT16 } as unknown as FlightLog
  const sector = { date: "2026-10-16", scheduledOut: "10:10", scheduledIn: "15:05" }
  const held = { entries: [], flights: [swapped], report: { offsetMin: 480 }, generatedAt: OCT7 }

  it("marks a flight still ahead on a day a newer one has changed, never one it says was flown", () => {
    expect(markSuperseded([sector], held)[0].superseded).toBe(true)
    expect(markSuperseded([{ ...sector, actualOut: "10:12" }], held)[0]).not.toHaveProperty("superseded")
    expect(markSuperseded([{ ...sector, date: "2026-10-20" }], held)[0]).not.toHaveProperty("superseded")
    expect(markSuperseded([sector], { ...held, generatedAt: OCT16 + 1 })[0]).not.toHaveProperty("superseded")
  })
  it("the way back goes with the way out, past midnight at home", () => {
    const back = { date: "2026-10-16", scheduledOut: "16:05", scheduledIn: "20:40" }
    const next = { date: "2026-10-17", scheduledOut: "22:00", scheduledIn: "23:30" }
    expect(markSuperseded([sector, back, next], held).map((s) => !!s.superseded)).toEqual([true, true, false])
  })
  it("knows the newest report from what every device synced, not from this one's memory", () => {
    expect(newestScheduleReport([], [swapped])).toBe(OCT16)
    expect(newestScheduleReport([], [])).toBe(0)
  })
})
