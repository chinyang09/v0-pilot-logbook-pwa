import { describe, expect, it } from "vitest"
import { asLogged } from "../as-logged"
import type { FlightLog } from "@/types/entities/flight.types"

const row = { id: "a", date: "2026-12-23", outTime: "17:07", inTime: "21:34", blockTime: "04:27", nightTime: "04:27", ifrTime: "00:00", pilotFlying: true, manualOverrides: {} } as Partial<FlightLog>

describe("a flight open in its form, as logged", () => {
  it("is the row's until something it is worked out from is changed", () => {
    expect(asLogged({ ...row }, {}, row, "04:27")).toBe(true)
    expect(asLogged({ ...row, remarks: "x" }, {}, row, "04:27")).toBe(true)
    for (const over of [{ inTime: "21:40" }, { pilotFlying: false }, { arrivalIcao: "WSSS" }, { entryType: "positioning" }] as Partial<FlightLog>[]) expect(asLogged({ ...row, ...over }, {}, row, "04:27")).toBe(false)
  })
  it("a pin put on, taken off or moved is a change; a switch that says off is none", () => {
    expect(asLogged({ ...row, ifrTime: "04:27" }, { ifrTime: true }, row, "04:27")).toBe(false)
    const held = { ...row, manualOverrides: { nightTime: true } } as Partial<FlightLog>
    expect(asLogged({ ...held }, { nightTime: true }, held, "04:27")).toBe(true)
    expect(asLogged({ ...held, nightTime: "04:00" }, { nightTime: true }, held, "04:27")).toBe(false)
    expect(asLogged({ ...row }, { dayTakeoffs: false }, row, "04:27")).toBe(true)
  })
  it("a row never worked out, or another flight's, is not taken as it stands", () => {
    expect(asLogged({ ...row }, {}, { ...row, blockTime: "00:00" }, "04:27")).toBe(false)
    expect(asLogged({ ...row, id: "b" }, {}, row, "04:27")).toBe(false)
  })
})
