import { describe, expect, it } from "vitest"
import { flownTimes, withFlyingTimes } from "../flying-time"
import { expectedIn, expectedInMs, plannedArrivalMs } from "../flight-day"
import { estimateDutyIn } from "@/lib/utils/dashboard/estimated-in"
import { flyingFlights } from "@/lib/briefing/brief-trips"
import type { FlightLog } from "@/types/entities/flight.types"

const f = (over: Partial<FlightLog>): FlightLog =>
  ({ id: "x", date: "2026-12-26", flightNumber: "TR536", departureIcao: "WSSS", arrivalIcao: "VVTS", scheduledOut: "22:50", scheduledIn: "01:05", outTime: "", offTime: "", onTime: "", inTime: "", entryType: "flight", ...over }) as FlightLog
const past = (id: string, over: Partial<FlightLog> = {}) => f({ id, date: "2026-11-01", outTime: "10:00", offTime: "10:18", onTime: "11:50", inTime: "11:58", ...over })
const NONE = new Map<string, number>()
const at = (s: string) => Date.parse(`2026-12-${s}:00Z`)

describe("how long a flight takes", () => {
  it("TR536, 27 Dec 26: ten minutes late off blocks and no later in — it was in at 0052, thirteen early", () => {
    const [tr536] = withFlyingTimes([f({ outTime: "23:00" })], new Map([["x", 95]]))
    // The usual taxis: 15 + 95 + 6. The block said 0115.
    expect(expectedIn(tr536)).toBe("00:56")
    expect(expectedInMs(tr536)).toBe(at("27T00:56"))
    expect(expectedIn(f({ outTime: "23:00" }))).toBe("01:15")
  })
  it("the taxi is the one seen at each airport, leaning on the usual until there are a few", () => {
    const t = flownTimes([past("a"), past("b", { offTime: "10:30", onTime: "11:59", inTime: "12:10" })])
    expect(t.out("WSSS")).toBe(Math.round((24 * 2 + 15 * 2) / 4))
    expect(t.in("VVTS")).toBe(Math.round((9.5 * 2 + 6 * 2) / 4))
    expect(t.out("WADD")).toBe(15)
    expect(t.air("WSSS", "VVTS")).toBe(Math.round((92 + 89) / 2))
    expect(t.air("VVTS", "WSSS")).toBeNull()
  })
  it("no brief: the route as flown before; never flown: the block", () => {
    const [flown] = withFlyingTimes([f({ outTime: "23:00" }), past("a")], NONE)
    // Out 16, in the air 92, in 7.
    expect(expectedIn(flown)).toBe("00:55")
    const same = [f({ outTime: "23:00" })]
    expect(withFlyingTimes(same, NONE)).toBe(same)
  })
  it("airborne it is worked from the take-off, down from the landing", () => {
    const trip = new Map([["x", 95]])
    expect(expectedIn(withFlyingTimes([f({ outTime: "23:00", offTime: "23:40" })], trip)[0])).toBe("01:21")
    expect(expectedIn(withFlyingTimes([f({ outTime: "23:00", offTime: "23:40", onTime: "01:10" })], trip)[0])).toBe("01:16")
    expect(expectedIn(f({ outTime: "23:00", offTime: "23:15", onTime: "00:46" }))).toBe("00:52")
  })
  it("leaves alone a flight already in, a diverted one, and a plan nothing like the block", () => {
    const rows = [f({ id: "in", outTime: "23:00", inTime: "00:52" }), f({ id: "div", outTime: "23:00", diversion: { icao: "VVTS", at: 1 } as never }), f({ id: "far", outTime: "23:00" })]
    expect(withFlyingTimes(rows, new Map([["in", 95], ["div", 95], ["far", 260]]))).toBe(rows)
  })
  it("the same object for the same figures", () => {
    const rows = [f({ outTime: "23:00" })]
    const trip = new Map([["x", 95]])
    expect(withFlyingTimes(rows, trip)[0]).toBe(withFlyingTimes([...rows], trip)[0])
  })
})

describe("before it has left", () => {
  const sched = { outMs: at("26T22:50"), inMs: at("27T01:05") }
  const flying = { outMin: 15, airMin: 95, inMin: 6 }
  it("on schedule is on schedule: never early on a guess", () => {
    expect(plannedArrivalMs(sched.outMs, sched, flying)).toBe(sched.inMs)
  })
  it("a small delay is made up, a large one is not, and never past the block", () => {
    expect(plannedArrivalMs(at("26T23:05"), sched, flying)).toBe(sched.inMs)
    expect(plannedArrivalMs(at("27T00:00"), sched, flying)).toBe(at("27T01:56"))
    expect(plannedArrivalMs(at("26T23:05"), sched, { ...flying, airMin: 140 })).toBe(at("27T01:20"))
    expect(plannedArrivalMs(at("26T23:05"), sched)).toBe(at("27T01:20"))
  })
})

describe("the duty's IN", () => {
  const out = f({ outTime: "23:00" })
  const back = f({ id: "y", date: "2026-12-27", flightNumber: "TR537", departureIcao: "VVTS", arrivalIcao: "WSSS", scheduledOut: "02:05", scheduledIn: "04:10" })
  const trips = [{ id: "brief:536:2026-12-26:WSSS", date: "2026-12-26", dep: "WSSS", arr: "VVTS", depMs: at("26T22:50"), tripMin: 95 }]
  it("hands on no delay the flying makes up", () => {
    const e = estimateDutyIn(flyingFlights([out, back], trips), {})!
    expect(e.legs[0]).toMatchObject({ inMs: at("27T00:56"), delayMin: -9 })
    expect(e.legs[1]).toMatchObject({ outMs: at("27T02:05"), inMs: at("27T04:10"), delayMin: 0 })
    // By the block it was ten late in, and ten late out again.
    expect(estimateDutyIn([out, back], {})!.legs[0].delayMin).toBe(10)
  })
  it("takes a source's take-off over the taxi", () => {
    const live = { x: { estimatedDeparture: null, actualDeparture: "2026-12-26T23:00:00Z", takeOff: "2026-12-26T23:16:00Z", estimatedArrival: null, landing: null, actualArrival: null, atGateAt: null, source: "airport" } as never }
    expect(estimateDutyIn(flyingFlights([f({})], trips), live)!.legs[0]).toMatchObject({ inMs: at("27T00:57"), offMs: at("26T23:16") })
  })
  it("one array for the same flights and briefs", () => {
    const rows = [out, back]
    expect(flyingFlights(rows, trips)).toBe(flyingFlights(rows, trips))
  })
})
