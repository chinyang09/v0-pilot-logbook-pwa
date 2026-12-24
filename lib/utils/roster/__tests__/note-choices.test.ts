import { describe, expect, it } from "vitest"
import { noteChoices } from "../note-choices"
import type { FlightLog } from "@/types/entities/flight.types"

const flight = (o: Partial<FlightLog> = {}) => ({ id: "f", flightNumber: "TR288", aircraftReg: "9V-NCA", ...o }) as FlightLog
const note = { field: "aircraftReg", scheduleValue: "9V-NCH" }

describe("what a note offers", () => {
  it("names both values and what each does", () => {
    expect(noteChoices(note, flight()).map((c) => [c.value, c.label, c.blocked ?? false])).toEqual([
      ["keep_logbook", "Keep 9V-NCA", false],
      ["keep_schedule", "Change to 9V-NCH", false],
    ])
    expect(noteChoices(note, flight())[1].description).toBe("Changes TR288 in your logbook.")
  })
  it("reads the flight as it stands, not as it was when noted", () => {
    expect(noteChoices(note, flight({ aircraftReg: "9V-TNG" }))[0].label).toBe("Keep 9V-TNG")
    expect(noteChoices(note, flight({ aircraftReg: "9VNCH" }))).toHaveLength(1)
  })
  it("never changes a signed or locked flight", () => {
    for (const o of [{ isLocked: true }, { signature: {} as never }]) expect(noteChoices(note, flight(o))[1]).toMatchObject({ blocked: true })
  })
  it("offers only what the app can do", () => {
    for (const [n, f] of [[{ field: "crew", scheduleValue: "X" }, flight()], [note, undefined], [note, flight({ deletedAt: 1 })], [{ field: "aircraftReg" }, flight()]] as const)
      expect(noteChoices(n, f).map((c) => c.value)).toEqual(["ignored"])
  })
})
