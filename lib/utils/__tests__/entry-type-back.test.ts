import { describe, expect, it } from "vitest"
import { entryTypeFigures, entryTypePatch, hasLoggedFigures, positioningPatch } from "@/lib/utils/entry-type"
import type { FlightLog } from "@/types/entities/flight.types"

const flown: Partial<FlightLog> = {
  id: "a",
  entryType: "flight",
  isSimulator: false,
  outTime: "03:07",
  inTime: "04:11",
  blockTime: "01:04",
  flightTime: "00:37",
  picusTime: "01:04",
  nightTime: "00:00",
  dayTakeoffs: 1,
  dayLandings: 1,
  pilotFlying: true,
  pilotRole: "PICUS",
}

describe("a type changed by a stray tap", () => {
  it("gives back everything positioning took off", () => {
    const carried = { ...flown, ...entryTypePatch("positioning") }
    const changed = { ...carried, ...positioningPatch(carried) }
    expect(changed.blockTime).toBe("00:00")
    expect(changed.pilotFlying).toBe(false)
    expect({ ...changed, ...entryTypeFigures(flown) }).toEqual({ ...changed, ...flown })
  })

  it("leaves what is not a figure alone: a time changed meanwhile stays", () => {
    expect(entryTypeFigures(flown)).not.toHaveProperty("outTime")
  })

  it("speaks up only when something logged would go", () => {
    expect(hasLoggedFigures(flown)).toBe(true)
    expect(hasLoggedFigures({ blockTime: "00:00", dayLandings: 0, pilotFlying: true })).toBe(false)
    expect(hasLoggedFigures({ blockTime: "00:00", nightLandings: 1 })).toBe(true)
  })
})
