import { describe, expect, it, vi } from "vitest"

vi.mock("@/components/providers/preferences-provider", () => ({ usePreferences: () => ({}) }))
vi.mock("@/hooks/use-push-state", () => ({ usePushState: () => [null, async () => {}] }))

import { alertLineOf } from "@/components/dashboard/flight/alert-leg"
import type { FlightBrief } from "@/components/dashboard/flight/model"

const at = (hhmm: string, day = "31") => Date.parse(`2026-12-${day}T${hhmm}:00Z`)
const leg = (over: object = {}) => ({ id: "a", date: "2026-12-31", flightNumber: "TR982", departureIcao: "WSSS", departureIata: "SIN", arrivalIcao: "VHHH", arrivalIata: "HKG", scheduledOut: "08:00", scheduledIn: "12:35", outTime: "", inTime: "", entryType: "flight", ...over })
const back = leg({ id: "b", flightNumber: "TR983", departureIcao: "VHHH", arrivalIcao: "WSSS", scheduledOut: "14:00", scheduledIn: "18:15" })
const brief = (now: number, legs: object[] = [leg(), back], lookups: object | null = null, estimate: object | null = null) => ({ now, duty: { legs, lookups, estimate } }) as unknown as FlightBrief
const inbound = (over: object = {}) => ({
  gates: {},
  inboundFlightId: "a",
  inbound: {
    status: "done",
    whereabouts: { inbound: { flightNumber: "TR119", origin: { icao: "ZJHK", iata: "HAK", name: "" }, destination: { icao: "WSSS", iata: "SIN", name: "" }, scheduledDeparture: "2026-12-31T02:50:00Z", scheduledArrival: "2026-12-31T06:35:00Z", actualDeparture: "2026-12-31T03:22:00Z", actualArrival: null, estimatedArrival: "2026-12-31T06:52:00Z", status: "airborne", arrival: "2026-12-31T06:52:00Z", ...over }, next: null },
  },
})
const report = at("07:00")

describe("the alert, said on the leg it is for", () => {
  it("names the line it is told at, on the first leg only", () => {
    expect(alertLineOf(brief(at("05:10")), 0, report, 45)).toBe(at("06:15"))
    expect(alertLineOf(brief(at("05:10"), undefined, inbound()), 0, report, 60)).toBe(at("06:00"))
    expect(alertLineOf(brief(at("05:10")), 1, null, 45)).toBeNull()
  })
  it("says nothing once the line has passed, the aircraft is down, or the flight has gone", () => {
    expect(alertLineOf(brief(at("06:20")), 0, report, 45)).toBeNull()
    expect(alertLineOf(brief(at("06:10"), undefined, inbound({ status: "landed", actualArrival: "2026-12-31T06:05:00Z", arrival: "2026-12-31T06:05:00Z" })), 0, report, 45)).toBeNull()
    expect(alertLineOf(brief(at("05:10"), [leg({ outTime: "05:00" }), back]), 0, report, 45)).toBeNull()
    expect(alertLineOf(brief(at("05:10"), undefined, null, { legs: [{ gone: true }] }), 0, report, 45)).toBeNull()
  })
  it("says nothing of a duty more than a day away, or a sector the pilot is carried on", () => {
    expect(alertLineOf(brief(at("05:10", "30")), 0, report, 45)).toBeNull()
    expect(alertLineOf(brief(at("05:10"), [leg({ entryType: "positioning" }), back]), 0, report, 45)).toBeNull()
  })
})
