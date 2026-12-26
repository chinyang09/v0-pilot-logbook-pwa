import { describe, expect, it } from "vitest"
import { inFlownOrder, inFlownOrderNewestFirst, pushedOn } from "../leg-order"
import { insertFlightSorted, sortFlights } from "../flight-sort"
import { dutyFlights, dutySectorsOf } from "../dashboard/duty-flights"
import { runFDPPipeline } from "../roster/fdp-pipeline"
import { buildDutyTimeline, withRunningDuties } from "../roster/duty-timeline"
import { flightToComplete } from "../flight-to-complete"
import type { FlightLog } from "@/types/entities/flight.types"

const f = (flightNumber: string, date: string, from: string, to: string, scheduledOut: string, scheduledIn: string, over: Partial<FlightLog> = {}): FlightLog =>
  ({ id: flightNumber, flightNumber, date, departureIcao: from, arrivalIcao: to, departureTimezone: from === "WSSS" ? 8 : 7, arrivalTimezone: to === "WSSS" ? 8 : 7, scheduledOut, scheduledIn, outTime: "", inTime: "", blockTime: "00:00", entryType: "flight", ...over }) as unknown as FlightLog
const at = (s: string) => Date.parse(`2026-12-${s}Z`)
const numbers = (l: readonly FlightLog[]) => l.map((x) => x.flightNumber)

// The owner's 26 Dec, six hours late: TR536 off blocks at 0530, after TR537 was to leave.
const tr536 = f("TR536", "2026-12-27", "WSSS", "VVTS", "22:50", "01:05", { outTime: "05:30", inTime: "07:45", blockTime: "02:15" })
const tr537 = f("TR537", "2026-12-27", "VVTS", "WSSS", "02:05", "04:10")

describe("a leg late past the next one's schedule", () => {
  it("still comes first — on the deck, in the duty and in the logbook's list", () => {
    expect(numbers(dutyFlights([tr537, tr536], at("26T21:50:00")))).toEqual(["TR536", "TR537"])
    expect(numbers(dutySectorsOf([tr537, tr536], tr537))).toEqual(["TR536", "TR537"])
    expect(numbers(sortFlights([tr536, tr537]))).toEqual(["TR537", "TR536"])
    expect(numbers(insertFlightSorted([tr537], tr536))).toEqual(["TR537", "TR536"])
  })

  it("passes every leg still to fly, and only those", () => {
    const [a, b, c] = [f("TR450", "2026-12-26", "WSSS", "WMKK", "01:00", "02:15", { outTime: "06:00" }), f("TR451", "2026-12-26", "WMKK", "WSSS", "03:15", "04:35"), f("TR434", "2026-12-26", "WSSS", "WBGG", "05:30", "07:00")]
    const early = f("TR100", "2026-12-26", "WSSS", "WMKP", "00:10", "01:30")
    expect(numbers(inFlownOrder([early, b, c, a], (x) => x))).toEqual(["TR100", "TR450", "TR451", "TR434"])
    expect(numbers(inFlownOrderNewestFirst([a, c, b, early]))).toEqual(["TR434", "TR451", "TR450", "TR100"])
    // Flown legs keep the order they were flown in.
    const flown = [{ ...b, outTime: "03:20" }, a]
    expect(inFlownOrder(flown, (x) => x)).toBe(flown)
  })

  it("moves the leg on to when it can go", () => {
    expect(pushedOn([tr536, tr537]).get("TR537")).toEqual({ outMs: at("27T08:45:00"), inMs: at("27T10:50:00") })
    expect(pushedOn([{ ...tr536, outTime: "23:10", inTime: "01:20", date: "2026-12-26" }, tr537]).size).toBe(0)
  })

  it("keeps the leg to come in the FDP: 13:00, not 9:55 inside 10:15", () => {
    const flights = [tr536, tr537]
    const r = runFDPPipeline(flights, [], new Map(), at("27T08:00:00"))
    expect(r.allDutyPeriods).toHaveLength(1)
    const [dp] = r.allDutyPeriods
    expect([dp.route, dp.sectorCount, dp.fdpEndTime]).toEqual(["WSSS-VVTS-WSSS", 2, "10:50"])
    const [b] = withRunningDuties(buildDutyTimeline(r.allDutyPeriods, new Map(flights.map((x) => [x.id, x]))), at("27T08:00:00"))
    expect(b.sectors.map((s) => s.flightNumber)).toEqual(["TR536", "TR537"])
    expect(b.fdpEndMs).toBe(at("27T10:50:00"))
    expect(b.fdpMinutes).toBe(13 * 60)
    expect(b.unlogged).toBeUndefined()
  })

  it("gives a photo to the leg in the air, not the way back whose schedule has gone by", () => {
    const flying = { ...tr536, inTime: "", blockTime: "00:00" }
    expect(flightToComplete([tr537, flying], at("27T06:30:00"))?.id).toBe("TR536")
    // Forty minutes out on a short sector, the return an hour off: still the one flying.
    const [a, b] = [f("TR450", "2026-12-26", "WSSS", "WMKK", "12:40", "13:35", { outTime: "13:12" }), f("TR451", "2026-12-26", "WMKK", "WSSS", "14:30", "15:30")]
    expect(flightToComplete([a, b], at("26T13:31:00"))?.id).toBe("TR450")
  })

  it("draws a flight gone past midnight UTC against its own evening's schedule", () => {
    const late = f("TR200", "2026-12-27", "WSSS", "WARR", "17:25", "18:30", { outTime: "00:24", inTime: "01:34", blockTime: "01:10" })
    const r = runFDPPipeline([late], [], new Map(), at("27T03:00:00"))
    const [b] = buildDutyTimeline(r.allDutyPeriods, new Map([[late.id, late]]))
    expect(b.sectors[0].scheduled).toEqual({ startMs: at("26T17:25:00"), endMs: at("26T18:30:00") })
  })
})
