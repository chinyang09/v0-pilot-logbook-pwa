/**
 * Preparing a flight before its brief arrives, from an earlier one on the
 * same route, and the "top up" once its own brief is in (`prep.ts`). The
 * starting point is the REAL TR438 WSSS–WBGG package (22 Nov 26); its
 * "next week" is the same package with what a week changes laid over it.
 */

import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import { parseBriefing } from "../parse"
import { briefingChanges, changesSummary, departureMs, latestOnRoute, prepBriefing, validAt, type PrepFlight } from "../prep"
import type { Briefing } from "../types"

const pages = (name: string): string[][] => JSON.parse(readFileSync(path.join(__dirname, "fixtures", `${name}.pages.json`), "utf8"))
const tr438 = parseBriefing(pages("tr438-wsss-wbgg"))

const next: PrepFlight = {
  flightNumber: "TR438",
  date: "2026-11-29",
  dep: "WSSS",
  arr: "WBGG",
  scheduledOut: "01:10",
  scheduledIn: "03:05",
  aircraftReg: "9V-NCB",
  aircraftType: "A20N",
}

describe("the starting point", () => {
  const row = (id: string, date: string, dep = "WSSS", arr = "WBGG", importedAt = 0) => ({ id, date, dep, arr, importedAt })
  const flight = { id: "brief:438:2026-11-29:WSSS", date: "2026-11-29", dep: "WSSS", arr: "WBGG" }

  it("is the newest brief on the same route before the flight", () => {
    const pick = latestOnRoute([row("a", "2026-11-01"), row("b", "2026-11-22"), row("c", "2026-11-15")], flight)
    expect(pick?.id).toBe("b")
  })
  it("is never the flight's own brief, a later one, or another route's", () => {
    expect(
      latestOnRoute([row(flight.id, "2026-11-29"), row("later", "2026-12-06"), row("back", "2026-11-28", "WBGG", "WSSS"), row("vvts", "2026-11-28", "WSSS", "VVTS")], flight),
    ).toBeNull()
  })
  it("between two of one day, takes the one imported last", () => {
    expect(latestOnRoute([row("x", "2026-11-22", "WSSS", "WBGG", 1), row("y", "2026-11-22", "wsss", "wbgg", 2)], flight)?.id).toBe("y")
  })
})

describe("the brief dressed as this flight's", () => {
  const p = prepBriefing(tr438, next)

  it("takes this flight's date, schedule and aeroplane, and keeps the route", () => {
    expect(p.flight).toMatchObject({ number: "TR438", date: "2026-11-29", registration: "9V-NCB", aircraftType: "A20N", dep: "WSSS", arr: "WBGG" })
    expect(p.route.schedDep).toBe("01:10")
    expect(p.route.schedArr).toBe("03:05")
    expect(p.route.text).toBe(tr438.route.text)
    expect(p.alternates).toEqual(tr438.alternates)
    expect(p.intams).toEqual(tr438.intams)
  })
  it("drops the NOTAMs that ended before this flight leaves, and keeps the rest", () => {
    const at = departureMs(next)!
    expect(at).toBe(Date.UTC(2026, 10, 29, 1, 10))
    expect(p.notams.items.every((n) => validAt(n, at))).toBe(true)
    expect(p.notams.items.length).toBe(tr438.notams.items.filter((n) => n.toMs === null || n.toMs >= at).length)
    expect(p.notams.items.length).toBeGreaterThan(0)
  })
  it("leaves the starting point itself as it was", () => {
    expect(tr438.flight.date).toBe("2026-11-22")
  })
})

describe("the top up", () => {
  it("is nothing when the brief says what the starting point said", () => {
    expect(briefingChanges(tr438, tr438)).toEqual([])
    expect(changesSummary([])).toBe("Nothing changed")
  })

  it("names what a week changed, and leaves out the aeroplane, fuel and weights", () => {
    const n0 = tr438.notams.items[0]
    const latest: Briefing = {
      ...tr438,
      flight: { ...tr438.flight, date: "2026-11-29", registration: "9V-NCB" },
      fuel: { ...tr438.fuel, trip: { time: "01:40", kg: 1 } },
      route: { ...tr438.route, arrRunway: tr438.route.arrRunway === "03" ? "21" : "03" },
      alternates: [...tr438.alternates.slice(1), { icao: "WBKK", runway: "02", approach: "ILS", minima: "", distNm: 50, fl: null, windKt: null, time: null, fuelKg: null, route: "" }],
      notams: {
        ...tr438.notams,
        items: [
          ...tr438.notams.items.filter((n) => n.key !== n0.key),
          { ...n0, key: "WBGG|new", id: "A9999/26", location: "WBGG", text: "RWY 03/21 CLSD\nDUE WIP" },
        ],
      },
      intams: [],
    }
    const changes = briefingChanges(tr438, latest)
    const labels = changes.map((c) => c.label)
    expect(labels).toContain("Arrival runway")
    expect(labels).toContain("Alternate WBKK")
    if (tr438.alternates[0]) expect(changes.find((c) => c.label === `Alternate ${tr438.alternates[0].icao}`)?.after).toBe("")
    expect(changes.find((c) => c.label === "NOTAM WBGG A9999/26")).toMatchObject({ before: "", after: "RWY 03/21 CLSD" })
    expect(changes.some((c) => c.kind === "notam" && c.after === "" && c.label.endsWith(n0.id))).toBe(true)
    expect(changes.filter((c) => c.kind === "intam").length).toBe(tr438.intams.length)
    expect(labels).not.toContain("Route")
    expect(changes.every((c) => !/fuel|weight|registration/i.test(c.label))).toBe(true)
    expect(changesSummary(changes)).toMatch(/1 NOTAM new/)
  })
})
