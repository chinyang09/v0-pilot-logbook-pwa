import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { parseFlightTimesPage, type FlightTimesRecord } from "@/lib/lookup/flightstats"
import { confirmTrackedPatch, markTrackedConfirmed, provisionalFlight, trackedFieldsOf, trackedGap, trackedStateOf, trackedTimesPatch, trackedTimesQuery, wantsTrackedTimes, withProvisionalTimes } from "../tracked-times"
import type { FlightLog } from "@/types/entities/flight.types"

const record = (name: string): FlightTimesRecord => {
  const p = parseFlightTimesPage(readFileSync(path.join(__dirname, "../../lookup/__tests__/fixtures/flightstats", `${name}.html`), "utf8"))
  if (p.kind !== "found") throw new Error(name)
  return p.record
}
// The real TR561 of 28 Nov local: scheduled 21:55Z on the 27th, OUT 22:30, OFF 22:42, ON 01:50, IN 01:59.
const arrived = record("arrived-tr561-2026-11-28")

const flight = (over: Partial<FlightLog> = {}): FlightLog =>
  ({
    id: "f1",
    date: "2026-11-27",
    flightNumber: "TR561",
    departureIata: "DVO",
    departureIcao: "RPMD",
    arrivalIata: "SIN",
    arrivalIcao: "WSSS",
    departureTimezone: 8,
    arrivalTimezone: 8,
    scheduledOut: "21:55",
    scheduledIn: "01:15",
    outTime: "",
    offTime: "",
    onTime: "",
    inTime: "",
    aircraftReg: "",
    ...over,
  }) as FlightLog

const NOW = Date.parse("2026-11-28T03:00:00Z")

describe("holding a flight's tracked times back until the pilot confirms them", () => {
  it("asks for a flight due in, unlogged, inside the page's reach — not before, not past it", () => {
    expect(wantsTrackedTimes(flight(), NOW)).toBe(true)
    expect(wantsTrackedTimes(flight(), Date.parse("2026-11-27T23:00:00Z"))).toBe(false) // still due in at 01:15
    expect(wantsTrackedTimes(flight(), Date.parse("2026-12-07T03:00:00Z"))).toBe(true) // ten days on: the tracking page's log
    expect(wantsTrackedTimes(flight(), Date.parse("2026-12-11T03:00:00Z"))).toBe(false) // past both pages' reach
  })

  it("never asks for a logged, signed, locked, binned or simulator entry, or one with no number", () => {
    expect(wantsTrackedTimes(flight({ inTime: "01:59" }), NOW)).toBe(false)
    expect(wantsTrackedTimes(flight({ isLocked: true }), NOW)).toBe(false)
    expect(wantsTrackedTimes(flight({ signature: {} as FlightLog["signature"] }), NOW)).toBe(false)
    expect(wantsTrackedTimes(flight({ deletedAt: 1 }), NOW)).toBe(false)
    expect(wantsTrackedTimes(flight({ entryType: "simulator", isSimulator: true }), NOW)).toBe(false)
    expect(wantsTrackedTimes(flight({ flightNumber: "" }), NOW)).toBe(false)
  })

  it("asks on the flight's UTC date and schedule, with its departure and that airport's offset", () => {
    expect(trackedTimesQuery(flight(), "TGW")).toEqual({ number: "TR561", date: "2026-11-27", out: "21:55", dep: "DVO", tz: 480, icao: "TGW" })
    expect(trackedTimesQuery(flight({ departureTimezone: 0 }))?.tz).toBeUndefined()
  })

  it("stores all four times of an arrived flight apart, the date of its OUT, and fills only the aeroplane", () => {
    const patch = trackedTimesPatch(flight(), arrived, NOW)
    expect(patch).toEqual({
      aircraftReg: "9V-NCB",
      trackedTimes: { at: NOW, date: "2026-11-27", outTime: "22:30", offTime: "22:42", onTime: "01:50", inTime: "01:59" },
    })
    // The flight's own times are never written.
    expect(patch).not.toHaveProperty("outTime")
    expect(patch).not.toHaveProperty("inTime")
    expect(patch).not.toHaveProperty("date")
  })

  it("keeps the aeroplane the pilot entered, and stores tracking's times beside the pilot's own for the check", () => {
    const patch = trackedTimesPatch(flight({ outTime: "22:28", aircraftReg: "9V-NCC" }), arrived, NOW)
    expect(patch).not.toHaveProperty("aircraftReg")
    expect(patch?.trackedTimes).toMatchObject({ outTime: "22:30", inTime: "01:59" })
  })

  it("asks no more once a tracked IN is held", () => {
    const held = flight({ trackedTimes: { at: NOW, inTime: "01:59" } })
    expect(wantsTrackedTimes(held, NOW)).toBe(false)
  })

  it("stores nothing for a flight still in the air, another leg, or times that cannot be this flight's", () => {
    expect(trackedTimesPatch(flight({ flightNumber: "TR289" }), record("cruising-tr289-2026-11-30"), NOW)).toBeNull()
    expect(trackedTimesPatch(flight({ departureIata: "SIN", departureIcao: "WSSS" }), arrived, NOW)).toBeNull()
    expect(trackedTimesPatch(flight({ arrivalIata: "CEB", arrivalIcao: "RPVM" }), arrived, NOW)).toBeNull()
    expect(trackedTimesPatch(flight({ date: "2026-11-25" }), arrived, NOW)).toBeNull()
    expect(trackedTimesPatch(flight(), { ...arrived, status: "diverted" }, NOW)).toBeNull()
  })

  it("marks a tracking page's estimated OUT / IN as estimates, its tracked OFF / ON as tracked", () => {
    const fromTrack = { ...arrived, out: "2026-11-27T22:13:00.000Z", derived: ["out" as const, "in" as const] }
    const patch = trackedTimesPatch(flight(), fromTrack, NOW)
    expect(patch?.trackedTimes).toMatchObject({ outTime: "22:13", offTime: "22:42", onTime: "01:50", inTime: "01:59" })
    expect(patch?.trackedTimes?.estimated).toEqual(["outTime", "inTime"])
  })

  it("drops an OFF or ON that does not lie between OUT and IN", () => {
    const patch = trackedTimesPatch(flight(), { ...arrived, on: "2026-11-28T03:00:00.000Z" }, NOW)
    expect(patch?.trackedTimes).toMatchObject({ outTime: "22:30", offTime: "22:42", inTime: "01:59" })
    expect(patch?.trackedTimes).not.toHaveProperty("onTime")
  })

  const held = { at: NOW, date: "2026-11-27", outTime: "22:30", offTime: "22:42", onTime: "01:50", inTime: "01:59" }

  it("lays the held times into the BLANK times for the Flight Deck and the FDP, with a block and flight time", () => {
    const p = provisionalFlight(flight({ date: "2026-11-28", trackedTimes: held }))
    expect(p).toMatchObject({ outTime: "22:30", offTime: "22:42", onTime: "01:50", inTime: "01:59", date: "2026-11-27", blockTime: "03:29", flightTime: "03:08" })
    expect(p.provisional).toEqual(["outTime", "offTime", "onTime", "inTime"])
    // The pilot's own OUT stands; the date is theirs too.
    const own = provisionalFlight(flight({ outTime: "22:28", trackedTimes: held }))
    expect(own).toMatchObject({ outTime: "22:28", inTime: "01:59", date: "2026-11-27" })
    expect(own.provisional).toEqual(["offTime", "onTime", "inTime"])
    // Logged (an IN of its own), or nothing held: the same flight back.
    const logged = flight({ inTime: "02:00", trackedTimes: held })
    expect(provisionalFlight(logged)).toBe(logged)
    const none = flight()
    expect(provisionalFlight(none)).toBe(none)
  })

  it("hands back the same list for the same list, and the list itself when nothing is held", () => {
    const plain = [flight(), flight({ id: "f2" })]
    expect(withProvisionalTimes(plain)).toBe(plain)
    const mixed = [flight({ trackedTimes: held }), flight({ id: "f2" })]
    const a = withProvisionalTimes(mixed)
    expect(a).not.toBe(mixed)
    expect(withProvisionalTimes(mixed)).toBe(a)
    expect(a[1]).toBe(mixed[1])
  })

  it("says each time as held back (blank) or unconfirmed (as written), and nothing once confirmed", () => {
    const state = trackedStateOf({ outTime: "22:30", offTime: "", onTime: "", inTime: "", trackedTimes: held })
    expect(state.get("outTime")).toEqual({ state: "unconfirmed", kind: "tracked", value: "22:30" })
    expect(state.get("inTime")).toEqual({ state: "pending", kind: "tracked", value: "01:59" })
    expect(trackedStateOf({ outTime: "22:31", offTime: "", onTime: "", inTime: "", trackedTimes: held }).has("outTime")).toBe(false)
    // Confirmed: no marks on the times as written…
    expect(trackedStateOf({ outTime: "22:30", offTime: "22:42", onTime: "01:50", inTime: "01:59", trackedTimes: { ...held, confirmedAt: NOW } }).size).toBe(0)
    // …but a time cleared since shows the held one again, as the Flight Deck uses it.
    expect(trackedStateOf({ outTime: "22:30", offTime: "22:42", onTime: "01:50", inTime: "", trackedTimes: { ...held, confirmedAt: NOW } }).get("inTime")?.state).toBe("pending")
  })

  it("confirms: the blank times take the held ones, the date its OUT's, and the tracking is marked", () => {
    const patch = confirmTrackedPatch(flight({ date: "2026-11-28", offTime: "22:44", trackedTimes: held }), NOW + 1)
    expect(patch).toMatchObject({ outTime: "22:30", onTime: "01:50", inTime: "01:59", date: "2026-11-27" })
    expect(patch).not.toHaveProperty("offTime")
    expect(patch?.trackedTimes?.confirmedAt).toBe(NOW + 1)
    // Confirmed, and nothing cleared since: nothing to do; a time cleared since: filled again.
    expect(confirmTrackedPatch(flight({ outTime: "22:30", offTime: "22:42", onTime: "01:50", inTime: "01:59", trackedTimes: { ...held, confirmedAt: 1 } }), NOW)).toBeNull()
    expect(confirmTrackedPatch(flight({ outTime: "22:30", offTime: "22:42", onTime: "01:50", trackedTimes: { ...held, confirmedAt: 1 } }), NOW)).toMatchObject({ inTime: "01:59" })
    expect(markTrackedConfirmed({ trackedTimes: held }, 5)?.trackedTimes?.confirmedAt).toBe(5)
    expect(markTrackedConfirmed({ trackedTimes: undefined }, 5)).toBeNull()
  })

  it("says a logged time an hour or more from the tracked one, the short way round the clock", () => {
    expect(trackedGap({ outTime: "03:30", offTime: "", onTime: "", inTime: "", trackedTimes: held }, "outTime")).toEqual({ minutes: 300, tracked: "22:30" })
    expect(trackedGap({ outTime: "22:59", offTime: "", onTime: "", inTime: "", trackedTimes: held }, "outTime")).toBeNull()
    expect(trackedGap({ outTime: "", offTime: "", onTime: "", inTime: "00:58", trackedTimes: held }, "inTime")).toEqual({ minutes: 61, tracked: "01:59" })
  })

  it("marks a time as tracked only while it is as written", () => {
    const tracked = { at: NOW, outTime: "22:30", inTime: "01:59" }
    expect([...trackedFieldsOf({ outTime: "22:30", offTime: "", onTime: "", inTime: "01:59", trackedTimes: tracked })]).toEqual([
      ["outTime", "tracked"],
      ["inTime", "tracked"],
    ])
    expect([...trackedFieldsOf({ outTime: "22:31", offTime: "", onTime: "", inTime: "01:59", trackedTimes: tracked })]).toEqual([["inTime", "tracked"]])
    const estimated = { ...tracked, estimated: ["outTime" as const] }
    expect(trackedFieldsOf({ outTime: "22:30", offTime: "", onTime: "", inTime: "01:59", trackedTimes: estimated }).get("outTime")).toBe("estimated")
    expect(trackedFieldsOf({ outTime: "22:30", offTime: "", onTime: "", inTime: "", trackedTimes: undefined }).size).toBe(0)
  })
})
