import { describe, expect, it } from "vitest"
import { loggedTypeFor } from "../logged-type"
import type { FlightLog } from "@/types/entities/flight.types"

const f = (over: Partial<FlightLog>): FlightLog => ({ id: "x", date: "2026-12-01", flightNumber: "", aircraftType: "", outTime: "", blockTime: "00:00", ...over }) as FlightLog

describe("an aeroplane's type from the logbook, where no registration is named", () => {
  const leg = f({ id: "leg", date: "2026-12-23", flightNumber: "TR308" })
  it("takes the leg's own type first", () => {
    expect(loggedTypeFor(f({ ...leg, aircraftType: "a21n" }), [])).toEqual({ type: "A21N", from: "leg" })
  })
  it("then the type last flown on the same number, then the last type flown at all", () => {
    const flights = [
      f({ id: "a", date: "2026-11-02", flightNumber: "TR0308", aircraftType: "A21N", outTime: "01:00" }),
      f({ id: "b", date: "2026-12-20", flightNumber: "TR288", aircraftType: "A20N", outTime: "01:00" }),
      f({ id: "c", date: "2026-11-30", flightNumber: "TR308", aircraftType: "A320", outTime: "01:00" }),
    ]
    expect(loggedTypeFor(leg, flights)).toEqual({ type: "A320", from: "number" })
    expect(loggedTypeFor(f({ ...leg, flightNumber: "TR999" }), flights)).toEqual({ type: "A20N", from: "logbook" })
  })
  it("never counts a simulator, a binned entry or a flight not flown", () => {
    const flights = [
      f({ id: "s", date: "2026-12-20", aircraftType: "A320", outTime: "01:00", entryType: "simulator", isSimulator: true } as Partial<FlightLog>),
      f({ id: "d", date: "2026-12-21", aircraftType: "A20N", outTime: "01:00", deletedAt: 1 }),
      f({ id: "p", date: "2026-12-22", aircraftType: "A21N" }),
    ]
    expect(loggedTypeFor(leg, flights)).toBeNull()
  })
})
