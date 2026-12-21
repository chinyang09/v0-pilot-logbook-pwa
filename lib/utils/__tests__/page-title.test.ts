import { describe, expect, it } from "vitest"
import { pageTitle } from "../page-title"

describe("each page's window title", () => {
  it("names the page, then the app", () => {
    expect(pageTitle("/")).toBe("Flight Deck - OOOI")
    expect(pageTitle("/logbook")).toBe("Logbook - OOOI")
    expect(pageTitle("/settings/")).toBe("Settings - OOOI")
    expect(pageTitle("/recently-deleted")).toBe("Bin - OOOI")
  })

  it("names a record's page by its kind", () => {
    expect(pageTitle("/flights/abc")).toBe("Flight - OOOI")
    expect(pageTitle("/airports/WSSS")).toBe("Airport - OOOI")
    expect(pageTitle("/airports/new")).toBe("New Airport - OOOI")
  })

  it("falls back to the app's name", () => {
    expect(pageTitle("/somewhere")).toBe("OOOI")
    expect(pageTitle(null)).toBe("Flight Deck - OOOI")
  })
})
