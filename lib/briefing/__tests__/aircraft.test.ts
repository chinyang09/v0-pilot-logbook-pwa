import { describe, expect, it } from "vitest"
import { aircraftQuestion, briefingAircraftChange, briefingAircraftPatch, icaoTypeOfOfp, otherAircraft } from "../aircraft"
import { briefingId, flightBriefingId } from "../ids"

const OFP = { registration: "9V-TNG", aircraftType: "A320-271N" }
const blank = { aircraftReg: "", aircraftType: "", outTime: "", isLocked: false, signature: undefined }

describe("icaoTypeOfOfp", () => {
  it("reads the A320 family's ceo and neo", () => {
    expect(icaoTypeOfOfp("A320-271N")).toBe("A20N")
    expect(icaoTypeOfOfp("A321-271NX")).toBe("A21N")
    expect(icaoTypeOfOfp("A320-232")).toBe("A320")
    expect(icaoTypeOfOfp("A321-211")).toBe("A321")
    expect(icaoTypeOfOfp("787-9")).toBe("B789")
  })
  it("leaves what it does not know", () => {
    expect(icaoTypeOfOfp("ATR72-600")).toBe("")
    expect(icaoTypeOfOfp("")).toBe("")
  })
})

describe("briefingAircraftPatch", () => {
  it("fills a rostered flight with no aeroplane", () => {
    expect(briefingAircraftPatch(blank, OFP)).toEqual({ aircraftReg: "9V-TNG", aircraftType: "A20N" })
  })
  it("takes the aircraft database's spelling and type", () => {
    expect(briefingAircraftPatch(blank, { ...OFP, registration: "9VTNG" }, { registration: "9V-TNG", typecode: "A20N" })).toEqual({
      aircraftReg: "9V-TNG",
      aircraftType: "A20N",
    })
  })
  it("never replaces an aeroplane the flight names — the pilot's 9V-NCA against a held OFP on 9V-NCH", () => {
    const f = { ...blank, aircraftReg: "9V-NCA", aircraftType: "A21N" }
    expect(briefingAircraftPatch(f, { registration: "9V-NCH", aircraftType: "A321-271NX" })).toBeNull()
  })
  it("gives the type with a registration it fills, and fills a blank type", () => {
    expect(briefingAircraftPatch({ ...blank, aircraftType: "A320" }, OFP)).toEqual({ aircraftReg: "9V-TNG", aircraftType: "A20N" })
    expect(briefingAircraftPatch({ ...blank, aircraftReg: "9V-TNG" }, OFP)).toEqual({ aircraftType: "A20N" })
  })
  it("writes nothing when the flight already names it", () => {
    expect(briefingAircraftPatch({ ...blank, aircraftReg: "9VTNG", aircraftType: "A20N" }, OFP)).toBeNull()
  })
  it("only fills blanks once off blocks", () => {
    expect(briefingAircraftPatch({ ...blank, outTime: "02:00", aircraftReg: "9V-NCA", aircraftType: "A320" }, OFP)).toBeNull()
    expect(briefingAircraftPatch({ ...blank, outTime: "02:00" }, OFP)).toEqual({ aircraftReg: "9V-TNG", aircraftType: "A20N" })
  })
  it("never touches a signed or locked entry, or writes from an OFP with no registration", () => {
    expect(briefingAircraftPatch({ ...blank, isLocked: true }, OFP)).toBeNull()
    expect(briefingAircraftPatch({ ...blank, signature: {} as never }, OFP)).toBeNull()
    expect(briefingAircraftPatch(blank, { registration: "", aircraftType: "A320-271N" })).toBeNull()
  })
})

describe("briefingAircraftChange — asked, never written", () => {
  const NCA = { registration: "9V-NCA", aircraftType: "A321-271NX" }
  const on = { ...blank, aircraftReg: "9V-NCH", aircraftType: "A21N" }
  it("names both aeroplanes, off blocks or not", () => {
    const change = { from: "9V-NCH", to: { aircraftReg: "9V-NCA", aircraftType: "A21N" } }
    expect(briefingAircraftChange(on, NCA)).toEqual(change)
    expect(briefingAircraftChange({ ...on, outTime: "10:20" }, NCA)).toEqual(change)
  })
  it("has nothing to ask of a blank, the same aeroplane, or a signed or locked entry", () => {
    expect(briefingAircraftChange(blank, NCA)).toBeNull()
    expect(briefingAircraftChange({ ...on, aircraftReg: "9VNCA" }, NCA)).toBeNull()
    expect(briefingAircraftChange({ ...on, isLocked: true }, NCA)).toBeNull()
    expect(briefingAircraftChange({ ...on, signature: {} as never }, NCA)).toBeNull()
  })
  it("asks once, whether one flight or both of a turnaround", () => {
    const c = (flightNumber: string, ofp: string) => ({ flightId: flightNumber, flightNumber, ofp, from: "9V-NCH", to: { aircraftReg: "9V-NCA", aircraftType: "A21N" } })
    expect(aircraftQuestion([])).toBeNull()
    expect(aircraftQuestion([c("TR124", "4")])).toMatchObject({ confirmLabel: "Use 9V-NCA", cancelLabel: "Keep 9V-NCH" })
    const both = aircraftQuestion([c("TR124", "4"), c("TR125", "3")])!
    expect(both.message).toBe("TR124 OFP 4: 9V-NCH → 9V-NCA\nTR125 OFP 3: 9V-NCH → 9V-NCA")
    expect(both.confirmLabel).toBe("Change Both")
  })
})

describe("otherAircraft", () => {
  const ofp = { reg: "9V-NCA", source: "OFP 4" }
  it("says the first source on another aeroplane, spelling aside", () => {
    expect(otherAircraft("9V-NCH", [ofp, { reg: "", source: "Live" }])).toBe(ofp)
    expect(otherAircraft("9VNCA", [ofp, { reg: "9V-NCH", source: "Live" }])).toEqual({ reg: "9V-NCH", source: "Live" })
  })
  it("says nothing when they agree or nothing is known", () => {
    expect(otherAircraft("9VNCA", [ofp, null])).toBeNull()
    expect(otherAircraft("", [ofp])).toBeNull()
  })
})

describe("flightBriefingId", () => {
  it("dates a flight by its scheduled OUT, as the OFP does", () => {
    // TR274: scheduled 23:55 on the 24th, off blocks 00:28 — keyed on the 25th.
    const f = { flightNumber: "TR274", date: "2026-11-25", departureIcao: "WSSS", scheduledOut: "23:55", outTime: "00:28" }
    expect(flightBriefingId(f)).toBe(briefingId("TR274", "2026-11-24", "WSSS"))
  })
  it("is the flight's own date with no schedule", () => {
    expect(flightBriefingId({ flightNumber: "TR438", date: "2026-11-20", departureIcao: "WSSS" })).toBe("brief:438:2026-11-20:WSSS")
  })
})
