import { describe, expect, it } from "vitest"
import { autoCategoryTimes, recalculateFlightFields } from "../flight-calculations"
import { DEFAULT_AUTO_FILL_PREFERENCES } from "@/types/db/stores.types"
import type { FlightLog } from "@/types/entities/flight.types"

const tr536 = { date: "2026-12-26", departureIcao: "WSSS", arrivalIcao: "VVTS", aircraftType: "A21N", pilotRole: "PICUS", outTime: "23:00", offTime: "23:16", onTime: "00:48", inTime: "00:55", entryType: "flight" } as Partial<FlightLog>

describe("the hour categories the Auto-fill rules make", () => {
  it("IFR with its switch on is the block, as the form works it out and the store alike", () => {
    const on = { ...DEFAULT_AUTO_FILL_PREFERENCES, ifr: true }
    expect(autoCategoryTimes(tr536, "01:55", "01:32", on)).toEqual({ crossCountryTime: "01:55", multiPilotTime: "01:55", ifrTime: "01:55" })
    expect(recalculateFlightFields(tr536 as FlightLog, null as never, null as never, on)).toMatchObject({ blockTime: "01:55", ifrTime: "01:55", crossCountryTime: "01:55", multiPilotTime: "01:55" })
  })
  it("one whose switch is off says nothing: what the flight has stays", () => {
    expect(autoCategoryTimes(tr536, "01:55", "01:32", { ...DEFAULT_AUTO_FILL_PREFERENCES, xc: false, multiPilot: false })).toEqual({})
  })
  it("instrument time is the time in the air", () => {
    expect(autoCategoryTimes(tr536, "01:55", "01:32", { ...DEFAULT_AUTO_FILL_PREFERENCES, actualInst: true })).toMatchObject({ actualInstrumentTime: "01:32" })
  })
})
