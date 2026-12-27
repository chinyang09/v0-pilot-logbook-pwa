/**
 * "USE x:xx" on an hour category means "this was the whole block" — it is not
 * a lock. The category follows the block when OUT or IN moves, from the form,
 * from a recalculation pass and from an import that rewrites the block. Only a
 * figure the pilot entered that DIFFERS from the block is theirs to keep.
 */

import { describe, it, expect } from "vitest"
import { blockFollowersPatch, categoryState, pinsAfterCount, pinsOnceBegun, recalculateFlightFields, unflownPatch } from "../flight-calculations"
import { DEFAULT_AUTO_FILL_PREFERENCES } from "@/types/db/stores.types"
import type { FlightLog } from "@/types/entities/flight.types"

const flight = (over: Partial<FlightLog>): Partial<FlightLog> => ({
  date: "2026-10-01",
  outTime: "02:00",
  inTime: "04:10",
  blockTime: "02:10",
  departureIcao: "WSSS",
  arrivalIcao: "VTBS",
  pilotRole: "SIC",
  aircraftType: "A320",
  manualOverrides: {},
  ...over,
})

describe("categoryState", () => {
  it("reads unset as auto, the block as block, anything else as pinned", () => {
    expect(categoryState(flight({ ifrTime: "02:10" }), "ifrTime")).toBe("auto")
    expect(categoryState(flight({ ifrTime: "02:10", manualOverrides: { ifrTime: true } }), "ifrTime")).toBe("block")
    expect(categoryState(flight({ ifrTime: "1:30", manualOverrides: { ifrTime: true } }), "ifrTime")).toBe("pinned")
    // Spelling does not matter, only the minutes.
    expect(categoryState(flight({ ifrTime: "2:10", manualOverrides: { ifrTime: true } }), "ifrTime")).toBe("block")
  })
})

describe("recalculation", () => {
  it("moves a USE'd category with the block when IN changes", () => {
    const used = flight({ inTime: "04:40", ifrTime: "02:10", manualOverrides: { ifrTime: true } })
    expect(recalculateFlightFields(used, null, null, undefined).ifrTime).toBe("02:40")
  })

  it("follows the block even with the category's auto-fill switched off", () => {
    const used = flight({ inTime: "04:40", ifrTime: "02:10", manualOverrides: { ifrTime: true } })
    const off = { ...DEFAULT_AUTO_FILL_PREFERENCES, ifr: false }
    expect(recalculateFlightFields(used, null, null, off).ifrTime).toBe("02:40")
  })

  it("leaves a figure the pilot entered apart from the block alone", () => {
    const pinned = flight({ inTime: "04:40", ifrTime: "01:00", manualOverrides: { ifrTime: true } })
    expect(recalculateFlightFields(pinned, null, null, undefined).ifrTime).toBeUndefined()
  })

  it("does not freeze the role split for a role set to the block", () => {
    // PIC set with USE on an SIC flight: PIC follows the block, and SIC is
    // still computed — only a real pin owns the split.
    const used = flight({ inTime: "04:40", picTime: "02:10", manualOverrides: { picTime: true } })
    const updates = recalculateFlightFields(used, null, null, undefined)
    expect(updates.picTime).toBe("02:40")
    expect(updates.sicTime).toBe("02:40")
  })

  it("freezes the whole split once a role is a real pin", () => {
    const pinned = flight({ inTime: "04:40", picTime: "01:00", manualOverrides: { picTime: true } })
    const updates = recalculateFlightFields(pinned, null, null, undefined)
    expect(updates.picTime).toBeUndefined()
    expect(updates.sicTime).toBeUndefined()
  })
})

describe("blockFollowersPatch — every writer, not only the form", () => {
  const used = flight({ ifrTime: "02:10", crossCountryTime: "01:00", manualOverrides: { ifrTime: true, crossCountryTime: true } })

  it("carries a USE'd category to the new block an import wrote", () => {
    expect(blockFollowersPatch(used, { inTime: "04:40", blockTime: "02:40" })).toEqual({ ifrTime: "02:40" })
  })

  it("does nothing when the block does not change, or the writer set the category itself", () => {
    expect(blockFollowersPatch(used, { remarks: "x" })).toEqual({})
    expect(blockFollowersPatch(used, { blockTime: "2:10" })).toEqual({})
    expect(blockFollowersPatch(used, { blockTime: "02:40", ifrTime: "00:30" })).toEqual({})
  })
})

describe("a figure an Auto-fill rule wrote, with its switch off since", () => {
  const f = { blockTime: "01:16", ifrTime: "01:16", crossCountryTime: "01:16", sicTime: "01:16", manualOverrides: {} }
  it("moves with the block it was", () => {
    expect(blockFollowersPatch(f, { blockTime: "01:15" })).toEqual({ ifrTime: "01:15", crossCountryTime: "01:15" })
  })
  it("leaves a blank, and a figure that was never the block, alone", () => {
    expect(blockFollowersPatch({ ...f, ifrTime: "00:00", crossCountryTime: "00:40" }, { blockTime: "01:15" })).toEqual({})
  })
})

describe("a pin put on an empty figure (TR536, 27 Dec 2026)", () => {
  const ahead = flight({ outTime: "", inTime: "", blockTime: "00:00", dayTakeoffs: 0, nightTakeoffs: 0, dayLandings: 0, nightLandings: 0, entryType: "flight" })

  it("is let go as the flight begins, a figure of the pilot's kept", () => {
    expect(pinsOnceBegun({ ...ahead, manualOverrides: { dayTakeoffs: true } })).toEqual({ dayTakeoffs: false })
    expect(pinsOnceBegun({ ...ahead, dualTime: "00:00", nightLandings: 1, manualOverrides: { dualTime: true, nightLandings: true } })).toEqual({ dualTime: false, nightLandings: true })
  })

  it("is the pilot's on a flight already flown, and on a simulator", () => {
    const pins = { dayTakeoffs: true, nightTime: true }
    expect(pinsOnceBegun(flight({ dayTakeoffs: 0, manualOverrides: pins }))).toBe(pins)
    expect(pinsOnceBegun({ ...ahead, entryType: "simulator", isSimulator: true, manualOverrides: pins })).toBe(pins)
  })

  it("+ then − leaves the count the app's again, and only what differs is pinned", () => {
    const none = { dayTakeoffs: 0, nightTakeoffs: 0 }
    const up = pinsAfterCount({}, "dayTakeoffs", { dayTakeoffs: 1 }, none)
    expect(up).toEqual({ dayTakeoffs: true })
    expect(pinsAfterCount(up, "dayTakeoffs", { dayTakeoffs: 0 }, none)).toMatchObject({ dayTakeoffs: false, nightTakeoffs: false })
    // Day to night by hand on a day takeoff: two taps, both the pilot's.
    const day = { dayTakeoffs: 1, nightTakeoffs: 0 }
    const one = pinsAfterCount({}, "dayTakeoffs", { dayTakeoffs: 0, nightTakeoffs: 0 }, day)
    expect(pinsAfterCount(one, "nightTakeoffs", { dayTakeoffs: 0, nightTakeoffs: 1 }, day)).toEqual({ dayTakeoffs: true, nightTakeoffs: true })
    // Not known what the app would say: the pilot's.
    expect(pinsAfterCount({}, "dayLandings", { dayLandings: 0 }, null)).toEqual({ dayLandings: true })
  })
})

describe("a time taken off again takes what it made with it", () => {
  const flown = flight({ entryType: "flight", offTime: "02:12", onTime: "04:02", nightTime: "00:40", dayTime: "01:30", flightTime: "01:50", sicTime: "02:10", ifrTime: "02:10", dayTakeoffs: 1, nightLandings: 1 })
  const gateOnly = { ...flown, offTime: "", onTime: "", flightTime: "02:10" }

  it("IN: the block, night and role time; the landing stays while OFF and ON say it flew", () => {
    const left = unflownPatch(flown, { inTime: "", date: "2026-10-01" })
    expect(left).toMatchObject({ blockTime: "00:00", nightTime: "00:00", dayTime: "00:00", sicTime: "00:00", ifrTime: "00:00" })
    expect(left).not.toHaveProperty("flightTime")
    expect(unflownPatch(gateOnly, { inTime: "" })).toMatchObject({ blockTime: "00:00", flightTime: "00:00", dayTakeoffs: 0, nightLandings: 0 })
  })

  it("ON before there is an IN: the flight time and the counts", () => {
    expect(unflownPatch({ ...flown, inTime: "", blockTime: "00:00" }, { onTime: "" })).toEqual({ flightTime: "00:00", dayTakeoffs: 0, nightTakeoffs: 0, dayLandings: 0, nightLandings: 0 })
    // With OUT and IN there it still flew, by the gate.
    expect(unflownPatch(flown, { onTime: "" })).toEqual({})
  })

  it("not what the pilot pinned, nor a block that was never those times'", () => {
    const kept = unflownPatch({ ...gateOnly, picTime: "01:00", manualOverrides: { picTime: true, nightTime: true, dayTakeoffs: true } }, { inTime: "" })
    for (const k of ["picTime", "nightTime", "dayTakeoffs"]) expect(kept).not.toHaveProperty(k)
    expect(kept.nightLandings).toBe(0)
    expect(unflownPatch({ ...flown, blockTime: "02:30" }, { inTime: "" })).toEqual({})
  })

  it("nothing while both are there, or the edit says the block itself", () => {
    expect(unflownPatch(flown, { inTime: "04:20" })).toEqual({})
    expect(unflownPatch(flown, { remarks: "x" })).toEqual({})
    expect(unflownPatch(flown, { inTime: "", blockTime: "02:10" })).toEqual({})
    expect(unflownPatch(flown, { inTime: "", blockTime: "00:00" })).toMatchObject({ sicTime: "00:00" })
  })
})
