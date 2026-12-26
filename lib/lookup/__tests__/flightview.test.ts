import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import {
  FLIGHTVIEW_API,
  fetchFlightView,
  flightViewPath,
  flightViewTimeToIso,
  flightViewTimes,
  isOnwardOf,
  localDateAt,
  parseFlightViewAnswer,
  type FlightViewFlight,
} from "../flightview"
import { dashRegistration } from "@/lib/utils/string"

// Real answers from the flight-record service (15 Dec 2026).
const fixture = (name: string) => JSON.parse(readFileSync(path.join(__dirname, "fixtures/flightview", name), "utf8"))
const found = (name: string): FlightViewFlight => {
  const a = parseFlightViewAnswer(fixture(name))
  if (a.kind !== "found") throw new Error(`${name}: ${a.kind}`)
  return a.flight
}

describe("the flight-record service's answer", () => {
  it("reads an arrived flight: the gate, the belt, OFF and IN, the type and the inbound", () => {
    expect(found("tr288-arrived.json")).toEqual({
      flightNumber: "TR288",
      status: "landed",
      statusText: "Arrived",
      departure: {
        airport: "SIN",
        gate: "C19",
        terminal: "1",
        scheduled: "2026-12-15T02:25:00.000Z",
        estimated: null,
        gateTime: null,
        runwayTime: "2026-12-15T02:47:00.000Z",
        offsetMinutes: 480,
      },
      arrival: {
        airport: "DPS",
        gate: "",
        terminal: "I",
        baggage: "4",
        scheduled: "2026-12-15T05:25:00.000Z",
        estimated: null,
        gateTime: "2026-12-15T05:08:00.000Z",
        runwayTime: null,
        offsetMinutes: 480,
      },
      aircraftType: "32N",
      aircraftName: "Airbus A320neo",
      previousFlight: { flightNumber: "TR135", date: "2026-12-15", departure: "XIY" },
    })
  })

  it("reads a flight in the air: its OUT, the arrival gate at Singapore, the estimate and the inbound (ours)", () => {
    const f = found("tr289-departed.json")
    expect(f.status).toBe("airborne")
    expect(f.departure.gateTime).toBe("2026-12-15T06:33:00.000Z") // 14:33 at DPS (UTC+8)
    expect(f.arrival).toMatchObject({ airport: "SIN", gate: "C16", terminal: "1", baggage: "11", estimated: "2026-12-15T09:05:00.000Z" })
    expect(f.previousFlight).toEqual({ flightNumber: "TR288", date: "2026-12-15", departure: "SIN" })
  })

  it("reads a flight still to come: scheduled, no gate yet, no inbound named", () => {
    const f = found("tr288-scheduled.json")
    expect(f.status).toBe("scheduled")
    expect(f.departure).toMatchObject({ gate: "", scheduled: "2026-12-16T02:25:00.000Z" })
    expect(f.previousFlight).toBeNull()
  })

  it("asks for the leg when a number flies two that day, and knows none", () => {
    expect(parseFlightViewAnswer(fixture("sq26-two-legs.json"))).toEqual({ kind: "legs", departures: ["FRA", "SIN"] })
    expect(found("sq26-sin.json")).toMatchObject({ flightNumber: "SQ26", departure: { airport: "SIN" }, arrival: { airport: "FRA" } })
    // Frankfurt's own offset (+01:00) for the arrival.
    expect(found("sq26-sin.json").arrival.scheduled).toBe("2026-12-16T05:40:00.000Z")
    expect(parseFlightViewAnswer(fixture("tr9999-none.json"))).toEqual({ kind: "none" })
  })

  it("rejects what is not its answer rather than read it as no flight", () => {
    expect(() => parseFlightViewAnswer("<html>")).toThrow()
    expect(() => parseFlightViewAnswer({ error: "Forbidden" })).toThrow()
    expect(() => parseFlightViewAnswer(fixture("route-sin-cgk.json"))).toThrow()
  })

  it("dates a time by the end's offset, the year that puts it nearest", () => {
    expect(flightViewTimeToIso("23:55, Dec 31", 480, Date.parse("2026-12-31T15:55:00Z"))).toBe("2026-12-31T15:55:00.000Z")
    expect(flightViewTimeToIso("06:10, Jan 1", 480, Date.parse("2026-12-31T15:55:00Z"))).toBe("2026-12-31T22:10:00.000Z")
    expect(flightViewTimeToIso("not a time", 480, Date.now())).toBeNull()
    expect(flightViewTimeToIso("10:25, Dec 15", null, Date.now())).toBeNull()
  })
})

describe("a record that does not say its offset (\"-00:00\", or no date-time at an end)", () => {
  const flight = (name: string, known?: Parameters<typeof parseFlightViewAnswer>[1]) => {
    const a = parseFlightViewAnswer(fixture(name), known)
    if (a.kind !== "found") throw new Error(a.kind)
    return a.flight
  }
  it("is never read as UTC: with nothing else known it gives no time", () => {
    const f = flight("tr537-schedule-only.json")
    expect([f.departure.scheduled, f.arrival.scheduled, f.departure.offsetMinutes]).toEqual([null, null, null])
  })
  it("takes the caller's offset, and works the other end out from the block", () => {
    const f = flight("tr537-schedule-only.json", { departure: 420 })
    expect([f.departure.scheduled, f.arrival.scheduled]).toEqual(["2026-12-27T02:05:00.000Z", "2026-12-27T04:10:00.000Z"])
    // Singapore to London, fourteen hours on, back to Greenwich.
    const lhr = flight("sq318-schedule-only.json", { departure: 480 })
    expect([lhr.arrival.scheduled, lhr.arrival.offsetMinutes]).toEqual(["2026-12-28T19:10:00.000Z", 0])
  })
  it("works an end with no date-time out from the one that has it", () => {
    const f = flight("tr288-one-end.json")
    expect([f.departure.scheduled, f.arrival.scheduled]).toEqual(["2026-12-27T02:25:00.000Z", "2026-12-27T05:25:00.000Z"])
  })
})

describe("asking it", () => {
  it("builds the path on the local date, the origin optional", () => {
    expect(flightViewPath("tr0288", "2026-12-15")).toBe("/v2/flight/TR/288?departureDate=2026-12-15")
    expect(flightViewPath("SQ26", "2026-12-15", "sin")).toBe("/v2/flight/SQ/26?departureDate=2026-12-15&departureAirport=SIN")
    expect(flightViewPath("288", "2026-12-15")).toBeNull()
    // 00:30 SGT on the 16th is the 15th in UTC.
    expect(localDateAt(Date.parse("2026-12-15T16:30:00Z"), 480)).toBe("2026-12-16")
  })

  it("sends the page's headers and rejects a refusal", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(fixture("tr288-arrived.json")), { status: 200 }))
    const a = await fetchFlightView("TR288", "2026-12-15", "SIN", 5000, fetchImpl as unknown as typeof fetch)
    expect(a.kind).toBe("found")
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`${FLIGHTVIEW_API}/v2/flight/TR/288?departureDate=2026-12-15&departureAirport=SIN`)
    expect((init.headers as Record<string, string>).origin).toBe("https://www.flightview.com")
    const refused = vi.fn(async () => new Response("Forbidden", { status: 403 }))
    await expect(fetchFlightView("TR288", "2026-12-15", "SIN", 5000, refused as unknown as typeof fetch)).rejects.toThrow("403")
  })
})

describe("the onward flight", () => {
  it("is the departure that names ours — number, origin and day — as its inbound", () => {
    const tr289 = found("tr289-departed.json")
    expect(isOnwardOf(tr289, { flightNumber: "TR288", departure: "SIN", date: "2026-12-15" })).toBe(true)
    expect(isOnwardOf(tr289, { flightNumber: "TR0288", departure: "SIN" })).toBe(true)
    // Another day's TR288, another flight, another origin.
    expect(isOnwardOf(tr289, { flightNumber: "TR288", departure: "SIN", date: "2026-12-14" })).toBe(false)
    expect(isOnwardOf(tr289, { flightNumber: "TR286", departure: "SIN" })).toBe(false)
    expect(isOnwardOf(tr289, { flightNumber: "SQ288", departure: "SIN" })).toBe(false)
    expect(isOnwardOf(tr289, { flightNumber: "TR288", departure: "KUL" })).toBe(false)
  })
})

describe("as tracked times", () => {
  it("is OFF recorded and IN an ESTIMATE — its 'at gate' time is the landing at DPS — with the gates, no registration", () => {
    expect(flightViewTimes(found("tr288-arrived.json"))).toMatchObject({
      flightNumber: "TR288",
      departure: "SIN",
      arrival: "DPS",
      out: "2026-12-15T02:32:00.000Z",
      off: "2026-12-15T02:47:00.000Z",
      in: "2026-12-15T05:08:00.000Z",
      status: "landed",
      departureGate: "C19",
      baggage: "4",
      registration: "",
      derived: ["out", "in"],
    })
  })

  it("dashes a Singapore registration (moved here with the enquiry's module)", () => {
    expect(dashRegistration("9VTNG")).toBe("9V-TNG")
    expect(dashRegistration("PK-XYZ")).toBe("PK-XYZ")
  })
})
