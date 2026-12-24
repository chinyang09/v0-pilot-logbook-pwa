import { describe, expect, it } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import { createEmptyFlightLog } from "@/lib/utils/flight-calculations"
import { canDivert, clockAfter, divertPatch, divertedInMs, onwardGuess, onwardLeg, undoDivertPatch } from "@/lib/utils/diversion"
import { diversionDuty } from "@/lib/utils/dashboard/diversion-duty"
import { estimateDutyIn } from "@/lib/utils/dashboard/estimated-in"
import { dutyFlights } from "@/lib/utils/dashboard/duty-flights"
import { checkTimesOf } from "@/lib/utils/roster/duty-times"
import { DEFAULT_DUTY_TIME_DEFAULTS } from "@/types/db/stores.types"
import { divertKey, parseDivertKey } from "@/lib/utils/divert-key"

const flight = (o: Partial<FlightLog>): FlightLog => ({ ...createEmptyFlightLog(), id: "f", createdAt: 0, updatedAt: 0, syncStatus: "synced", ...o }) as FlightLog
const at = (iso: string) => Date.parse(iso)
const timesOn = checkTimesOf(DEFAULT_DUTY_TIME_DEFAULTS)

const out = flight({ id: "a", date: "2026-12-24", flightNumber: "TR288", departureIcao: "WSSS", departureIata: "SIN", departureTimezone: 8, arrivalIcao: "WADD", arrivalIata: "DPS", arrivalTimezone: 8, scheduledOut: "00:55", scheduledIn: "03:50", outTime: "01:05", inTime: "03:50", blockTime: "02:45", aircraftReg: "9V-NCA", aircraftType: "A21N" })
const home = flight({ id: "b", date: "2026-12-24", flightNumber: "TR289", departureIcao: "WADD", departureIata: "DPS", departureTimezone: 8, arrivalIcao: "WSSS", arrivalIata: "SIN", arrivalTimezone: 8, scheduledOut: "04:50", scheduledIn: "07:35", outTime: "04:58", aircraftReg: "9V-NCA", aircraftType: "A21N", picName: "Tan", sicName: "Self", cabinCrew: [{ role: "CL", crewId: "1", name: "Lim" }] })
const KUL = { icao: "WMKK", iata: "KUL", timezone: 8 }

describe("a diversion", () => {
  it("moves the arrival and keeps where it was going — the first plan, however often it changes", () => {
    const p = divertPatch(home, KUL, 5)
    expect(p).toMatchObject({ arrivalIcao: "WMKK", arrivalIata: "KUL", diversion: { icao: "WSSS", iata: "SIN", timezone: 8, at: 5 } })
    const again = divertPatch({ ...home, ...p }, { icao: "WMKP", iata: "PEN", timezone: 8 }, 6, "leg")
    expect(again).toMatchObject({ arrivalIcao: "WMKP", diversion: { icao: "WSSS", at: 6, onwardId: "leg" } })
    expect(undoDivertPatch({ ...home, ...again } as FlightLog)).toEqual({ arrivalIcao: "WSSS", arrivalIata: "SIN", arrivalTimezone: 8, diversion: null })
    expect(undoDivertPatch(home)).toBeNull()
  })

  it("never touches a signed or locked flight, or a simulator", () => {
    expect(canDivert(home)).toBe(true)
    expect(canDivert({ ...home, isLocked: true })).toBe(false)
    expect(canDivert({ ...home, signature: { strokes: [], capturedAt: 1 } })).toBe(false)
    expect(canDivert({ ...home, entryType: "simulator" })).toBe(false)
  })

  it("expects the landing from the actual OUT, or the IN once there is one", () => {
    expect(divertedInMs(home)).toBe(at("2026-12-24T07:43:00Z"))
    expect(divertedInMs({ ...home, inTime: "07:20" })).toBe(at("2026-12-24T07:20:00Z"))
  })

  it("guesses the leg on: an hour on the ground, never in the past, a block for the distance", () => {
    const g = onwardGuess({ ...home, inTime: "07:20" }, 160, at("2026-12-24T07:30:00Z"))
    expect(new Date(g.outMs).toISOString()).toBe("2026-12-24T08:20:00.000Z")
    expect((g.inMs - g.outMs) / 60_000).toBe(60)
    const late = onwardGuess({ ...home, inTime: "07:20" }, 160, at("2026-12-24T09:02:00Z"))
    expect(new Date(late.outMs).toISOString()).toBe("2026-12-24T09:05:00.000Z")
    // Logged the next week, it is placed on its own day.
    const old = onwardGuess({ ...home, inTime: "07:20" }, null, at("2026-12-31T09:02:00Z"))
    expect(new Date(old.outMs).toISOString()).toBe("2026-12-24T08:20:00.000Z")
  })

  it("the leg on is an ordinary scheduled sector: same aeroplane and crew, nothing flown", () => {
    const leg = onwardLeg({ ...home, ...divertPatch(home, KUL, 5) }, { flightNumber: " tr289d ", outMs: at("2026-12-24T23:40:00Z"), inMs: at("2026-12-25T00:40:00Z") })
    expect(leg).toMatchObject({
      flightNumber: "TR289D", date: "2026-12-24", departureIcao: "WMKK", departureIata: "KUL", arrivalIcao: "WSSS", arrivalIata: "SIN",
      scheduledOut: "23:40", scheduledIn: "00:40", outTime: "", inTime: "", blockTime: "00:00", aircraftReg: "9V-NCA", picName: "Tan",
    })
    expect(leg.cabinCrew).toHaveLength(1)
    expect(leg.diversion).toBeUndefined()
  })

  it("a clock time typed past midnight is the next day", () => {
    expect(clockAfter("00:20", at("2026-12-24T23:05:00Z"))).toBe(at("2026-12-25T00:20:00Z"))
    expect(clockAfter("23:30", at("2026-12-24T23:05:00Z"))).toBe(at("2026-12-24T23:30:00Z"))
  })

  it("the panel's selection, and back", () => {
    expect(parseDivertKey(divertKey("x"))).toEqual({ flightId: "x", fromForm: false })
    expect(parseDivertKey(divertKey("x", true))).toEqual({ flightId: "x", fromForm: true })
    expect(parseDivertKey("x")).toBeNull()
  })
})

describe("the duty with the leg on in it", () => {
  const diverted = { ...home, ...divertPatch(home, KUL, 5) } as FlightLog
  const leg = { ...onwardLeg(diverted, { flightNumber: "TR289", outMs: at("2026-12-24T08:45:00Z"), inMs: at("2026-12-24T09:45:00Z") }), id: "c", createdAt: 0, updatedAt: 0, syncStatus: "pending" } as FlightLog
  const now = at("2026-12-24T07:30:00Z")

  it("counts the third sector and runs to the last IN — as the Flight Deck's own legs do", () => {
    const two = diversionDuty([out, diverted], [], "b", now, timesOn)!
    const three = diversionDuty([out, diverted, leg], [], "b", now, timesOn)!
    expect(two.sectors).toBe(2)
    expect(three.sectors).toBe(3)
    expect(three.maxMin).toBeLessThanOrEqual(two.maxMin)
    // Report 23:55Z, last on blocks 09:45Z.
    expect(three.fdpMin).toBe(9 * 60 + 50)
    expect(three.latestMs).toBe(at("2026-12-23T23:55:00Z") + three.maxMin * 60_000)
    expect(dutyFlights([leg, diverted, out], at("2026-12-23T23:55:00Z")).map((f) => f.id)).toEqual(["a", "b", "c"])
  })

  it("a sector scheduled to leave before the leg on lands leaves after it, not on its schedule", () => {
    // TR288 diverts; the leg on reaches DPS at 05:30, past TR289's 04:50.
    const first = { ...out, ...divertPatch({ ...out, inTime: "02:50" }, { icao: "WARR", iata: "SUB", timezone: 7 }, 5), inTime: "02:50" } as FlightLog
    const on = { ...onwardLeg(first, { flightNumber: "TR288", outMs: at("2026-12-24T04:20:00Z"), inMs: at("2026-12-24T05:30:00Z") }), id: "on" } as FlightLog
    const ret = { ...home, outTime: "" }
    const e = estimateDutyIn([first, on, ret], {})!
    expect(new Date(e.legs[2].outMs!).toISOString()).toBe("2026-12-24T06:00:00.000Z")
    expect(new Date(e.ms).toISOString()).toBe("2026-12-24T08:45:00.000Z")
    const d = diversionDuty([first, on, ret], [], "a", at("2026-12-24T03:00:00Z"), timesOn)!
    expect(new Date(d.inMs).toISOString()).toBe("2026-12-24T08:45:00.000Z")
  })
})
