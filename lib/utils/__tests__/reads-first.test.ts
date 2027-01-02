import { describe, expect, it } from "vitest"
import { isPickingFor, pickingFor, readsFirst } from "@/components/flight-form/reading"
import type { FlightLog } from "@/types/entities/flight.types"

const now = Date.parse("2027-01-10T02:00:00Z")
const flight = (over: Partial<FlightLog> = {}) => ({ id: "a", date: "2027-01-05", outTime: "01:00", inTime: "04:00", blockTime: "03:00", createdAt: 1, ...over }) as Partial<FlightLog>

describe("a finished flight opens to be read", () => {
  it("is one flown more than three days ago", () => {
    expect(readsFirst(flight(), now)).toBe(true)
    expect(readsFirst(flight({ date: "2027-01-06" }), now)).toBe(true)
    expect(readsFirst(flight({ date: "2027-01-07" }), now)).toBe(false)
  })
  it("or one signed or locked, whenever it was flown", () => {
    expect(readsFirst(flight({ date: "2027-01-10", signature: {} as never }), now)).toBe(true)
    expect(readsFirst(flight({ date: "2027-01-10", isLocked: true }), now)).toBe(true)
  })
  it("is not one still to be logged, one typed in today, or what is no flight", () => {
    expect(readsFirst(flight({ outTime: "", inTime: "", blockTime: "" }), now)).toBe(false)
    expect(readsFirst(flight({ date: "2019-03-02", createdAt: now - 3_600_000 }), now)).toBe(false)
    expect(readsFirst(flight({ entryType: "simulator" } as never), now)).toBe(false)
  })
  it("is the form again when a picker it opened comes back", () => {
    pickingFor("a")
    expect(isPickingFor("a")).toBe(true)
    expect(isPickingFor("b")).toBe(false)
    pickingFor(null)
    expect(isPickingFor("a")).toBe(false)
  })
})
