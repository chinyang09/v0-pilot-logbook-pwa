import { describe, expect, it } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import { aircraftHistory, airportHistory } from "@/lib/utils/flight-history"

const f = (o: Partial<FlightLog>) =>
  ({ id: "x", date: "2026-12-20", flightNumber: "TR1", departureIcao: "WSSS", arrivalIcao: "VVTS", outTime: "01:00", inTime: "03:00", blockTime: "02:00", entryType: "flight", aircraftReg: "9V-NCA", dayLandings: 0, nightLandings: 0, ...o }) as FlightLog

const log = [
  f({ id: "a", date: "2025-06-01", dayLandings: 1 }),
  f({ id: "b", date: "2026-12-20", nightLandings: 1, aircraftReg: "9VNCA" }),
  f({ id: "home", date: "2026-12-21", departureIcao: "VVTS", arrivalIcao: "WSSS" }),
  f({ id: "pos", date: "2026-12-22", entryType: "positioning" }),
  f({ id: "bin", date: "2026-12-23", deletedAt: 1 }),
  f({ id: "missed", date: "2026-12-10", outTime: "", inTime: "", blockTime: "00:00", scheduledOut: "01:00" }),
  f({ id: "later", date: "2027-01-09", outTime: "", inTime: "", blockTime: "00:00", scheduledOut: "01:00" }),
  f({ id: "next", date: "2026-12-26", outTime: "", inTime: "", blockTime: "00:00", scheduledOut: "22:50" }),
]

describe("what the logbook says of a place and an aeroplane", () => {
  it("an airport: the arrivals flown, the last one, the landings made, the next one", () => {
    const h = airportHistory(log, "vvts", "2026-12-25")
    expect(h).toMatchObject({ count: 2, year: 1, landings: 2 })
    expect(h.last?.flightId).toBe("b")
    expect(h.next?.flightId).toBe("next")
  })
  it("an aeroplane, however its registration was typed", () => {
    const h = aircraftHistory(log, "9V-NCA", "2026-12-25")
    expect(h).toMatchObject({ count: 3, blockMinutes: 360 })
    expect(h.last?.flightId).toBe("home")
  })
  it("one never flown to has nothing", () => {
    expect(airportHistory(log, "RJTT", "2026-12-25")).toMatchObject({ count: 0, last: null, next: null })
  })
})
