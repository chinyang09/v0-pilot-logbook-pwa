import { readFileSync } from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  candidateLocalDates,
  fetchFlightTimes,
  flightTimesUrl,
  hasArrived,
  parseFlightTimesPage,
  pickFlightTimes,
  splitFlightNumber,
  type FlightTimesRecord,
} from "../flightstats"
import { runCompositeRoute } from "../composite"

// Real flight-status pages (30 Nov 2026): the page's own state script, the
// styles and bundles around it dropped.
const page = (name: string) => readFileSync(path.join(__dirname, "fixtures/flightstats", `${name}.html`), "utf8")
const found = (name: string): FlightTimesRecord => {
  const p = parseFlightTimesPage(page(name))
  if (p.kind !== "found") throw new Error(`${name}: ${p.kind}`)
  return p.record
}

describe("the flight-status page", () => {
  it("reads all four times of a flight that has arrived, and the aeroplane", () => {
    expect(found("arrived-tr561-2026-11-28")).toEqual({
      flightNumber: "TR561",
      departure: "DVO",
      arrival: "SIN",
      departureIcao: "RPMD",
      arrivalIcao: "WSSS",
      scheduledOut: "2026-11-27T21:55:00.000Z",
      scheduledIn: "2026-11-28T01:15:00.000Z",
      out: "2026-11-27T22:30:00.000Z",
      off: "2026-11-27T22:42:00.000Z",
      on: "2026-11-28T01:50:00.000Z",
      in: "2026-11-28T01:59:00.000Z",
      estimatedOut: null,
      estimatedIn: null,
      status: "landed",
      registration: "9V-NCB",
      departureGate: "",
      arrivalGate: "D40",
      baggage: "17",
      derived: [],
    })
    expect(hasArrived(found("arrived-tr561-2026-11-28"))).toBe(true)
  })

  it("reads a flight in the air: OUT and OFF, its IN only estimated — not arrived", () => {
    const r = found("cruising-tr289-2026-11-30")
    expect(r).toMatchObject({
      flightNumber: "TR289",
      departure: "DPS",
      arrival: "SIN",
      out: "2026-11-30T06:23:00.000Z",
      off: "2026-11-30T06:37:00.000Z",
      on: null,
      in: null,
      estimatedIn: "2026-11-30T08:59:00.000Z",
      status: "airborne",
      registration: "9V-TNG",
    })
    expect(hasArrived(r)).toBe(false)
  })

  it("reads a flight still to fly: its schedule and no times", () => {
    const r = found("scheduled-tr652-2026-11-30")
    expect(r).toMatchObject({ flightNumber: "TR652", departure: "SIN", arrival: "HKT", out: null, off: null, on: null, in: null, status: "scheduled" })
    expect(hasArrived(r)).toBe(false)
  })

  it("tells a date it no longer reaches from a flight it does not know", () => {
    expect(parseFlightTimesPage(page("out-of-range-tr561-2026-11-20"))).toEqual({ kind: "out_of_range" })
    expect(parseFlightTimesPage(page("no-flight-tr9999-2026-11-28"))).toEqual({ kind: "none" })
  })

  it("rejects a page that is not the flight-status page — never read as no flight", () => {
    expect(() => parseFlightTimesPage("<html><body>Request blocked</body></html>")).toThrow()
    expect(() => parseFlightTimesPage('<script>window.__data={"App":{}}</script>')).toThrow()
    expect(() => parseFlightTimesPage("<script>window.__data={not json</script>")).toThrow()
  })

  it("a diverted flight is not arrived, whatever its IN", () => {
    const r = { ...found("arrived-tr561-2026-11-28"), status: "diverted" as const }
    expect(hasArrived(r)).toBe(false)
  })

  it("splits a flight number and builds the page's address on the LOCAL date", () => {
    expect(splitFlightNumber("TR0561")).toEqual(["TR", "561"])
    expect(splitFlightNumber("tr 627r")).toEqual(["TR", "627R"])
    expect(splitFlightNumber("288")).toBeNull()
    expect(flightTimesUrl("TR", "561", "2026-11-28")).toBe(
      "https://www.flightstats.com/v2/flight-details/TR/561?year=2026&month=11&date=28",
    )
  })

  it("asks the one local date the departure's offset names, else the days a real offset could reach", () => {
    const out = Date.parse("2026-11-27T21:55:00Z") // 05:55 on the 28th in Davao (UTC+8)
    expect(candidateLocalDates(out, 480)).toEqual(["2026-11-28"])
    expect(candidateLocalDates(out, -300)).toEqual(["2026-11-27"])
    expect(candidateLocalDates(out)).toEqual(["2026-11-27", "2026-11-28"])
    expect(candidateLocalDates(Date.parse("2026-11-28T03:00:00Z"))).toEqual(["2026-11-28", "2026-11-27"])
  })

  it("picks the record that IS the flight: its departure, scheduled out within twelve hours", () => {
    const a = found("arrived-tr561-2026-11-28")
    const nextDay = { ...a, scheduledOut: "2026-11-28T21:55:00.000Z" }
    expect(pickFlightTimes([nextDay, a], Date.parse("2026-11-27T21:55:00Z"))).toBe(a)
    expect(pickFlightTimes([a], Date.parse("2026-11-27T21:55:00Z"), "SIN")).toBeNull()
    expect(pickFlightTimes([a], Date.parse("2026-11-27T21:55:00Z"), "RPMD")).toBe(a)
    expect(pickFlightTimes([a], Date.parse("2026-11-29T21:55:00Z"))).toBeNull()
  })

  it("asks as a browser would, and rejects an answer that is not the page", async () => {
    const fetchImpl = vi.fn(async () => new Response(page("arrived-tr561-2026-11-28")))
    const p = await fetchFlightTimes("TR561", "2026-11-28", 1000, fetchImpl as unknown as typeof fetch)
    expect(p.kind).toBe("found")
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toContain("/v2/flight-details/TR/561?year=2026&month=11&date=28")
    expect((init.headers as Record<string, string>)["user-agent"]).toMatch(/Mozilla/)
    const blocked = vi.fn(async () => new Response("challenge", { status: 403 }))
    await expect(fetchFlightTimes("TR561", "2026-11-28", 1000, blocked as unknown as typeof fetch)).rejects.toThrow()
  })
})

describe("flight/times", () => {
  // The pages are of 28 Nov; the route asks the status page only within its reach of now.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-11-30T07:00:00Z"))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const serve = (pages: Record<string, string | null>) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        const day = /date=(\d+)/.exec(url)?.[1] ?? ""
        const name = pages[day]
        if (name === undefined) return new Response(page("no-flight-tr9999-2026-11-28"))
        if (name === null) return new Response("blocked", { status: 403 })
        return new Response(page(name))
      }),
    )

  it("answers the flight's four times off the local date its offset names", async () => {
    serve({ "28": "arrived-tr561-2026-11-28" })
    const answer = await runCompositeRoute("flight/times", { number: "TR561", date: "2026-11-27", out: "21:55", dep: "DVO", tz: "480" })
    expect(answer).toMatchObject({ ok: true, data: { in: "2026-11-28T01:59:00.000Z", status: "landed" } })
  })

  it("without an offset asks the days either side and keeps the one that is this flight", async () => {
    serve({ "28": "arrived-tr561-2026-11-28" })
    const answer = await runCompositeRoute("flight/times", { number: "TR561", date: "2026-11-27", out: "21:55" })
    expect(answer).toMatchObject({ ok: true, data: { out: "2026-11-27T22:30:00.000Z" } })
  })

  it("404 when the page answered and has no such flight; 502 when it could not be read", async () => {
    serve({})
    expect(await runCompositeRoute("flight/times", { number: "TR561", date: "2026-11-27", out: "21:55", tz: "480" })).toMatchObject({
      ok: false,
      status: 404,
    })
    serve({ "28": null })
    expect(await runCompositeRoute("flight/times", { number: "TR561", date: "2026-11-27", out: "21:55", tz: "480" })).toMatchObject({
      ok: false,
      status: 502,
    })
    expect(await runCompositeRoute("flight/times", { number: "TR561", date: "2026-11-27" })).toMatchObject({ ok: false, status: 400 })
  })
})
