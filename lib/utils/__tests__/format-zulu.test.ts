import { describe, expect, it } from "vitest"
import { formatInstant, formatZulu } from "../tz-format"

describe("formatZulu", () => {
  const at = Date.parse("2026-12-09T11:38:00Z")

  it("is a 24-hour clock with its Z whatever the 12-hour setting", () => {
    // The pilot's own clock in 12-hour form carries no Z: beside "07:38 PM" it read as local.
    expect(formatInstant(at, { useZuluTime: true, timeFormat: "12h" })).not.toMatch(/Z$/)
    expect(formatZulu(at, { timeFormat: "12h" })).toBe("11:38Z")
    expect(formatZulu(at)).toBe("11:38Z")
  })

  it("keeps the separator setting", () => {
    expect(formatZulu(at, { clockSeparator: "none" })).toBe("1138Z")
  })
})
