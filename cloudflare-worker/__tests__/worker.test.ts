/**
 * The FR24 gateway Worker: its normalizers (FR24 shapes in, the app's out) and
 * its lookup chains, run against stand-in upstreams. FR24 cannot be reached
 * from a test, and from most servers at all — that is why the Worker exists —
 * so what is pinned here is what the Worker DOES with each answer; `/probe` on
 * the deployed Worker is what says which upstreams answer.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
// @ts-expect-error — plain JS module with JSDoc types, outside the app's tsconfig
import worker, * as w from "../worker.js"

const challenge = () =>
  new Response("<!DOCTYPE html><html><head><title>Just a moment...</title></head></html>", {
    status: 403,
    headers: { "content-type": "text/html; charset=UTF-8" },
  })
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } })

const CHANGI_DETAILS = {
  name: "Singapore Changi Airport",
  code: { iata: "SIN", icao: "WSSS" },
  position: {
    latitude: 1.35019,
    longitude: 103.994003,
    elevation: 22,
    country: { name: "Singapore", code: "SG", id: 197 },
    region: { city: "Singapore" },
  },
  timezone: { name: "Asia/Singapore", offset: 28800, abbr: "+08", isDst: false },
}

/** A page as the site writes one: its data whole, HTML-escaped, in one attribute. */
const page = (props: unknown) => {
  const escaped = JSON.stringify({ component: "Data/Test", props }).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  return `<!DOCTYPE html><html><body><div id="app" data-page="${escaped}"><h1>Fleet</h1></div></body></html>`
}
const html = (props: unknown) => new Response(page(props), { headers: { "content-type": "text/html" } })

/** The real page's structure (25 Dec 2026), trimmed. */
const SCOOT = {
  airline: { id: 655, name: "Scoot", iata: "TR", icao: "TGW", url: "/data/airlines/tr-tgw" },
  fleet: {
    total: 3,
    families: [
      { id: "type-A320", name: "Airbus A320", code: "A320", count: 1, typeCodes: ["A320"], aircraft: [{ registration: "9V-TRO", msn: null, type: "Airbus A320-232", typeCode: "A320", age: null }] },
      {
        id: "type-B787", name: "Boeing 787", code: "B788", count: 2, typeCodes: ["B788", "B789"],
        aircraft: [
          { registration: "9V-OFA", type: "Boeing 787-8 Dreamliner", typeCode: "B788" },
          { registration: "9V-OFH", type: "Boeing 787-9 Dreamliner", typeCode: "B789" },
        ],
      },
    ],
  },
}

const TIMETABLE = {
  days: ["2026-12-25", "2026-12-26"],
  timeZone: "Asia/Singapore",
  flights: [
    { flightNumber: "TR430", departures: { "2026-12-25": { time: 1798239000, aircraft: "32N" } } },
    { flightNumber: "TR426", departures: { "2026-12-26": { time: 1798243200, aircraft: "A21N" }, "2026-12-25": { time: 1798156800, aircraft: "A21N" } } },
    { flightNumber: "TR498", departures: {} },
  ],
}

describe("normalizers", () => {
  it("reads airport.json details and traffic-stats details alike (elevation vs altitude)", () => {
    const fromApi = w.normalizeAirportDetails(CHANGI_DETAILS)
    expect(fromApi).toEqual({
      icao: "WSSS",
      iata: "SIN",
      name: "Singapore Changi Airport",
      city: "Singapore",
      country: "Singapore",
      countryCode: "SG",
      latitude: 1.35019,
      longitude: 103.994003,
      elevation: 22,
      timezone: "Asia/Singapore",
      timezoneOffsetSeconds: 28800,
    })
    const { elevation, ...rest } = CHANGI_DETAILS.position
    const fromTraffic = w.normalizeAirportDetails({ ...CHANGI_DETAILS, position: { ...rest, altitude: elevation } })
    expect(fromTraffic).toEqual(fromApi)
  })

  it("refuses an airport with no code or no position, rather than placing it at 0,0", () => {
    expect(w.normalizeAirportDetails({ ...CHANGI_DETAILS, code: {} })).toBeNull()
    expect(w.normalizeAirportDetails({ ...CHANGI_DETAILS, position: { latitude: 1.3 } })).toBeNull()
    expect(w.airportFromPage({ name: "X", icao: "XXXX", latitude: "", longitude: 5 })).toBeNull()
    expect(w.normalizeAirportDetails(null)).toBeNull()
  })

  it("takes an airport's codes out of a search hit's label", () => {
    const hit = { id: "SIN", label: "Singapore Changi Airport (SIN / WSSS)", detail: { lat: 1.35, lon: 103.99 }, type: "airport" }
    expect(w.airportFromSearchHit(hit)).toMatchObject({ icao: "WSSS", iata: "SIN", name: "Singapore Changi Airport", timezone: "" })
  })

  it("maps an aircraft search hit the way the app always has (owner → operator)", () => {
    const hit = { id: "9V-TNL", label: "9V-TNL", detail: { owner: "Scoot", equip: "a320", hex: "76cf4c" }, type: "aircraft" }
    expect(w.normalizeAircraftHit(hit)).toMatchObject({ registration: "9V-TNL", icao24: "76CF4C", typecode: "A320", operator: "Scoot" })
    expect(w.normalizeAircraftHit({ ...hit, type: "airport" })).toBeNull()
  })

  it("reads a flight list's aircraftInfo", () => {
    const info = {
      model: { code: "A21N", text: "Airbus A321-271NX" },
      registration: "9V-NCA",
      hex: "76b86d",
      serialNo: "10123",
      airline: { name: "Scoot", code: { iata: "TR", icao: "TGW" } },
      owner: { name: "Singapore Airlines" },
    }
    expect(w.normalizeAircraftInfo(info)).toEqual({
      registration: "9V-NCA",
      icao24: "76B86D",
      typecode: "A21N",
      model: "Airbus A321-271NX",
      serialNumber: "10123",
      operator: "Scoot",
      operatorIata: "TR",
      operatorIcao: "TGW",
      owner: "Singapore Airlines",
    })
    expect(w.normalizeAircraftInfo({ registration: "9V-NCA" })).toBeNull()
  })

  it("reads one flight, with epoch seconds as ISO UTC and 0 as unknown", () => {
    const flight = w.normalizeFlight({
      identification: { id: "3c8a1b2f", number: { default: "TR600" }, callsign: "TGW600" },
      status: { text: "Landed 14:05", live: false },
      aircraft: { model: { code: "A21N", text: "Airbus A321neo" }, registration: "9v-nca" },
      airline: { name: "Scoot", code: { iata: "TR", icao: "TGW" } },
      airport: {
        origin: { name: "Singapore Changi", code: { iata: "SIN", icao: "WSSS" }, timezone: { name: "Asia/Singapore" } },
        destination: { name: "Bangkok Suvarnabhumi", code: { iata: "BKK", icao: "VTBS" }, timezone: { name: "Asia/Bangkok" } },
      },
      time: { scheduled: { departure: 1793260800, arrival: 1793269800 }, real: { departure: 1793261400, arrival: 0 } },
    })
    expect(flight).toMatchObject({
      fr24Id: "3c8a1b2f",
      flightNumber: "TR600",
      registration: "9V-NCA",
      origin: { icao: "WSSS", iata: "SIN" },
      destination: { icao: "VTBS", timezone: "Asia/Bangkok" },
      scheduledDeparture: "2026-10-29T08:00:00.000Z",
      actualDeparture: "2026-10-29T08:10:00.000Z",
      actualArrival: null,
    })
  })

  it("carries each end's gate, terminal and baggage belt where the source has them (a board row, the live flight)", () => {
    const flight = w.normalizeFlight({
      identification: { number: { default: "TR288" } },
      airport: {
        origin: { code: { iata: "SIN", icao: "WSSS" }, info: { terminal: "1", gate: "D41", baggage: null } },
        destination: { code: { iata: "KIX", icao: "RJBB" }, info: { terminal: null, gate: null, baggage: null } },
      },
    })
    expect(flight.origin).toMatchObject({ gate: "D41", terminal: "1", baggage: "" })
    expect(flight.destination).toMatchObject({ gate: "", terminal: "", baggage: "" })
    // A flight-list row has no `info` at all.
    expect(w.normalizeFlight({ airport: { origin: { code: { iata: "SIN" } } } }).origin).toMatchObject({ gate: "", terminal: "" })
  })

  it("reads a page's data out of its one attribute, and nothing from a page without it", () => {
    expect(w.pageData(page({ name: `Changi "T5" & <more>`, airline: { name: "Scoot" } }))).toEqual({
      component: "Data/Test",
      props: { name: `Changi "T5" & <more>`, airline: { name: "Scoot" } },
    })
    // An entity in the text itself stays the text it was.
    expect(w.pageData(page({ name: "&quot;" }))?.props.name).toBe("&quot;")
    expect(w.pageData("<html><div id=app></div></html>")).toBeNull()
    expect(w.pageData(`<div data-page="{&quot;props"></div>`)).toBeNull()
  })

  it("lists an airline's airframes by type code, not by the page's families", () => {
    expect(w.fleetTypes(SCOOT.fleet)).toEqual([
      { typecode: "A320", count: 1, aircraft: [{ registration: "9V-TRO", model: "Airbus A320-232" }] },
      { typecode: "B788", count: 1, aircraft: [{ registration: "9V-OFA", model: "Boeing 787-8 Dreamliner" }] },
      { typecode: "B789", count: 1, aircraft: [{ registration: "9V-OFH", model: "Boeing 787-9 Dreamliner" }] },
    ])
    expect(w.fleetTypes({ families: [] })).toEqual([])
    expect(w.fleetTypes(undefined)).toBeNull()
  })

  it("reads a route's timetable by the instant beside each day, the first to leave first", () => {
    // TR430 of "25 Dec" leaves at 22:50Z: the 26th at Changi.
    expect(w.timetableFlights(TIMETABLE)).toEqual([
      { number: "TR426", departures: [{ at: "2026-12-25T00:00:00.000Z", typecode: "A21N" }, { at: "2026-12-26T00:00:00.000Z", typecode: "A21N" }] },
      { number: "TR430", departures: [{ at: "2026-12-25T22:50:00.000Z", typecode: "32N" }] },
    ])
    expect(w.timetableFlights(null)).toEqual([])
  })

  it("says how late an airport runs, and nothing where nothing has moved", () => {
    // WSSS departures and WMKP, 25 Dec 2026.
    const changi = { recent: { delayAvg: 20, percentage: { delayed: 0.76, canceled: 0, trend: "down" }, quantity: { onTime: 10, delayed: 31, canceled: 0 } } }
    expect(w.delaysOf(changi)).toEqual({ flights: 41, averageMinutes: 20, delayed: 31, cancelled: 0, trend: "down" })
    expect(w.delaysOf({ recent: { delayAvg: 0, quantity: { onTime: 0, delayed: 0, canceled: 0 } } })).toBeNull()
    expect(w.delaysOf(undefined)).toBeNull()
  })

  it("reads a flight off a page: its one arrival time is the landing only once it has landed", () => {
    // TR288 of 24 Dec 2026.
    const row = {
      flightId: "431c0f86", callsign: "TGW288", flightNumber: "TR288", scheduledDeparture: 1798079100, actualDeparture: 1798080855,
      scheduledArrival: 1798089900, estimatedDeparture: 1798080855, estimatedArrival: 1798089486, flightTimeSeconds: 8631,
      status: { name: "landed" }, origin: { iata: "SIN", icao: "WSSS", name: "Singapore Changi Airport", timezone: "Asia/Singapore" },
      destination: { iata: "DPS", icao: "WADD", name: "Denpasar", timezone: "Asia/Makassar" }, aircraft: { type: "A21N", registration: "9V-NCE" }, live: false,
    }
    const landed = w.flightFromPage(row, { name: "Scoot", iata: "TR", icao: "TGW" })
    expect(landed).toMatchObject({
      flightNumber: "TR288", registration: "9V-NCE", typecode: "A21N", status: "Landed", origin: { icao: "WSSS" }, destination: { iata: "DPS" },
      scheduledDeparture: "2026-12-24T02:25:00.000Z", actualDeparture: "2026-12-24T02:54:15.000Z", actualArrival: "2026-12-24T05:18:06.000Z", estimatedArrival: null, durationSeconds: 8631,
    })
    // The same fields a flight list's row has, so no reader can tell them apart.
    expect(Object.keys(landed).sort()).toEqual(Object.keys(w.normalizeFlight({})).sort())
    expect(w.flightFromPage({ ...row, status: { name: "estimated" }, live: true })).toMatchObject({ actualArrival: null, estimatedArrival: "2026-12-24T05:18:06.000Z", live: true })
  })

  it("reads the live feed's positional rows and skips its bookkeeping keys", () => {
    // A real row, as data-cloud's feed.js returned it.
    const feed = {
      full_count: 15914,
      version: 4,
      stats: { total: {} },
      "42573dfa": ["76B86D", 1.2721, 104.073, 193, 7100, 249, "", "F-BDWY1", "A21N", "9V-NCM", 1793271015, "SWA", "SIN", "TR129", 0, -128, "TGW129", 0, "TGW"],
    }
    expect(w.parseFeed(feed)).toEqual([
      {
        id: "42573dfa",
        icao24: "76B86D",
        latitude: 1.2721,
        longitude: 104.073,
        heading: 193,
        altitude: 7100,
        groundSpeed: 249,
        squawk: "",
        typecode: "A21N",
        registration: "9V-NCM",
        time: "2026-10-29T10:50:15.000Z",
        originIata: "SWA",
        destinationIata: "SIN",
        flightNumber: "TR129",
        onGround: false,
        verticalSpeed: -128,
        callsign: "TGW129",
        airlineIcao: "TGW",
      },
    ])
    expect(w.parseFeed(null)).toEqual([])
  })

  it("splits search results by stats.count, in order", () => {
    const grouped = w.groupSearch({
      results: [{ id: "a" }, { id: "b" }, { id: "c" }],
      stats: { count: { airport: 1, aircraft: 2 } },
    })
    expect(grouped).toEqual({ airport: [{ id: "a" }], aircraft: [{ id: "b" }, { id: "c" }] })
  })

  it("shapes a payload for the probe's explore mode — keys and types, never the values", () => {
    expect(w.shapeOf({ a: 1, b: "x", c: [{ d: true }, { d: false }], e: null, f: [] })).toEqual({
      a: "number",
      b: "string",
      c: [{ d: "boolean" }, "×2"],
      e: null,
      f: [],
    })
    expect(w.shapeOf({ a: { b: { c: { d: 1 } } } }, 2)).toEqual({ a: { b: "object" } })
    const wide = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`k${i}`, i]))
    expect((w.shapeOf(wide) as Record<string, unknown>)["…"]).toBe("5 more keys")
  })

  it("reads an airline as a page names it", () => {
    expect(w.normalizeAirline({ name: "Scoot", iata: "TR", icao: "TGW" })).toEqual({ name: "Scoot", iata: "TR", icao: "TGW" })
    expect(w.normalizeAirline({ name: "Thrust Flight", iata: null, icao: "TRF" })).toEqual({ name: "Thrust Flight", iata: "", icao: "TRF" })
    expect(w.normalizeAirline({ name: "", iata: "TR" })).toBeNull()
  })
})

describe("routes", () => {
  type Upstream = (url: string) => Response
  let upstream: Upstream
  const store = new Map<string, Response>()

  beforeEach(() => {
    store.clear()
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => upstream(String(input))))
    vi.stubGlobal("caches", {
      default: {
        match: async (key: Request) => store.get(key.url)?.clone(),
        put: async (key: Request, res: Response) => void store.set(key.url, res),
      },
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  const call = async (path: string, env: { PROXY_SECRET?: string } = {}, headers: Record<string, string> = {}) => {
    const pending: Promise<unknown>[] = []
    const res: Response = await worker.fetch(new Request(`https://gw.test${path}`, { headers }), env, {
      waitUntil: (p: Promise<unknown>) => void pending.push(p),
    })
    await Promise.all(pending)
    return { status: res.status, cache: res.headers.get("x-cache"), body: await res.json() }
  }

  it("probes the in-use sources, and the candidates only with explore=1", async () => {
    upstream = (url) =>
      url.includes("flight/list.json") && url.includes("fetchBy=reg")
        ? json({ result: { response: { data: [{ identification: { id: "3a1b" }, time: { real: { departure: 1700000000 } }, aircraft: { images: { large: [] } } }] } } })
        : json({ result: { response: {} } })
    const plain = await call("/probe")
    expect(plain.body.explore).toBeUndefined()
    expect(plain.body.summary.some((line: string) => line.includes("explore:"))).toBe(false)

    const explored = await call("/probe?explore=1")
    expect(Object.keys(explored.body.explore)).toEqual(
      expect.arrayContaining([
        "flight-playback",
        "airport.json departures (one row's airports)",
        "live-feed by airline",
        "in use: flight-list by reg (one flight)",
      ])
    )
    // What the flight-list normalizer leaves on the table shows up in its shape.
    expect(explored.body.explore["in use: flight-list by reg (one flight)"].shape.aircraft).toEqual({ images: { large: [] } })
    expect(explored.body.summary.some((line: string) => line.includes("explore: flight-playback"))).toBe(true)
  })

  it("shows the shape of one public page's data, and a part of it, never another path", async () => {
    upstream = () => html({ ...SCOOT, dispatcher: { userId: 1 } })
    const whole = await call("/probe?page=/data/airlines/tr-tgw/fleet")
    expect(Object.keys(whole.body.shape)).toEqual(["airline", "fleet"])
    expect((await call("/probe?page=/data/airlines/tr-tgw/fleet&at=airline.icao")).body.value).toBe("TGW")
    expect((await call("/probe?page=/user/settings")).status).toBe(400)
    expect((await call("/probe?source=anything")).status).toBe(400)
  })

  it("reads an airline's fleet by its ICAO code without the airline list, and by its IATA code off that list", async () => {
    const asked: string[] = []
    upstream = (url) => {
      asked.push(url.replace("https://www.flightradar24.com", ""))
      return url.endsWith("/data/airlines") ? html({ airlines: [{ name: "Scoot", iata: "TR", icao: "TGW", aircraft: 63 }] }) : html(SCOOT)
    }
    const answer = await call("/airline/fleet?iata=TR&icao=TGW")
    expect(answer.status).toBe(200)
    expect(answer.body.data).toMatchObject({ airline: { name: "Scoot", iata: "TR", icao: "TGW" }, total: 3 })
    expect(asked).toEqual(["/data/airlines/tgw/fleet"])

    expect((await call("/airline/fleet?iata=tr")).status).toBe(200)
    expect(asked.slice(1)).toEqual(["/data/airlines", "/data/airlines/tgw/fleet"])
    expect((await call("/airlines")).body.data).toEqual([{ name: "Scoot", iata: "TR", icao: "TGW" }])
    expect((await call("/airline/fleet?iata=ZZ")).status).toBe(404)
    expect((await call("/airline/fleet")).status).toBe(400)
  })

  it("says 404 for an airline the site does not have, 502 for a page that no longer carries its data", async () => {
    upstream = () => new Response(`{"error":"Not found"}`, { status: 404 })
    expect((await call("/airline/fleet?icao=ZZZ")).status).toBe(404)
    upstream = () => new Response("<html>rebuilt again</html>", { headers: { "content-type": "text/html" } })
    const rebuilt = await call("/airline/fleet?icao=TGW")
    expect(rebuilt.status).toBe(502)
    expect(rebuilt.body.error).toContain("carries no data")
  })

  it("answers a route's flight numbers, and 404 for an airport the page does not know", async () => {
    const asked: string[] = []
    upstream = (url) => {
      asked.push(url)
      return html({ ...SCOOT, selectedFrom: { iata: "SIN" }, selectedTo: url.includes("wmkp") ? { iata: "PEN" } : null, schedule: TIMETABLE })
    }
    const answer = await call("/airline/timetable?iata=TR&icao=TGW&from=WSSS&to=WMKP")
    expect(asked[0]).toBe("https://www.flightradar24.com/data/airlines/tgw/routes?from=wsss&to=wmkp")
    expect(answer.body.data.flights.map((f: { number: string }) => f.number)).toEqual(["TR426", "TR430"])
    expect((await call("/airline/timetable?icao=TGW&from=WSSS&to=XXXX")).status).toBe(404)
    expect((await call("/airline/timetable?icao=TGW&from=WSSS")).status).toBe(400)
  })

  it("answers how late an airport is running", async () => {
    const recent = { delayAvg: 14, percentage: { trend: "up" }, quantity: { onTime: 25, delayed: 19, canceled: 0 } }
    upstream = () => json({ result: { response: { airport: { pluginData: { details: { ...CHANGI_DETAILS, stats: { arrivals: { recent } } } } } } } })
    const { body } = await call("/airport/delays?code=WSSS")
    expect(body.data).toEqual({ arrivals: { flights: 44, averageMinutes: 14, delayed: 19, cancelled: 0, trend: "up" }, departures: null })
  })

  it("reads a flight number's flights off its page when the list cannot be read", async () => {
    upstream = (url) => (url.includes("/data/flights/tr288") ? html({ airline: SCOOT.airline, flights: [{ flightNumber: "TR288", status: { name: "scheduled" } }] }) : challenge())
    const { status, body } = await call("/flight?number=TR288")
    expect(status).toBe(200)
    expect(body.source).toBe("flight-page")
    expect(body.data.flights[0]).toMatchObject({ flightNumber: "TR288", airline: { icao: "TGW" } })
    expect((await call("/flight?number=TR288&page=2")).status).toBe(502)
  })

  it("refuses a request without the secret, but answers /health", async () => {
    upstream = () => challenge()
    expect((await call("/airport?code=WSSS", { PROXY_SECRET: "s" })).status).toBe(401)
    expect((await call("/airport?code=WSSS", { PROXY_SECRET: "s" }, { "x-proxy-secret": "x" })).status).toBe(401)
    expect((await call("/health", { PROXY_SECRET: "s" })).status).toBe(200)
  })

  it("answers an airport from airport.json when traffic-stats is challenged", async () => {
    upstream = (url) =>
      url.includes("airport.json")
        ? json({ result: { response: { airport: { pluginData: { details: CHANGI_DETAILS } } } } })
        : challenge()
    const { status, body } = await call("/airport?code=WSSS")
    expect(status).toBe(200)
    expect(body.source).toBe("airport.json")
    expect(body.data.timezone).toBe("Asia/Singapore")
  })

  it("falls through to the airport's page when both detailed sources are challenged", async () => {
    upstream = (url) =>
      url.includes("/data/airports/xsp")
        ? html({ airport: { name: "Singapore Seletar Airport", city: "Singapore", iata: "XSP", icao: "WSSL", countryName: "Singapore", timezone: "Asia/Singapore", elevationFt: 36, latitude: 1.417, longitude: 103.868 } })
        : challenge()
    const { status, body } = await call("/airport?code=XSP")
    expect(status).toBe(200)
    expect(body.source).toBe("airport-page")
    expect(body.data).toMatchObject({ icao: "WSSL", timezone: "Asia/Singapore", elevation: 36 })
  })

  it("says 502 when every source failed and 404 only when one answered", async () => {
    upstream = () => challenge()
    const down = await call("/airport?code=ZZZZ")
    expect(down.status).toBe(502)
    expect(down.body.attempts.every((a: { challenged: boolean }) => a.challenged)).toBe(true)

    upstream = (url) => (url.includes("search") ? json({ results: [] }) : challenge())
    expect((await call("/airport?code=ZZZY")).status).toBe(404)
  })

  it("does not read another airport's details as the one asked for", async () => {
    upstream = (url) =>
      url.includes("traffic-stats")
        ? json({ details: CHANGI_DETAILS })
        : url.includes("search")
          ? json({ results: [] })
          : challenge()
    expect((await call("/airport?code=WMKK")).status).toBe(404)
  })

  it("caches a found answer and never a failure", async () => {
    upstream = () => challenge()
    await call("/airport?code=WSSS")
    expect(store.size).toBe(0)

    upstream = (url) =>
      url.includes("airport.json")
        ? json({ result: { response: { airport: { pluginData: { details: CHANGI_DETAILS } } } } })
        : challenge()
    expect((await call("/airport?code=WSSS")).cache).toBe("MISS")
    upstream = () => challenge()
    const again = await call("/airport?code=WSSS")
    expect(again.status).toBe(200)
    expect(again.cache).toBe("HIT")
  })

  it("finds an aircraft in its flight history when search misses it", async () => {
    upstream = (url) =>
      url.includes("search")
        ? json({ results: [] })
        : url.includes("flight/list.json")
          ? json({ result: { response: { aircraftInfo: { model: { code: "A320", text: "Airbus A320" }, registration: "9V-TNL" }, data: [] } } })
          : challenge()
    const { status, body } = await call("/aircraft?reg=9v-tnl")
    expect(status).toBe(200)
    expect(body.source).toBe("flight-list")
    expect(body.data[0]).toMatchObject({ registration: "9V-TNL", typecode: "A320" })
  })

  it("keeps the legacy passthroughs verbatim, for an app build that predates the routes", async () => {
    upstream = (url) => (url.includes("/v1/search/web/find?query=9V-TNL") ? json({ results: [{ id: "9V-TNL" }] }) : challenge())
    const search = await call("/v1/search/web/find?query=9V-TNL&limit=10")
    expect(search.status).toBe(200)
    expect(search.body).toEqual({ results: [{ id: "9V-TNL" }] })
    const traffic = await call("/airports/traffic-stats/?airport=WSSS")
    expect(traffic.status).toBe(502)
    expect(traffic.body.error).toBe("Upstream non-JSON or non-OK")
  })

  it("keeps /raw to FR24 hosts, and off entirely without a secret", async () => {
    upstream = () => json({ ok: 1 })
    expect((await call("/raw?url=https://api.flightradar24.com/common/v1/x")).status).toBe(403)
    const env = { PROXY_SECRET: "s" }
    const h = { "x-proxy-secret": "s" }
    expect((await call("/raw?url=https://example.com/x", env, h)).status).toBe(400)
    expect((await call("/raw?url=https://api.flightradar24.com/common/v1/x", env, h)).status).toBe(200)
  })

  it("hands back a flight-tracking page's state as text, and a refusal as 502 never cached", async () => {
    const { readFileSync } = await import("node:fs")
    const path = await import("node:path")
    const page = readFileSync(path.join(__dirname, "../../lib/lookup/__tests__/fixtures/flightaware/tgw561-2026-11-30.html"), "utf8")
    const asked: string[] = []
    upstream = (url) => {
      asked.push(url)
      return new Response(page, { headers: { "content-type": "text/html" } })
    }
    const ok = await call("/flight/track?ident=tgw561")
    expect(ok.status).toBe(200)
    expect(asked).toEqual(["https://www.flightaware.com/live/flight/TGW561"])
    expect(ok.body.data.ident).toBe("TGW561")
    expect(JSON.parse(ok.body.data.state).flights).toBeTruthy()

    upstream = () => new Response("Enable JavaScript and cookies to continue", { status: 403 })
    const refused = await call("/flight/track?ident=TGW562")
    expect(refused.status).toBe(502)
    expect((await call("/flight/track?ident=TGW562")).cache).toBe("MISS")
    expect((await call("/flight/track?ident=TR561")).status).toBe(400)
  })
})

describe("the notifications' clock", () => {
  const env = { PROXY_SECRET: "s", APP_URL: "https://app.test" }
  afterEach(() => vi.unstubAllGlobals())

  it("tells the app the time, with the shared secret, and nothing without one", async () => {
    const calls: [string, RequestInit][] = []
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => (calls.push([url, init]), json({ pilots: 0 })))
    await worker.scheduled({}, { APP_URL: env.APP_URL })
    await worker.scheduled({}, { PROXY_SECRET: "s" })
    expect(calls).toEqual([])
    await worker.scheduled({}, env)
    expect(calls).toMatchObject([["https://app.test/api/alerts/run", { method: "POST", headers: { "x-lookup-secret": "s" } }]])
  })

  it("is an error in the Worker's logs where the app did not take it", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }))
    await expect(worker.scheduled({}, env)).rejects.toThrow("503")
  })
})
