import { describe, expect, it } from "vitest"

import { fdpMinutesOf } from "../fdp-calculator"
import { runFDPPipeline } from "../fdp-pipeline"
import { buildDutyTimeline } from "../duty-timeline"
import { createRollingIndex, rollingAt } from "../rolling-at"
import { cancelledDuty, cancelledEntry, canCancel, clockNear, releasedNow, reportedFor } from "@/lib/utils/cancelled-duty"
import { regulationCheckTimes } from "../duty-times"
import type { FlightLog } from "@/types/entities/flight.types"
import type { ScheduleEntry } from "@/types/entities/roster.types"

/**
 * The owner's rulings of 24 Dec 2026: a ground course is duty but not flight
 * duty, and so is the time from the report to the release when the flight is
 * cancelled. Read through the real pipeline.
 */

const at = (iso: string) => Date.parse(`${iso}:00Z`)
const NOW = at("2026-02-20T12:00")

const flight = (id: string, date: string, dep: string, arr: string, out: string, inn: string, over: Partial<FlightLog> = {}): FlightLog =>
  ({
    id, date, flightNumber: id.toUpperCase(), departureIcao: dep, arrivalIcao: arr, departureTimezone: 8, arrivalTimezone: 8,
    scheduledOut: out, scheduledIn: inn, outTime: out, inTime: inn, offTime: "", onTime: "", blockTime: "02:00",
    entryType: "flight", isSimulator: false, deletedAt: null, ...over,
  }) as FlightLog
const ahead = (f: FlightLog): FlightLog => ({ ...f, outTime: "", inTime: "", blockTime: "00:00" })

const entry = (over: Partial<ScheduleEntry>): ScheduleEntry =>
  ({ id: "let3", date: "2026-02-03", timeReference: "UTC", reportTime: "00:00", debriefTime: "05:45", dutyType: "ground", dutyCode: "LET3", dutyDescription: "SEP LET", sectors: [], crew: [], importedAt: 0, ...over }) as ScheduleEntry

const run = (flights: FlightLog[], entries: ScheduleEntry[], now = NOW) => runFDPPipeline(flights, entries, new Map(), now)

describe("a ground course", () => {
  it("counts in full toward the duty limits and is no flight duty period", () => {
    const r = run([], [entry({})], at("2026-02-05T12:00"))
    expect(r.allDutyPeriods).toHaveLength(1)
    const dp = r.allDutyPeriods[0]
    expect([dp.dutyKind, dp.dutyMinutes, dp.maxFdpMinutes, dp.sectorCount]).toEqual(["ground", 345, 0, 0])
    const index = createRollingIndex(buildDutyTimeline(r.allDutyPeriods, new Map()))
    expect(rollingAt(index, "duty14", at("2026-02-05T12:00"))).toBe(345)
    expect(rollingAt(index, "flight28", at("2026-02-05T12:00"))).toBe(0)
  })

  it("is rested before and after", () => {
    // Released 13:45 SGT; the next report, 22:00Z (06:00 SGT), is 15:15 of rest with the night in it.
    const r = run([flight("a", "2026-02-02", "WSSS", "WSSS", "02:00", "04:00"), flight("b", "2026-02-03", "WSSS", "WIII", "23:00", "23:59")], [entry({})])
    const [, course, next] = r.allDutyPeriods
    expect(course.restBefore?.restMinutes).toBe(18 * 60 + 30)
    expect(next.restBefore?.restMinutes).toBe(15 * 60 + 15)
    expect(next.restBefore?.precedingDutyMinutes).toBe(345)
  })

  it("with a flight after it and no rest between is ONE duty, its FDP from the course's report", () => {
    const f = [flight("a", "2026-02-03", "WSSS", "WADD", "08:00", "10:40"), flight("b", "2026-02-03", "WADD", "WSSS", "11:30", "14:10")]
    const alone = run(f, []).allDutyPeriods[0]
    const r = run(f, [entry({})])
    expect(r.allDutyPeriods).toHaveLength(1)
    const dp = r.allDutyPeriods[0]
    expect([dp.id, dp.reportTime, dp.debriefTime, dp.dutyMinutes, dp.sectorCount]).toEqual([alone.id, "00:00", "14:40", 14 * 60 + 40, 2])
    // Entered at 0800 local, not at the flight's 1500: 14:10 on the 13:15 that two sectors have from 0800.
    expect([dp.fdpStartLocal, dp.maxFdpMinutes]).toEqual(["08:00", 13 * 60 + 15])
    expect(fdpMinutesOf(dp)).toBe(14 * 60 + 10)
  })

  it("does not count twice what the logbook has: a simulator or a positioning sector", () => {
    const sim = flight("s", "2026-02-03", "", "", "01:00", "05:00", { entryType: "simulator", isSimulator: true, blockTime: "00:00" })
    const r = run([sim], [entry({ dutyType: "training", dutyCode: "EBT1" })])
    expect(r.allDutyPeriods.map((d) => [d.dutyKind, d.dutyMinutes])).toEqual([["training", 240]])
    // A training day of its own counts; one with no times, or in a local frame, says no hours.
    expect(run([], [entry({ dutyType: "training", dutyCode: "CRM" })]).allDutyPeriods).toHaveLength(1)
    expect(run([], [entry({ reportTime: undefined, debriefTime: undefined }), entry({ timeReference: "LOCAL_BASE" })]).allDutyPeriods).toHaveLength(0)
  })
})

describe("a flight cancelled after the report", () => {
  const out = ahead(flight("tr438", "2026-02-10", "WSSS", "WADD", "02:00", "04:40"))
  const back = ahead(flight("tr439", "2026-02-10", "WADD", "WSSS", "05:30", "08:10"))

  it("is offered from the report, never on a sector that went, is signed or has a tracked time", () => {
    expect(reportedFor(out, at("2026-02-10T00:59"), regulationCheckTimes)).toBe(false)
    expect(reportedFor(out, at("2026-02-10T01:00"), regulationCheckTimes)).toBe(true)
    expect(canCancel(out)).toBe(true)
    expect(canCancel({ ...out, outTime: "02:05" })).toBe(false)
    expect(canCancel({ ...out, isLocked: true })).toBe(false)
    expect(canCancel({ ...out, trackedTimes: { outTime: "02:05" } } as FlightLog)).toBe(false)
  })

  it("leaves a duty from the report to the release, taking the return with it, and no FDP", () => {
    const duty = cancelledDuty([out, back], out, regulationCheckTimes)!
    expect(duty.legs.map((f) => f.id)).toEqual(["tr438", "tr439"])
    expect(new Date(duty.startMs).toISOString().slice(11, 16)).toBe("01:00")
    const e = cancelledEntry(duty.legs, duty.startMs, at("2026-02-10T04:20"), NOW)
    expect([e.date, e.reportTime, e.debriefTime, e.dutyCode, e.dutyDescription]).toEqual(["2026-02-10", "01:00", "04:20", "CNX", "Cancelled TR438 WSSS–WADD, TR439"])
    const r = run([], [{ ...e, id: "x" } as ScheduleEntry])
    expect(r.allDutyPeriods.map((d) => [d.dutyKind, d.dutyMinutes, d.maxFdpMinutes])).toEqual([["ground", 200, 0]])
    // Legal from an hour after the release plus para 3's rest, not from the duty before.
    expect(r.restUntilLegal?.lastDutyMinutes).toBe(200)
  })

  it("on the return only, the duty runs on from the sector flown and its FDP ends where it did", () => {
    const flown = { ...out, outTime: "02:00", inTime: "04:40", blockTime: "02:40" } as FlightLog
    const duty = cancelledDuty([flown, back], back, regulationCheckTimes)!
    expect([duty.after?.id, new Date(duty.startMs).toISOString().slice(11, 16)]).toEqual(["tr438", "04:40"])
    const e = { ...cancelledEntry(duty.legs, duty.startMs, at("2026-02-10T08:00"), NOW), id: "x" } as ScheduleEntry
    expect(e.dutyDescription).toBe("Cancelled TR439 WADD–WSSS")
    const [dp, ...rest] = run([flown], [e]).allDutyPeriods
    expect(rest).toEqual([])
    expect([dp.reportTime, dp.debriefTime, dp.dutyMinutes, dp.fdpEndTime, dp.sectorCount]).toEqual(["01:00", "08:00", 420, "04:40", 1])
  })

  it("reads the clocks on the right day and guesses the release only while it is fresh", () => {
    expect(clockNear("23:50", at("2026-02-10T00:10"))).toBe(at("2026-02-09T23:50"))
    expect(releasedNow(at("2026-02-10T01:00"), at("2026-02-10T03:15"))).toBe(at("2026-02-10T03:15"))
    expect(releasedNow(at("2026-02-10T01:00"), at("2026-02-12T03:15"))).toBeNull()
  })
})
