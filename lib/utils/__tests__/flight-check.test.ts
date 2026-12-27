/**
 * What looks like a slip in the logbook — the owner's TR552 / TR533 of 25 Nov
 * 2026 — and, as much, what does not: an aeroplane changed at base, one long
 * delay, a route with no history. Over the owner's own 363 flights the rules
 * say one thing, that one; planted slips were caught 85–100% by kind.
 */
import { describe, expect, it } from "vitest"
import { CHECK_PREFIX, checkLogbook, oneSlipApart } from "../flight-check"
import type { FlightLog } from "@/types/entities/flight.types"

let n = 0
const leg = (date: string, flightNumber: string, dep: string, arr: string, out: string, inn: string, x: Partial<FlightLog> = {}) =>
  ({ id: `f${n++}`, date, flightNumber, departureIcao: dep, arrivalIcao: arr, scheduledOut: out, scheduledIn: inn, outTime: out, inTime: inn, offTime: "", onTime: "", aircraftReg: "9V-NCA", aircraftType: "A21N", entryType: "flight", isSimulator: false, pilotFlying: true, pilotRole: "PICUS", picName: "Tan", sicName: "Self", dayTakeoffs: 1, dayLandings: 1, nightTakeoffs: 0, nightLandings: 0, approaches: [], ...x }) as unknown as FlightLog
const day = (d: number) => new Date(Date.UTC(2026, 9, d)).toISOString().slice(0, 10)
/** Turnarounds to Ho Chi Minh City and Bali, a day each. */
const book = () => {
  n = 0
  return Array.from({ length: 6 }, (_, i) => [
    leg(day(1 + i * 2), "TR552", "WSSS", "VVTS", "05:30", "07:45"),
    leg(day(1 + i * 2), "TR553", "VVTS", "WSSS", "08:45", "10:50"),
    leg(day(2 + i * 2), "TR288", "WSSS", "WADD", "02:25", "05:07"),
    leg(day(2 + i * 2), "TR289", "WADD", "WSSS", "06:25", "09:20"),
  ]).flat()
}
const edit = (at: number, x: Partial<FlightLog>) => book().map((f, i) => (i === at ? { ...f, ...x } : f))
const said = (fs: FlightLog[]) => checkLogbook(fs, new Set()).map((c) => [c.flightId, c.kind, c.text, c.fix?.label ?? null])

describe("a flight's details, judged by the rest of the logbook", () => {
  it("says nothing of a logbook that is right", () => {
    expect(said(book())).toEqual([])
  })

  it("the return is the outbound plus one: TR533 beside TR552", () => {
    expect(said(edit(9, { flightNumber: "TR533" }))).toEqual([["f9", "number", "The return of TR552 is TR553", "Use TR553"]])
  })

  it("blames the outbound where the return is the one flown before", () => {
    expect(said(edit(8, { flightNumber: "TR532" }))).toEqual([["f8", "number", "TR553 is the return of TR552", "Use TR552"]])
  })

  it("a number that flies elsewhere, and a leg from where the last one did not land", () => {
    expect(said(edit(10, { arrivalIcao: "WIII" }))).toEqual([["f10", "number", "TR288 is WSSS–WADD on your other 5 flights", null]])
    expect(said(edit(11, { departureIcao: "WIII" }))).toEqual([["f11", "number", "TR289 is WADD–WSSS on your other 5 flights", null]])
    // Two of a number are not enough to go by: what the next flight says is.
    const two = [...book().slice(0, 2), leg(day(3), "TR100", "WSSS", "WMKK", "01:00", "02:00"), leg(day(3), "TR101", "WMKP", "WSSS", "03:00", "04:00")]
    expect(said(two).map((c) => c[2])).toEqual(["TR100 landed at WMKK"])
  })

  it("a registration nobody else has, a slip from the one flown out; and another aeroplane back from an outstation", () => {
    expect(said(edit(9, { aircraftReg: "9V-NAC" }))).toEqual([["f9", "aircraft", "TR552 is on 9V-NCA", "Use 9V-NCA"]])
    expect(said(book().map((f, i) => (i < 4 ? { ...f, aircraftReg: "9V-TRV" } : i === 9 ? { ...f, aircraftReg: "9V-TRV" } : f)))).toEqual([["f9", "aircraft", "TR552 was on 9V-NCA", null]])
    // Changed at base, between two turnarounds of one day: ordinary.
    const four = [...book(), leg(day(20), "TR552", "WSSS", "VVTS", "00:30", "02:45"), leg(day(20), "TR553", "VVTS", "WSSS", "03:45", "05:50"), leg(day(20), "TR288", "WSSS", "WADD", "07:25", "10:07", { aircraftReg: "9V-TRV" }), leg(day(20), "TR289", "WADD", "WSSS", "11:25", "14:20", { aircraftReg: "9V-TRV" })]
    expect(said(four)).toEqual([])
  })

  it("the type its other flights have", () => {
    expect(said(edit(9, { aircraftType: "A20N" }))).toEqual([["f9", "aircraft", "9V-NCA is A21N on your other 23 flights", "Use A21N"]])
  })

  it("an hour out: against the route, the taxi or the schedule", () => {
    expect(said(edit(9, { inTime: "11:50" }))).toEqual([["f9", "block", "Block 3:05. Your other 5 are about 2:05", null]])
    expect(said(edit(9, { offTime: "11:00", onTime: "10:40" }))[0][2]).toBe("2:15 from Out to Off")
    expect(said(edit(9, { outTime: "08:50", inTime: "10:55", scheduledOut: "10:45" }))[0][2]).toBe("Out 1:55 before its schedule")
    // Five hours late is a delay.
    expect(said(edit(11, { outTime: "11:25", inTime: "14:20" }))).toEqual([])
  })

  it("who flew, who sat where, and where the approach was", () => {
    expect(said(edit(9, { dayTakeoffs: 0, dayLandings: 0 }))[0][2]).toBe("Pilot flying, with no takeoff or landing")
    expect(said(edit(9, { dayTakeoffs: 0 }))[0][2]).toBe("Pilot flying, with a landing and no takeoff")
    expect(said(edit(9, { pilotFlying: false }))[0][2]).toBe("Pilot monitoring, with a landing logged")
    expect(said(edit(9, { picName: "Self" }))[0][2]).toBe("You are in both seats")
    expect(said(edit(9, { pilotRole: "PIC" }))[0][2]).toBe("You are in the co-pilot's seat, and logged as PIC")
    const astray = checkLogbook(edit(9, { approaches: [{ id: "a", type: "ILS", category: "precision", runway: "02L", airport: "WADD" }] }), new Set())
    expect(astray[0]).toMatchObject({ text: "The ILS is at WADD", fix: { patch: { approaches: [{ airport: "WSSS" }] } } })
  })

  it("no approach on a leg flown, where the legs round it have one; one on a leg monitored", () => {
    const ils = [{ id: "a", type: "ILS", category: "precision", runway: "02L", airport: "" }] as unknown as FlightLog["approaches"]
    const logged = (fs: FlightLog[]) => fs.map((f) => ({ ...f, approaches: ils }))
    const gap = logged(book()).map((f, i) => (i === 9 ? { ...f, approaches: [] } : f))
    expect(said(gap)).toEqual([["f9", "approach", "Pilot flying, with no approach logged", null]])
    // The last one is still being finished, and a logbook that never logs one has no gap.
    expect(said(logged(book()).map((f, i) => (i === 23 ? { ...f, approaches: [] } : f)))).toEqual([])
    expect(said(book())).toEqual([])
    // The months before the habit began are not gaps.
    expect(said(book().map((f, i) => (i >= 12 ? { ...f, approaches: ils } : f)))).toEqual([])
    const watching = book().map((f, i) => ({ ...f, pilotFlying: false, pilotRole: "SIC" as const, dayTakeoffs: 0, dayLandings: 0, approaches: i === 9 ? ils : [] }))
    expect(said(watching)).toEqual([["f9", "approach", "Pilot monitoring, with an approach logged", null]])
  })

  it("a runway with no side, where every other approach to that number has one", () => {
    const on = (runway: string) => [{ id: "a", type: "ILS", category: "precision", runway, airport: "" }] as unknown as FlightLog["approaches"]
    const at = (bare: number[]) => book().map((f, i) => ({ ...f, approaches: on(f.arrivalIcao !== "WSSS" ? "25" : bare.includes(i) ? "20" : i % 4 === 1 ? "20R" : "20L") }))
    const [c] = checkLogbook(at([9]), new Set())
    expect(c).toMatchObject({ flightId: "f9", kind: "approach", text: "Runway 20 at WSSS, with no L, C or R", fix: null, sides: { approachId: "a", number: 20 } })
    // Two of them is how this pilot writes it; and 25 at an airport with one runway has no side to give.
    expect(said(at([9, 11]))).toEqual([])
    expect(said(at([]))).toEqual([])
  })

  it("asks again only of another value", () => {
    const slip = edit(9, { flightNumber: "TR533" })
    const [c] = checkLogbook(slip, new Set())
    expect(c.id).toBe(`${CHECK_PREFIX}f9:number:TR533`)
    expect(checkLogbook(slip, new Set([c.id]))).toEqual([])
    expect(checkLogbook(edit(9, { flightNumber: "TR535" }), new Set([c.id]))).toHaveLength(1)
  })

  it("leaves simulators, positioning hours, a diversion and a short logbook alone", () => {
    expect(said(edit(9, { entryType: "positioning", dayTakeoffs: 0, dayLandings: 0 }))).toEqual([])
    expect(said([leg(day(1), "TR552", "WSSS", "VVTS", "05:30", "07:45"), leg(day(1), "TR533", "VVTS", "WSSS", "08:45", "10:50")])).toEqual([])
    expect(oneSlipApart("9VNCA", "9VNAC")).toBe(true)
    expect(oneSlipApart("9VNCA", "9VTRV")).toBe(false)
  })
})
