/**
 * A duty's legs: the logbook's flights departing from half an hour before its
 * report to eighteen hours after, in the order they are FLOWN (the first leg's
 * aeroplane is the inbound that matters), never a simulator or a binned row.
 */

import { describe, expect, it } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import { outboundOf, dutyFlights, dutySectorsOf, handsOver, inboundLeg, legDepartureIso, sameAeroplane } from "../duty-flights"

const at = Date.parse("2026-10-30T01:25:00Z")
const leg = (id: string, scheduledOut: string, over: Partial<FlightLog> = {}) =>
  ({ id, date: "2026-10-30", scheduledOut, outTime: "", entryType: "flight", deletedAt: null, ...over }) as FlightLog

describe("a duty's legs", () => {
  it("are the flights inside the duty, first flown first", () => {
    const legs = dutyFlights(
      [leg("back", "06:20"), leg("out", "02:25"), leg("tomorrow", "02:25", { date: "2026-10-31" }), leg("before", "00:30")],
      at
    )
    expect(legs.map((l) => l.id)).toEqual(["out", "back"])
  })

  it("leave out simulators and binned flights, and read OUT when there is no schedule", () => {
    const legs = dutyFlights(
      [leg("sim", "03:00", { entryType: "simulator" }), leg("binned", "03:00", { deletedAt: 1 }), leg("flown", "", { outTime: "04:00" })],
      at
    )
    expect(legs.map((l) => l.id)).toEqual(["flown"])
  })

  it("leave out a flight with no times yet — it is not a leg at noon", () => {
    const legs = dutyFlights([leg("out", "02:25"), leg("blank", ""), leg("back", "06:20")], at)
    expect(legs.map((l) => l.id)).toEqual(["out", "back"])
  })

  it("stop at the first long time on the ground — that is the next duty", () => {
    const legs = dutyFlights(
      [
        leg("out", "02:25", { scheduledIn: "05:25" }),
        leg("back", "06:20", { scheduledIn: "08:55" }),
        leg("next-duty", "19:00", { scheduledIn: "21:00" }),
      ],
      at
    )
    expect(legs.map((l) => l.id)).toEqual(["out", "back"])
  })

  const turn = (id: string, scheduledOut: string, aircraftReg: string, from: string, to: string, over: Partial<FlightLog> = {}) =>
    leg(id, scheduledOut, { aircraftReg, departureIcao: from, arrivalIcao: to, ...over })

  it("ask after the aeroplane the pilot takes over, never the one they came in on", () => {
    const out = turn("out", "02:25", "9V-NCE", "WSSS", "VVTS")
    const back = turn("back", "06:20", "9VNCE", "VVTS", "WSSS")
    expect(inboundLeg([out, back])?.id).toBe("out")
    // TR537, the owner on the ground at VVTS: TR536 landing was their own.
    expect(inboundLeg([{ ...out, outTime: "02:31" }, back])).toBeNull()
    expect(inboundLeg([out, back], undefined, (f) => f.id === "out")).toBeNull()
    expect(inboundLeg([turn("x", "02:25", "", "WSSS", "VVTS")])).toBeNull()
    expect([handsOver([out, back], 0), handsOver([out, back], 1)]).toEqual([false, true])
  })

  it("on four sectors with a change of aeroplane, ask after the second one, and what the first flies next", () => {
    const four = [
      turn("1", "00:10", "9V-NCE", "WSSS", "WMKK", { outTime: "00:12" }),
      turn("2", "02:00", "9V-NCE", "WMKK", "WSSS"),
      turn("3", "04:30", "9V-TRA", "WSSS", "WBGG"),
      turn("4", "07:00", "9V-TRA", "WBGG", "WSSS"),
    ]
    expect(inboundLeg(four)?.id).toBe("3")
    expect(four.map((_, i) => handsOver(four, i))).toEqual([false, true, false, true])
    // One not named yet is no change of aeroplane.
    const unnamed = [four[0], four[1], { ...four[2], aircraftReg: "" }, four[3]]
    expect(unnamed.map((_, i) => handsOver(unnamed, i))).toEqual([false, false, false, true])
    // Riding home: the last one flown is handed over, the ride is not.
    const home = [four[0], { ...four[1], aircraftReg: "", entryType: "positioning" as const }]
    expect(home.map((_, i) => handsOver(home, i))).toEqual([true, false])
    expect(sameAeroplane(four[1], { ...four[2], departureIcao: "WMKK" })).toBe(false)
  })

  it("departs at its scheduled OUT on its UTC date", () => {
    expect(legDepartureIso(leg("x", "02:25"))).toBe("2026-10-30T02:25:00.000Z")
    expect(legDepartureIso(leg("x", ""))).toBeNull()
  })
})

describe("a sector's duty, for its briefing (dutySectorsOf)", () => {
  const sector = (id: string, scheduledOut: string, scheduledIn: string, over: Partial<FlightLog> = {}) =>
    leg(id, scheduledOut, { scheduledIn, flightNumber: `TR${id.length}`, departureIcao: "WSSS", ...over })

  it("lists the turnaround both ways from either leg, first flown first", () => {
    const out = sector("out", "02:25", "05:25")
    const back = sector("back", "06:20", "08:55")
    const flights = [back, sector("next-duty", "19:00", "21:00"), out, sector("yesterday", "06:20", "08:55", { date: "2026-10-29" })]
    expect(dutySectorsOf(flights, out).map((l) => l.id)).toEqual(["out", "back"])
    expect(dutySectorsOf(flights, back).map((l) => l.id)).toEqual(["out", "back"])
  })

  it("keeps a positioning sector in the chain but does not list it, nor a simulator or a binned row", () => {
    const pos = sector("pos", "02:00", "04:00", { entryType: "positioning" })
    const out = sector("out", "05:00", "07:00")
    const back = sector("back", "08:00", "10:00")
    const flights = [pos, out, back, sector("sim", "07:30", "08:00", { entryType: "simulator" }), sector("binned", "10:30", "12:00", { deletedAt: 1 })]
    expect(dutySectorsOf(flights, back).map((l) => l.id)).toEqual(["out", "back"])
  })

  it("crosses midnight, and leaves out a sector with no number", () => {
    const late = sector("late", "22:00", "23:30")
    const back = sector("back", "00:30", "02:00", { date: "2026-10-31" })
    const blank = sector("blank", "03:00", "04:00", { date: "2026-10-31", flightNumber: "" })
    expect(dutySectorsOf([blank, back, late], late).map((l) => l.id)).toEqual(["late", "back"])
  })

  it("is the flight alone when nothing is flown near it, or it has no time", () => {
    const solo = sector("solo", "02:25", "05:25")
    expect(dutySectorsOf([solo, sector("later", "16:00", "18:00")], solo).map((l) => l.id)).toEqual(["solo"])
    const untimed = sector("untimed", "", "")
    expect(dutySectorsOf([untimed, solo], untimed)).toEqual([untimed])
  })
})

describe("outboundOf (the traceback to the aeroplane's outbound)", () => {
  it("pairs a return with its outbound", () => {
    expect(outboundOf("TR537")).toBe("TR536")
    expect(outboundOf("tr0275")).toBe("TR274")
  })
  it("has nothing for an outbound or something that is not a flight number", () => {
    expect(outboundOf("TR536")).toBeUndefined()
    expect(outboundOf("")).toBeUndefined()
    expect(outboundOf(undefined)).toBeUndefined()
    expect(outboundOf("TR1")).toBeUndefined()
  })
})
