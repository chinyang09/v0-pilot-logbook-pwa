/**
 * The routes the door composes (they were `/api/search/aircraft` and
 * `/api/search/airport/candidates`): every aircraft the query could mean, off
 * the Worker's `/search`, each marked `exact`; the registration's flight
 * history asked only when nothing found IS the query and the query could be a
 * whole registration; `exact=1` answering that registration, 404 only when
 * every source answered, 502 when one could not be asked.
 */

import { readFileSync } from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { isCompositeRoute, runCompositeRoute } from "../composite"

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

const aircraftHit = (reg: string, equip = "A320") => ({ id: reg, label: reg, detail: { owner: "Scoot", equip, hex: "76CF4C" }, type: "aircraft" })
const liveHit = (reg: string) => ({ id: "3a1b2c", label: `TR600 / ${reg}`, detail: { reg, ac_type: "A21N", operator: "TGW" }, type: "live" })
const airportHit = (label: string) => ({ id: "x", label, detail: { lat: 1, lon: 2 }, type: "airport" })

const flightList = (registration: string) =>
  json({ ok: true, source: "flight-list", data: { aircraft: { registration, icao24: "76CF4D", typecode: "A320", operator: "Scoot" }, flights: [] } })

describe("composite lookup routes", () => {
  const calls: string[] = []
  let search: () => Response
  let history: () => Response

  beforeEach(() => {
    calls.length = 0
    search = () => json({ ok: true, source: "search", data: {} })
    history = () => json({ ok: false, error: "nothing" }, 404)
    vi.stubEnv("FR24_PROXY_URL", "https://gw.test/")
    vi.stubEnv("FR24_PROXY_SECRET", "s")
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        calls.push(url)
        return url.includes("/aircraft/flights") ? history() : search()
      })
    )
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  const aircraft = (q: string, extra: Record<string, string> = {}) => runCompositeRoute("aircraft/candidates", { q, ...extra })

  it("knows its own routes and no others", () => {
    expect(isCompositeRoute("aircraft/candidates")).toBe(true)
    expect(isCompositeRoute("airport/candidates")).toBe(true)
    expect(isCompositeRoute("search")).toBe(false)
    expect(isCompositeRoute("toString")).toBe(false)
  })

  describe("aircraft/candidates", () => {
    it("answers every candidate a partial registration could be, live flights included, none exact", async () => {
      search = () => json({ ok: true, source: "search", data: { aircraft: [aircraftHit("9V-OFH", "B788")], live: [liveHit("9V-OFJ"), liveHit("9V-OFH")] } })
      const answer = await aircraft("9VO")
      expect(answer.ok).toBe(true)
      const results = answer.ok ? (answer.data as { registration: string; exact: boolean }[]) : []
      expect(results.map((r) => r.registration)).toEqual(["9V-OFH", "9V-OFJ"])
      expect(results.every((r) => !r.exact)).toBe(true)
      // An airframe hit's type wins over the live flight's.
      expect(results[0]).toMatchObject({ typecode: "B788", operator: "Scoot", icao24: "76CF4C", source: "fr24" })
      // Three characters cannot be a whole registration: no history call.
      expect(calls).toEqual(["https://gw.test/search?q=9VO&limit=30"])
    })

    it("puts the exact registration first and asks nothing more", async () => {
      search = () => json({ ok: true, source: "search", data: { aircraft: [aircraftHit("9V-OFJ"), aircraftHit("9V-OFH")] } })
      const answer = await aircraft("9VOFH")
      expect(answer.ok && answer.data[0]).toMatchObject({ registration: "9V-OFH", exact: true })
      expect(calls).toHaveLength(1)
    })

    it("asks the flight history for a whole registration search does not list", async () => {
      search = () => json({ ok: true, source: "search", data: { aircraft: [aircraftHit("9V-TNK")] } })
      history = () => flightList("9V-TNL")
      const answer = await aircraft("9V-TNL")
      const results = answer.ok ? (answer.data as { registration: string; exact: boolean }[]) : []
      expect(results.map((r) => [r.registration, r.exact])).toEqual([["9V-TNL", true]])
      expect(answer.ok && answer.source).toBe("search+flight-list")
      expect(calls[1]).toBe("https://gw.test/aircraft/flights?reg=9V-TNL&limit=1")
    })

    it("is a 502 when every source failed — not an empty answer read as 'nothing'", async () => {
      search = () => json({ ok: false, error: "Upstream failed: Cloudflare challenge" }, 502)
      history = () => json({ ok: false, error: "Upstream failed" }, 502)
      expect(await aircraft("9V-OFH")).toMatchObject({ ok: false, status: 502 })
    })

    it("keeps the candidates it has when only the history failed", async () => {
      search = () => json({ ok: true, source: "search", data: { live: [liveHit("9V-OFHA")] } })
      history = () => json({ ok: false, error: "Upstream failed" }, 502)
      const answer = await aircraft("9V-OFH")
      expect(answer.ok && answer.data).toHaveLength(1)
      expect(calls).toHaveLength(2)
    })

    it("answers nothing for a query shorter than two characters, without asking", async () => {
      expect(await aircraft("9")).toMatchObject({ ok: true, data: [] })
      expect(calls).toEqual([])
    })

    describe("exact=1", () => {
      it("answers the registration alone, asking the history whatever the length", async () => {
        search = () => json({ ok: true, source: "search", data: { aircraft: [aircraftHit("9V-TNA"), aircraftHit("9V-TNL")] } })
        const answer = await aircraft("9vtnl", { exact: "1" })
        expect(answer.ok && answer.data).toEqual([expect.objectContaining({ registration: "9V-TNL", exact: true })])
        expect(calls).toHaveLength(1)

        calls.length = 0
        search = () => json({ ok: true, source: "search", data: { aircraft: [aircraftHit("4X-ABC")] } })
        history = () => flightList("4X-AB")
        expect((await aircraft("4XAB", { exact: "1" })).ok).toBe(true)
        expect(calls).toHaveLength(2)
      })

      it("is 404 only when every source answered and none has it", async () => {
        search = () => json({ ok: true, source: "search", data: { aircraft: [aircraftHit("9V-TNA")] } })
        expect(await aircraft("9V-TNL", { exact: "1" })).toMatchObject({ ok: false, status: 404 })
        search = () => json({ ok: false, error: "No results" }, 404)
        expect(await aircraft("9V-TNL", { exact: "1" })).toMatchObject({ ok: false, status: 404 })
      })

      it("is 502 when a source could not be asked — never a near miss, never 'not found'", async () => {
        search = () => json({ ok: true, source: "search", data: { aircraft: [aircraftHit("9V-TNA")] } })
        history = () => json({ ok: false, error: "Upstream failed" }, 502)
        expect(await aircraft("9V-TNL", { exact: "1" })).toMatchObject({ ok: false, status: 502 })
        search = () => json({ ok: false, error: "challenge" }, 502)
        history = () => json({ ok: false, error: "nothing" }, 404)
        expect(await aircraft("9V-TNL", { exact: "1" })).toMatchObject({ ok: false, status: 502, error: "challenge" })
      })
    })
  })

  describe("airport/candidates", () => {
    it("reads the codes off the search hits, exact first", async () => {
      search = () =>
        json({
          ok: true,
          source: "search",
          data: { airport: [airportHit("Visakhapatnam Airport (VTZ / VOVZ)"), airportHit("Alluri Sitarama Raju International Airport (VTZ / VOVI)")] },
        })
      const answer = await runCompositeRoute("airport/candidates", { q: "VOV" })
      expect(answer.ok && (answer.data as { icao: string }[]).map((c) => c.icao)).toEqual(["VOVI", "VOVZ"])
      expect(calls).toEqual(["https://gw.test/search?q=VOV&limit=30"])
    })

    it("is empty when search has nothing, and passes a failure through", async () => {
      search = () => json({ ok: false, error: "No results" }, 404)
      expect(await runCompositeRoute("airport/candidates", { q: "QQQ" })).toMatchObject({ ok: true, data: [] })
      search = () => json({ ok: false, error: "Upstream failed" }, 502)
      expect(await runCompositeRoute("airport/candidates", { q: "QQQ" })).toMatchObject({ ok: false, status: 502 })
    })
  })
})

describe("flight/suggest and flight/gates", () => {
  const calls: string[] = []
  let answers: Record<string, () => Response>

  const end = (iata: string, icao: string, info: Record<string, string> = {}) => ({ iata, icao, name: iata, timezone: "", gate: "", terminal: "", baggage: "", ...info })
  const flight = (over: Record<string, unknown> = {}) => ({
    fr24Id: "3c8a1b2f", flightNumber: "TR288", callsign: "", status: "", live: false, registration: "9V-TNF", typecode: "A20N", model: "",
    airline: null, origin: end("SIN", "WSSS"), destination: end("KIX", "RJBB"),
    scheduledDeparture: "2026-10-30T02:25:00.000Z", scheduledArrival: "2026-10-30T08:55:00.000Z",
    actualDeparture: null, actualArrival: null, estimatedDeparture: null, estimatedArrival: null, durationSeconds: null,
    ...over,
  })
  const page = (flights: unknown[]) => json({ ok: true, source: "flight-list", data: { page: 1, totalPages: 1, total: flights.length, flights } })

  beforeEach(() => {
    calls.length = 0
    answers = { flight: () => page([flight()]) }
    vi.stubEnv("FR24_PROXY_URL", "https://gw.test/")
    vi.stubEnv("FR24_PROXY_SECRET", "s")
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input))
        calls.push(`${url.pathname}${url.search}`)
        const route = url.pathname.slice(1) + (url.searchParams.get("mode") ? `:${url.searchParams.get("mode")}` : "")
        return (answers[route] ?? (() => json({ ok: false, error: "nothing" }, 404)))()
      })
    )
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it("answers the flight that day from one list call", async () => {
    const answer = await runCompositeRoute("flight/suggest", { number: "tr288", date: "2026-10-30" })
    expect(answer).toMatchObject({ ok: true, data: { basis: "scheduled", registration: "9V-TNF", origin: { icao: "WSSS" } } })
    expect(calls).toEqual(["/flight?number=tr288&limit=100"])
  })

  it("refuses a request without a flight number and a date, and is 404 for a number nobody lists", async () => {
    expect(await runCompositeRoute("flight/suggest", { number: "TR288" })).toMatchObject({ ok: false, status: 400 })
    expect(calls).toEqual([])
    answers.flight = () => json({ ok: false, error: "nothing" }, 404)
    expect(await runCompositeRoute("flight/suggest", { number: "TR999", date: "2026-10-30" })).toMatchObject({ ok: false, status: 404 })
    answers.flight = () => json({ ok: false, error: "challenge" }, 502)
    expect(await runCompositeRoute("flight/suggest", { number: "TR999", date: "2026-10-30" })).toMatchObject({ ok: false, status: 502 })
  })

  it("reads the gates off the departures board at the origin and the arrivals board at the destination", async () => {
    answers["airport/schedule:departures"] = () => page([flight({ origin: end("", "", { gate: "D41", terminal: "1" }) })])
    answers["airport/schedule:arrivals"] = () => page([flight({ destination: end("", "", { gate: "12", terminal: "1", baggage: "5" }) })])
    const answer = await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-10-30" })
    expect(answer).toMatchObject({
      ok: true,
      data: { source: "board", departure: { airport: "SIN", gate: "D41", terminal: "1" }, arrival: { airport: "KIX", gate: "12", baggage: "5" } },
    })
    // Each board from an hour before the scheduled time.
    expect(calls).toContain(`/airport/schedule?code=SIN&mode=departures&limit=100&timestamp=${Date.parse("2026-10-30T02:25:00Z") / 1000 - 3600}`)
  })

  it("asks the tracked flight first when it is live", async () => {
    answers.flight = () => page([flight({ live: true })])
    answers["flight/details"] = () =>
      json({ ok: true, source: "clickhandler", data: flight({ origin: end("SIN", "WSSS", { gate: "D40" }), destination: end("KIX", "RJBB", { gate: "8" }) }) })
    const answer = await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-10-30" })
    expect(answer).toMatchObject({ ok: true, data: { source: "live", departure: { gate: "D40" }, arrival: { gate: "8" } } })
    expect(calls.some((c) => c.startsWith("/airport/schedule"))).toBe(false)
  })

  const record = (name: string) => readFileSync(path.join(__dirname, "fixtures/flightview", name), "utf8")
  const recordJson = (name: string, over: (f: Record<string, unknown>) => void = () => {}) => {
    const body = JSON.parse(record(name))
    over(body.flight)
    return () => new Response(JSON.stringify(body), { status: 200 })
  }
  const dec15 = {
    scheduledDeparture: "2026-12-15T02:25:00.000Z",
    scheduledArrival: "2026-12-15T05:25:00.000Z",
    destination: end("DPS", "WADD"),
  }

  it("takes the flight's own record — gates, belt, block times and the inbound — over the boards, at any airport", async () => {
    answers["api/v2/flight/TR/288"] = recordJson("tr288-arrived.json")
    answers["airport/schedule:departures"] = () => page([flight({ origin: end("", "", { gate: "D41", terminal: "1" }) })])
    const answer = await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-10-30" })
    expect(answer).toMatchObject({
      ok: true,
      source: "flight-record",
      data: {
        source: "airport",
        departure: { airport: "SIN", gate: "C19", terminal: "1" },
        arrival: { baggage: "4" },
        inboundFlight: "TR135",
        // Its departure is the take-off: no OUT.
        times: { actualDeparture: null, takeOff: "2026-12-15T02:47:00.000Z", actualArrival: "2026-12-15T05:08:00.000Z", source: "airport" },
      },
    })
    // Asked by the departure's local date at its origin.
    expect(calls).toContain("/api/v2/flight/TR/288?departureDate=2026-10-30&departureAirport=SIN")
  })

  it("asks the gateway when the record refuses the app's servers", async () => {
    answers["api/v2/flight/TR/288"] = () => new Response("Forbidden", { status: 403 })
    answers["flight/view"] = () => json({ ok: true, source: "flight-record", data: { json: record("tr288-arrived.json") } })
    const answer = await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-10-30" })
    expect(answer).toMatchObject({ ok: true, data: { departure: { gate: "C19" }, inboundFlight: "TR135" } })
    expect(calls).toContain("/flight/view?number=TR288&date=2026-10-30&dep=SIN")
  })

  it("finds the onward flight: the return that names ours as its inbound", async () => {
    answers.flight = () => page([flight(dec15)])
    answers["api/v2/flight/TR/288"] = recordJson("tr288-arrived.json")
    answers["api/v2/flight/TR/289"] = recordJson("tr289-departed.json")
    const answer = await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-12-15" })
    expect(answer).toMatchObject({ ok: true, data: { onwardFlight: "TR289", onwardDeparture: "2026-12-15T06:25:00.000Z" } })
    expect(calls).toContain("/api/v2/flight/TR/289?departureDate=2026-12-15&departureAirport=DPS")
    // Not a return of another day's TR288.
    answers["api/v2/flight/TR/289"] = recordJson("tr289-departed.json", (f) => ((f.previousFlight as Record<string, unknown>).departureDate = "2026-12-14"))
    const other = await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-12-15" })
    expect(other.ok && other.data.onwardFlight).toBe("")
  })

  it("with onward=1, scans the airline's departures after a leg back into base for the one we are the inbound of", async () => {
    answers.flight = () =>
      page([
        flight({
          flightNumber: "TR289",
          origin: end("DPS", "WADD"),
          destination: end("SIN", "WSSS"),
          scheduledDeparture: "2026-12-15T06:25:00.000Z",
          scheduledArrival: "2026-12-15T09:20:00.000Z",
        }),
      ])
    answers["api/v2/flight/TR/289"] = recordJson("tr289-departed.json")
    answers["airport/schedule:departures"] = () =>
      page([
        flight({ flightNumber: "SQ1", scheduledDeparture: "2026-12-15T10:00:00.000Z" }),
        flight({ flightNumber: "TR300", scheduledDeparture: "2026-12-15T10:00:00.000Z" }),
        flight({ flightNumber: "TR302", scheduledDeparture: "2026-12-15T11:00:00.000Z" }),
        flight({ flightNumber: "TR304", scheduledDeparture: "2026-12-15T23:00:00.000Z" }),
      ])
    answers["api/v2/flight/TR/302"] = recordJson("tr288-scheduled.json", (f) => {
      f.previousFlight = { airlineCode: "TR", flightNumber: 289, departureDate: "2026-12-15", departureAirport: "DPS" }
    })
    answers["api/v2/flight/TR/300"] = recordJson("tr288-scheduled.json")
    const answer = await runCompositeRoute("flight/gates", { number: "TR289", date: "2026-12-15", onward: "1" })
    expect(answer).toMatchObject({ ok: true, data: { onwardFlight: "TR302", arrival: { gate: "C16" }, inboundFlight: "TR288" } })
    // Only the airline's, and only those leaving within six hours of our arrival.
    expect(calls.some((c) => c.includes("/SQ/1?"))).toBe(false)
    expect(calls.some((c) => c.includes("/TR/304?"))).toBe(false)
    // Without onward=1 an odd number (a return) asks nothing more.
    calls.length = 0
    const plain = await runCompositeRoute("flight/gates", { number: "TR289", date: "2026-12-15" })
    expect(plain.ok && plain.data.onwardFlight).toBe("")
    expect(calls.some((c) => c.includes("/TR/302?"))).toBe(false)
  })

  it("before any record names it, reads the onward and the inbound off the gates, as expected", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-27T02:30:00Z"))
    try {
      const due = { flightNumber: "TR537", registration: "", typecode: "A21N", origin: end("SGN", "VVTS"), destination: end("SIN", "WSSS"), scheduledDeparture: "2026-12-27T02:05:00.000Z", scheduledArrival: "2026-12-27T04:10:00.000Z" }
      answers.flight = () => page([flight(due)])
      answers["airport/schedule:arrivals"] = () =>
        page([
          flight({ ...due, destination: end("", "", { gate: "D32" }) }),
          // Into our own departure gate, before we leave.
          flight({ flightNumber: "TR536", registration: "9V-NCE", typecode: "A21N", destination: end("", "", { gate: "7" }), scheduledDeparture: "2026-12-26T22:50:00.000Z", scheduledArrival: "2026-12-27T01:05:00.000Z" }),
        ])
      answers["airport/schedule:departures"] = () =>
        page([
          flight({ ...due, origin: end("", "", { gate: "7" }) }),
          flight({ flightNumber: "TR698", registration: "", typecode: "A21N", origin: end("", "", { gate: "D32" }), destination: end("CNX", "VTCC"), scheduledDeparture: "2026-12-27T05:35:00.000Z" }),
        ])
      const answer = await runCompositeRoute("flight/gates", { number: "TR537", date: "2026-12-27", onward: "1", inbound: "1" })
      expect(answer).toMatchObject({
        ok: true,
        data: {
          onwardFlight: "TR698",
          onwardDeparture: "2026-12-27T05:35:00.000Z",
          onwardExpected: { gate: "D32", to: { iata: "CNX" } },
          inboundFlight: "TR536",
          inboundByGate: { gate: "7", registration: "9V-NCE" },
        },
      })
      // Neither asked for, neither read.
      const plain = await runCompositeRoute("flight/gates", { number: "TR537", date: "2026-12-27" })
      expect(plain.ok && [plain.data.onwardFlight, plain.data.inboundFlight, "onwardExpected" in plain.data]).toEqual(["", "", false])
    } finally {
      vi.useRealTimers()
    }
  })

  it("keeps the aeroplane at the gate once the record names the flight that brought it, and not another's", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-15T04:00:00Z"))
    try {
      answers.flight = () => page([flight({ ...dec15, registration: "" })])
      const at = Date.parse(dec15.scheduledDeparture)
      const names = (flightNumber: number) =>
        recordJson("tr288-arrived.json", (f) => {
          f.previousFlight = { airlineCode: "TR", flightNumber, departureDate: "2026-12-15", departureAirport: "XIY" }
          ;(f.departure as Record<string, unknown>).gate = "D35"
        })
      answers["airport/schedule:arrivals"] = () =>
        page([flight({ flightNumber: "TR135", registration: "9V-TNH", origin: end("XIY", "ZLXY"), destination: end("", "", { gate: "D35" }), scheduledDeparture: new Date(at - 6 * 3600_000).toISOString(), scheduledArrival: new Date(at - 2 * 3600_000).toISOString() })])
      answers["api/v2/flight/TR/288"] = names(135)
      const ask = () => runCompositeRoute("flight/gates", { number: "TR288", date: "2026-12-15", inbound: "1" })
      expect(await ask()).toMatchObject({ ok: true, data: { inboundFlight: "TR135", inboundByGate: { registration: "9V-TNH" } } })
      answers["api/v2/flight/TR/288"] = names(280)
      const other = await ask()
      expect(other.ok && [other.data.inboundFlight, other.data.inboundByGate]).toEqual(["TR280", undefined])
    } finally {
      vi.useRealTimers()
    }
  })

  it("takes the return as expected where its record names nobody yet, and not once it names another", async () => {
    // The status before its inbound has flown: TR135 names TR134 only afterwards.
    answers.flight = () => page([flight(dec15)])
    answers["api/v2/flight/TR/288"] = recordJson("tr288-arrived.json")
    const pair = (previousFlight: unknown) =>
      recordJson("tr289-departed.json", (f) => {
        f.previousFlight = previousFlight
      })
    answers["api/v2/flight/TR/289"] = pair(null)
    const expected = await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-12-15" })
    expect(expected).toMatchObject({ ok: true, data: { onwardFlight: "TR289", onwardExpected: { gate: "", to: { iata: "SIN" } } } })
    answers["api/v2/flight/TR/289"] = pair({ airlineCode: "TR", flightNumber: 280, departureDate: "2026-12-15", departureAirport: "SIN" })
    const other = await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-12-15" })
    expect(other.ok && [other.data.onwardFlight, other.data.onwardExpected]).toEqual(["", undefined])
  })

  it("logs a flight from the record's times ten days back — OFF recorded, IN an estimate", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-15T12:00:00Z"))
    try {
      answers["api/v2/flight/TR/288"] = recordJson("tr288-arrived.json")
      const answer = await runCompositeRoute("flight/times", { number: "TR288", date: "2026-12-15", out: "02:25", dep: "SIN", tz: "480" })
      // OFF recorded; the arrival time only an estimate of the IN.
      expect(answer).toMatchObject({ ok: true, data: { off: "2026-12-15T02:47:00.000Z", in: "2026-12-15T05:08:00.000Z", derived: ["out", "in"] } })
      expect(answer.ok && answer.source).toContain("flight-record")
    } finally {
      vi.useRealTimers()
    }
  })

  it("carries the live times: the tracker's, and the flight's own record's", async () => {
    answers["flight/details"] = () =>
      json({ ok: true, source: "clickhandler", data: flight({ origin: end("SIN", "WSSS", { gate: "D40" }), estimatedArrival: "2026-10-30T09:20:00.000Z", actualDeparture: "2026-10-30T02:50:00.000Z" }) })
    answers.flight = () => page([flight({ live: true })])
    expect(await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-10-30" })).toMatchObject({
      ok: true,
      data: { times: { actualDeparture: null, takeOff: "2026-10-30T02:50:00.000Z", estimatedArrival: "2026-10-30T09:20:00.000Z", source: "tracker" } },
    })
    answers["api/v2/flight/TR/288"] = () => new Response(record("tr288-arrived.json"), { status: 200 })
    answers.flight = () => page([flight()])
    const answer = await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-10-30" })
    expect(answer.ok && answer.data.times?.source).toBe("airport")
  })

  it("is an answer with no gate when none is published — and a failure when no board could be read", async () => {
    answers["airport/schedule:departures"] = () => page([])
    answers["airport/schedule:arrivals"] = () => page([])
    expect(await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-10-30" })).toMatchObject({
      ok: true,
      data: { source: "none", departure: { gate: "" }, arrival: { gate: "" } },
    })
    answers["airport/schedule:departures"] = () => json({ ok: false, error: "challenge" }, 502)
    answers["airport/schedule:arrivals"] = () => json({ ok: false, error: "challenge" }, 502)
    expect(await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-10-30" })).toMatchObject({ ok: false, status: 502 })
    // A date the list has no flight on.
    expect(await runCompositeRoute("flight/gates", { number: "TR288", date: "2026-12-30" })).toMatchObject({ ok: false, status: 404 })
  })
})

describe("aircraft/whereabouts", () => {
  const calls: string[] = []
  let answers: Record<string, () => Response>
  const end = (iata: string, info: Record<string, string> = {}) => ({ iata, icao: "", name: iata, timezone: "", gate: "", terminal: "", baggage: "", ...info })
  const flight = (over: Record<string, unknown>) => ({
    fr24Id: "3c8a1b2f", flightNumber: "TR289", callsign: "", status: "", live: false, registration: "9V-NCA", typecode: "A21N", model: "",
    airline: null, origin: end("DPS"), destination: end("SIN"),
    scheduledDeparture: null, scheduledArrival: null, actualDeparture: null, actualArrival: null,
    estimatedDeparture: null, estimatedArrival: null, durationSeconds: null,
    ...over,
  })
  const soon = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()

  beforeEach(() => {
    calls.length = 0
    vi.stubEnv("FR24_PROXY_URL", "https://gw.test/")
    vi.stubEnv("FR24_PROXY_SECRET", "s")
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input))
        calls.push(url.pathname)
        return (answers[url.pathname.slice(1)] ?? (() => json({ ok: false, error: "nothing" }, 404)))()
      })
    )
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  const list = (...flights: unknown[]) => () =>
    json({ ok: true, source: "flight-list", data: { aircraft: { registration: "9V-NCA", typecode: "A21N" }, page: 1, totalPages: 1, total: flights.length, flights } })

  it("answers a landed inbound with its arrival gate off the arrivals board, and the flight after it", async () => {
    answers = {
      "aircraft/flights": list(
        flight({ flightNumber: "TR288", origin: end("SIN"), destination: end("DPS"), scheduledDeparture: soon(60) }),
        flight({ scheduledDeparture: soon(-200), actualDeparture: soon(-195), actualArrival: soon(-30), scheduledArrival: soon(-25) })
      ),
      "airport/schedule": () =>
        json({ ok: true, source: "airport.json", data: { flights: [flight({ scheduledDeparture: soon(-200), destination: end("", { gate: "D41", terminal: "1" }) })] } }),
    }
    const answer = await runCompositeRoute("aircraft/whereabouts", { reg: "9V-NCA", at: soon(60) })
    expect(answer).toMatchObject({
      ok: true,
      data: { inbound: { flightNumber: "TR289", status: "landed", arrivalGate: "D41", arrivalTerminal: "1" }, next: { flightNumber: "TR288" } },
    })
    expect(calls).toEqual(["/aircraft/flights", "/airport/schedule"])
  })

  it("takes a live inbound's gate from the tracked flight, without the board", async () => {
    answers = {
      "aircraft/flights": list(flight({ live: true, scheduledDeparture: soon(-120), actualDeparture: soon(-115), estimatedArrival: soon(30) })),
      "flight/details": () => json({ ok: true, source: "clickhandler", data: flight({ destination: end("SIN", { gate: "C11", terminal: "1" }) }) }),
    }
    const answer = await runCompositeRoute("aircraft/whereabouts", { reg: "9V-NCA" })
    expect(answer).toMatchObject({ ok: true, data: { inbound: { status: "airborne", arrivalGate: "C11" }, next: null } })
    expect(calls).toEqual(["/aircraft/flights", "/flight/details"])
  })

  it("refuses without a registration, and is 404 for one nobody lists", async () => {
    answers = {}
    expect(await runCompositeRoute("aircraft/whereabouts", {})).toMatchObject({ ok: false, status: 400 })
    expect(await runCompositeRoute("aircraft/whereabouts", { reg: "9V-ZZZ" })).toMatchObject({ ok: false, status: 404 })
  })
})
