import { describe, expect, it } from "vitest"
import { stationLocal } from "@/lib/utils/station-local"

const at = (iso: string) => Date.parse(iso)
const zulu = { useZuluTime: true, clockSeparator: "none" as const }
const home = { offsetHours: 8, code: "WSSS", home: true }

describe("a report on the clock of where it is", () => {
  it("says the day it really is at home base", () => {
    // TR536: "2150Z · Sat, 26 Dec", the day after two days off ending on the 26th.
    expect(stationLocal(at("2026-12-26T21:50:00Z"), home, zulu)).toBe("0550 SGT · Sun, 27 Dec")
  })
  it("says the hotel's clock on a layover", () => {
    expect(stationLocal(at("2027-01-23T23:15:00Z"), { offsetHours: 9, code: "ROAH", home: false }, zulu)).toBe("0815 at ROAH · Sun, 24 Jan")
    expect(stationLocal(at("2027-01-17T18:00:00Z"), { offsetHours: 5.5, code: "VOCB", home: false }, { useZuluTime: true })).toBe("23:30 at VOCB · Sun, 17 Jan")
  })
  it("adds nothing where the pilot's own clock is home base's already, and the hotel's where it is not", () => {
    const onHome = { useZuluTime: false }
    expect(stationLocal(at("2026-12-26T21:50:00Z"), home, onHome)).toBeNull()
    expect(stationLocal(at("2027-01-23T23:15:00Z"), { offsetHours: 9, code: "ROAH", home: false }, onHome)).toBe("08:15 at ROAH · Sun, 24 Jan")
  })
  it("never reads as Zulu, and keeps the 12-hour clock", () => {
    expect(stationLocal(at("2026-12-26T21:50:00Z"), home, { useZuluTime: true, timeFormat: "12h" })).toBe("05:50 AM SGT · Sun, 27 Dec")
  })
})
