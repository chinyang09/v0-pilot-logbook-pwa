import { describe, expect, it } from "vitest"
import { createEmptyFlightLog } from "../flight-calculations"
import { deriveFlight } from "../derive-flight"
import type { FlightLog } from "@/types/entities/flight.types"
import { arrivalDateOf, dateForOut, dateForRetime, expectedIn, expectedInMs, scheduledInMinutes, scheduledInMs, scheduledOutMinutes, scheduledOutMs } from "../flight-day"

/**
 * A flight is dated by its actual OUT once there is one (as every import
 * writes it), so a red-eye's schedule can be the evening BEFORE its date.
 */
describe("dateForRetime — a schedule moved across midnight UTC takes the date with it", () => {
  const f = { date: "2026-12-26", scheduledOut: "22:50" }
  it("the short way round the clock", () => {
    expect(dateForRetime(f, "00:10")).toBe("2026-12-27")
    expect(dateForRetime(f, "21:30")).toBe("2026-12-26")
    expect(dateForRetime({ date: "2026-12-27", scheduledOut: "00:10" }, "23:40")).toBe("2026-12-26")
  })
  it("not once it is off blocks, nor for a first schedule", () => {
    expect(dateForRetime({ ...f, outTime: "22:55" }, "00:10")).toBe("2026-12-26")
    expect(dateForRetime({ date: "2026-12-26" }, "00:10")).toBe("2026-12-26")
  })
})

describe("expectedIn — when a flight is, or will be, on blocks", () => {
  const f = { scheduledOut: "07:15", scheduledIn: "09:05" }
  it("the IN, else the OUT and the planned block, else the schedule", () => {
    expect(expectedIn({ ...f, outTime: "07:53", inTime: "09:56" })).toBe("09:56")
    // Three hours late: the scheduled IN is before the OUT.
    expect(expectedIn({ ...f, outTime: "10:20" })).toBe("12:10")
    expect(expectedIn({ ...f, outTime: "23:30" })).toBe("01:20")
    expect(expectedIn(f)).toBe("09:05")
    expect(expectedIn({ outTime: "10:20" })).toBe("")
  })
})

describe("the schedule against the OUT a flight is dated by", () => {
  // TR274: scheduled 23:55, off blocks 00:28 — dated the 19th.
  const redEye = { date: "2026-11-19", scheduledOut: "23:55", scheduledIn: "01:50", outTime: "00:28" }

  it("reads a schedule the evening before the date", () => {
    expect(scheduledOutMinutes(redEye)).toBe(-5)
    expect(scheduledInMinutes(redEye)).toBe(110)
    expect(scheduledOutMs(redEye)).toBe(Date.parse("2026-11-18T23:55:00Z"))
    expect(scheduledInMs(redEye)).toBe(Date.parse("2026-11-19T01:50:00Z"))
  })

  it("reads an unflown schedule on its own date", () => {
    expect(scheduledOutMinutes({ scheduledOut: "23:55", outTime: "" })).toBe(1435)
    expect(scheduledInMinutes({ scheduledOut: "23:55", scheduledIn: "01:50", outTime: "" })).toBe(1550)
  })

  it("keeps an early departure's schedule after it", () => {
    // Off blocks at 23:58 for a 00:05 schedule: dated the 18th, scheduled the 19th.
    expect(scheduledOutMinutes({ scheduledOut: "00:05", outTime: "23:58" })).toBe(1445)
    // A long delay stays on the day: scheduled 08:00, off at 19:30.
    expect(scheduledOutMinutes({ scheduledOut: "08:00", outTime: "19:30" })).toBe(480)
  })
})

describe("the date an OUT typed by hand puts a flight on", () => {
  const rostered = { date: "2026-11-18", scheduledOut: "23:55", outTime: "" }

  it("moves a red-eye stamped after midnight to the next day", () => {
    expect(dateForOut(rostered, "00:28")).toBe("2026-11-19")
    expect(dateForOut(rostered, "23:58")).toBe("2026-11-18")
    // Two hours early is still the same day; more is the evening before.
    expect(dateForOut({ date: "2026-11-19", scheduledOut: "00:30", outTime: "" }, "23:50")).toBe("2026-11-18")
  })

  it("follows a corrected OUT from the one it had", () => {
    const flown = { date: "2026-11-19", scheduledOut: "23:55", outTime: "00:28" }
    expect(dateForOut(flown, "23:58")).toBe("2026-11-18")
    expect(dateForOut(flown, "00:40")).toBe("2026-11-19")
  })

  it("goes back to the schedule's day when the OUT is cleared", () => {
    expect(dateForOut({ date: "2026-11-19", scheduledOut: "23:55", outTime: "00:28" }, "")).toBe("2026-11-18")
    expect(dateForOut({ date: "2026-11-18", scheduledOut: "08:00", outTime: "08:10" }, "")).toBe("2026-11-18")
  })

  it("leaves a flight with no schedule and no OUT alone", () => {
    expect(dateForOut({ date: "2026-11-18", scheduledOut: "", outTime: "" }, "00:28")).toBe("2026-11-18")
  })
})

describe("the date a flight arrives on", () => {
  it("is the next day once the IN, or the schedule, is past midnight", () => {
    expect(arrivalDateOf({ date: "2026-12-22", outTime: "22:10", inTime: "01:05" })).toBe("2026-12-23")
    expect(arrivalDateOf({ date: "2026-12-22", outTime: "11:09", inTime: "15:59", scheduledOut: "16:05" })).toBe("2026-12-22")
    expect(arrivalDateOf({ date: "2026-12-22", scheduledOut: "22:10", scheduledIn: "01:05" })).toBe("2026-12-23")
    // A red-eye dated by its OUT after midnight arrives that same day.
    expect(arrivalDateOf({ date: "2026-11-19", scheduledOut: "23:55", scheduledIn: "01:50", outTime: "00:28" })).toBe("2026-11-19")
    expect(arrivalDateOf({ date: "2026-12-22" })).toBe("2026-12-22")
  })

  it("is the day a next leg or a return starts on; a repeat keeps its source's", () => {
    const late = { ...createEmptyFlightLog(), id: "a", createdAt: 1, date: "2026-12-22", outTime: "22:10", inTime: "01:05", departureIcao: "WSSS", arrivalIcao: "VTBS" } as FlightLog
    expect(deriveFlight(late, "return-trip")).toMatchObject({ date: "2026-12-23", departureIcao: "VTBS", outTime: "" })
    expect(deriveFlight(late, "next-leg").date).toBe("2026-12-23")
    expect(deriveFlight(late, "duplicate").date).toBe("2026-12-22")
  })
})

describe("the day, against flights whose true day is known", () => {
  // Every schedule through the day, every real departure from six hours early
  // to just under eighteen late: the OUT's own UTC date, each time — and back
  // to the schedule's when it is cleared.
  it("is the OUT's UTC date for any schedule and any delay in reach", () => {
    const base = Date.parse("2026-12-23T00:00:00Z")
    const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16)
    const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10)
    for (let s = 0; s < 1440; s += 35) {
      const sched = base + s * 60_000
      const row = { date: ymd(sched), scheduledOut: hhmm(sched), scheduledIn: hhmm(sched + 150 * 60_000), outTime: "" }
      for (let late = -360; late < 1080; late += 47) {
        const out = sched + late * 60_000
        const date = dateForOut(row, hhmm(out))
        expect(`${s}/${late} ${date}`).toBe(`${s}/${late} ${ymd(out)}`)
        const flown = { ...row, date, outTime: hhmm(out) }
        expect(scheduledOutMs(flown)).toBe(sched)
        expect(scheduledInMs(flown)).toBe(sched + 150 * 60_000)
        expect(dateForOut(flown, "")).toBe(ymd(sched))
      }
    }
  })
})

describe("expectedInMs — when a flight gets in, whatever its schedule said", () => {
  it("off blocks, its OUT and the planned block; past midnight UTC the next day", () => {
    const late = { date: "2027-01-14", scheduledOut: "21:45", scheduledIn: "23:40", outTime: "23:30", inTime: "" }
    expect(new Date(expectedInMs(late)!).toISOString()).toBe("2027-01-15T01:25:00.000Z")
    // The return made from it is the day after, not the schedule's.
    expect(arrivalDateOf(late)).toBe("2027-01-15")
  })
  it("a red-eye not gone yet is on its schedule; one down, on its IN", () => {
    expect(new Date(expectedInMs({ date: "2027-01-14", scheduledOut: "23:55", scheduledIn: "01:50" })!).toISOString()).toBe("2027-01-15T01:50:00.000Z")
    expect(new Date(expectedInMs({ date: "2027-01-15", scheduledOut: "23:55", scheduledIn: "01:50", outTime: "00:28", inTime: "02:20" })!).toISOString()).toBe("2027-01-15T02:20:00.000Z")
  })
  it("nothing recorded, nothing said", () => expect(expectedInMs({ date: "2027-01-14" })).toBeNull())
})
