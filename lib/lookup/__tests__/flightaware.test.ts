import { readFileSync } from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { fetchTrackedFlights, parseTrackPage } from "../flightaware"
import { hasArrived, mergeFlightTimes, parseFlightTimesPage, pickFlightTimes, type FlightTimesRecord } from "../flightstats"
import { runCompositeRoute } from "../composite"

// Real flight-tracking pages (30 Nov 2026): the page's state script alone,
// the viewer's own bits (alerts, links) dropped.
const page = (name: string) => readFileSync(path.join(__dirname, "fixtures/flightaware", `${name}.html`), "utf8")
const statusPage = (name: string) => readFileSync(path.join(__dirname, "fixtures/flightstats", `${name}.html`), "utf8")
const found = (name: string): FlightTimesRecord => {
  const p = parseFlightTimesPage(statusPage(name))
  if (p.kind !== "found") throw new Error(name)
  return p.record
}

describe("the flight-tracking page", () => {
  const tgw561 = parseTrackPage(page("tgw561-2026-11-30"))

  it("reads the flight on show and its log, about twelve days back and two ahead", () => {
    expect(tgw561.length).toBe(13)
    const days = tgw561.map((r) => r.scheduledOut?.slice(0, 10))
    expect(days).toContain("2026-11-18")
    expect(days).toContain("2026-12-01")
  })

  it("takes the tracked take-off and landing as recorded, the gate times as estimates", () => {
    // 28 Nov local (scheduled 27 Nov 21:55Z): the status page recorded OUT 22:30, OFF 22:42, ON 01:50, IN 01:59.
    const r = pickFlightTimes(tgw561, Date.parse("2026-11-27T21:55:00Z"), "DVO")!
    expect(r).toMatchObject({
      flightNumber: "TGW561",
      departure: "DVO",
      arrival: "SIN",
      departureIcao: "RPMD",
      arrivalIcao: "WSSS",
      off: "2026-11-27T22:43:00.000Z",
      on: "2026-11-28T01:50:00.000Z",
      // OFF less 30 minutes — an estimate, not the 22:30 the aeroplane left the gate.
      out: "2026-11-27T22:13:00.000Z",
      in: "2026-11-28T01:59:00.000Z",
      status: "landed",
      derived: ["out", "in"],
    })
    expect(hasArrived(r)).toBe(true)
  })

  it("never reads a gate time that is the take-off copied as an OUT", () => {
    // TR289 on 30 Nov: its "actual gate departure" is 06:37, the take-off; the status page has OUT 06:23.
    const r = pickFlightTimes(parseTrackPage(page("tgw289-airborne-2026-11-30")), Date.parse("2026-11-30T06:25:00Z"))!
    expect(r.off).toBe("2026-11-30T06:37:00.000Z")
    expect(r.in).toBeNull()
    expect(r.status).toBe("airborne")
    expect(hasArrived(r)).toBe(false)
  })

  it("an ident the page does not know is no flight; a page that is not it is rejected", async () => {
    expect(parseTrackPage(page("tr561-unknown-ident"))).toEqual([])
    expect(() => parseTrackPage("<html>Enable JavaScript and cookies to continue</html>")).toThrow()
    const challenged = vi.fn(async () => new Response("Enable JavaScript and cookies to continue", { status: 403 }))
    await expect(fetchTrackedFlights("TGW561", 1000, challenged as unknown as typeof fetch)).rejects.toThrow()
    expect(await fetchTrackedFlights("TR561")).toEqual([]) // not a callsign: not asked
  })
})

describe("merging the two pages", () => {
  const status = found("arrived-tr561-2026-11-28")
  const tracked = pickFlightTimes(parseTrackPage(page("tgw561-2026-11-30")), Date.parse("2026-11-27T21:55:00Z"))!

  it("keeps every time the status page recorded over the tracking page's", () => {
    expect(mergeFlightTimes(status, tracked)).toMatchObject({ out: status.out, off: status.off, on: status.on, in: status.in, derived: [] })
  })

  it("takes a missing IN from the tracking page, as an estimate, and calls the flight landed", () => {
    const noIn = { ...status, in: null, on: null, status: "airborne" as const }
    const merged = mergeFlightTimes(noIn, tracked)!
    expect(merged).toMatchObject({ out: status.out, on: tracked.on, in: tracked.in, status: "landed", derived: ["in"] })
    expect(hasArrived(merged)).toBe(true)
  })
})

describe("flight/times past the status page's reach", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("asks the tracking page by the airline's ICAO callsign when the record has nothing, and answers its estimates as such", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-11-30T07:00:00Z"))
    const urls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        urls.push(String(input))
        return new Response(page("tgw561-2026-11-30"))
      }),
    )
    const answer = await runCompositeRoute("flight/times", { number: "TR561", date: "2026-11-21", out: "21:55", dep: "DVO", tz: "480", icao: "TGW" })
    // The flight's own record is asked first (it answers nothing here), then
    // the tracking page by callsign — and nothing else.
    expect(urls.filter((u) => !u.includes("app-api.flightview.com") && !u.includes("/flight/view?"))).toEqual(["https://www.flightaware.com/live/flight/TGW561"])
    expect(answer).toMatchObject({
      ok: true,
      source: "track-page",
      data: { off: "2026-11-21T22:42:00.000Z", on: "2026-11-22T01:53:00.000Z", status: "landed", derived: ["out", "in"] },
    })
  })

  it("when the page refuses the server (402), asks it through the gateway Worker", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-11-30T07:00:00Z"))
    vi.stubEnv("FR24_PROXY_URL", "https://gw.test/")
    vi.stubEnv("FR24_PROXY_SECRET", "s")
    const html = page("tgw561-2026-11-30")
    const state = html.slice(html.indexOf("var trackpollBootstrap = ") + 25, html.indexOf("</script>")).replace(/;\s*$/, "")
    const urls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        urls.push(url)
        if (url.startsWith("https://www.flightaware.com")) return new Response("", { status: 402 })
        return new Response(JSON.stringify({ ok: true, source: "track-page", data: { ident: "TGW561", state } }), {
          headers: { "content-type": "application/json" },
        })
      }),
    )
    const answer = await runCompositeRoute("flight/times", { number: "TR561", date: "2026-11-21", out: "21:55", tz: "480", icao: "TGW" })
    const tracking = urls.filter((u) => u.includes("flightaware.com") || u.includes("/flight/track"))
    expect(tracking[1]).toContain("gw.test/flight/track?ident=TGW561")
    expect(answer).toMatchObject({ ok: true, data: { off: "2026-11-21T22:42:00.000Z", status: "landed" } })
    vi.unstubAllEnvs()
  })

  it("without the ICAO designator there is nobody to ask: 404", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-11-30T07:00:00Z"))
    vi.stubGlobal("fetch", vi.fn(async () => new Response("")))
    expect(await runCompositeRoute("flight/times", { number: "TR561", date: "2026-11-21", out: "21:55" })).toMatchObject({ ok: false, status: 404 })
  })
})
