/**
 * The duty timeline — blocks on one time axis, the rest between them, the
 * sectors inside — and the summary of whatever range is in view.
 */
import { describe, expect, it } from "vitest"
import { buildDutyTimeline, pointerState, restInfoOf, restToNext, withRunningDuties } from "../duty-timeline"
import { RUNNING_BACKSTOP_MIN } from "../running-duty"
import { SCENARIO_DUTY_PREFIX } from "../fdp-calculator"
import type { DutyPeriod } from "@/types/entities/roster.types"
import type { FlightLog } from "@/types/entities/flight.types"

const H = 3_600_000
const at = (iso: string) => Date.parse(iso)

function duty(over: Partial<DutyPeriod>): DutyPeriod {
  return {
    id: "d",
    date: "2026-11-03",
    reportTime: "01:00",
    debriefTime: "09:30",
    dutyMinutes: 510,
    flightMinutes: 300,
    sectorCount: 2,
    maxFdpMinutes: 780,
    fdpExtensionUsed: false,
    source: "logbook",
    isFuture: false,
    scheduleEntryIds: [],
    flightIds: [],
    ...over,
  } as DutyPeriod
}

function flight(over: Partial<FlightLog>): FlightLog {
  return {
    id: "f",
    date: "2026-11-03",
    flightNumber: "TR310",
    departureIcao: "WSSS",
    arrivalIcao: "VTBS",
    aircraftReg: "9V-TNF",
    aircraftType: "A20N",
    outTime: "02:00",
    inTime: "04:30",
    scheduledOut: "02:00",
    scheduledIn: "04:30",
    entryType: "flight",
    ...over,
  } as FlightLog
}

describe("buildDutyTimeline", () => {
  const out = flight({ id: "a" })
  const back = flight({ id: "b", flightNumber: "TR311", departureIcao: "VTBS", arrivalIcao: "WSSS", outTime: "05:30", inTime: "08:00" })
  const byId = new Map([out, back].map((f) => [f.id, f]))

  it("draws a duty from sign-on to sign-off with its sectors in order", () => {
    const [b] = buildDutyTimeline([duty({ id: "d1", flightIds: ["b", "a"] })], byId)
    expect(b.startMs).toBe(at("2026-11-03T01:00:00Z"))
    expect(b.endMs).toBe(at("2026-11-03T09:30:00Z"))
    expect(b.sectors.map((s) => s.flightNumber)).toEqual(["TR310", "TR311"])
    expect(b.route).toBe("WSSS-VTBS-WSSS")
    expect(b.types).toEqual(["A20N"])
    expect(b.restBefore).toBeNull()
  })

  it("puts an IN earlier than OUT on the next day, and an unflown sector on its schedule", () => {
    const night = flight({ id: "n", outTime: "", inTime: "", scheduledOut: "22:00", scheduledIn: "01:30" })
    const [b] = buildDutyTimeline([duty({ id: "d", reportTime: "21:00", flightIds: ["n"] })], new Map([["n", night]]))
    expect(b.sectors[0].planned).toBe(true)
    expect(b.sectors[0].inMs - b.sectors[0].outMs).toBe(3.5 * H)
  })

  it("takes the rest between from the pipeline, else from the gap", () => {
    const first = duty({ id: "d1" })
    const second = duty({
      id: "d2",
      date: "2026-11-04",
      reportTime: "01:00",
      restBefore: { restMinutes: 870, requiredRestMinutes: 720, compliant: true, rule: "3b", includesLocalNight: false } as DutyPeriod["restBefore"],
    })
    const third = duty({ id: "d3", date: "2026-11-05", reportTime: "03:00" })
    const [, b2, b3] = buildDutyTimeline([third, first, second], new Map())
    expect(b2.restBefore).toEqual({
      signOffMs: at("2026-11-03T09:30:00Z"),
      startMs: at("2026-11-04T01:00:00Z") - 870 * 60_000,
      minutes: 870,
      requiredMinutes: 720,
      minimumEndMs: at("2026-11-04T01:00:00Z") - 150 * 60_000,
      compliant: true,
      status: "ok",
      previousId: "d1",
      rule: "3b",
      includesLocalNight: false,
    })
    // 2026-11-04 09:30 → 2026-11-05 03:00 is 17h30; rest commences an hour
    // after free of all duties, so 16h30, no requirement known.
    expect(b3.restBefore).toEqual({
      signOffMs: at("2026-11-04T09:30:00Z"),
      startMs: at("2026-11-04T10:30:00Z"),
      minutes: 16.5 * 60,
      requiredMinutes: null,
      minimumEndMs: null,
      compliant: null,
      status: null,
      previousId: "d2",
      rule: null,
      includesLocalNight: null,
    })
  })

  it("ends the minimum where the rest first became legal, as the dashboard does", () => {
    // Rest commencing 01:27 SGT (17:27Z) after an 11-hour duty. As provided
    // (30h, a local night in it) it needs 11h under 3(1)(c) — but it holds no
    // night by its eleventh hour (01:27–08:00 is short of eight), so it was
    // legal at 12h under 3(1)(b), 13:27 SGT: where the bar ends, "Legal From".
    // Its minimum and rule are of the rest as taken, the deck's and the FDP
    // page's alike ("no local night" beside "Included", Jan 2027).
    const first = duty({ id: "d1", date: "2026-11-04", reportTime: "05:00", debriefTime: "16:27", dutyMinutes: 660 })
    const second = duty({
      id: "d2",
      date: "2026-11-05",
      reportTime: "23:27",
      restBefore: {
        restMinutes: 1800,
        requiredRestMinutes: 660,
        compliant: true,
        rule: "3c",
        includesLocalNight: true,
        precedingDutyMinutes: 660,
      } as DutyPeriod["restBefore"],
    })
    const [, b] = buildDutyTimeline([first, second], new Map())
    expect(b.restBefore!.startMs).toBe(at("2026-11-04T17:27:00Z"))
    expect(b.restBefore!.requiredMinutes).toBe(720)
    expect(b.restBefore!.minimumEndMs).toBe(at("2026-11-05T05:27:00Z"))
    expect(b.restBefore!.rule).toBe("3c")
    expect(b.restBefore!.minimumMinutes).toBe(660)
    expect(b.restBefore!.withNight).toBe(true)
    expect(restInfoOf(second.restBefore!, b.restBefore!).requiredRestMinutes).toBe(660)
  })

  it("flies nothing on a standby and carries no type for a positioning sector", () => {
    const pos = flight({ id: "p", entryType: "positioning" })
    const [sby] = buildDutyTimeline([duty({ id: "s", dutyKind: "standby", flightMinutes: 0 })], new Map())
    const [carried] = buildDutyTimeline([duty({ id: "c", flightIds: ["p"], flightMinutes: 0 })], new Map([["p", pos]]))
    expect(sby.isStandby).toBe(true)
    expect(sby.flightMinutes).toBe(0)
    expect(carried.sectors[0].positioning).toBe(true)
    expect(carried.types).toEqual([])
  })
})

describe("planned against actual", () => {
  it("draws the scheduled block beneath a late one, and the duty as rostered", () => {
    const late = flight({ id: "l", outTime: "02:25", offTime: "02:40", onTime: "04:50", inTime: "05:00" })
    const [b] = buildDutyTimeline([duty({ id: "d", flightIds: ["l"] })], new Map([["l", late]]))
    const s = b.sectors[0]
    expect(s.outMs).toBe(at("2026-11-03T02:25:00Z"))
    expect(s.scheduled).toEqual({ startMs: at("2026-11-03T02:00:00Z"), endMs: at("2026-11-03T04:30:00Z") })
    // An hour before the scheduled OUT to half an hour after the scheduled IN.
    expect(b.planned).toEqual({ startMs: at("2026-11-03T01:00:00Z"), endMs: at("2026-11-03T05:00:00Z") })
  })

  it("keeps a scheduled OUT before midnight UTC on the day before an actual just after it", () => {
    const f = flight({ id: "m", outTime: "00:10", inTime: "02:40", scheduledOut: "23:50", scheduledIn: "02:20" })
    const [b] = buildDutyTimeline([duty({ id: "d", reportTime: "23:10", flightIds: ["m"] })], new Map([["m", f]]))
    expect(b.sectors[0].scheduled).toEqual({ startMs: at("2026-11-02T23:50:00Z"), endMs: at("2026-11-03T02:20:00Z") })
  })

  it("has no plan for a sector without a schedule", () => {
    const f = flight({ id: "h", scheduledOut: "", scheduledIn: "" })
    const [b] = buildDutyTimeline([duty({ id: "d", flightIds: ["h"] })], new Map([["h", f]]))
    expect(b.sectors[0].scheduled).toBeNull()
    expect(b.planned).toBeNull()
  })
})

describe("against the limits", () => {
  it("flags an FDP past its maximum, and one in its last tenth", () => {
    const [over] = buildDutyTimeline([duty({ id: "o", fdpEndTime: "09:00", maxFdpMinutes: 450 })], new Map())
    const [near] = buildDutyTimeline([duty({ id: "n", fdpEndTime: "09:00", maxFdpMinutes: 500 })], new Map())
    const [fine] = buildDutyTimeline([duty({ id: "f", fdpEndTime: "09:00", maxFdpMinutes: 780 })], new Map())
    expect(over.fdpMinutes).toBe(480)
    expect([over.limit, near.limit, fine.limit]).toEqual(["over", "near", null])
  })

  it("calls a rest short below its requirement and tight within an hour of it", () => {
    const rest = (restMinutes: number, compliant: boolean) =>
      buildDutyTimeline(
        [duty({ id: "a" }), duty({ id: "b", date: "2026-11-04", restBefore: { restMinutes, requiredRestMinutes: 720, compliant } as DutyPeriod["restBefore"] })],
        new Map(),
      )[1].restBefore?.status
    expect([rest(700, false), rest(750, true), rest(900, true)]).toEqual(["short", "tight", "ok"])
  })
})

describe("the maximum and the minimum", () => {
  it("puts the FDP's limit at the last on-blocks moved by the FDP still in hand, drawn only for a duty to come", () => {
    // 01:00–09:30, last on-blocks 09:00: an FDP of 8:00 against a 13:00 maximum.
    const flown = duty({ id: "f", fdpEndTime: "09:00" })
    const planned = duty({ id: "p", date: "2026-11-10", fdpEndTime: "09:00", isFuture: true })
    const [a, b] = buildDutyTimeline([flown, planned], new Map())
    expect(a.fdpEndMs).toBe(a.endMs - 0.5 * H)
    expect(a.fdpLimitMs).toBe(a.fdpEndMs + 5 * H)
    expect(a.showMax).toBe(false)
    expect(b.showMax).toBe(true)
    // Over: the limit falls BEFORE the last on-blocks — the breach is the FDP's
    // last hour, not the post-flight half hour after it.
    const [over] = buildDutyTimeline([duty({ id: "o", fdpEndTime: "09:00", maxFdpMinutes: 420 })], new Map())
    expect(over.fdpLimitMs).toBe(over.fdpEndMs - 1 * H)
    expect(over.limit).toBe("over")
  })

  it("has no maximum on a standby", () => {
    const [s] = buildDutyTimeline([duty({ id: "s", dutyKind: "standby", maxFdpMinutes: 0, isFuture: true })], new Map())
    expect(s.fdpLimitMs).toBeNull()
    expect(s.showMax).toBe(false)
  })

  it("ends the minimum rest at its requirement, past the sign-on when short", () => {
    const first = duty({ id: "d1" })
    const short = duty({
      id: "d2",
      date: "2026-11-03",
      reportTime: "19:30",
      restBefore: { restMinutes: 540, requiredRestMinutes: 720, compliant: false } as DutyPeriod["restBefore"],
    })
    const [, b] = buildDutyTimeline([first, short], new Map())
    expect(b.restBefore!.minimumEndMs! - b.startMs).toBe(3 * H)
  })

  it("draws a what-if duty's flying inside it, from the end of the pre-flight checks", () => {
    const what = duty({ id: `${SCENARIO_DUTY_PREFIX}c1__`, isFuture: true, flightMinutes: 240 })
    const [b] = buildDutyTimeline([what], new Map())
    expect(b.scenario).toBe(true)
    expect(b.showMax).toBe(true)
    expect(b.sectors).toHaveLength(1)
    expect(b.sectors[0].outMs).toBe(b.startMs + H)
    expect(b.sectors[0].inMs - b.sectors[0].outMs).toBe(4 * H)
  })
})

describe("ground duties", () => {
  it("are drawn in the duty lane under their code, counted whole, with a rest either side", () => {
    const course = duty({ id: "g", date: "2026-11-05", reportTime: "00:00", debriefTime: "05:45", dutyMinutes: 345, dutyKind: "ground", groundCode: "LET3", groundLabel: "SEP LET", maxFdpMinutes: 0, flightMinutes: 0 })
    const blocks = buildDutyTimeline([duty({ id: "d1" }), course, duty({ id: "d2", date: "2026-11-06" })], new Map())
    expect(blocks.map((b) => b.id)).toEqual(["d1", "g", "d2"])
    const g = blocks[1]
    expect([g.kind, g.code, g.about, g.countedDutyMinutes, g.maxFdpMinutes, g.limit]).toEqual(["ground", "LET3", "SEP LET", 345, 0, null])
    expect(g.restBefore?.previousId).toBe("d1")
    expect(blocks[2].restBefore?.previousId).toBe("g")
  })
})

// The owner's report: "the chart does not track rest after the very last
// duty". Every other rest is the restBefore of the duty that ends it.
describe("the rest after the last duty", () => {
  it("opens an hour after sign-off, with para 3's minimum after that duty, and only on the last", () => {
    const blocks = buildDutyTimeline([duty({ id: "a" }), duty({ id: "b", date: "2026-11-05" })], new Map())
    expect(blocks[0].restAfter).toBeNull()
    const rest = blocks[1].restAfter!
    expect(rest.signOffMs).toBe(at("2026-11-05T09:30:00Z"))
    expect(rest.startMs).toBe(at("2026-11-05T10:30:00Z"))
    // Commencing 18:30 SGT after an 8:30 duty: the local night completes at
    // 06:00 SGT, 11:30 in — legal there, before the 12 hours without one.
    expect(rest.minimumEndMs).toBe(at("2026-11-05T22:00:00Z"))
    expect(rest.rule).toBe("3a")
  })

  it("is where the pointer is once that duty has ended, with no duty ahead", () => {
    const blocks = buildDutyTimeline([duty({ id: "a" })], new Map())
    const s = pointerState(blocks, at("2026-11-03T20:30:00Z"))
    expect(s.kind).toBe("rest")
    if (s.kind !== "rest") return
    expect(s.block).toBeNull()
    expect(s.minutes).toBe(10 * 60)
  })
})

describe("withRunningDuties — a duty flown past its planned end stays the duty (the owner, Nov 2026)", () => {
  // Report 01:00, the return leg out at 05:30 and due in at 08:00, still airborne.
  const out = flight({ id: "a" })
  const late = flight({ id: "b", flightNumber: "TR311", departureIcao: "VTBS", arrivalIcao: "WSSS", outTime: "05:30", inTime: "", scheduledOut: "05:30", scheduledIn: "08:00" })
  const next = flight({ id: "c", date: "2026-11-04", flightNumber: "TR312", outTime: "", inTime: "", scheduledOut: "02:00", scheduledIn: "04:30" })
  const byId = new Map([out, late, next].map((f) => [f.id, f]))
  const blocks = buildDutyTimeline(
    [
      duty({ id: "d1", flightIds: ["a", "b"], isFuture: false }),
      duty({ id: "d2", date: "2026-11-04", flightIds: ["c"], isFuture: true, sectorCount: 1, dutyMinutes: 240, debriefTime: "05:00" }),
    ],
    byId,
  )

  it("inside its plan draws it as planned, but marks its end as not known yet", () => {
    const [d1, d2] = withRunningDuties(blocks, at("2026-11-03T07:00:00Z"))
    expect(d1.open).toBe(true)
    expect(d1.endMs).toBe(blocks[0].endMs)
    expect(d1.running).toBeUndefined()
    expect(d2).toBe(blocks[1])
    // Not begun: nothing to say.
    expect(withRunningDuties(blocks, blocks[0].startMs - 60_000)).toBe(blocks)
  })

  it("an hour past when it should be down, says the IN is missing — not that it is still flying", () => {
    // Off blocks 05:30, two and a half hours' block: due down 08:00.
    expect(withRunningDuties(blocks, at("2026-11-03T08:55:00Z"))[0].unlogged).toBeUndefined()
    expect(withRunningDuties(blocks, at("2026-11-03T09:01:00Z"))[0].unlogged).toBe(true)
    // From when it was due: up to there the FDP is known, past it it is not.
    expect(withRunningDuties(blocks, at("2026-11-03T09:01:00Z"))[0].unloggedFromMs).toBe(at("2026-11-03T08:00:00Z"))
    // A source has it down: nothing is missing.
    expect(withRunningDuties(blocks, at("2026-11-03T12:00:00Z"), new Map([["b", at("2026-11-03T08:05:00Z")]]))[0].unlogged).toBeUndefined()
  })

  it("runs the FDP, the airborne sector and the sign-off on to now", () => {
    const now = at("2026-11-03T09:40:00Z")
    const [d1, d2] = withRunningDuties(blocks, now)
    expect(d1.running).toBe(true)
    expect(d1.open).toBe(true)
    expect(d1.fdpEndMs).toBe(now)
    expect(d1.endMs).toBe(now + 30 * 60_000)
    expect(d1.sectors[1].inMs).toBe(now)
    // The pointer following now is inside it, not on to the next duty.
    expect(now).toBeGreaterThanOrEqual(d1.startMs)
    expect(now).toBeLessThan(d1.endMs)
    // The rest before the next duty starts an hour after the new sign-off.
    expect(d2.restBefore!.signOffMs).toBe(d1.endMs)
    expect(d2.restBefore!.startMs).toBe(d1.endMs + 60 * 60_000)
  })

  it("ends at the landing a live source reported, by FLIGHT — whatever duty is chosen", () => {
    const landed = at("2026-11-03T09:50:00Z")
    const [d1] = withRunningDuties(blocks, at("2026-11-03T10:05:00Z"), new Map([["b", landed]]))
    expect(d1.fdpEndMs).toBe(landed)
    expect(d1.sectors[1].inMs).toBe(landed)
    expect(d1.endMs).toBe(landed + 30 * 60_000)
    expect(d1.running).toBeUndefined()
    expect(d1.open).toBeUndefined()
    // A landing earlier than the plan ends the duty early too.
    const early = at("2026-11-03T07:50:00Z")
    const [e1] = withRunningDuties(blocks, at("2026-11-03T07:55:00Z"), new Map([["b", early]]))
    expect(e1.fdpEndMs).toBe(early)
    expect(e1.endMs).toBe(early + 30 * 60_000)
  })

  it("never lets the clock alone end it — past the FDP maximum and 3 hours it still runs", () => {
    const late = blocks[0].startMs + (780 + 180 + 60) * 60_000
    const [d1] = withRunningDuties(blocks, late)
    expect(d1.fdpEndMs).toBe(late)
    expect(late).toBeLessThan(d1.endMs)
  })

  it("lets go at the next duty's report", () => {
    // The next duty has begun (and is itself open); this one runs no more.
    expect(withRunningDuties(blocks, blocks[1].startMs)[0]).toBe(blocks[0])
    expect(withRunningDuties(blocks, blocks[1].startMs - 60_000)[0].running).toBe(true)
  })

  it("lets go a day past its plan with nothing logged", () => {
    const alone = [blocks[0]]
    expect(withRunningDuties(alone, blocks[0].endMs + RUNNING_BACKSTOP_MIN * 60_000)).toBe(alone)
    expect(withRunningDuties(alone, blocks[0].endMs + (RUNNING_BACKSTOP_MIN - 1) * 60_000)).not.toBe(alone)
  })

  it("draws a sector off blocks and past its scheduled IN to now, legs still to follow", () => {
    const now = at("2026-11-03T05:10:00Z")
    const firstLate = flight({ id: "a", inTime: "" })
    const backLater = flight({ id: "b", flightNumber: "TR311", outTime: "", inTime: "", scheduledOut: "06:30", scheduledIn: "09:00" })
    const bs = buildDutyTimeline([duty({ id: "d1", flightIds: ["a", "b"] })], new Map([firstLate, backLater].map((f) => [f.id, f])))
    const [d1] = withRunningDuties(bs, now)
    expect(d1.sectors[0].inMs).toBe(now)
    // Forty minutes late in with two hours on the ground: the way back is on time.
    expect(d1.sectors[1].outMs).toBe(bs[0].sectors[1].outMs)
    // On a turnaround it waits: forty late out, and in.
    const turn = flight({ id: "b", flightNumber: "TR311", outTime: "", inTime: "", scheduledOut: "05:30", scheduledIn: "08:00" })
    const quick = buildDutyTimeline([duty({ id: "d1", flightIds: ["a", "b"] })], new Map([firstLate, turn].map((f) => [f.id, f])))
    const [d2] = withRunningDuties(quick, now)
    expect(d2.sectors[1].outMs).toBe(quick[0].sectors[1].outMs + 40 * 60_000)
    expect(d2.sectors[1].inMs).toBe(quick[0].sectors[1].inMs + 40 * 60_000)
  })

  it("never runs a duty whose sectors are all on blocks", () => {
    const flown = buildDutyTimeline([duty({ id: "d1", flightIds: ["a"] })], byId)
    expect(withRunningDuties(flown, at("2026-11-03T12:00:00Z"))).toBe(flown)
  })
})

describe("a leg gone later than its whole block (Dec 2026)", () => {
  // Scheduled 01:15–04:05, off blocks 04:10: due in 07:00, not 04:05 tomorrow.
  const late = flight({ id: "a", outTime: "04:10", inTime: "", scheduledOut: "01:15", scheduledIn: "04:05" })
  const back = flight({ id: "b", flightNumber: "TR311", outTime: "", inTime: "", scheduledOut: "05:05", scheduledIn: "08:00" })
  const period = duty({ id: "d1", flightIds: ["a", "b"], reportTime: "00:15", debriefTime: "08:30", fdpEndTime: "08:00", dutyMinutes: 495, isFuture: true })
  const blocks = buildDutyTimeline([period], new Map([late, back].map((f) => [f.id, f])))

  it("lands its planned block after it left", () => {
    expect(blocks[0].sectors[0].inMs).toBe(at("2026-11-03T07:00:00Z"))
  })

  it("takes the way back, and the end of the duty, with it", () => {
    const [d1] = withRunningDuties(blocks, at("2026-11-03T05:30:00Z"))
    expect(d1.sectors[1].outMs).toBe(at("2026-11-03T08:00:00Z"))
    expect(d1.fdpEndMs).toBe(at("2026-11-03T10:55:00Z"))
    expect(d1.endMs).toBe(at("2026-11-03T11:25:00Z"))
    // Not missing: it is not due until then.
    expect(withRunningDuties(blocks, at("2026-11-03T09:30:00Z"), new Map([["a", at("2026-11-03T07:05:00Z")]]))[0].unlogged).toBeUndefined()
  })

  it("hands nothing on from a leg that landed somewhere else", () => {
    const [d1] = withRunningDuties(
      buildDutyTimeline([period], new Map([{ ...late, diversion: { icao: "VVDN", iata: "DAD", timezone: 7, at: 1 } } as typeof late, back].map((f) => [f.id, f]))),
      at("2026-11-03T05:30:00Z"),
    )
    expect(d1.sectors[1].outMs).toBe(at("2026-11-03T05:05:00Z"))
  })
})

describe("restToNext — tonight's delay is tomorrow's rest (Dec 2026)", () => {
  // Report 04:00Z, last in 11:30Z; the next report is 01:30Z: 12:30 of rest as rostered.
  const out = flight({ id: "a", outTime: "05:00", inTime: "", scheduledOut: "05:00", scheduledIn: "11:30" })
  const next = flight({ id: "c", date: "2026-11-04", flightNumber: "TR312", outTime: "", inTime: "", scheduledOut: "02:30", scheduledIn: "05:00" })
  const blocks = buildDutyTimeline(
    [
      duty({ id: "d1", flightIds: ["a"], isFuture: false, reportTime: "04:00", debriefTime: "12:00", fdpEndTime: "11:30", dutyMinutes: 480, sectorCount: 1 }),
      duty({
        id: "d2",
        date: "2026-11-04",
        flightIds: ["c"],
        isFuture: true,
        sectorCount: 1,
        reportTime: "01:30",
        dutyMinutes: 240,
        debriefTime: "05:30",
        restBefore: { restMinutes: 750, requiredRestMinutes: 600, compliant: true, rule: "3a", includesLocalNight: true, precedingDutyMinutes: 480 } as DutyPeriod["restBefore"],
      }),
    ],
    new Map([out, next].map((f) => [f.id, f])),
  )

  it("on time: the rest the roster gives", () => {
    const r = restToNext(blocks, "d1", at("2026-11-03T11:30:00Z"))!
    expect(r.next.id).toBe("d2")
    expect(r.rest.minutes).toBe(750)
    expect(r.rest.compliant).toBe(true)
  })

  it("late: less rest AND more of it owed, once the duty passes ten hours", () => {
    // In 13:40: 10:10 on duty, so 11 hours (para 3(1)(c)); 15:10 to 01:30 is 10:20.
    const r = restToNext(blocks, "d1", at("2026-11-03T13:40:00Z"))!
    expect(r.rest.minutes).toBe(620)
    expect(r.rest.requiredMinutes).toBe(660)
    expect(r.rest.compliant).toBe(false)
    expect(r.rest.minimumEndMs).toBe(at("2026-11-04T02:10:00Z"))
    // The last IN that keeps it: ten hours on duty is still ten hours' rest.
    expect(r.latestInMs).toBe(at("2026-11-03T13:30:00Z"))
    expect(restToNext(blocks, "d1", r.latestInMs!)!.rest.compliant).toBe(true)
    expect(restToNext(blocks, "d1", r.latestInMs! + 60_000)!.rest.compliant).toBe(false)
  })

  it("says nothing with no duty after it", () => {
    expect(restToNext(blocks, "d2", at("2026-11-04T05:00:00Z"))).toBeNull()
  })

  it("a duty running late has its next rest judged again, not only moved", () => {
    const [, d2] = withRunningDuties(blocks, at("2026-11-03T14:00:00Z"), new Map([["a", at("2026-11-03T13:55:00Z")]]))
    expect(d2.restBefore!.compliant).toBe(false)
    expect(d2.restBefore!.status).toBe("short")
    expect(d2.restBefore!.requiredMinutes).toBe(660)
  })
})
