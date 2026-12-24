import { describe, expect, it } from "vitest"
import {
  askedOf,
  chained,
  clockFrom,
  entryOf,
  guessSectors,
  isSameDutyByHand,
  returnNumber,
  sectorFields,
  sectorsBlocked,
  usualCode,
} from "../accepted-duty"
import type { AskedDuty } from "../legality-check"
import type { ScheduleEntry } from "@/types/entities/roster.types"

const at = (s: string) => Date.parse(`${s}:00Z`)
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 16)
const timesOn = () => ({ report: 60, debrief: 30 })
const asked = (o: Partial<AskedDuty> = {}): AskedDuty => ({ id: "a", kind: "flight", reportMs: at("2026-12-26T21:00"), endMs: at("2026-12-27T04:00"), sectors: 2, flightMinutes: 310, ...o })

describe("a flight duty said yes to on the phone", () => {
  it("spreads the sectors between the report and the last IN crewing gave", () => {
    const [out, back] = guessSectors(asked(), "WSSS", "WSSS", timesOn)
    expect([out.from, out.to, back.from, back.to]).toEqual(["WSSS", "", "", "WSSS"])
    expect(iso(out.outMs)).toBe("2026-12-26T22:00")
    expect(iso(back.inMs)).toBe("2026-12-27T04:00")
    expect(back.outMs - out.inMs).toBeGreaterThanOrEqual(40 * 60_000)
    expect([out.times, back.times]).toEqual(["guess", "guess"])
  })
  it("starts where a layover left the pilot, and comes home", () => {
    const list = guessSectors(asked({ sectors: 1 }), "WIII", "WSSS", timesOn)
    expect([list[0].from, list[0].to]).toEqual(["WIII", "WSSS"])
  })
  it("a sector leaves from where the one before it arrives", () => {
    const list = guessSectors(asked(), "WSSS", "WSSS", timesOn)
    expect(chained([{ ...list[0], to: "VVTS" }, list[1]])[1].from).toBe("VVTS")
  })
  it("numbers the way back off the way out", () => {
    expect(returnNumber("TR274")).toBe("TR275")
    expect(returnNumber("tr 0288")).toBe("TR0289")
    expect(returnNumber("274")).toBe("275")
    expect(returnNumber("TR275")).toBe("")
    expect(returnNumber("")).toBe("")
    expect(returnNumber("TR12A")).toBe("")
  })
  it("says what is missing, and an order that cannot be flown", () => {
    const list = guessSectors(asked(), "WSSS", "WSSS", timesOn)
    expect(sectorsBlocked(list)).toBe("Where does sector 1 go?")
    const there = chained([{ ...list[0], to: "VVTS" }, list[1]])
    expect(sectorsBlocked(there)).toBeNull()
    expect(sectorsBlocked([there[0], { ...there[1], outMs: there[0].inMs - 60_000 }])).toBe("Sector 2 leaves before sector 1 is in")
  })
  it("is checked again on the times it goes on with", () => {
    const list = guessSectors(asked(), "WSSS", "WSSS", timesOn)
    const later = askedOf(asked(), [list[0], { ...list[1], inMs: at("2026-12-27T05:30") }])
    expect(iso(later.endMs)).toBe("2026-12-27T05:30")
    expect(later.reportMs).toBe(asked().reportMs)
  })
  it("writes each sector on its own UTC day, and keeps a report the first OUT does not imply", () => {
    const list = chained([{ ...guessSectors(asked(), "WSSS", "WSSS", timesOn)[0], to: "VVTS", flightNumber: "tr 274" }, guessSectors(asked(), "WSSS", "WSSS", timesOn)[1]])
    const [a, b] = sectorFields(list, asked().reportMs, timesOn)
    expect(a).toMatchObject({ date: "2026-12-26", flightNumber: "TR274", scheduledOut: "22:00" })
    expect(a).not.toHaveProperty("reportTime")
    expect(b).toMatchObject({ date: "2026-12-27", scheduledIn: "04:00" })
    expect(sectorFields([{ ...list[0], outMs: at("2026-12-26T22:25") }], asked().reportMs, timesOn)[0].reportTime).toBe("21:00")
  })
})

describe("a standby or ground duty", () => {
  const held = (o: Partial<ScheduleEntry>) => ({ id: "x", date: "2026-11-01", dutyType: "standby", timeReference: "UTC", reportTime: "22:00", debriefTime: "10:00", dutyCode: "SBYC", dutyDescription: "TC SBY C: 0600L - 1800L", ...o }) as ScheduleEntry
  const sby = asked({ kind: "standby", reportMs: at("2026-12-26T22:00"), endMs: at("2026-12-27T10:00") })

  it("takes the company's own code for those hours", () => {
    const rows = [held({}), held({ dutyCode: "SBYE", reportTime: "04:00", debriefTime: "15:59" }), held({ dutyCode: "OLD", deletedAt: 1, date: "2026-12-01" })]
    expect(usualCode(rows, "standby", sby.reportMs, sby.endMs)).toEqual({ code: "SBYC", description: "TC SBY C: 0600L - 1800L" })
    // To midnight is written 23:59.
    expect(usualCode(rows, "standby", at("2026-12-27T04:00"), at("2026-12-27T16:00")).code).toBe("SBYE")
    expect(usualCode(rows, "standby", at("2026-12-27T06:00"), at("2026-12-27T16:00")).code).toBe("SBY")
    expect(usualCode(rows, "ground", sby.reportMs, sby.endMs).code).toBe("")
  })
  it("is an entry in UTC on the day it starts", () => {
    expect(entryOf(sby, "sbyc", "", 5)).toMatchObject({ date: "2026-12-26", reportTime: "22:00", debriefTime: "10:00", dutyType: "standby", dutyCode: "SBYC", dutyDescription: "Standby", timeReference: "UTC", importedAt: 5 })
    expect(entryOf(asked({ kind: "ground" }), "", "", 5)).toMatchObject({ dutyType: "ground", dutyCode: "GND" })
  })
  it("gives way to the report's copy of it, and to nothing else", () => {
    const mine = held({ id: "rand", dutyCode: "SBY", dutyDescription: "" })
    const theirs = held({ dutyCode: "SBYC" })
    expect(isSameDutyByHand(mine, theirs)).toBe(true)
    expect(isSameDutyByHand({ ...mine, reportAt: 9 }, theirs)).toBe(false)
    expect(isSameDutyByHand({ ...mine, id: "duty:2026-11-01:SBY" }, theirs)).toBe(false)
    expect(isSameDutyByHand({ ...mine, date: "2026-11-02" }, theirs)).toBe(false)
    expect(isSameDutyByHand({ ...mine, reportTime: "10:00", debriefTime: "16:00" }, theirs)).toBe(false)
    expect(isSameDutyByHand({ ...mine, dutyType: "ground" }, theirs)).toBe(false)
    expect(isSameDutyByHand({ ...mine, dutyType: "ground", dutyCode: "CNX" }, { ...theirs, dutyType: "ground" })).toBe(false)
  })
})

it("reads a clock on the form's own day", () => {
  const sgt = 8 * 3600_000
  // 06:00 SGT after a 05:00 SGT report is an hour on; 04:00 is the next day.
  expect(iso(clockFrom(at("2026-12-26T21:00"), 360, sgt))).toBe("2026-12-26T22:00")
  expect(iso(clockFrom(at("2026-12-26T21:00"), 240, sgt))).toBe("2026-12-27T20:00")
})
