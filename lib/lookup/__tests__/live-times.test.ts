import { readFileSync } from "fs"
import path from "path"
import { describe, expect, it } from "vitest"
import { liveTimes, lateAtStand, saysCancelled } from "../live-times"
import { parseFlightViewAnswer, type FlightViewFlight } from "../flightview"
import type { FlightTimesRecord } from "../flightstats"

const NOW = Date.parse("2026-12-26T15:36:00Z")
const z = (hhmm: string) => `2026-12-26T${hhmm}:00.000Z`

const record = (over: { dep?: object; arr?: object; status?: string } = {}) =>
  ({
    status: over.status ?? "airborne",
    departure: { estimated: null, gateTime: null, runwayTime: null, ...over.dep },
    arrival: { estimated: null, gateTime: null, runwayTime: null, ...over.arr },
  }) as unknown as FlightViewFlight
const page = (over: Partial<FlightTimesRecord>) =>
  ({ out: null, off: null, on: null, in: null, estimatedOut: null, estimatedIn: null, status: "airborne", ...over }) as FlightTimesRecord

describe("liveTimes — each source for what it records", () => {
  it("TR698, off blocks 3 late and airborne 17 late: its OUT is the pushback, never the take-off", () => {
    const tracker = { estimatedDeparture: null, actualDeparture: z("05:52"), estimatedArrival: null, actualArrival: z("08:21") }
    const rec = record({ status: "landed", dep: { runwayTime: z("05:52") }, arr: { runwayTime: z("08:21") } })
    const st = page({ status: "landed", out: z("05:38"), off: z("05:52"), on: z("08:22"), in: z("08:24") })
    expect(liveTimes(tracker, rec, st, NOW)).toMatchObject({ actualDeparture: z("05:38"), takeOff: z("05:52"), landing: z("08:22"), actualArrival: z("08:24") })
    // Without the status page the take-off and the landing are said as what they are.
    expect(liveTimes(tracker, rec, null, NOW)).toMatchObject({ actualDeparture: null, takeOff: z("05:52"), landing: z("08:21"), actualArrival: null })
    expect(liveTimes(tracker, null, null, NOW)).toMatchObject({ actualDeparture: null, takeOff: z("05:52"), landing: z("08:21"), actualArrival: null, source: "tracker" })
  })

  it("the record's 'gate' times: the OUT before take-off; the IN at Jakarta, the landing over again at Bali", () => {
    expect(liveTimes(null, record({ dep: { gateTime: z("15:25") } }), null, NOW)).toMatchObject({ actualDeparture: z("15:25"), takeOff: null })
    const landed = (at: string) => ({ estimatedDeparture: null, actualDeparture: null, estimatedArrival: null, actualArrival: z(at) })
    expect(liveTimes(landed("06:16"), record({ arr: { gateTime: z("06:24") } }), null, NOW)).toMatchObject({ landing: z("06:16"), actualArrival: z("06:24") })
    expect(liveTimes(landed("10:56"), record({ arr: { gateTime: z("10:56") } }), null, NOW)).toMatchObject({ landing: z("10:56"), actualArrival: null })
  })

  it("TR435, due out and still at the gate: only on the status page's word", () => {
    const waiting = record({ status: "scheduled", dep: { estimated: z("14:25") } })
    expect(liveTimes(null, waiting, page({ status: "scheduled" }), NOW).atGateAt).toBe(z("15:36"))
    expect(liveTimes(null, waiting, null, NOW).atGateAt).toBeNull()
    expect(liveTimes(null, record({ dep: { runwayTime: z("15:30") } }), page({ status: "scheduled" }), NOW).atGateAt).toBeNull()
  })
})

describe("saysCancelled", () => {
  const read = parseFlightViewAnswer(JSON.parse(readFileSync(path.join(__dirname, "fixtures/flightview/wn1741-cancelled.json"), "utf8")))
  const wn1741 = read.kind === "found" ? read.flight : null

  it("a real cancelled flight, by either source", () => {
    expect(wn1741?.status).toBe("cancelled")
    expect(saysCancelled("Scheduled", wn1741, null)).toBe(true)
    expect(saysCancelled("Scheduled", wn1741, page({ status: "cancelled" }))).toBe(true)
    expect(saysCancelled("Canceled", null, null)).toBe(true)
  })

  it("not while another source has it going", () => {
    expect(saysCancelled("Canceled", wn1741, page({ status: "scheduled" }))).toBe(false)
    expect(saysCancelled("Canceled", record({ status: "airborne" }), null)).toBe(false)
    expect(saysCancelled("Scheduled", null, null)).toBe(false)
  })
})

it("an airport's delay is read at the stand", () => {
  expect(lateAtStand(41, "dep")).toBe(26)
  expect(lateAtStand(18, "arr")).toBe(24)
  expect(lateAtStand(9, "dep")).toBe(0)
})
