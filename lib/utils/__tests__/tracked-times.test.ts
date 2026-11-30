import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { parseFlightTimesPage, type FlightTimesRecord } from "@/lib/lookup/flightstats"
import { trackedFieldsOf, trackedTimesPatch, trackedTimesQuery, wantsTrackedTimes } from "../tracked-times"
import type { FlightLog } from "@/types/entities/flight.types"

const record = (name: string): FlightTimesRecord => {
  const p = parseFlightTimesPage(readFileSync(path.join(__dirname, "../../lookup/__tests__/fixtures/flightstats", `${name}.html`), "utf8"))
  if (p.kind !== "found") throw new Error(name)
  return p.record
}
// The real TR561 of 28 Nov local: scheduled 21:55Z on the 27th, OUT 22:30, OFF 22:42, ON 01:50, IN 01:59.
const arrived = record("arrived-tr561-2026-11-28")

const flight = (over: Partial<FlightLog> = {}): FlightLog =>
  ({
    id: "f1",
    date: "2026-11-27",
    flightNumber: "TR561",
    departureIata: "DVO",
    departureIcao: "RPMD",
    arrivalIata: "SIN",
    arrivalIcao: "WSSS",
    departureTimezone: 8,
    arrivalTimezone: 8,
    scheduledOut: "21:55",
    scheduledIn: "01:15",
    outTime: "",
    offTime: "",
    onTime: "",
    inTime: "",
    aircraftReg: "",
    ...over,
  }) as FlightLog

const NOW = Date.parse("2026-11-28T03:00:00Z")

describe("closing a flight from its tracked times", () => {
  it("asks for a flight due in, unlogged, inside the page's reach — not before, not past it", () => {
    expect(wantsTrackedTimes(flight(), NOW)).toBe(true)
    expect(wantsTrackedTimes(flight(), Date.parse("2026-11-27T23:00:00Z"))).toBe(false) // still due in at 01:15
    expect(wantsTrackedTimes(flight(), Date.parse("2026-12-07T03:00:00Z"))).toBe(true) // ten days on: the tracking page's log
    expect(wantsTrackedTimes(flight(), Date.parse("2026-12-11T03:00:00Z"))).toBe(false) // past both pages' reach
  })

  it("never asks for a logged, signed, locked, binned or simulator entry, or one with no number", () => {
    expect(wantsTrackedTimes(flight({ inTime: "01:59" }), NOW)).toBe(false)
    expect(wantsTrackedTimes(flight({ isLocked: true }), NOW)).toBe(false)
    expect(wantsTrackedTimes(flight({ signature: {} as FlightLog["signature"] }), NOW)).toBe(false)
    expect(wantsTrackedTimes(flight({ deletedAt: 1 }), NOW)).toBe(false)
    expect(wantsTrackedTimes(flight({ entryType: "simulator", isSimulator: true }), NOW)).toBe(false)
    expect(wantsTrackedTimes(flight({ flightNumber: "" }), NOW)).toBe(false)
  })

  it("asks on the flight's UTC date and schedule, with its departure and that airport's offset", () => {
    expect(trackedTimesQuery(flight(), "TGW")).toEqual({ number: "TR561", date: "2026-11-27", out: "21:55", dep: "DVO", tz: 480, icao: "TGW" })
    expect(trackedTimesQuery(flight({ departureTimezone: 0 }))?.tz).toBeUndefined()
  })

  it("writes all four times of an arrived flight, the date of its OUT, the aeroplane, and marks them", () => {
    const patch = trackedTimesPatch(flight(), arrived, NOW)
    expect(patch).toEqual({
      outTime: "22:30",
      offTime: "22:42",
      onTime: "01:50",
      inTime: "01:59",
      date: "2026-11-27",
      aircraftReg: "9V-NCB",
      trackedTimes: { at: NOW, outTime: "22:30", offTime: "22:42", onTime: "01:50", inTime: "01:59" },
    })
  })

  it("keeps every time and the aeroplane the pilot entered, filling only the blanks", () => {
    const patch = trackedTimesPatch(flight({ outTime: "22:28", aircraftReg: "9V-NCC" }), arrived, NOW)
    expect(patch).toMatchObject({ offTime: "22:42", onTime: "01:50", inTime: "01:59" })
    expect(patch).not.toHaveProperty("outTime")
    expect(patch).not.toHaveProperty("date")
    expect(patch).not.toHaveProperty("aircraftReg")
  })

  it("writes nothing for a flight still in the air, another leg, or times that cannot be this flight's", () => {
    expect(trackedTimesPatch(flight({ flightNumber: "TR289" }), record("cruising-tr289-2026-11-30"), NOW)).toBeNull()
    expect(trackedTimesPatch(flight({ departureIata: "SIN", departureIcao: "WSSS" }), arrived, NOW)).toBeNull()
    expect(trackedTimesPatch(flight({ arrivalIata: "CEB", arrivalIcao: "RPVM" }), arrived, NOW)).toBeNull()
    expect(trackedTimesPatch(flight({ date: "2026-11-25" }), arrived, NOW)).toBeNull()
    expect(trackedTimesPatch(flight(), { ...arrived, status: "diverted" }, NOW)).toBeNull()
  })

  it("writes a tracking page's estimated OUT / IN marked as estimates, its tracked OFF / ON as tracked", () => {
    const fromTrack = { ...arrived, out: "2026-11-27T22:13:00.000Z", derived: ["out" as const, "in" as const] }
    const patch = trackedTimesPatch(flight(), fromTrack, NOW)
    expect(patch).toMatchObject({ outTime: "22:13", offTime: "22:42", onTime: "01:50", inTime: "01:59" })
    expect(patch?.trackedTimes?.estimated).toEqual(["outTime", "inTime"])
    // The pilot's OUT stays; only the IN written is an estimate.
    expect(trackedTimesPatch(flight({ outTime: "22:30" }), fromTrack, NOW)?.trackedTimes?.estimated).toEqual(["inTime"])
  })

  it("drops an OFF or ON that does not lie between OUT and IN", () => {
    const patch = trackedTimesPatch(flight(), { ...arrived, on: "2026-11-28T03:00:00.000Z" }, NOW)
    expect(patch).toMatchObject({ outTime: "22:30", offTime: "22:42", inTime: "01:59" })
    expect(patch).not.toHaveProperty("onTime")
  })

  it("marks a time as tracked only while it is as written", () => {
    const tracked = { at: NOW, outTime: "22:30", inTime: "01:59" }
    expect([...trackedFieldsOf({ outTime: "22:30", offTime: "", onTime: "", inTime: "01:59", trackedTimes: tracked })]).toEqual([
      ["outTime", "tracked"],
      ["inTime", "tracked"],
    ])
    expect([...trackedFieldsOf({ outTime: "22:31", offTime: "", onTime: "", inTime: "01:59", trackedTimes: tracked })]).toEqual([["inTime", "tracked"]])
    const estimated = { ...tracked, estimated: ["outTime" as const] }
    expect(trackedFieldsOf({ outTime: "22:30", offTime: "", onTime: "", inTime: "01:59", trackedTimes: estimated }).get("outTime")).toBe("estimated")
    expect(trackedFieldsOf({ outTime: "22:30", offTime: "", onTime: "", inTime: "", trackedTimes: undefined }).size).toBe(0)
  })
})
