import { describe, expect, it } from "vitest"
import { clashingFlight } from "../clashing-flight"
import type { FlightLog } from "@/types/entities/flight.types"

const f = (over: Partial<FlightLog>) => ({ id: "a", date: "2026-12-26", flightNumber: "TR536", departureIcao: "WSSS", arrivalIcao: "VVTS", scheduledOut: "22:50", scheduledIn: "01:05", outTime: "", inTime: "", ...over }) as FlightLog

describe("clashingFlight", () => {
  it("the same flight typed again, however its number is spelled", () => {
    expect(clashingFlight(f({}), [f({ id: "b", flightNumber: "536", scheduledOut: "" })])).toMatchObject({ kind: "twice", flight: { id: "b" } })
    // The number's second leg of the day is another flight.
    expect(clashingFlight(f({}), [f({ id: "b", departureIcao: "VVTS", arrivalIcao: "RPLL", scheduledOut: "02:00", scheduledIn: "05:00" })])).toBeNull()
  })

  it("flown again after an air return is not the same flight", () => {
    expect(clashingFlight(f({}), [f({ id: "b", arrivalIcao: "WSSS", scheduledOut: "18:00", scheduledIn: "19:00" })])).toBeNull()
  })

  it("another flight at the same time, plan against plan and flown against flown", () => {
    const other = { id: "b", flightNumber: "TR9", date: "2026-12-27", scheduledOut: "00:30", scheduledIn: "02:00" }
    expect(clashingFlight(f({}), [f(other)])).toMatchObject({ kind: "overlap" })
    // Off blocks late, this leg runs into the next one's schedule: no clash.
    expect(clashingFlight(f({ date: "2026-12-27", outTime: "00:10", inTime: "02:20" }), [f({ ...other, scheduledOut: "01:50", scheduledIn: "04:00" })])).toBeNull()
    expect(clashingFlight(f({ date: "2026-12-27", outTime: "00:10", inTime: "02:20" }), [f({ ...other, outTime: "02:17", inTime: "04:00" })])).toBeNull()
  })

  it("nothing against itself, the Bin or a simulator", () => {
    expect(clashingFlight(f({}), [f({}), f({ id: "b", deletedAt: 1 }), f({ id: "c", entryType: "simulator", isSimulator: true })])).toBeNull()
  })
})
