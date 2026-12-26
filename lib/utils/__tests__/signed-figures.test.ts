import { describe, expect, it } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import { changedSinceSigned, figuresToSign } from "../signed-figures"

// The owner's TR533 of 25 Nov 2026, signed as TR553, and TR561 whose OUT and IN a report moved.
const signedAs: Partial<FlightLog> = {
  date: "2026-11-25", flightNumber: "TR553", departureIcao: "VVTS", arrivalIcao: "WSSS", aircraftReg: "9V-TNG", picName: "Chew Keng Siang",
  pilotFlying: true, pilotRole: "PICUS", outTime: "08:48", inTime: "11:11", picusTime: "02:23", dayTakeoffs: 1, nightTakeoffs: 0, dayLandings: 1, nightLandings: 0,
}
const sign = (f: Partial<FlightLog>) => ({ ...f, signature: { strokes: [], capturedAt: 1, certified: figuresToSign(f) } }) as Partial<FlightLog>
const after = (o: Partial<FlightLog>) => changedSinceSigned({ ...sign(signedAs), ...o })

describe("what a signature was put to", () => {
  it("says nothing of a flight as it was signed, nor of a signature from before the figures were kept", () => {
    expect(after({})).toEqual([])
    expect(changedSinceSigned({ ...signedAs, signature: { strokes: [], capturedAt: 1 } })).toEqual([])
  })

  it("a flight number typed over is a change", () => {
    expect(after({ flightNumber: "TR533" })).toEqual([{ field: "flightNumber", was: "TR553", now: "TR533", matters: true }])
  })

  it("the company's two minutes are said and do not matter; the hours that follow are not said twice", () => {
    expect(after({ outTime: "08:46", picusTime: "02:25" })).toEqual([{ field: "outTime", was: "08:48", now: "08:46", matters: false }])
    expect(after({ outTime: "07:46", picusTime: "03:25" })[0].matters).toBe(true)
    expect(after({ picusTime: "02:00" })[0]).toMatchObject({ field: "picusTime", matters: true })
  })

  it("PM where PF was signed, and the role with it", () => {
    expect(after({ pilotFlying: false, pilotRole: "SIC", picusTime: "00:00" }).map((c) => c.field)).toEqual(["pilotFlying", "pilotRole"])
  })

  it("a landing taken off, a time cleared; across midnight is minutes, not a day", () => {
    expect(after({ dayLandings: 0, nightLandings: 1 }).map((c) => [c.field, c.now])).toEqual([["dayLandings", 0], ["nightLandings", 1]])
    expect(after({ inTime: "" })[0]).toMatchObject({ field: "inTime", now: "", matters: true })
    const late = sign({ ...signedAs, outTime: "23:59" })
    expect(changedSinceSigned({ ...late, outTime: "00:01" })[0].matters).toBe(false)
  })

  it("a time not in when it was signed is no change", () => {
    const early = sign({ ...signedAs, inTime: "", picusTime: "00:00" })
    expect(changedSinceSigned({ ...early, inTime: "11:11", picusTime: "02:23" })).toEqual([])
  })
})
