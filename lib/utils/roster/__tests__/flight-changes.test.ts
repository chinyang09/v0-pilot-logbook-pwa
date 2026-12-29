import { describe, expect, it } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import { flightChange } from "../flight-changes"

const flight = (over: Partial<FlightLog> = {}) =>
  ({ id: "f", flightNumber: "TR134", date: "2026-12-28", additionalCrew: [], ...over }) as FlightLog

describe("what a report changed on a flight", () => {
  it("says an overwritten time and who came off and on", () => {
    const f = flight({ additionalCrew: [{ name: "A", role: "Relief Pilot" }, { name: "Obs", role: "Observer" }] })
    expect(
      flightChange(f, [
        { field: "outTime", from: "11:53", to: "11:54" },
        { field: "blockTime", from: "05:12", to: "05:11" },
        { field: "additionalCrew", from: "", to: "", value: [{ name: "Obs", role: "Observer" }, { name: "B", role: "Relief Pilot" }] },
      ])?.lines,
    ).toEqual([
      { field: "outTime", from: "11:53", to: "11:54", clock: true },
      { field: "additionalCrew", from: "A", to: "B" },
    ])
  })

  it("says nothing of a blank filled, a cut name given in full, or a first cabin crew", () => {
    expect(
      flightChange(flight({ picName: "Muhammad Farhan Bin" }), [
        { field: "inTime", from: "", to: "17:05" },
        { field: "picName", from: "Muhammad Farhan Bin", to: "Muhammad Farhan Bin Abdul" },
        { field: "cabinCrew", from: "", to: "X (CC)", value: [{ crewId: "1", name: "X", role: "CC" }] },
      ]),
    ).toBeNull()
  })
})
