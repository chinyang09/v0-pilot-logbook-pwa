/** Leave onto a rostered day, on the owner's own roster of 25 Dec 26 – 5 Jan 27. */
import { describe, expect, it } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import type { DutyType, ScheduleEntry } from "@/types/entities/roster.types"
import { dutiesOnDays, homeDayOf, knownCodes, utcDateFor } from "../stand-down"

const f = (flightNumber: string, date: string, departureIcao: string, arrivalIcao: string, scheduledOut: string, scheduledIn: string, over: Partial<FlightLog> = {}) =>
  ({ id: flightNumber, flightNumber, date, departureIcao, arrivalIcao, departureIata: "", arrivalIata: "", scheduledOut, scheduledIn, outTime: "", inTime: "", entryType: "flight", isSimulator: false, isLocked: false, ...over }) as FlightLog
const e = (id: string, date: string, dutyType: DutyType, dutyCode: string, reportTime?: string, debriefTime?: string, dutyDescription = "") =>
  ({ id, date, dutyType, dutyCode, reportTime, debriefTime, dutyDescription }) as ScheduleEntry
const timesOn = () => ({ report: 60, debrief: 30 })

const flights = [
  f("TR124", "2026-12-23", "WSSS", "ZGHA", "10:15", "14:46", { outTime: "11:09", inTime: "15:59" }),
  f("TR125", "2026-12-23", "ZGHA", "WSSS", "16:05", "20:50", { outTime: "17:07", inTime: "21:34" }),
  f("TR536", "2026-12-26", "WSSS", "VVTS", "22:50", "01:05", { reportTime: "21:50" }),
  f("TR537", "2026-12-27", "VVTS", "WSSS", "02:05", "04:10"),
  f("TR134", "2026-12-28", "WSSS", "ZLXY", "11:15", "16:45", { reportTime: "10:15" }),
  f("TR135", "2026-12-29", "ZLXY", "WSSS", "17:55", "23:50", { reportTime: "16:55" }),
  f("TR982", "2026-12-31", "WSSS", "VHHH", "08:00", "12:35"),
  f("TR983", "2026-12-31", "VHHH", "WSSS", "14:00", "18:15"),
]
const on = (from: string, to = from, fl = flights, en: ScheduleEntry[] = []) => dutiesOnDays(fl, en, from, to, timesOn).map((d) => d.label)

describe("the duties a day of leave takes off", () => {
  it("goes by the day at HOME: TR536 of 26 Dec UTC reports at 05:50 on the 27th", () => {
    expect(on("2026-12-26")).toEqual([])
    expect(on("2026-12-27")).toEqual(["TR536, TR537"])
  })
  it("takes a trip whole, whichever of its days the leave is on", () => {
    expect(on("2026-12-28")).toEqual(["TR134, TR135"])
    expect(on("2026-12-30")).toEqual(["TR134, TR135"])
  })
  it("leaves alone a duty that lands on the day but reported the day before", () => {
    // TR983 is back at 02:15 on 1 Jan.
    expect(on("2027-01-01")).toEqual([])
  })
  it("takes every duty of a period, earliest first", () => {
    expect(on("2026-12-27", "2026-12-31")).toEqual(["TR536, TR537", "TR134, TR135", "TR982, TR983"])
  })
  it("never one flown, and only the way home once the way out is", () => {
    expect(on("2026-12-23")).toEqual([])
    const gone = flights.map((x) => (x.id === "TR134" ? { ...x, outTime: "11:20", inTime: "16:50" } : x))
    expect(on("2026-12-28", "2026-12-28", gone)).toEqual([])
    expect(on("2026-12-30", "2026-12-30", gone)).toEqual(["TR135"])
  })
  it("never a duty with a signed or locked sector", () => {
    expect(on("2026-12-27", "2026-12-27", flights.map((x) => (x.id === "TR537" ? { ...x, isLocked: true } : x)))).toEqual([])
  })
  it("takes a standby on its home day, one with no times on its own, and a simulator; never a day off", () => {
    const sim = f("", "2027-01-05", "", "", "09:30", "15:30", { id: "sim", entryType: "simulator", isSimulator: true, simSessionCode: "EBT1" })
    const entries = [e("s", "2027-01-03", "standby", "SBYC", "22:00", "10:00"), e("b", "2027-01-05", "standby", "BKUP"), e("o", "2027-01-05", "off", "LOFF")]
    expect(on("2027-01-03", "2027-01-03", [...flights, sim], entries)).toEqual([])
    expect(on("2027-01-04", "2027-01-05", [...flights, sim], entries)).toEqual(["SBYC", "BKUP", "EBT1"])
  })
  it("says nothing of a period typed backwards", () => {
    expect(on("2026-12-31", "2026-12-27")).toEqual([])
  })
})

describe("the company's codes for a kind of duty", () => {
  const entries = [
    e("1", "2026-01-01", "leave", "ALL", undefined, undefined, "Annual Leave"),
    e("2", "2026-02-01", "leave", "ALL", undefined, undefined, "Annual Leave"),
    e("3", "2026-11-24", "leave", "PSL", undefined, undefined, "Paid Sick\nLeave"),
    e("4", "2026-06-17", "standby", "SBYC", "22:00", "10:00", "TC SBY C: 0600L - 1800L"),
    { ...e("5", "2026-06-17", "leave", "OLD"), deletedAt: 5 },
  ]
  it("are the ones on the roster, most used first, with what they last said", () => {
    expect(knownCodes(entries, "leave")).toEqual([
      { code: "ALL", description: "Annual Leave", start: "", end: "" },
      { code: "PSL", description: "Paid Sick Leave", start: "", end: "" },
    ])
    expect(knownCodes(entries, "standby")[0]).toMatchObject({ code: "SBYC", start: "22:00", end: "10:00" })
    expect(knownCodes(entries, "off")).toEqual([])
  })
})

describe("a standby's UTC date from its day at home", () => {
  it("is the day before for one that starts before 08:00 in Singapore", () => {
    expect(utcDateFor("2026-12-29", "22:00")).toBe("2026-12-28")
    expect(utcDateFor("2026-12-29", "16:00")).toBe("2026-12-28")
    expect(utcDateFor("2026-12-29", "15:59")).toBe("2026-12-29")
    expect(utcDateFor("2027-01-01", "22:00")).toBe("2026-12-31")
    expect(utcDateFor("2026-12-29", "04:00")).toBe("2026-12-29")
    expect(homeDayOf(Date.parse("2026-12-28T22:00:00Z"))).toBe("2026-12-29")
  })
})
