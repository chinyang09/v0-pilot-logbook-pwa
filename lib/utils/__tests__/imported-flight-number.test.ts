import { describe, expect, it } from "vitest"
import { importedFlightNumber } from "../flight-seed"

describe("a report's flight number, made whole for the logbook", () => {
  it("gives a bare number the pilot's own airline", () => {
    expect(importedFlightNumber("288", "SQ")).toBe("SQ288")
    expect(importedFlightNumber("627R", "TR")).toBe("TR627R")
  })

  it("keeps a number that names its airline, whatever the pilot's", () => {
    expect(importedFlightNumber("TR288", "SQ")).toBe("TR288")
    expect(importedFlightNumber("sq 12", "TR")).toBe("SQ12")
    expect(importedFlightNumber("3K685", "TR")).toBe("3K685")
  })

  it("leaves a bare number bare when no airline is known", () => {
    expect(importedFlightNumber("288", null)).toBe("288")
    expect(importedFlightNumber("", "TR")).toBe("")
  })
})
