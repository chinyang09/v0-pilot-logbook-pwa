import { describe, expect, it } from "vitest"

import { discretionHolder, discretionOf, discretionReport, isCovered, withDiscretion } from "../discretion"
import { runFDPPipeline } from "../fdp-pipeline"
import { buildDutyTimeline, withRunningDuties } from "../duty-timeline"
import { fdpMinutesOf } from "../fdp-calculator"
import { deriveDutyStatus } from "@/lib/utils/dashboard/duty-status"
import { buildPlannedDuties } from "@/lib/utils/dashboard/planned-duties"
import type { DiscretionNote, FlightLog } from "@/types/entities/flight.types"

/**
 * The owner's 23 Dec 26: TR124 / TR125 to Changsha and back, reported 0915Z,
 * the slot late, last on blocks 2134Z — an FDP of 12:19 where two sectors at
 * that report allow 12:15. Four minutes over, on the commander's discretion,
 * and the app could only call it a breach.
 */
const row = (over: Partial<FlightLog> & { id: string }): FlightLog =>
  ({
    date: "2026-12-23",
    aircraftReg: "9V-NCA",
    aircraftType: "A21N",
    departureTimezone: 8,
    arrivalTimezone: 8,
    outTime: "",
    offTime: "",
    onTime: "",
    inTime: "",
    blockTime: "00:00",
    entryType: "flight",
    isSimulator: false,
    deletedAt: null,
    ...over,
  }) as FlightLog

const tr124 = row({ id: "tr124", flightNumber: "TR124", departureIcao: "WSSS", arrivalIcao: "ZGHA", reportTime: "09:15", scheduledOut: "10:15", scheduledIn: "14:46", outTime: "11:09", inTime: "15:59", blockTime: "04:50" })
const tr125 = row({ id: "tr125", flightNumber: "TR125", departureIcao: "ZGHA", arrivalIcao: "WSSS", scheduledOut: "16:05", scheduledIn: "20:50", outTime: "17:07", inTime: "21:34", blockTime: "04:27" })
const note: DiscretionNote = { reason: "ATC or slot delay", at: 1 }
const after = Date.parse("2026-12-24T05:00:00Z")

const blockOf = (flights: FlightLog[], now = after) => {
  const { allDutyPeriods } = runFDPPipeline(flights, [], new Map(), now)
  const [b] = withRunningDuties(buildDutyTimeline(allDutyPeriods, new Map(flights.map((f) => [f.id, f]))), now)
  return { b, dp: allDutyPeriods[0] }
}

describe("an FDP extended on the commander's discretion", () => {
  it("is a breach until it is recorded", () => {
    const { b, dp } = blockOf([tr124, tr125])
    expect(fdpMinutesOf(dp)).toBe(12 * 60 + 19)
    expect(b.maxFdpMinutes).toBe(12 * 60 + 15)
    expect(b.limit).toBe("over")
    expect(b.extended).toBeUndefined()
  })

  it("recorded on any of its flights, it is an extension", () => {
    for (const flights of [[tr124, { ...tr125, discretion: { fdp: note } }], [{ ...tr124, discretion: { fdp: note } }, tr125]]) {
      const { b } = blockOf(flights)
      expect(b.extended).toBe(true)
      expect(b.discretion?.fdp?.reason).toBe("ATC or slot delay")
      // The figures stay what they are: nothing is taken off the FDP.
      expect(b.limit).toBe("over")
      expect(b.fdpMinutes).toBe(12 * 60 + 19)
    }
  })

  it("covers 3 hours and no more", () => {
    expect(isCovered(note, 180, "fdp")).toBe(true)
    expect(isCovered(note, 181, "fdp")).toBe(false)
    expect(isCovered(note, 0, "fdp")).toBe(false)
    expect(isCovered(undefined, 4, "fdp")).toBe(false)
    const late = { ...tr125, inTime: "00:40", discretion: { fdp: note } }
    expect(blockOf([tr124, late]).b.extended).toBeUndefined()
  })

  it("in the air: past the maximum with it recorded, the duty is extended, not exceeded", () => {
    const now = Date.parse("2026-12-23T21:40:00Z")
    const status = (d?: FlightLog["discretion"]) => {
      const flights = [tr124, { ...tr125, inTime: "", blockTime: "00:00", discretion: d }]
      const { allDutyPeriods } = runFDPPipeline(flights, [], new Map(), now)
      return deriveDutyStatus(allDutyPeriods, new Date(now), null, new Map([["tr124", Date.parse("2026-12-23T15:59:00Z")]]), buildPlannedDuties(flights)).active
    }
    expect(status()).toMatchObject({ exceeded: true, extended: undefined })
    expect(status({ fdp: note })).toMatchObject({ exceeded: true, extended: true })
  })
})

describe("a rest reduced on the commander's discretion", () => {
  // Off blocks 1230Z; the next report 2200Z: nine and a half hours before a duty that needs twelve is past the 2:00 — and 10:30 is not.
  const first = row({ id: "a", date: "2026-12-10", flightNumber: "TR1", departureIcao: "WSSS", arrivalIcao: "WMKK", scheduledOut: "02:00", scheduledIn: "03:00", outTime: "02:00", inTime: "03:00", blockTime: "01:00" })
  const next = (out: string, d?: FlightLog["discretion"]) => row({ id: "b", date: "2026-12-10", flightNumber: "TR2", departureIcao: "WSSS", arrivalIcao: "WMKK", scheduledOut: out, scheduledIn: "18:00", outTime: out, inTime: "18:00", blockTime: "01:00", discretion: d })
  const rest = (out: string, d?: FlightLog["discretion"]) => {
    const flights = [first, next(out, d)]
    const { allDutyPeriods } = runFDPPipeline(flights, [], new Map(), Date.parse("2026-12-12T00:00:00Z"))
    return buildDutyTimeline(allDutyPeriods, new Map(flights.map((f) => [f.id, f])))[1]?.restBefore
  }
  it("is short until recorded, and only by up to 2 hours", () => {
    const short = rest("16:00")
    expect(short?.status).toBe("short")
    expect(short?.reduced).toBeUndefined()
    const owed = short!.requiredMinutes! - short!.minutes
    expect(owed).toBeGreaterThan(0)
    expect(rest("16:00", { rest: note })?.reduced).toBe(owed <= 120 ? true : undefined)
    // Recorded for the FDP says nothing about the rest.
    expect(rest("16:00", { fdp: note })?.reduced).toBeUndefined()
  })
})

describe("where it is kept", () => {
  it("on the last sector operated for an FDP, the first for a rest, or where it already is", () => {
    const pos = row({ id: "pos", date: "2026-12-24", entryType: "positioning", scheduledOut: "23:00", scheduledIn: "23:50" })
    expect(discretionHolder([pos, tr125, tr124], "fdp")?.id).toBe("tr125")
    expect(discretionHolder([tr125, tr124], "rest")?.id).toBe("tr124")
    expect(discretionHolder([tr125, { ...tr124, discretion: { fdp: note } }], "fdp")?.id).toBe("tr124")
  })
  it("one kind written or removed leaves the other", () => {
    const both = withDiscretion({ discretion: { rest: note } }, "fdp", { ...note, reason: "Weather" })
    expect(both).toEqual({ rest: note, fdp: { ...note, reason: "Weather" } })
    expect(withDiscretion({ discretion: both }, "rest", null)).toEqual({ fdp: { ...note, reason: "Weather" } })
    expect(withDiscretion({ discretion: { fdp: note } }, "fdp", null)).toBeNull()
    expect(discretionOf([{ discretion: null }, {}])).toBeUndefined()
  })
})

describe("the report", () => {
  it("says the flights, the figures and why, and names nobody", () => {
    const text = discretionReport(
      "fdp",
      [{ ...tr125, picName: "Somebody Else" }, tr124],
      { actualMin: 739, limitMin: 735, startMs: Date.parse("2026-12-23T09:15:00Z"), endMs: Date.parse("2026-12-23T21:34:00Z") },
      { reason: "ATC or slot delay", note: "CTOT 1130Z" },
    )
    expect(text.split("\n")).toEqual([
      "Commander's discretion · FDP extended",
      "Wed, 23 Dec 26",
      "TR124 · WSSS–ZGHA · 9V-NCA · out 11:09Z in 15:59Z",
      "TR125 · ZGHA–WSSS · 9V-NCA · out 17:07Z in 21:34Z",
      "FDP 12:19, maximum 12:15",
      "Extended by 0:04",
      "Report 09:15Z · last on blocks 21:34Z",
      "Reason: ATC or slot delay — CTOT 1130Z",
    ])
  })
})
