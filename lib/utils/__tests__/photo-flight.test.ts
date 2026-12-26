import { describe, expect, it } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import { dateForOut } from "../flight-day"
import { flightToComplete } from "../flight-to-complete"
import { photoFlight, photoSchedule } from "../photo-flight"
import { withProvisionalTimes } from "../tracked-times"

/**
 * The owner's two days, off the logbook's own rows: the outbound's photo went
 * onto the return leg, which moved to the next day (22 and 23 Dec 2026).
 */
const f = (over: Partial<FlightLog>) =>
  ({ outTime: "", offTime: "", onTime: "", inTime: "", scheduledOut: "", scheduledIn: "", entryType: "flight", isSimulator: false, ...over }) as FlightLog
const at = (iso: string) => Date.parse(iso)

const tr124 = f({
  id: "tr124", date: "2026-12-23", flightNumber: "TR124", scheduledOut: "10:15", scheduledIn: "14:45",
  trackedTimes: { at: 1, date: "2026-12-23", outTime: "11:09", offTime: "11:40", onTime: "15:51", inTime: "16:00", estimated: ["inTime"] },
})
const tr125 = f({ id: "tr125", date: "2026-12-23", flightNumber: "TR125", scheduledOut: "16:05", scheduledIn: "20:50" })
const tr308 = f({ id: "tr308", date: "2026-12-22", scheduledOut: "04:35", scheduledIn: "06:15" })
const tr309 = f({ id: "tr309", date: "2026-12-22", scheduledOut: "07:15", scheduledIn: "09:05" })
const NOW = at("2026-12-23T16:25:00Z")

describe("the leg a photo is logged on", () => {
  it("is the outbound just landed, though the return's schedule has passed", () => {
    expect(flightToComplete([tr124, tr125], NOW)?.id).toBe("tr124")
    // Before tracking has its landing: due in by its schedule.
    expect(flightToComplete([{ ...tr124, trackedTimes: undefined }, tr125], NOW)?.id).toBe("tr124")
    expect(flightToComplete([tr308, tr309], at("2026-12-22T06:39:00Z"))?.id).toBe("tr308")
  })

  it("is still the outbound where the Flight Deck has laid the tracked times in", () => {
    const deck = withProvisionalTimes([tr124, tr125])
    expect(deck[0].inTime).toBe("16:00")
    expect(flightToComplete(deck, NOW)?.id).toBe("tr124")
  })

  it("moves to the return once the outbound is logged, and once the return has landed", () => {
    const logged = { ...tr124, outTime: "11:09", offTime: "11:41", onTime: "15:51", inTime: "15:59" }
    expect(flightToComplete([logged, tr125], NOW)?.id).toBe("tr125")
    expect(flightToComplete([tr124, tr125], at("2026-12-23T22:30:00Z"))?.id).toBe("tr125")
  })

  it("does not call a short return landed when the outbound only just was", () => {
    // Four hours late out: the return's scheduled IN has passed before it left.
    const out = f({ id: "out", date: "2026-12-23", scheduledOut: "02:00", scheduledIn: "03:00", trackedTimes: { at: 1, outTime: "06:00", inTime: "07:00" } })
    const back = f({ id: "back", date: "2026-12-23", scheduledOut: "03:40", scheduledIn: "04:40" })
    expect(flightToComplete([out, back], at("2026-12-23T07:10:00Z"))?.id).toBe("out")
  })

  it("follows a red-eye outbound across midnight", () => {
    const out = f({ id: "out", date: "2026-12-23", scheduledOut: "22:50", scheduledIn: "00:30", trackedTimes: { at: 1, outTime: "23:05", inTime: "00:40" } })
    const back = f({ id: "back", date: "2026-12-24", scheduledOut: "01:30", scheduledIn: "03:00" })
    expect(flightToComplete([out, back], at("2026-12-24T00:50:00Z"))?.id).toBe("out")
    expect(flightToComplete([out, back], at("2026-12-24T03:20:00Z"))?.id).toBe("back")
  })

  it("leaves a signed or locked leg alone", () => {
    expect(flightToComplete([{ ...tr124, isLocked: true }, tr125], NOW)?.id).toBe("tr125")
  })
})

describe("the flight a photo is of", () => {
  const summary = { outTime: "11:09", inTime: "15:59", scheduledOut: "10:15", scheduledIn: "14:46" }
  const acars = { outTime: "11:09", inTime: "15:59" }
  const all = [tr124, tr125]

  it("names the outbound when its photo is opened on the return", () => {
    expect(photoFlight(summary, tr125, all, NOW)?.id).toBe("tr124")
    expect(photoFlight(acars, tr125, all, NOW)?.id).toBe("tr124")
    // With no tracking either: the schedule alone.
    expect(photoFlight(acars, tr125, [{ ...tr124, trackedTimes: undefined }, tr125], NOW)?.id).toBe("tr124")
    expect(photoFlight({ outTime: "04:38", inTime: "06:26" }, tr309, [tr308, tr309], at("2026-12-22T06:39:00Z"))?.id).toBe("tr308")
  })

  it("says nothing of a photo on its own flight", () => {
    expect(photoFlight(summary, tr124, all, NOW)).toBeNull()
    expect(photoFlight(acars, tr124, all, NOW)).toBeNull()
    expect(photoFlight({ outTime: "16:52", inTime: "21:20" }, tr125, all, at("2026-12-23T21:40:00Z"))).toBeNull()
  })

  it("does not name a flight that has not left, is signed, or was yesterday's", () => {
    expect(photoFlight({ outTime: "16:52", scheduledOut: "16:05" }, tr124, all, at("2026-12-23T12:00:00Z"))).toBeNull()
    expect(photoFlight(summary, tr125, [{ ...tr124, isLocked: true }, tr125], NOW)).toBeNull()
    expect(photoFlight(summary, tr125, [{ ...tr124, id: "y", date: "2026-12-22" }, tr125], NOW)).toBeNull()
  })
})

describe("the day, whatever leg the times go on", () => {
  it("never moves a flight a day on for an OUT a few hours before its schedule", () => {
    expect(dateForOut(tr125, "11:09")).toBe("2026-12-23")
    expect(dateForOut(tr309, "04:38")).toBe("2026-12-22")
    // And clearing it again leaves the day alone.
    expect(dateForOut({ ...tr125, outTime: "11:09" }, "")).toBe("2026-12-23")
  })

  it("places the OUT against the schedule the same edit writes", () => {
    // A photo's planned 08:30 on a flight that had 16:05: the same day.
    expect(dateForOut(tr125, "09:20", "08:30")).toBe("2026-12-23")
    // Its Undo: the schedule and the blank OUT together.
    expect(dateForOut({ date: "2026-12-23", outTime: "09:20", scheduledOut: "08:30" }, "", "16:05")).toBe("2026-12-23")
    // A schedule moved past midnight.
    expect(dateForOut({ date: "2026-11-18", scheduledOut: "23:55", outTime: "" }, "00:28", "00:10")).toBe("2026-11-19")
  })
})

describe("a photo's planned times", () => {
  const read = { scheduledOut: "10:15", scheduledIn: "14:46" }
  it("never replace the company's schedule: TR124 of 23 Dec keeps its 1505", () => {
    expect(photoSchedule(read, { scheduledOut: "10:15", scheduledIn: "15:05" })).toEqual({})
  })
  it("fill what is blank, and only with a time", () => {
    expect(photoSchedule(read, { scheduledOut: "10:15", scheduledIn: "" })).toEqual({ scheduledIn: "14:46" })
    expect(photoSchedule(read, {})).toEqual(read)
    expect(photoSchedule({ scheduledIn: "" }, {})).toEqual({})
  })
})
