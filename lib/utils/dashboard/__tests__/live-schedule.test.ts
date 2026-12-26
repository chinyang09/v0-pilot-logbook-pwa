import { describe, expect, it } from "vitest"
import { retimedTo } from "../live-schedule"
import type { FlightLog } from "@/types/entities/flight.types"

const f = (over: Partial<FlightLog> = {}) => ({ date: "2026-12-27", scheduledOut: "02:05", scheduledIn: "04:10", outTime: "", inTime: "", departureIata: "SGN", departureIcao: "VVTS", ...over }) as FlightLog
const live = (dep: string | null, arr: string | null, over: object = {}) => ({ flight: { basis: "scheduled", origin: { iata: "SGN", icao: "", name: "" }, scheduledDeparture: dep, scheduledArrival: arr, ...over } }) as unknown as Parameters<typeof retimedTo>[1]

describe("a flight retimed since the roster was read", () => {
  it("is nothing where the live schedule is the logbook's, or not known", () => {
    expect(retimedTo(f(), live("2026-12-27T02:05:00Z", "2026-12-27T04:10:00Z"))).toBeNull()
    expect(retimedTo(f(), live(null, null))).toBeNull()
    expect(retimedTo(f(), null)).toBeNull()
  })
  it("says a retime either way, and what takes it", () => {
    expect(retimedTo(f(), live("2026-12-27T01:35:00Z", "2026-12-27T03:40:00Z"))?.patch).toEqual({ date: "2026-12-27", scheduledOut: "01:35", scheduledIn: "03:40" })
    expect(retimedTo(f(), live("2026-12-26T23:50:00Z", "2026-12-27T01:55:00Z"))?.patch).toEqual({ date: "2026-12-26", scheduledOut: "23:50", scheduledIn: "01:55" })
  })
  it("never off another leg, another flight, usual times, or once it is off blocks", () => {
    const later = ["2026-12-27T03:05:00Z", "2026-12-27T05:10:00Z"] as const
    expect(retimedTo(f(), live(...later))).not.toBeNull()
    expect(retimedTo(f(), live(...later, { origin: { iata: "SIN", icao: "WSSS", name: "" } }))).toBeNull()
    expect(retimedTo(f(), live(...later, { basis: "usual" }))).toBeNull()
    expect(retimedTo(f({ outTime: "03:10" }), live(...later))).toBeNull()
    expect(retimedTo(f(), live("2026-12-27T12:05:00Z", "2026-12-27T14:10:00Z"))).toBeNull()
  })
})
