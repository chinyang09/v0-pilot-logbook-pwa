/**
 * The Legality Check, asked the way crewing asks: a duty on a day, in place of
 * another or on top of what is there — on a roster built by the REAL pipeline
 * from scheduled flight rows.
 *
 * What it must never do again is say "legal" because it did not look: it read
 * the added day and the one after it, para 3 and the hours alone, so nine days
 * on in a row and 110 hours of duty in fourteen days were both "All Changes
 * Legal".
 */

import { describe, expect, it } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import type { Currency, DutyPeriod, ScheduleEntry } from "@/types/entities/roster.types"
import { fdpMinutesOf, getDutyPeriodsFromSchedule, isDutyExceedingLimits } from "../fdp-calculator"
import { runFDPPipeline } from "../fdp-pipeline"
import { buildDutyTimeline, dutiesAsRun, dutyName, withRunningDuties } from "../duty-timeline"
import { askedOf, guessSectors, sectorFields } from "../accepted-duty"
import { regulationCheckTimes } from "../duty-times"
import { checkLegality, estimatedFlightMinutes, type AskedDuty } from "../legality-check"

const NOW = Date.parse("2026-12-24T00:00:00Z")
const at = (iso: string) => Date.parse(`${iso}:00Z`)
const plus = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

const leg = (date: string, n: number, from: string, to: string, out: string, inn: string, over: Partial<FlightLog> = {}) =>
  ({
    id: `${date}-${n}`,
    date,
    flightNumber: `TR${n}`,
    departureIcao: from,
    arrivalIcao: to,
    departureTimezone: 8,
    arrivalTimezone: 8,
    scheduledOut: out,
    scheduledIn: inn,
    outTime: "",
    offTime: "",
    onTime: "",
    inTime: "",
    entryType: "flight",
    isSimulator: false,
    blockTime: "00:00",
    ...over,
  }) as unknown as FlightLog

/** Out and back: report an hour before `out`, home at `home`. */
const turn = (date: string, out = "02:00", home = "11:00") => [
  leg(date, 700, "WSSS", "WMKK", out, "06:00"),
  leg(date, 701, "WMKK", "WSSS", "07:00", home),
]

function rosterOf(flights: FlightLog[], entries: ScheduleEntry[] = []) {
  return {
    duties: runFDPPipeline(flights, entries, new Map(), NOW).allDutyPeriods,
    flightsById: new Map(flights.map((f) => [f.id, f])),
  }
}

const ask = (date: string, report = "01:00", end = "11:00", over: Partial<AskedDuty> = {}): AskedDuty => {
  const reportMs = at(`${date}T${report}`)
  let endMs = at(`${date}T${end}`)
  if (endMs <= reportMs) endMs += 86_400_000
  const base = { id: `a${date}`, kind: "flight" as const, reportMs, endMs, sectors: 2, ...over }
  return { ...base, flightMinutes: over.flightMinutes ?? estimatedFlightMinutes(base) }
}

const rules = (r: ReturnType<typeof checkLegality>) => r.problems.map((p) => p.rule)

describe("the days a change reaches", () => {
  it("counts the days on in a row it makes", () => {
    const roster = rosterOf(["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"].flatMap((d) => turn(d)))
    expect(checkLegality({ ...roster, asked: [] }).legal).toBe(true)
    const r = checkLegality({ ...roster, asked: [ask("2026-12-29"), ask("2026-12-30")] })
    expect(r.legal).toBe(false)
    const run = r.problems.find((p) => p.text.includes("in a row"))
    expect(run).toMatchObject({ rule: "daysOff", text: "9 days on in a row (max 7)", source: "Para 5(4)(a)" })
    expect(r.duties[0].daysOn).toBe(9)
  })

  it("finds the hours going over days AFTER the duty asked for", () => {
    // Eleven-hour duties: eight of them round the 30th come to 88:00.
    const dates = ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04"]
    const roster = rosterOf(dates.flatMap((d) => turn(d, "02:00", "11:30")))
    const r = checkLegality({ ...roster, asked: [ask("2026-12-30", "01:00", "11:30")] })
    const over = r.problems.find((p) => p.rule === "limit")
    expect(over).toMatchObject({ text: "Duty 14d", used: 99 * 60, limit: 90 * 60, source: "Para 12" })
    expect(new Date(over!.atMs).toISOString().slice(0, 10)).toBe("2027-01-04")
    expect(r.tightest).toMatchObject({ label: "Duty 14d", used: 99 * 60 })
  })

  it("says nothing of a problem the roster already had", () => {
    const eight = Array.from({ length: 8 }, (_, i) => plus("2026-12-26", i))
    const roster = rosterOf(eight.flatMap((d) => turn(d)))
    // Three weeks on: the eight days in a row are not this duty's doing.
    const r = checkLegality({ ...roster, asked: [ask("2027-01-20")] })
    expect(rules(r).filter((x) => x === "daysOff" || x === "rest")).toEqual([])
    // Inside it, on a day already worked: a caution, never a bare "Legal".
    const within = checkLegality({ ...roster, asked: [{ ...ask("2026-12-28", "22:30", "23:30"), insteadOf: roster.duties[3].id }] })
    expect(within.problems.filter((p) => p.rule === "daysOff")).toMatchObject([{ severity: "caution", text: "8 days on in a row, already so without it" }])
    // On the ninth day, the stretch it makes longer is.
    const longer = checkLegality({ ...roster, asked: [ask("2027-01-03")] })
    expect(longer.problems.some((p) => p.text.startsWith("9 days on"))).toBe(true)
  })
})

describe("rest", () => {
  it("before it, and when it would be enough", () => {
    const roster = rosterOf(turn("2026-12-26", "10:00", "16:00").map((f, i) => (i ? { ...f, scheduledOut: "12:30" } : { ...f, scheduledIn: "11:30" })))
    // Off duty 16:30Z; rest counts from 17:30Z.
    const r = checkLegality({ ...roster, asked: [ask("2026-12-27", "01:00", "08:00")] })
    const rest = r.problems.find((p) => p.rule === "rest")
    expect(rest?.text).toBe("Rest before it")
    expect(rest?.used).toBe(7 * 60 + 30)
    expect(rest?.legalFromMs).toBeGreaterThan(at("2026-12-27T01:00"))
    const later = checkLegality({ ...roster, asked: [ask("2026-12-27", "05:30", "12:00")] })
    expect(rules(later)).not.toContain("rest")
  })

  it("before the duty AFTER it, by that duty's name", () => {
    const roster = rosterOf(turn("2026-12-28"))
    const r = checkLegality({ ...roster, asked: [ask("2026-12-27", "09:00", "17:00")] })
    const rest = r.problems.find((p) => p.rule === "rest")
    expect(rest?.text).toBe("Rest before TR700–701")
    expect(r.duties[0].next && dutyName(r.duties[0].next)).toBe("TR700–701")
  })

  it("para 4: a third early start in a row needs 24 hours", () => {
    // Out at 05:30 SGT on two days running; a third at 05:30 leaves about 16h.
    const early = (d: string) => [leg(d, 1, "WSSS", "WMKK", "21:30", "22:40"), leg(d, 2, "WMKK", "WSSS", "23:20", "00:30")]
    const roster = rosterOf([...early("2026-12-26"), ...early("2026-12-27")])
    const r = checkLegality({ ...roster, asked: [ask("2026-12-28", "20:30", "00:30")] })
    expect(r.problems.find((p) => p.rule === "rest")).toMatchObject({ source: "Para 4", limit: 24 * 60 })
  })

  it("a call-out ends the standby, and rests from the duty before it", () => {
    const standby = { id: "sb", date: "2026-12-27", timeReference: "UTC", dutyType: "standby", dutyCode: "SBY", reportTime: "00:00", debriefTime: "12:00", sectors: [], crew: [] } as unknown as ScheduleEntry
    const r = checkLegality({ ...rosterOf(turn("2026-12-26"), [standby]), asked: [ask("2026-12-27", "04:00", "12:00")] })
    expect(r.legal).toBe(true)
    expect(r.blocks.find((b) => b.id === "sb")?.endMs).toBeLessThanOrEqual(at("2026-12-27T04:00"))
  })
})

describe("the duty itself", () => {
  /** The maximum a two-sector duty reporting then is given. */
  const maxAt = (report: string) => checkLegality({ duties: [], flightsById: new Map(), asked: [ask("2026-12-27", report, "05:00")] }).duties[0].block.maxFdpMinutes

  it("measures the FDP to the last IN, and says the latest one", () => {
    const max = maxAt("00:00")
    expect(max).toBeGreaterThan(0)
    const upTo = (min: number) => checkLegality({ duties: [], flightsById: new Map(), asked: [{ ...ask("2026-12-27", "00:00", "05:00"), endMs: at("2026-12-27T00:00") + min * 60_000 }] })
    const inside = upTo(max)
    expect(rules(inside)).toEqual([])
    expect(inside.duties[0].block.fdpLimitMs).toBe(at("2026-12-27T00:00") + max * 60_000)
    expect(upTo(max + 10).problems).toMatchObject([{ rule: "fdp", used: max + 10, limit: max }])
  })

  it("a long duty inside its FDP is not over anything", () => {
    // One sector from 08:00 SGT has 14 hours: a 13:45 duty used to break a
    // "13-hour single duty" limit that no paragraph contains.
    const r = checkLegality({ duties: [], flightsById: new Map(), asked: [ask("2026-12-27", "00:00", "13:15", { sectors: 1, flightMinutes: 420 })] })
    expect(r.duties[0].block).toMatchObject({ dutyMinutes: 825, limit: "near" })
    expect(r.legal).toBe(true)
  })

  it("enters the table at the place it starts, after a duty that ended away", () => {
    const away = rosterOf([leg("2026-12-26", 712, "WSSS", "LGAV", "17:15", "04:35", { arrivalTimezone: 2 })])
    const r = checkLegality({ ...away, asked: [ask("2026-12-28", "04:00", "15:00", { sectors: 1 })] })
    const dp = r.roster.find((d) => d.id === "__scenario_a2026-12-28__")
    expect(dp?.fdpStartLocal).toBe("06:00")
  })

  it("over one already there, unless it takes its place", () => {
    const roster = rosterOf(turn("2026-12-27"))
    const on = checkLegality({ ...roster, asked: [ask("2026-12-27", "05:00", "13:00")] })
    expect(on.problems).toMatchObject([{ rule: "overlap", text: "Overlaps TR700–701" }])
    const instead = checkLegality({ ...roster, asked: [ask("2026-12-27", "05:00", "13:00", { insteadOf: roster.duties[0].id })] })
    expect(instead.legal).toBe(true)
    expect(instead.removed).toHaveLength(1)
  })

  it("a standby has no FDP, a ground duty counts in full", () => {
    const sb = checkLegality({ duties: [], flightsById: new Map(), asked: [ask("2026-12-27", "00:00", "12:00", { kind: "standby" })] })
    expect(sb.legal).toBe(true)
    expect(sb.duties[0].block).toMatchObject({ kind: "standby", maxFdpMinutes: 0, countedDutyMinutes: 144 })
    const long = checkLegality({ duties: [], flightsById: new Map(), asked: [ask("2026-12-27", "00:00", "19:00", { kind: "standby" })] })
    expect(long.problems).toMatchObject([{ rule: "standby", text: "Standby", limit: 18 * 60 }])
    const course = checkLegality({ duties: [], flightsById: new Map(), asked: [ask("2026-12-27", "00:00", "08:00", { kind: "ground" })] })
    expect(course.duties[0].block).toMatchObject({ kind: "ground", countedDutyMinutes: 480 })
  })

  it("a document gone by then", () => {
    const medical = { id: "m", code: "MEDIC", description: "Medical", expiryDate: "2026-12-26" } as Currency
    const r = checkLegality({ duties: [], flightsById: new Map(), currencies: [medical], asked: [ask("2026-12-27", "00:00", "08:00")] })
    expect(r.problems).toMatchObject([{ rule: "document", text: "Medical expired by then" }])
    const lastDay = checkLegality({ duties: [], flightsById: new Map(), currencies: [medical], asked: [ask("2026-12-26", "00:00", "08:00")] })
    expect(lastDay.legal).toBe(true)
    // Lands at 0100 at home the day after its last one.
    const over = checkLegality({ duties: [], flightsById: new Map(), currencies: [medical], asked: [ask("2026-12-26", "08:00", "17:00")] })
    expect(over.problems).toMatchObject([{ rule: "document", text: "Medical expires before you land" }])
  })

  it("guesses the flight time from the times", () => {
    // 01:00 → 11:00 is ten hours: an hour of checks and one turn come out.
    expect(estimatedFlightMinutes({ reportMs: at("2026-12-27T01:00"), endMs: at("2026-12-27T11:00"), sectors: 2 })).toBe(490)
  })
})

describe("fdpMinutesOf", () => {
  const dp = (over: Partial<DutyPeriod>) => ({ reportTime: "22:00", debriefTime: "08:30", dutyMinutes: 630, ...over }) as DutyPeriod

  it("runs from report to the last on-blocks, across midnight", () => {
    expect(fdpMinutesOf(dp({ fdpEndTime: "08:00" }))).toBe(600)
  })

  it("adds what para 10(b) spent before the report", () => {
    expect(fdpMinutesOf(dp({ fdpEndTime: "08:00", fdpElapsedAtReport: 45 }))).toBe(645)
  })

  it("falls back to the duty when no last on-blocks is recorded", () => {
    expect(fdpMinutesOf(dp({}))).toBe(630)
  })

  it("never exceeds the duty it sits inside", () => {
    expect(fdpMinutesOf(dp({ fdpEndTime: "21:59" }))).toBe(630)
  })

  it("a standby is never over an FDP it does not have", () => {
    const [sb] = getDutyPeriodsFromSchedule([{ id: "s", date: "2026-09-03", timeReference: "UTC", dutyType: "standby", dutyCode: "SBY", reportTime: "00:00", debriefTime: "12:00", sectors: [], crew: [] } as unknown as ScheduleEntry])
    expect(isDutyExceedingLimits(sb).exceedsFDP).toBe(false)
  })
})

describe("another turn when you're back", () => {
  // TR700–701: report 01:00Z (09:00), home 07:30Z; then out again at 08:30Z.
  const day = () => [leg("2026-12-28", 700, "WSSS", "WMKK", "02:00", "03:10"), leg("2026-12-28", 701, "WMKK", "WSSS", "04:00", "05:10")]
  const more = (report: string, end: string) => ask("2026-12-28", report, end, { flightMinutes: 140 })

  it("is the same duty: one FDP from the first report, four sectors, no rest between", () => {
    const r = checkLegality({ ...rosterOf(day()), asked: [more("05:10", "09:30")] })
    expect(r.legal).toBe(true)
    expect(r.duties[0]).toMatchObject({ sectors: 4, block: { fdpMinutes: 8 * 60 + 30, maxFdpMinutes: 11 * 60 + 45 } })
    expect(r.duties[0].runsOn.map(dutyName)).toEqual(["TR700–701"])
    // What was there and what is asked for, on one bar.
    expect(r.duties[0].block.sectors).toHaveLength(3)
  })

  it("is over the maximum for four sectors where it runs late, and says that", () => {
    const r = checkLegality({ ...rosterOf(day()), asked: [more("09:00", "13:10")] })
    expect(r.problems.map((p) => [p.rule, p.used, p.limit])).toEqual([["fdp", 12 * 60 + 10, 11 * 60 + 45]])
  })

  it("comes to what the FDP page has once it is on the roster, its report kept off the later sector", () => {
    const flights = day()
    const asked = more("05:10", "09:30")
    const sectors = guessSectors(asked, "WSSS", "WSSS", regulationCheckTimes).map((s) => ({ ...s, to: s.to || "WMKP" }))
    const fields = sectorFields(sectors, asked.reportMs - 30 * 60_000, regulationCheckTimes, true)
    expect(fields[0]).not.toHaveProperty("reportTime")
    const added = fields.map((f, i) => leg(f.date, 710 + i, sectors[i].from, sectors[i].to, f.scheduledOut, f.scheduledIn))
    const after = rosterOf([...flights, ...added]).duties
    expect(after).toHaveLength(1)
    const [mine] = checkLegality({ ...rosterOf(flights), asked: [askedOf(asked, sectors)] }).duties
    expect(mine.block).toMatchObject({ fdpMinutes: fdpMinutesOf(after[0]), maxFdpMinutes: after[0].maxFdpMinutes, dutyMinutes: after[0].dutyMinutes })
  })

  it("still has to be flown after the last one is in", () => {
    const r = checkLegality({ ...rosterOf(day()), asked: [more("04:00", "08:20")] })
    expect(rules(r)).toContain("overlap")
  })
})

describe("asked while the duty is running late", () => {
  it("rests from when it will now end, not from the roster", () => {
    // Home at 11:00Z by the roster; TR701 left two and a half hours late.
    const flights = turn("2026-12-28").map((f, i) => ({ ...f, outTime: i ? "09:30" : "02:00", inTime: i ? "" : "06:00" }) as FlightLog)
    const now = at("2026-12-28T14:30")
    const duties = runFDPPipeline(flights, [], new Map(), now).allDutyPeriods
    const flightsById = new Map(flights.map((f) => [f.id, f]))
    const running = withRunningDuties(buildDutyTimeline(duties, flightsById), now)
    const asked = [ask("2026-12-29", "02:00", "09:00")]
    const late = checkLegality({ duties: dutiesAsRun(duties, running), asked, flightsById })
    expect(late.duties[0].rest!.minutes).toBeLessThan(checkLegality({ duties, asked, flightsById }).duties[0].rest!.minutes)
    // Nothing late: the very same periods.
    const onTime = rosterOf(turn("2026-12-28"))
    expect(dutiesAsRun(onTime.duties, buildDutyTimeline(onTime.duties, onTime.flightsById))).toBe(onTime.duties)
  })
})

it("a rostered long sector counts as one before it is flown (para 14(2))", () => {
  const long = rosterOf([leg("2026-12-28", 9, "WSSS", "XXXX", "17:15", "02:50")]).duties[0]
  expect(long.sectorMinutes).toEqual([9 * 60 + 35])
  expect(long.effectiveSectors).toBeGreaterThan(1)
})
