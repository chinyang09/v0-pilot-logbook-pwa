import { describe, expect, it } from "vitest"
import { flightToComplete, sectorStartMs } from "../flight-to-complete"

const base = {
  outTime: "",
  offTime: "",
  onTime: "",
  inTime: "",
  scheduledOut: "",
  scheduledIn: "",
  entryType: undefined,
  isSimulator: false,
} as const

const leg = (id: string, over: Partial<Record<string, unknown>> = {}) =>
  ({ ...base, id, date: "2026-12-22", ...over }) as Parameters<typeof flightToComplete>[0][number]

const at = (iso: string) => Date.parse(iso)

describe("flightToComplete", () => {
  it("picks the sector just flown — begun and still missing a time", () => {
    const flights = [
      leg("done", { scheduledOut: "01:00", outTime: "01:05", offTime: "01:15", onTime: "03:00", inTime: "03:08" }),
      leg("just-flown", { scheduledOut: "04:00", scheduledIn: "06:00" }),
      leg("tonight", { scheduledOut: "14:00", scheduledIn: "16:00" }),
    ]
    expect(flightToComplete(flights, at("2026-12-22T06:20:00Z"))?.id).toBe("just-flown")
  })

  it("takes the LATEST begun sector of a multi-leg day", () => {
    const flights = [leg("a", { scheduledOut: "01:00" }), leg("b", { scheduledOut: "04:00" })]
    expect(flightToComplete(flights, at("2026-12-22T06:00:00Z"))?.id).toBe("b")
  })

  it("allows a sector up to an hour before its schedule (a photo on blocks of a delayed leg)", () => {
    const flights = [leg("soon", { scheduledOut: "07:00" })]
    expect(flightToComplete(flights, at("2026-12-22T06:30:00Z"))?.id).toBe("soon")
    expect(flightToComplete(flights, at("2026-12-22T05:30:00Z"))).toBeNull()
  })

  it("leaves out simulators, positioning, finished sectors and anything older than a day and a half", () => {
    const flights = [
      leg("sim", { entryType: "simulator", scheduledOut: "04:00" }),
      leg("pax", { entryType: "positioning", scheduledOut: "04:30" }),
      leg("old", { date: "2026-12-19", scheduledOut: "04:00" }),
      leg("full", { outTime: "04:00", offTime: "04:10", onTime: "05:00", inTime: "05:05" }),
    ]
    expect(flightToComplete(flights, at("2026-12-22T06:00:00Z"))).toBeNull()
  })

  it("dates a sector by its actual OUT first, then its schedule, then its day", () => {
    expect(sectorStartMs(leg("x", { outTime: "05:10", scheduledOut: "04:00" }))).toBe(at("2026-12-22T05:10:00Z"))
    expect(sectorStartMs(leg("x", { scheduledOut: "04:00" }))).toBe(at("2026-12-22T04:00:00Z"))
    expect(sectorStartMs(leg("x"))).toBe(at("2026-12-22T00:00:00Z"))
  })

  it("reads a red-eye's schedule on the evening before its date once its OUT is past midnight", () => {
    // Dated the 22nd (its OUT 00:28), scheduled 23:55 the 21st.
    const f = leg("red", { scheduledOut: "23:55", outTime: "00:28" })
    expect(sectorStartMs(f)).toBe(at("2026-12-22T00:28:00Z"))
    expect(flightToComplete([f], at("2026-12-22T07:00:00Z"))?.id).toBe("red")
  })
})
