/**
 * "Where is 9V-NCA before my TR288": the last flight it departs on before
 * ours (not ours pushing back a little early), whether it has landed, is in
 * the air or has not left, and the flight after it — said in two lines,
 * relative to now.
 */

import { describe, expect, it } from "vitest"
import type { Fr24Flight } from "@/lib/fr24/types"
import { movementOf, pickWhereabouts, whereaboutsLines, type AircraftWhereabouts, pairedInbound, standingOf, withGateInbound } from "../aircraft-whereabouts"
import type { FlightGates } from "../flight-suggest"

const end = (iata: string, icao: string) => ({ iata, icao, name: iata, timezone: "", gate: "", terminal: "", baggage: "" })
const row = (flightNumber: string, from: string, to: string, dep: string, over: Partial<Fr24Flight> = {}): Fr24Flight => ({
  fr24Id: null,
  flightNumber,
  callsign: "",
  status: "",
  live: false,
  registration: "9V-NCA",
  typecode: "A21N",
  model: "",
  airline: null,
  origin: end(from, ""),
  destination: end(to, ""),
  scheduledDeparture: dep,
  scheduledArrival: new Date(Date.parse(dep) + 3 * 3600_000).toISOString(),
  actualDeparture: null,
  actualArrival: null,
  estimatedArrival: null,
  estimatedDeparture: null,
  durationSeconds: null,
  ...over,
})

// The aeroplane's day, newest first as the list gives it.
const DAY = [
  row("TR288", "SIN", "DPS", "2026-10-30T06:25:00.000Z"),
  row("TR289", "DPS", "SIN", "2026-10-30T00:10:00.000Z", {
    actualDeparture: "2026-10-30T00:18:00.000Z",
    actualArrival: "2026-10-30T03:00:00.000Z",
  }),
  row("TR288", "SIN", "DPS", "2026-10-29T20:30:00.000Z", {
    actualDeparture: "2026-10-29T20:40:00.000Z",
    actualArrival: "2026-10-29T23:20:00.000Z",
  }),
]

/** A clock as another setting writes it. */
const bare = (ms: number) => `${new Date(ms).toISOString().slice(11, 16).replace(":", "")}Z`

describe("aircraft whereabouts", () => {
  it("takes the last flight departing before ours as the inbound, and the one after it as next", () => {
    const { inbound, next } = pickWhereabouts(DAY, Date.parse("2026-10-30T06:25:00Z"))
    expect(inbound?.flightNumber).toBe("TR289")
    expect(next?.scheduledDeparture).toBe("2026-10-30T06:25:00.000Z")
  })

  it("is due by its departure's delay until it has left, not by the arrival guessed for it", () => {
    const f = (over: Partial<Fr24Flight>) => movementOf(row("TR289", "DPS", "SIN", "2026-10-30T00:10:00.000Z", over)).arrival
    expect(f({ estimatedArrival: "2026-10-30T03:40:00.000Z" })).toBe("2026-10-30T03:10:00.000Z")
    expect(f({ estimatedDeparture: "2026-10-30T01:00:00.000Z" })).toBe("2026-10-30T04:00:00.000Z")
    expect(f({ actualDeparture: "2026-10-30T00:20:00.000Z", estimatedArrival: "2026-10-30T03:40:00.000Z" })).toBe("2026-10-30T03:40:00.000Z")
  })

  it("does not take our own flight, pushing back a few minutes early, as the inbound", () => {
    const early = [row("TR288", "SIN", "DPS", "2026-10-30T06:25:00.000Z", { actualDeparture: "2026-10-30T06:15:00.000Z" }), ...DAY.slice(1)]
    expect(pickWhereabouts(early, Date.parse("2026-10-30T06:25:00Z")).inbound?.flightNumber).toBe("TR289")
  })

  it("asked at a leg's arrival, answers the leg itself as inbound and what the aeroplane flies NEXT", () => {
    const { inbound, next } = pickWhereabouts(DAY, Date.parse("2026-10-30T03:01:00Z"))
    expect(inbound?.flightNumber).toBe("TR289")
    expect(next).toMatchObject({ flightNumber: "TR288", origin: { iata: "SIN" }, destination: { iata: "DPS" } })
  })

  it("counts from our own flight where the list has it, however late it runs", () => {
    const late = (dep: string) => [
      row("TR290", "SIN", "DPS", "2026-10-30T04:00:00.000Z"),
      row("TR289", "DPS", "SIN", "2026-10-30T00:10:00.000Z", { actualDeparture: dep }),
      DAY[2],
    ]
    // Three hours late: asked at the scheduled arrival, it had not left yet and was "next" itself.
    const at = Date.parse("2026-10-30T03:00:00Z")
    expect(pickWhereabouts(late("2026-10-30T03:10:00.000Z"), at).next?.flightNumber).toBe("TR289")
    expect(pickWhereabouts(late("2026-10-30T03:10:00.000Z"), at, { number: "TR0289", side: "after" })).toMatchObject({ inbound: { flightNumber: "TR289" }, next: { flightNumber: "TR290" } })
    expect(pickWhereabouts(late("2026-10-30T03:10:00.000Z"), at, { number: "TR289", side: "before" })).toMatchObject({ inbound: { flightNumber: "TR288" }, next: { flightNumber: "TR289" } })
    // Not on the list (assigned since): by the clock, as before.
    expect(pickWhereabouts(DAY, Date.parse("2026-10-30T06:25:00Z"), { number: "TR999", side: "before" }).inbound?.flightNumber).toBe("TR289")
  })

  it("takes no cancelled flight for the one the aeroplane flies", () => {
    const list = [row("TR292", "SIN", "DPS", "2026-10-30T09:00:00.000Z"), { ...DAY[0], status: "Canceled" }, DAY[1]]
    expect(pickWhereabouts(list, Date.parse("2026-10-30T03:01:00Z"), { number: "TR289", side: "after" }).next?.flightNumber).toBe("TR292")
  })

  it("reads landed, airborne and not yet departed off the times the list carries", () => {
    expect(movementOf(DAY[1])).toMatchObject({ status: "landed", arrival: "2026-10-30T03:00:00.000Z" })
    expect(movementOf(row("TR289", "DPS", "SIN", "2026-10-30T00:10:00.000Z", { actualDeparture: "2026-10-30T00:18:00.000Z", estimatedArrival: "2026-10-30T03:05:00.000Z" })))
      .toMatchObject({ status: "airborne", arrival: "2026-10-30T03:05:00.000Z" })
    expect(movementOf(DAY[0])).toMatchObject({ status: "scheduled", arrival: "2026-10-30T09:25:00.000Z" })
  })

  it("says it in two lines, relative to now — landed, landing, not departed", () => {
    const at = (inbound: AircraftWhereabouts["inbound"]): AircraftWhereabouts => ({ registration: "9V-NCA", typecode: "A21N", at: "", inbound, next: null })
    const landed = { ...movementOf(DAY[1]), arrivalGate: "D41", arrivalTerminal: "1" }
    expect(whereaboutsLines(at(landed), Date.parse("2026-10-30T03:30:00Z"))).toMatchObject({
      primary: "Landed 03:00Z · 30m ago",
      secondary: "TR289 from DPS · STD 00:10Z · Gate D41",
    })
    const airborne = { ...landed, status: "airborne" as const, actualArrival: null, arrival: "2026-10-30T03:00:00.000Z", arrivalGate: "", arrivalTerminal: "" }
    expect(whereaboutsLines(at(airborne), Date.parse("2026-10-30T02:30:00Z"), bare)?.primary).toBe("Landing 0300Z · in 30m")
    expect(whereaboutsLines(at(airborne), Date.parse("2026-10-30T03:10:00Z"))?.primary).toBe("Landing 03:00Z · due now")
    expect(whereaboutsLines(at({ ...airborne, status: "scheduled" }), Date.parse("2026-10-30T00:00:00Z"))).toMatchObject({
      primary: "Due 03:00Z · not departed yet",
      secondary: "TR289 from DPS · STD 00:10Z",
    })
    expect(whereaboutsLines(at(null), 0)).toBeNull()
  })
})

describe("onwardLines — the flight taking the aeroplane over after ours", () => {
  it("names the flight, its STD, and the next crew's report an hour before it", async () => {
    const { onwardLines } = await import("../aircraft-whereabouts")
    const w: AircraftWhereabouts = {
      registration: "9V-NCA",
      typecode: "A21N",
      at: "2026-11-23T04:25:00Z",
      inbound: null,
      next: movementOf(row("TR290", "SIN", "DPS", "2026-11-23T06:30:00Z")),
    }
    expect(onwardLines(w.next)?.line).toBe("TR290 to DPS · STD 06:30Z · crew 05:30Z")
    expect(onwardLines(w.next, bare)?.crew).toBe("crew 0530Z")
    // Itself late, its crew comes by when it now leaves; a few minutes are its schedule.
    const at = (estimatedDeparture: string) => onwardLines({ ...w.next!, estimatedDeparture })?.line
    expect(at("2026-11-23T10:00:00Z")).toBe("TR290 to DPS · STD 06:30Z · now 10:00Z · crew 09:00Z")
    expect(at("2026-11-23T06:35:00Z")).toBe("TR290 to DPS · STD 06:30Z · crew 05:30Z")
  })
  it("says nothing when the list has no flight after ours", async () => {
    const { onwardLines } = await import("../aircraft-whereabouts")
    expect(onwardLines(null)).toBeNull()
  })
})

describe("whether the last flight on the list is the one that brings it to us", () => {
  const ap = (icao: string, iata: string) => ({ icao, iata, name: "" })
  const move = (flightNumber: string, from: [string, string], to: [string, string], arrival: string, status: "landed" | "airborne" | "scheduled" = "landed") => ({
    flightNumber, origin: ap(...from), destination: ap(...to), scheduledDeparture: null, scheduledArrival: null, actualDeparture: null,
    actualArrival: status === "landed" ? arrival : null, estimatedArrival: null, status, arrival, arrivalGate: "", arrivalTerminal: "",
  })
  const sin: [string, string] = ["WSSS", "SIN"]
  const z = (s: string) => Date.parse(`2026-12-${s}:00Z`)
  const q = { dep: { icao: "WSSS", iata: "SIN" }, offMs: z("28T11:15"), nowMs: z("28T09:00") }
  const tr249 = move("TR249", ["WAHI", "YIA"], sin, "2026-12-27T05:28:00Z")

  it("here, with no time to fly out and back first, is ours; the day before it may still fly", () => {
    expect(standingOf(tr249, q)).toBe("ours")
    expect(standingOf(tr249, { ...q, nowMs: z("27T06:00") })).toBe("maybe")
    // On our own gate, it is ours however long.
    expect(standingOf({ ...tr249, arrivalGate: "B9" }, { ...q, depGate: "B9", nowMs: z("28T05:00") })).toBe("ours")
  })

  it("landed at an outstation, it has to come back", () => {
    const w = { registration: "9V-TNC", typecode: "", at: "", inbound: move("TR474", sin, ["WMSA", "SZB"], "2026-12-28T05:06:00Z"), next: null }
    expect(standingOf(w.inbound, q)).toBe("away")
    const bare = (ms: number) => new Date(ms).toISOString().slice(11, 16).replace(":", "") + "Z"
    expect(whereaboutsLines(w, q.nowMs, bare, { away: true })?.primary).toBe("At WMSA, landed 0506Z")
    // The flight coming onto our gate from there is the one bringing it, named or not.
    const home = { gate: "C11", registration: "", movement: move("TR475", ["WMSA", "SZB"], sin, "2026-12-28T07:25:00Z", "scheduled") }
    expect(withGateInbound(w, home).inbound).toMatchObject({ flightNumber: "TR475", arrivalGate: "C11" })
    expect(withGateInbound(w, { ...home, registration: "9VTNC" }).inbound?.flightNumber).toBe("TR475")
    // Another aeroplane's is not.
    expect(withGateInbound(w, { ...home, registration: "9V-TNK" })).toBe(w)
    expect(withGateInbound(w, { ...home, movement: { ...home.movement, origin: ap("WADD", "DPS") } })).toBe(w)
    expect(withGateInbound(w, undefined)).toBe(w)
  })
})

describe("the flight that brings a layover crew's aeroplane, before anything names it", () => {
  // TR134 as the sources had it at 0850Z on 29 Dec 2026, TR135's crew in Xi'an.
  const xiy = { icao: "ZLXY", iata: "XIY", name: "" }
  const gates = (over: Partial<FlightGates> = {}, flight: Partial<FlightGates["flight"]> = {}): FlightGates => ({
    flight: {
      flightNumber: "TR134", date: "2026-12-29", basis: "scheduled", basedOn: null, origin: { icao: "WSSS", iata: "SIN", name: "" }, destination: xiy,
      scheduledDeparture: "2026-12-29T11:15:00.000Z", scheduledArrival: "2026-12-29T16:45:00.000Z", registration: "", typecode: "A20N", model: "", ...flight,
    },
    departure: { airport: "SIN", gate: "D35", terminal: "T1" },
    arrival: { airport: "XIY", gate: "", terminal: "5", baggage: "" },
    source: "airport",
    inboundFlight: "TR289",
    inboundByGate: { gate: "D35", registration: "9V-TNH", movement: movementOf(row("TR289", "DPS", "SIN", "2026-12-29T06:25:00.000Z")) },
    times: { estimatedDeparture: "2026-12-29T11:15:00.000Z", actualDeparture: null, takeOff: null, estimatedArrival: "2026-12-29T16:16:00.000Z", landing: null, actualArrival: null, source: "airport" },
    ...over,
  })
  const ours = { dep: { icao: "ZLXY", iata: "XIY" }, offMs: Date.parse("2026-12-29T17:55:00Z") }

  it("is the outbound ours pairs with, on the aeroplane parked at its gate, by its schedule", () => {
    expect(pairedInbound(gates(), ours)).toMatchObject({
      gate: "",
      registration: "9V-TNH",
      movement: { flightNumber: "TR134", status: "scheduled", arrival: "2026-12-29T16:45:00.000Z" },
    })
  })

  it("moves with its departure while it has not gone, and is where the sources see it after", () => {
    const t = gates().times!
    const late = gates({ times: { ...t, estimatedDeparture: "2026-12-29T13:00:00.000Z" } })
    expect(pairedInbound(late, ours)?.movement.arrival).toBe("2026-12-29T18:30:00.000Z")
    const up = gates({ times: { ...t, actualDeparture: "2026-12-29T11:50:00.000Z", estimatedArrival: "2026-12-29T17:02:00.000Z" } }, { registration: "9V-TNC" })
    expect(pairedInbound(up, ours)).toMatchObject({ registration: "9V-TNC", movement: { status: "airborne", arrival: "2026-12-29T17:02:00.000Z" } })
  })

  it("is nothing where it lands somewhere else, on another day, or is cancelled", () => {
    expect(pairedInbound(gates(), { ...ours, dep: { icao: "WSSS", iata: "SIN" } })).toBeNull()
    expect(pairedInbound(gates({}, { scheduledArrival: "2026-12-28T16:45:00.000Z" }), ours)).toBeNull()
    expect(pairedInbound(gates({}, { basis: "usual" }), ours)).toBeNull()
    expect(pairedInbound(gates({ cancelled: true }), ours)).toBeNull()
  })
})
