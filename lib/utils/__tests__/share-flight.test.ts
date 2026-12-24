import { describe, expect, it } from "vitest"
import { flightShareText } from "../share-flight"
import { formatCoordinates } from "../coordinates"
import type { FlightLog } from "@/types/entities/flight.types"

const f = (o: Partial<FlightLog>) => ({ date: "2026-12-24", flightNumber: "TR288", departureIcao: "WSSS", arrivalIcao: "WADD", aircraftReg: "9V-NCA", aircraftType: "A21N", picName: "Someone Else", remarks: "private", ...o }) as FlightLog

describe("a flight shared as text", () => {
  it("says what was flown, without other people's names or the remarks", () => {
    const text = flightShareText(f({ outTime: "01:05", offTime: "01:20", onTime: "03:40", inTime: "03:50", blockTime: "02:45" }))
    expect(text).toBe("TR288 · Thu, 24 Dec 26\nWSSS–WADD\nOut 01:05Z · Off 01:20Z · On 03:40Z · In 03:50Z\n9V-NCA A21N\nBlock 2:45")
  })
  it("gives a flight ahead its schedule, and a session no route", () => {
    expect(flightShareText(f({ scheduledOut: "00:55", scheduledIn: "03:50", blockTime: "00:00" }))).toContain("Scheduled 00:55–03:50Z")
    expect(flightShareText(f({ entryType: "simulator", isSimulator: true, simSessionCode: "EBT-A", departureIcao: "", arrivalIcao: "", aircraftReg: "", aircraftType: "A320" }))).toBe("Simulator EBT-A · Thu, 24 Dec 26\nA320")
  })
})

describe("coordinates in the format chosen", () => {
  it("writes both", () => {
    expect(formatCoordinates(1.35917, 103.98954, "decimal")).toBe("1.3592, 103.9895")
    expect(formatCoordinates(1.35917, 103.98954, "dms")).toBe(`1°21'33"N 103°59'22"E`)
    expect(formatCoordinates(-8.99999, -0.5, "dms")).toBe(`9°00'00"S 0°30'00"W`)
  })
})
