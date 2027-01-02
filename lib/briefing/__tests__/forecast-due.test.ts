import { describe, expect, it } from "vitest"
import { forecastDue } from "../flight-wx"

const z = (iso: string) => Date.parse(`${iso}:00Z`)
const due = (from: string, to: string, need: string, now = "2026-12-31T02:00") => {
  const ms = forecastDue({ from: z(from), to: z(to) }, z(need), z(now))
  return ms === null ? null : new Date(ms).toISOString().slice(5, 16)
}

describe("when the forecast that reaches a flight is due", () => {
  it("is an hour before the first one long enough begins", () => {
    // Singapore's are 30 hours, from 00, 06, 12 and 18: one from 0600 on the 11th ends at 1200 on the 12th.
    expect(due("2026-12-31T00:00", "2027-01-01T06:00", "2027-01-12T12:00")).toBe("01-11T05:00")
    expect(due("2026-12-31T00:00", "2027-01-01T06:00", "2027-01-12T12:01")).toBe("01-11T11:00")
  })
  it("reads an amended one's length by its end", () => {
    // "TAF AMD WSSS 310150Z 3101/0106": 29 hours, of 30.
    expect(due("2026-12-31T01:00", "2027-01-01T06:00", "2027-01-12T12:00")).toBe("01-11T05:00")
  })
  it("steps by three hours where they are short", () => {
    expect(due("2026-12-31T00:00", "2026-12-31T09:00", "2026-12-31T14:00")).toBe("12-31T05:00")
  })
  it("says nothing of one that should be out already", () => {
    expect(due("2026-12-31T00:00", "2027-01-01T06:00", "2027-01-01T07:00", "2026-12-31T06:00")).toBeNull()
  })
})
