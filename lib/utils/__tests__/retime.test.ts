/** A flight retimed by hand: what is still on the old times, and where a move puts it. */
import { describe, expect, it } from "vitest"
import { dateForRetime } from "../flight-day"
import type { FlightLog } from "@/types/entities/flight.types"
import { aheadInMs, byText, offerNames, retimeOffer, type WasTimed } from "../retime"

const leg = (id: string, date: string, scheduledOut: string, scheduledIn: string, over: Partial<FlightLog> = {}) =>
  ({ id, date, flightNumber: id, departureIcao: "WSSS", arrivalIcao: "VVTS", scheduledOut, scheduledIn, outTime: "", inTime: "", entryType: "flight", ...over }) as FlightLog

// The owner's 27 Dec 26: 0650 out of Singapore, the UTC evening before.
const WAS: WasTimed = { date: "2026-12-26", scheduledOut: "22:50", scheduledIn: "01:05", reportTime: "21:50" }
const out = leg("TR536", "2026-12-27", "00:50", "01:05", { reportTime: "21:50" })
const back = leg("TR537", "2026-12-27", "02:05", "04:10", { departureIcao: "VVTS", arrivalIcao: "WSSS" })
const other = leg("TR134", "2026-12-28", "11:15", "16:45")

describe("retimeOffer", () => {
  it("the report, the arrival and the way back, by as much", () => {
    const o = retimeOffer([out, back, other], out, WAS)!
    expect(o.by).toBe(120)
    expect(o.own).toEqual({ reportTime: "23:50", scheduledIn: "03:05" })
    expect(o.later.map((l) => [l.flight.id, l.patch])).toEqual([["TR537", { date: "2026-12-27", scheduledOut: "04:05", scheduledIn: "06:10" }]])
    expect(offerNames(o)).toBe("Report, Scheduled In and TR537")
    expect(byText(o.by)).toBe("+2:00")
  })

  it("finds the way back though it now leaves first, and takes its date across midnight", () => {
    const late = leg("A", "2026-12-26", "21:00", "22:00")
    const home = leg("B", "2026-12-26", "20:30", "21:30")
    const o = retimeOffer([late, home], late, { date: "2026-12-26", scheduledOut: "17:00", scheduledIn: "18:00", reportTime: "" })!
    expect(o.later[0].patch).toEqual({ date: "2026-12-27", scheduledOut: "00:30", scheduledIn: "01:30" })
  })

  it("leaves alone what has been changed since, flown, signed or locked", () => {
    expect(retimeOffer([{ ...out, scheduledIn: "03:10", reportTime: "23:50" }, { ...back, outTime: "02:10" }], { ...out, scheduledIn: "03:10", reportTime: "23:50" }, WAS)).toBeNull()
    expect(retimeOffer([out, { ...back, isLocked: true }], out, WAS)!.later).toEqual([])
    // Moved by hand after the offer first stood.
    expect(retimeOffer([out, { ...back, scheduledOut: "04:00" }], out, { ...WAS, later: { TR537: "02:05" } })!.later).toEqual([])
  })

  it("a rest down route: the way back to that evening, not the one before the way out", () => {
    const gone = { ...out, date: "2026-12-27", scheduledOut: "22:50", outTime: "05:30", inTime: "07:45" }
    const ahead = aheadInMs([back, gone], back)
    expect(ahead).toBe(Date.parse("2026-12-27T07:45:00Z"))
    expect(dateForRetime(back, "21:00", ahead)).toBe("2026-12-27")
    expect(dateForRetime(back, "21:00")).toBe("2026-12-26")
    // Half an hour later is still today; and with nothing ahead of it, nothing to be after.
    expect(dateForRetime(back, "08:30", ahead)).toBe("2026-12-27")
    expect(aheadInMs([back, out], back)).toBeNull()
    const moved = { ...back, scheduledOut: "21:00" }
    expect(retimeOffer([gone, moved], moved, { date: "2026-12-27", scheduledOut: "02:05", scheduledIn: "04:10", reportTime: "" })).toMatchObject({ by: 1135, own: { scheduledIn: "23:05" } })
  })

  it("nothing once off blocks, or put back", () => {
    expect(retimeOffer([out, back], { ...out, outTime: "00:55" }, WAS)).toBeNull()
    expect(retimeOffer([out, back], { ...out, scheduledOut: "22:50" }, WAS)).toBeNull()
    expect(byText(-30)).toBe("−0:30")
  })
})
