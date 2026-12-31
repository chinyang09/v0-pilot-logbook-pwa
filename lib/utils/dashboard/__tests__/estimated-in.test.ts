import { describe, expect, it } from "vitest"
import { estimateDutyIn, landsAt, unloggedLegIndex } from "../estimated-in"
import type { FlightLog } from "@/types/entities/flight.types"
import type { FlightTimesLive } from "@/lib/lookup/flight-suggest"

const leg = (id: string, over: Partial<FlightLog>): FlightLog =>
  ({ id, date: "2026-11-25", flightNumber: id, scheduledOut: "", scheduledIn: "", outTime: "", inTime: "", ...over }) as FlightLog
const at = (hhmm: string, day = "2026-11-25") => Date.parse(`${day}T${hhmm}:00Z`)
const live = (over: Partial<FlightTimesLive>): FlightTimesLive => ({
  estimatedDeparture: null,
  actualDeparture: null,
  estimatedArrival: null,
  actualArrival: null,
  source: "tracker",
  ...over,
})

describe("estimateDutyIn", () => {
  // WSSS–VVTS–WSSS: out 05:30, in 07:45; back 08:45–11:00.
  const legs = [
    leg("TR552", { departureIcao: "WSSS", scheduledOut: "05:30", scheduledIn: "07:45" }),
    leg("TR553", { scheduledOut: "08:45", scheduledIn: "11:00" }),
  ]

  it("is the schedule when nothing is known", () => {
    expect(estimateDutyIn(legs, {})).toMatchObject({ ms: at("11:00"), kind: "scheduled", delayMin: 0 })
  })

  it("carries a late first leg into the second — a turnaround is not shortened", () => {
    const e = estimateDutyIn(legs, { TR552: live({ estimatedDeparture: "2026-11-25T06:10:00Z" }) })!
    // 40 minutes late out, the planned 2:15 block, so 40 late in; the return leaves 40 late.
    expect(e.legs[0]).toMatchObject({ outMs: at("06:10"), inMs: at("08:25"), delayMin: 40 })
    expect(e).toMatchObject({ ms: at("11:40"), kind: "estimated", delayMin: 40 })
  })

  it("does not move an early leg's successor earlier than its schedule", () => {
    const e = estimateDutyIn(legs, { TR552: live({ actualDeparture: "2026-11-25T05:30:00Z", estimatedArrival: "2026-11-25T07:30:00Z" }) })!
    expect(e.legs[0].delayMin).toBe(-15)
    expect(e).toMatchObject({ ms: at("11:00"), kind: "scheduled" })
  })

  it("a take-off is not an OUT, nor a landing an IN", () => {
    // Off blocks about on time, airborne 05:47: no delay, and none for the return.
    const flying = estimateDutyIn(legs, { TR552: live({ takeOff: "2026-11-25T05:47:00Z" }) })!
    expect(flying.legs[0]).toMatchObject({ outMs: at("05:32"), outKind: "estimated", inMs: at("07:47"), delayMin: 2 })
    expect(flying.ms).toBe(at("11:02"))
    // The status page's OUT wins, and once seen gone the source's arrival is believed.
    const seen = estimateDutyIn(legs, { TR552: live({ actualDeparture: "2026-11-25T05:33:00Z", takeOff: "2026-11-25T05:50:00Z", estimatedArrival: "2026-11-25T07:40:00Z" }) })!
    expect(seen.legs[0]).toMatchObject({ outMs: at("05:33"), outKind: "actual", inMs: at("07:40") })
    // Down at 07:41: on blocks a taxi later, never held at now or read as not logged.
    const down = estimateDutyIn(legs, { TR552: live({ takeOff: "2026-11-25T05:47:00Z", landing: "2026-11-25T07:41:00Z" }) }, null, at("10:00"))!
    expect(down.legs[0]).toMatchObject({ inMs: at("07:47"), onMs: at("07:41"), inKind: "estimated" })
    expect(down.legs[0].overdue).toBeUndefined()
    expect(unloggedLegIndex(legs, down, at("10:00"))).toBe(-1)
  })

  it("a flight still at the gate past its time is that late, whatever is 'estimated' for it", () => {
    const e = estimateDutyIn(legs, { TR552: live({ estimatedDeparture: "2026-11-25T05:30:00Z", atGateAt: "2026-11-25T06:20:00Z" }) })!
    expect(e.legs[0]).toMatchObject({ outMs: at("06:20"), outKind: "estimated", delayMin: 50 })
    // Gone by the pilot's own OUT: that is the answer.
    const gone = [{ ...legs[0], outTime: "05:40" }, legs[1]]
    expect(estimateDutyIn(gone, { TR552: live({ atGateAt: "2026-11-25T06:20:00Z" }) })!.legs[0]).toMatchObject({ outMs: at("05:40") })
  })

  it("prefers the logbook, then the source's actual, then its estimate", () => {
    const flown = [
      leg("TR552", { scheduledOut: "05:30", scheduledIn: "07:45", outTime: "05:35", inTime: "07:50" }),
      leg("TR553", { scheduledOut: "08:45", scheduledIn: "11:00", outTime: "09:00" }),
    ]
    // Off blocks at 09:00: OUT + the planned block, unless a source says the arrival.
    expect(estimateDutyIn(flown, {})).toMatchObject({ ms: at("11:15"), kind: "estimated", delayMin: 15 })
    expect(estimateDutyIn(flown, { TR553: live({ actualDeparture: "2026-11-25T09:00:00Z", estimatedArrival: "2026-11-25T11:05:00Z" }) })).toMatchObject({ ms: at("11:05"), delayMin: 5 })
    // The source has not seen it go: it may say later, never earlier.
    expect(estimateDutyIn(flown, { TR553: live({ estimatedArrival: "2026-11-25T11:05:00Z" }) })).toMatchObject({ ms: at("11:15") })
    expect(estimateDutyIn(flown, { TR553: live({ estimatedArrival: "2026-11-25T11:30:00Z" }) })).toMatchObject({ ms: at("11:30") })
    expect(estimateDutyIn(flown, { TR553: live({ actualArrival: "2026-11-25T11:02:00Z" }) })).toMatchObject({ ms: at("11:02"), kind: "actual" })
  })

  it("takes no delay from the arrival guessed for a flight that has not left (TR536 / TR537, 26 Dec 26)", () => {
    const tonight = [
      leg("TR536", { date: "2026-12-26", scheduledOut: "22:50", scheduledIn: "01:05" }),
      leg("TR537", { date: "2026-12-27", scheduledOut: "02:05", scheduledIn: "04:10" }),
    ]
    // As the source had it at 1447Z: estimated out on time, "in" 24 minutes late.
    const guess = { TR536: live({ estimatedDeparture: "2026-12-26T22:50:00Z", estimatedArrival: "2026-12-27T01:29:00Z" }) }
    const e = estimateDutyIn(tonight, guess)!
    expect(e.legs[0].delayMin).toBe(0)
    expect(e.legs[1]).toMatchObject({ outMs: at("02:05", "2026-12-27"), delayMin: 0 })
    // Airborne, the same estimate is a delay, and the return leaves late by it.
    const flying = { TR536: live({ actualDeparture: "2026-12-26T22:55:00Z", estimatedArrival: "2026-12-27T01:29:00Z" }) }
    expect(estimateDutyIn(tonight, flying)!.legs[1]).toMatchObject({ outMs: at("02:29", "2026-12-27"), delayMin: 24 })
  })

  it("off blocks late, an arrival that is still the schedule is no estimate (TR536 as it left, 2309Z)", () => {
    const tonight = [leg("TR536", { date: "2026-12-26", scheduledOut: "22:50", scheduledIn: "01:05" }), leg("TR537", { date: "2026-12-27", scheduledOut: "02:05", scheduledIn: "04:10" })]
    const left = { TR536: live({ actualDeparture: "2026-12-26T23:01:00Z", estimatedArrival: "2026-12-27T01:05:00Z" }) }
    expect(estimateDutyIn(tonight, left)!.legs[0]).toMatchObject({ inMs: at("01:16", "2026-12-27"), inKind: "estimated", delayMin: 11 })
    expect(estimateDutyIn(tonight, left)!.delayMin).toBe(11)
  })

  it("does not let an 'estimate' that repeats the schedule hide a late leg or a late inbound", () => {
    const back = live({ estimatedDeparture: "2026-11-25T08:45:00Z" })
    const e = estimateDutyIn(legs, { TR552: live({ actualDeparture: "2026-11-25T06:26:00Z", estimatedArrival: "2026-11-25T08:30:00Z" }), TR553: back })!
    expect(e.legs[1]).toMatchObject({ outMs: at("09:30"), delayMin: 45 })
    const first = live({ estimatedDeparture: "2026-11-25T05:30:00Z" })
    expect(estimateDutyIn(legs, { TR552: first }, { legId: "TR552", landMs: at("05:00") })!.legs[0]).toMatchObject({ outMs: at("06:25"), outKind: "estimated" })
    expect(estimateDutyIn(legs, { TR552: first, TR553: back })).toMatchObject({ kind: "scheduled", delayMin: 0 })
    // One it does give is believed, a shortened turn included, but never before the aeroplane is in.
    const said = (hhmm: string) => estimateDutyIn(legs, { TR552: live({ actualDeparture: "2026-11-25T06:26:00Z", estimatedArrival: "2026-11-25T08:30:00Z" }), TR553: live({ estimatedDeparture: `2026-11-25T${hhmm}:00Z` }) })!.legs[1].outMs
    expect(said("09:10")).toBe(at("09:10"))
    expect(said("08:20")).toBe(at("09:10"))
  })

  it("lets a long wait on the ground absorb a delay a turnaround would hand on", () => {
    const day = [legs[0], leg("TR600", { scheduledOut: "10:15", scheduledIn: "12:15" })]
    const late = (m: number) => ({ TR552: live({ actualDeparture: new Date(at("05:30") + m * 60_000).toISOString(), estimatedArrival: new Date(at("07:45") + m * 60_000).toISOString() }) })
    expect(estimateDutyIn(day, late(60))!.legs[1]).toMatchObject({ outMs: at("10:15"), outKind: "scheduled" })
    expect(estimateDutyIn(day, late(100))!.legs[1]).toMatchObject({ outMs: at("10:40"), delayMin: 25 })
  })

  it("reads an arrival past midnight on the next day, and ignores an estimate before the OUT", () => {
    const night = [leg("TR100", { scheduledOut: "22:00", scheduledIn: "01:30" })]
    expect(estimateDutyIn(night, {})).toMatchObject({ ms: at("01:30", "2026-11-26") })
    expect(estimateDutyIn(night, { TR100: live({ estimatedArrival: "2026-11-25T21:00:00Z" }) })).toMatchObject({ ms: at("01:30", "2026-11-26") })
  })

  it("holds a leg back for a late inbound aeroplane — its landing and the turn it takes there", () => {
    const e = estimateDutyIn(legs, {}, { legId: "TR552", landMs: at("04:25") })!
    // Down at 04:25 at home, 85 minutes → leaves 05:50, 20 late, carried to the return.
    expect(e.legs[0]).toMatchObject({ outMs: at("05:50"), outKind: "estimated", delayMin: 20 })
    expect(e).toMatchObject({ ms: at("11:20"), kind: "estimated", delayMin: 20 })
    // Landed in good time: the schedule stands.
    expect(estimateDutyIn(legs, {}, { legId: "TR552", landMs: at("04:00") })).toMatchObject({ kind: "scheduled", delayMin: 0 })
    // Away, the crew that brought it takes it back: 55.
    const away = [leg("TR135", { departureIcao: "ZLXY", scheduledOut: "05:30", scheduledIn: "11:00" })]
    expect(estimateDutyIn(away, {}, { legId: "TR135", landMs: at("04:25") })!.legs[0]).toMatchObject({ outKind: "scheduled" })
    expect(estimateDutyIn(away, {}, { legId: "TR135", landMs: at("04:55") })!.legs[0]).toMatchObject({ outMs: at("05:50") })
  })

  it("is null with no times", () => {
    expect(estimateDutyIn([leg("X", {})], {})).toBeNull()
    expect(estimateDutyIn([], {})).toBeNull()
  })
})

describe("a red-eye dated by its actual OUT", () => {
  // Scheduled 23:55 on the 18th, off blocks 00:28 — dated the 19th.
  const tr274 = leg("TR274", { date: "2026-11-19", scheduledOut: "23:55", scheduledIn: "01:50", outTime: "00:28" })

  it("is 33 minutes late, not a day early", () => {
    const e = estimateDutyIn([tr274], {})!
    expect(e.legs[0]).toMatchObject({ outMs: at("00:28", "2026-11-19"), inMs: at("02:23", "2026-11-19"), delayMin: 33 })
  })
})

describe("a leg off blocks past its estimate, on the duty in progress", () => {
  // Off at 06:10 (40 late), so due 08:25 — and at 09:00 still nothing heard.
  const legs = [
    leg("TR552", { scheduledOut: "05:30", scheduledIn: "07:45", outTime: "06:10" }),
    leg("TR553", { scheduledOut: "08:45", scheduledIn: "11:00" }),
  ]

  it("lands no earlier than now, and pushes the next leg on", () => {
    const e = estimateDutyIn(legs, {}, null, at("09:00"))!
    expect(e.legs[0]).toMatchObject({ inMs: at("09:00"), inKind: "estimated", delayMin: 75, overdue: true })
    // 75 late in, so the return leaves 75 late and lands at 12:15.
    expect(e).toMatchObject({ ms: at("12:15"), overdue: true, delayMin: 75 })
  })

  it("is the estimate as before while it is still ahead, or with no clock", () => {
    expect(estimateDutyIn(legs, {}, null, at("08:00"))!.legs[0]).toMatchObject({ inMs: at("08:25"), delayMin: 40 })
    expect(estimateDutyIn(legs, {}, null, at("08:00"))!.overdue).toBeUndefined()
    expect(estimateDutyIn(legs, {})!.legs[0]).toMatchObject({ inMs: at("08:25") })
  })

  it("never holds a leg that has not left, or one that is down", () => {
    const notLeft = [leg("TR552", { scheduledOut: "05:30", scheduledIn: "07:45" })]
    expect(estimateDutyIn(notLeft, {}, null, at("09:00"))).toMatchObject({ ms: at("07:45"), kind: "scheduled" })
    const down = [leg("TR552", { scheduledOut: "05:30", scheduledIn: "07:45", outTime: "06:10", inTime: "08:20" })]
    expect(estimateDutyIn(down, {}, null, at("09:00"))).toMatchObject({ ms: at("08:20"), kind: "actual" })
  })
})

describe("landsAt — a leg in the air, when it is down", () => {
  const down = (f: Partial<FlightLog>, now: string) => landsAt(estimateDutyIn([leg("TR982", { scheduledOut: "08:00", scheduledIn: "12:35", ...f })], {}, null, at(now))!.legs[0], 6)
  it("is the IN as now expected less the taxi, about where only the OUT is known", () => {
    expect(down({ outTime: "08:14", offTime: "08:31" }, "10:20")).toEqual({ ms: at("12:43"), about: false })
    expect(down({ outTime: "08:14" }, "10:20")).toEqual({ ms: at("12:43"), about: true })
  })
  it("says nothing on the ground, once in, or past every estimate", () => {
    expect(down({}, "07:00")).toBeNull()
    expect(down({ outTime: "08:14", inTime: "12:06" }, "12:30")).toBeNull()
    expect(down({ outTime: "08:14" }, "13:30")).toBeNull()
  })
})

describe("unloggedLegIndex — an IN that is missing, not a crew still flying", () => {
  const xiy = [leg("TR134", { date: "2026-12-28", scheduledOut: "11:15", scheduledIn: "16:45" })]
  const on = (hhmm: string, day = "2026-12-28") => at(hhmm, day)
  const ask = (legs: FlightLog[], now: number, l: Record<string, FlightTimesLive> = {}) => unloggedLegIndex(legs, estimateDutyIn(legs, l, null, now), now)

  it("waits an hour past the schedule", () => {
    expect(ask(xiy, on("17:40"))).toBe(-1)
    expect(ask(xiy, on("17:46"))).toBe(0)
    expect(ask(xiy, on("04:00", "2026-12-29"))).toBe(0)
  })
  it("goes by the OUT and the planned block once off blocks, though the IN is held at now", () => {
    const late = [leg("TR134", { date: "2026-12-28", scheduledOut: "11:15", scheduledIn: "16:45", outTime: "13:15" })]
    expect(ask(late, on("19:30"))).toBe(-1)
    expect(ask(late, on("19:50"))).toBe(0)
  })
  it("believes a source that still has it flying, or has it down", () => {
    expect(ask(xiy, on("18:30"), { TR134: live({ actualDeparture: "2026-12-28T13:30:00Z", estimatedArrival: "2026-12-28T19:00:00Z" }) })).toBe(-1)
    expect(ask(xiy, on("23:00"), { TR134: live({ actualArrival: "2026-12-28T16:50:00Z" }) })).toBe(-1)
  })
  it("names the first leg missing on a turnaround, and nothing once both are in", () => {
    const back = { scheduledOut: "08:45", scheduledIn: "11:00" }
    const one = [leg("TR552", { scheduledOut: "05:30", scheduledIn: "07:45", outTime: "05:35", inTime: "07:50" }), leg("TR553", back)]
    expect(ask(one, at("12:30"))).toBe(1)
    expect(ask([one[0], leg("TR553", { ...back, outTime: "08:50", inTime: "11:00" })], at("23:00"))).toBe(-1)
  })
})
