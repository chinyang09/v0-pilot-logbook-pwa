import { describe, expect, it } from "vitest"
import { unheardSince } from "../last-heard"

describe("a flight this device may not have heard about", () => {
  const due = Date.UTC(2026, 11, 28, 16, 45)
  it("the iPad last synced before TR134 was due in: not this device's to call unlogged", () => {
    expect(unheardSince(Date.UTC(2026, 11, 28, 8, 57), due)).toBe(Date.UTC(2026, 11, 28, 8, 57))
  })
  it("heard from since, never synced, or no time to judge by: as before", () => {
    expect(unheardSince(due + 60_000, due)).toBeNull()
    expect(unheardSince(null, due)).toBeNull()
    expect(unheardSince(due, null)).toBeNull()
  })
})
