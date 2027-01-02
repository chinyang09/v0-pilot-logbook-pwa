/**
 * The Flight Deck's timeline: which duty its pointer selects, and the four
 * rolling limits read at the pointer — the same continuous windows the FDP
 * page reads, the roster's forecast ahead of now.
 */
import { describe, expect, it } from "vitest"
import { choosableOf, clockMarks, dayLabelEvery, deckTicks, deckWindow, needsRecentre, limitBreaches, limitPeaks, limitsAt, limitsTone, tightestOn, limitSpark, limitTicks, nextLimitChange, tightestLimit, headroomAt, headroomCeiling, headroomSeries, bindingRuns, HEADROOM_STEP_MS, sparkStep, neighbourDuty, selectAt, jumpTargetOf } from "../deck-timeline"
import { buildDutyTimeline } from "@/lib/utils/roster/duty-timeline"
import { createRollingIndex, rollingAt, rollingDaysAt } from "@/lib/utils/roster/rolling-at"
import type { DutyPeriod } from "@/types/entities/roster.types"

const H = 3_600_000
const DAY = 24 * H
const at = (iso: string) => Date.parse(iso)

function duty(over: Partial<DutyPeriod>): DutyPeriod {
  return {
    id: "d",
    date: "2026-11-03",
    reportTime: "01:00",
    debriefTime: "09:00",
    dutyMinutes: 480,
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

const a = { id: "a", startMs: at("2026-11-03T01:00:00Z"), endMs: at("2026-11-03T09:00:00Z") }
const b = { id: "b", startMs: at("2026-11-04T22:00:00Z"), endMs: at("2026-11-05T08:00:00Z") }
const c = { id: "c", startMs: at("2026-11-07T01:00:00Z"), endMs: at("2026-11-07T05:00:00Z") }

describe("selectAt — the duty the pointer is on", () => {
  it("is the duty the pointer is inside", () => {
    expect(selectAt([a, b, c], at("2026-11-03T05:00:00Z"))).toBe("a")
    expect(selectAt([a, b, c], at("2026-11-05T01:00:00Z"))).toBe("b")
  })
  it("between duties, is the one the rest is FOR — the next", () => {
    expect(selectAt([a, b, c], at("2026-11-03T12:00:00Z"))).toBe("b")
    expect(selectAt([a, b, c], at("2026-11-06T00:00:00Z"))).toBe("c")
    // At the report itself it is inside the duty.
    expect(selectAt([a, b, c], b.startMs)).toBe("b")
  })
  it("before the first, the first; after the last, the last", () => {
    expect(selectAt([a, b, c], at("2026-11-01T00:00:00Z"))).toBe("a")
    expect(selectAt([a, b, c], at("2026-11-20T00:00:00Z"))).toBe("c")
    expect(selectAt([], at("2026-11-20T00:00:00Z"))).toBeNull()
  })
  it("where two overlap, the later-starting one wins (a duty inside another)", () => {
    const inner = { id: "inner", startMs: at("2026-11-03T03:00:00Z"), endMs: at("2026-11-03T06:00:00Z") }
    expect(selectAt([a, inner], at("2026-11-03T04:00:00Z"))).toBe("inner")
    expect(selectAt([a, inner], at("2026-11-03T07:00:00Z"))).toBe("a")
  })
})

describe("choosableOf — a duty whose end is not known keeps the pointer (the owner: decouple rest from duty)", () => {
  const h = (n: number) => n * 3_600_000
  const blocks = [
    { id: "a", startMs: h(0), endMs: h(4), open: true },
    { id: "b", startMs: h(40), endMs: h(46) },
  ]
  it("reaches an OPEN duty to the next one's report, so the gap after its bar still selects it", () => {
    const c = choosableOf(blocks)
    expect(c[0].endMs).toBe(h(40))
    expect(selectAt(c, h(5))).toBe("a")
    expect(selectAt(c, h(39))).toBe("a")
    expect(selectAt(c, h(40))).toBe("b")
  })
  it("leaves a duty whose end is known alone — the gap after it is the rest FOR the next", () => {
    const c = choosableOf([{ ...blocks[0], open: undefined }, blocks[1]])
    expect(c[0].endMs).toBe(h(4))
    expect(selectAt(c, h(5))).toBe("b")
  })
  it("keeps a flight duty just flown until the rest from it commences, never into the next", () => {
    const flown = { id: "a", startMs: h(0), endMs: h(4), kind: "flight" }
    const c = choosableOf([flown, blocks[1]])
    expect(selectAt(c, h(4.9))).toBe("a")
    expect(selectAt(c, h(5))).toBe("b")
    expect(choosableOf([flown, { id: "b", startMs: h(4.5), endMs: h(6), kind: "standby" }])[0].endMs).toBe(h(4.5))
  })
  it("reaches the last open duty to no end", () => {
    expect(choosableOf([blocks[0]])[0].endMs).toBe(Infinity)
  })
})

describe("limitsAt — the four limits at the pointer", () => {
  const periods = [
    duty({ id: "d1", date: "2026-11-01", dutyMinutes: 600, flightMinutes: 420 }),
    duty({ id: "d2", date: "2026-11-03", dutyMinutes: 600, flightMinutes: 420 }),
    duty({ id: "d3", date: "2026-11-20", dutyMinutes: 600, flightMinutes: 420, isFuture: true }),
  ]
  const index = createRollingIndex(buildDutyTimeline(periods, new Map()))

  it("reads the regulation's whole days — at a midnight the continuous window's figure", () => {
    const t = at("2026-11-04T00:00:00Z")
    const rows = limitsAt(index, t)
    expect(rows.map((r) => r.id)).toEqual(["duty-14", "duty-28", "flight-28", "flight-365"])
    expect(rows[0].usedMinutes).toBe(Math.round(rollingDaysAt(index, "duty14", t)))
    expect(rows[0].usedMinutes).toBe(Math.round(rollingAt(index, "duty14", t)))
    expect(rows[0].usedMinutes).toBe(1200)
    expect(rows[2].usedMinutes).toBe(840)
    expect(rows[0].remainingMinutes).toBe(90 * 60 - 1200)
  })

  it("counts a duty by the part of it done at the pointer — it rolls, not jumps", () => {
    const mid = at("2026-11-03T05:00:00Z")
    const rows = limitsAt(index, mid)
    // d1 whole; d2 (01:00–11:00Z) 4 of its 10 hours done: 240 of 600, pro rata.
    expect(rows[0].usedMinutes).toBe(600 + 240)
  })

  it("ahead of now it is the roster's forecast; days later a duty has rolled out", () => {
    const later = at("2026-11-21T00:00:00Z")
    const rows = limitsAt(index, later)
    // 14 × 24h back from 21 Nov 00:00Z reaches 7 Nov: only d3 is inside.
    expect(rows[0].usedMinutes).toBe(600)
    // 28 days: all three.
    expect(rows[1].usedMinutes).toBe(1800)
  })

  it("frees the oldest day's hours at 00:00Z, not 24 hours later — an 'exceedance' the day rule has freed is none", () => {
    // Nine 10-hour duties ending 22:00Z each day 1–9 Nov, then one on 15 Nov.
    const late = Array.from({ length: 9 }, (_, i) =>
      duty({ id: `l${i}`, date: `2026-11-${String(i + 1).padStart(2, "0")}`, reportTime: "12:00", dutyMinutes: 600, flightMinutes: 0 }),
    )
    late.push(duty({ id: "l15", date: "2026-11-15", reportTime: "00:00", dutyMinutes: 600, flightMinutes: 0 }))
    const idx = createRollingIndex(buildDutyTimeline(late, new Map()))
    const t = at("2026-11-15T10:00:00Z")
    // The continuous 14 × 24h reaches back to 1 Nov 10:00Z and still holds all of 1 Nov's duty: 100h, over.
    expect(Math.round(rollingAt(idx, "duty14", t))).toBe(6000)
    // The regulation's 14 days end on 15 Nov and start on 2 Nov: 1 Nov's 10h are freed — 90h, at the limit, not over.
    expect(limitsAt(idx, t)[0].usedMinutes).toBe(5400)
    expect(Math.round(rollingDaysAt(idx, "duty14", t))).toBeLessThanOrEqual(Math.round(rollingAt(idx, "duty14", t)))
  })

  it("is amber from 80% and red at the limit — dark cockpit otherwise", () => {
    const heavy = Array.from({ length: 9 }, (_, i) =>
      duty({ id: `h${i}`, date: `2026-11-${String(i + 1).padStart(2, "0")}`, reportTime: "00:00", dutyMinutes: 600, flightMinutes: 0 }),
    )
    const idx = createRollingIndex(buildDutyTimeline(heavy, new Map()))
    const rows = limitsAt(idx, at("2026-11-10T00:00:00Z"))
    expect(rows[0].usedMinutes).toBe(5400)
    expect(rows[0].state).toBe("fail")
    expect(limitsTone(rows)).toBe("fail")
    // Seven whole duties (70h) is 78% of 90h: no colour; the eighth's first hours make it amber.
    expect(limitsAt(idx, at("2026-11-07T12:00:00Z"))[0].state).toBe("ok")
    expect(limitsAt(idx, at("2026-11-08T03:00:00Z"))[0].state).toBe("caution")
    expect(limitsTone(limitsAt(createRollingIndex([]), at("2026-11-10T00:00:00Z")))).toBeNull()
  })
})

describe("limitPeaks / tightestOn — one answer for the closest limit ahead", () => {
  // Eight 10-hour duties 1–8 Nov, then one through 00:00Z on the 14th into the 15th.
  const periods = Array.from({ length: 8 }, (_, i) => duty({ id: `p${i}`, date: `2026-11-0${i + 1}`, reportTime: "00:00", dutyMinutes: 600, flightMinutes: 0 }))
  periods.push(duty({ id: "night", date: "2026-11-14", reportTime: "20:00", dutyMinutes: 480, flightMinutes: 0 }))
  const blocks = buildDutyTimeline(periods, new Map())
  const index = createRollingIndex(blocks)
  const night = blocks.find((x) => x.id === "night")!

  it("looks just before 00:00Z on a duty through it: the oldest day rolls out there", () => {
    const [d14] = limitPeaks(index, night)
    // 80h and the 4 flown by midnight; at its end 1 Nov's ten are gone.
    expect(d14.atMs).toBe(at("2026-11-15T00:00:00Z") - 1)
    expect(d14.limit.usedMinutes).toBe(4800 + 240)
    expect(limitsAt(index, night.endMs)[0].usedMinutes).toBe(4200 + 480)
  })

  it("is the fewest hours left over the duties asked about, and null for none", () => {
    const t = tightestOn(index, blocks)!
    expect(t.limit.id).toBe("duty-14")
    expect(t.limit.remainingMinutes).toBe(90 * 60 - 5040)
    expect(tightestOn(index, blocks.slice(0, 1))!.limit.remainingMinutes).toBe(80 * 60)
    expect(tightestOn(index, [])).toBeNull()
  })
})

describe("limitBreaches — the limits the duties ahead go over", () => {
  const periods = (n: number, last: Partial<DutyPeriod>) => [
    ...Array.from({ length: n }, (_, i) => duty({ id: `p${i}`, date: `2026-11-0${i + 1}`, reportTime: "00:00", dutyMinutes: 600, flightMinutes: 0 })),
    duty({ id: "night", date: "2026-11-14", reportTime: "20:00", flightMinutes: 0, ...last }),
  ]
  const on = (list: DutyPeriod[], now = "2026-11-13T00:00:00Z") => {
    const blocks = buildDutyTimeline(list, new Map())
    return limitBreaches(createRollingIndex(blocks), blocks, at(now))
  }

  it("is none where the oldest day rolls out at 00:00Z before the hours are flown", () => {
    // 80h held; counted whole on its report date, 11 hours made 91 against 90.
    expect(on(periods(8, { dutyMinutes: 660 }))).toEqual([])
  })

  it("names the limit where it is first gone over, and nothing already flown", () => {
    const over = periods(9, { reportTime: "18:00", dutyMinutes: 600 })
    expect(on(over).map((p) => [p.limit.id, p.limit.usedMinutes, p.atMs])).toEqual([["duty-14", 5400 + 360, at("2026-11-15T00:00:00Z") - 1]])
    expect(on(over, "2026-11-16T00:00:00Z")).toEqual([])
  })
})

describe("deckWindow — the window of time laid out (it slides: the strip has no end)", () => {
  const midnight = (ms: number) => Math.floor(ms / DAY) * DAY
  it("is the span round its anchor, on midnights, the anchor inside", () => {
    const anchor = at("2026-11-04T12:00:00Z")
    const { fromMs, toMs } = deckWindow(anchor, 10 * DAY, midnight)
    expect(fromMs).toBe(at("2026-10-30T00:00:00Z"))
    expect(toMs).toBe(at("2026-11-10T00:00:00Z"))
  })
  it("reaches any time at all — decades back or ahead — once anchored there", () => {
    const far = at("1999-03-01T08:00:00Z")
    const { fromMs, toMs } = deckWindow(far, 30 * DAY, midnight)
    expect(fromMs).toBeLessThan(far)
    expect(toMs).toBeGreaterThan(far)
  })
  it("moves on once the pointer rests in its outer fifth, or outside it", () => {
    const win = deckWindow(at("2026-11-04T12:00:00Z"), 100 * DAY, midnight)
    expect(needsRecentre(at("2026-11-04T12:00:00Z"), win)).toBe(false)
    expect(needsRecentre(win.fromMs + 10 * DAY, win)).toBe(true)
    expect(needsRecentre(win.toMs - 10 * DAY, win)).toBe(true)
    expect(needsRecentre(win.toMs + DAY, win, 0)).toBe(true)
    expect(needsRecentre(win.toMs - DAY, win, 0)).toBe(false)
  })
})

describe("clockMarks — the marks on the strip", () => {
  const minuteUtc = (ms: number) => new Date(ms).getUTCHours() * 60 + new Date(ms).getUTCMinutes()
  const midnightUtc = (ms: number) => Math.floor(ms / DAY) * DAY
  it("every third hour of the display clock, midnights marked", () => {
    const from = at("2026-11-03T22:00:00Z")
    const marks = clockMarks(from, from + 9 * H, midnightUtc, minuteUtc, 180)
    expect(marks.map((m) => m.minute / 60)).toEqual([0, 3, 6])
    expect(marks[0].midnight).toBe(true)
  })
  it("at a quarter of an hour, on the quarters", () => {
    const from = at("2026-11-03T08:07:00Z")
    const marks = clockMarks(from, from + H, midnightUtc, minuteUtc, 15)
    expect(marks.map((m) => new Date(m.ms).toISOString().slice(11, 16))).toEqual(["08:15", "08:30", "08:45", "09:00"])
  })
  it("in a half-hour zone the hours fall where its clock says", () => {
    // UTC+5:30: local midnight is 18:30Z the day before.
    const anchor = at("2026-11-02T18:30:00Z")
    const minuteOf = (ms: number) => minuteUtc(ms + 5.5 * H)
    const midnightOf = (ms: number) => Math.floor((ms + 5.5 * H) / DAY) * DAY - 5.5 * H
    const marks = clockMarks(anchor, anchor + 7 * H, midnightOf, minuteOf, 180)
    expect(marks.map((m) => [new Date(m.ms).toISOString().slice(11, 16), m.minute / 60])).toEqual([
      ["18:30", 0],
      ["21:30", 3],
      ["00:30", 6],
    ])
  })
  it("a mark stays on its clock time whatever the scale (major ticks are stable)", () => {
    const from = at("2026-11-03T05:10:00Z")
    const coarse = clockMarks(from, from + 12 * H, midnightUtc, minuteUtc, 360).map((m) => m.ms)
    const fine = new Set(clockMarks(from, from + 12 * H, midnightUtc, minuteUtc, 30).map((m) => m.ms))
    expect(coarse.every((ms) => fine.has(ms))).toBe(true)
  })
  // A real zone, as the strip's local clock reads one.
  const zoneClock = (zone: string) => {
    const f = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    const parts = (ms: number) => Object.fromEntries(f.formatToParts(ms).map((p) => [p.type, Number(p.value)]))
    const minuteOf = (ms: number) => {
      const p = parts(ms)
      return p.hour * 60 + p.minute
    }
    // The day's midnight: back from the instant by its clock reading, then on to the exact minute 0.
    const midnightOf = (ms: number) => {
      let m = Math.floor(ms / 60_000) * 60_000 - minuteOf(ms) * 60_000
      while (minuteOf(m) !== 0) m += minuteOf(m) > 720 ? 60_000 * (1440 - minuteOf(m)) : -60_000 * minuteOf(m)
      return m
    }
    return { minuteOf, midnightOf }
  }
  it("on a local clock whose offset was not always today's — Singapore was UTC+7:30 until 1982 (the owner, Dec 2026)", () => {
    const { minuteOf, midnightOf } = zoneClock("Asia/Singapore")
    // The window reaches decades back; the marks round today must still fall on the hours.
    const from = at("2026-11-30T16:00:00Z")
    const marks = clockMarks(from, from + 24 * H, midnightOf, minuteOf, 180)
    expect(marks).toHaveLength(9)
    expect(marks.every((m) => m.minute % 180 === 0)).toBe(true)
    expect(marks.filter((m) => m.midnight).map((m) => new Date(m.ms).toISOString())).toEqual(["2026-11-30T16:00:00.000Z", "2026-12-01T16:00:00.000Z"])
    const old = clockMarks(at("1978-06-01T00:00:00Z"), at("1978-06-02T00:00:00Z"), midnightOf, minuteOf, 360)
    expect(old.length).toBeGreaterThan(0)
    expect(old.every((m) => m.minute % 360 === 0)).toBe(true)
  })
  it("across a summer-time change the marks stay on the clock's hours", () => {
    const { minuteOf, midnightOf } = zoneClock("Europe/London")
    // 29 Mar 2026: 01:00 GMT becomes 02:00 BST.
    const spring = clockMarks(at("2026-03-28T23:30:00Z"), at("2026-03-29T22:30:00Z"), midnightOf, minuteOf, 180)
    expect(spring.map((m) => m.minute / 60)).toEqual([0, 3, 6, 9, 12, 15, 18, 21])
    // 25 Oct 2026: 02:00 BST becomes 01:00 GMT.
    const autumn = clockMarks(at("2026-10-24T22:30:00Z"), at("2026-10-25T23:30:00Z"), midnightOf, minuteOf, 180)
    expect(autumn.map((m) => m.minute / 60)).toEqual([0, 3, 6, 9, 12, 15, 18, 21])
  })
})

describe("neighbourDuty — the < and > buttons", () => {
  it("from inside a duty, the one before or after it", () => {
    const inB = at("2026-11-05T03:00:00Z")
    expect(neighbourDuty([c, a, b], inB, 1)?.id).toBe("c")
    expect(neighbourDuty([c, a, b], inB, -1)?.id).toBe("a")
  })
  it("in a rest, the duty either side of it — never one beyond (the owner, round 52)", () => {
    // Resting for b: the pointer selects b, and > used to skip to c.
    const rest = at("2026-11-04T00:00:00Z")
    expect(selectAt([a, b, c], rest)).toBe("b")
    expect(neighbourDuty([a, b, c], rest, 1)?.id).toBe("b")
    expect(neighbourDuty([a, b, c], rest, -1)?.id).toBe("a")
  })
  it("none past the ends", () => {
    expect(neighbourDuty([a, b, c], at("2026-11-07T03:00:00Z"), 1)).toBeNull()
    expect(neighbourDuty([a, b, c], at("2026-11-03T05:00:00Z"), -1)).toBeNull()
  })
})

describe("deckTicks — the marks at every zoom", () => {
  it("labels as often as they stay clear of each other; minor lines inside, or none", () => {
    expect(deckTicks(120)).toEqual({ majorMin: 60, minorMin: 30 })
    expect(deckTicks(72)).toEqual({ majorMin: 60, minorMin: 30 })
    expect(deckTicks(30)).toEqual({ majorMin: 180, minorMin: 60 })
    // A phone's default (390px wide): every third hour, no line between (the owner: fewer ticks).
    expect(deckTicks(17.7)).toEqual({ majorMin: 180, minorMin: null })
    expect(deckTicks(8)).toEqual({ majorMin: 360, minorMin: 180 })
    expect(deckTicks(4)).toEqual({ majorMin: 720, minorMin: 360 })
    expect(deckTicks(2)).toEqual({ majorMin: 1440, minorMin: 720 })
  })
  it("never two labels closer than their width and a gap", () => {
    for (let px = 2; px <= 120; px += 0.5) {
      const { majorMin, minorMin } = deckTicks(px)
      // Never a figure under the hour (the owner: no 15m / 30m labels); the lines may be.
      expect(majorMin).toBeGreaterThanOrEqual(60)
      expect((majorMin / 60) * px).toBeGreaterThanOrEqual(12 + 28)
      if (minorMin) {
        expect(majorMin % minorMin).toBe(0)
        expect((minorMin / 60) * px).toBeGreaterThanOrEqual(20)
        expect(majorMin / minorMin).toBeLessThanOrEqual(3)
      }
      // Every interval divides a day, so a midnight is always a mark.
      expect(1440 % majorMin).toBe(0)
    }
  })
  it("dates each day while the days have room, else every second, else weekly", () => {
    expect(dayLabelEvery(17)).toBe(1)
    expect(dayLabelEvery(2)).toBe(2)
  })
})

describe("jumpTargetOf — where < / > put the pointer", () => {
  const H = 3_600_000
  const duty = { startMs: 10 * H, endMs: 20 * H, fdpEndMs: 19.5 * H }

  it("a duty still to come or in progress: its report", () => {
    expect(jumpTargetOf(duty, 5 * H)).toBe(10 * H + 1_000)
    expect(jumpTargetOf(duty, 15 * H)).toBe(10 * H + 1_000)
  })

  it("a duty already over: the end of its FDP, the last on-blocks", () => {
    expect(jumpTargetOf(duty, 30 * H)).toBe(19.5 * H)
  })

  it("an open duty (a sector not on blocks) is not over, whatever the clock", () => {
    expect(jumpTargetOf({ ...duty, open: true }, 30 * H)).toBe(10 * H + 1_000)
  })

  it("a duty with no FDP of its own stays a minute inside its end, so the pointer still selects it", () => {
    const sby = { startMs: 10 * H, endMs: 20 * H, fdpEndMs: 20 * H }
    const t = jumpTargetOf(sby, 30 * H)
    expect(t).toBe(20 * H - 60_000)
    expect(selectAt([{ id: "s", startMs: 10 * H, endMs: 20 * H }], t)).toBe("s")
  })

  it("past an OPEN duty that reaches to its report, the jump still selects the duty it was sent to", () => {
    const open = choosableOf([
      { id: "a", startMs: 0, endMs: 5 * H, open: true },
      { id: "b", startMs: 10 * H, endMs: 20 * H },
    ])
    expect(selectAt(open, jumpTargetOf({ startMs: 10 * H, endMs: 20 * H }, 0))).toBe("b")
    expect(selectAt(open, 10 * H - 30_000)).toBe("a")
  })

  it("stepping on from a jump target reaches the duty either side", () => {
    const blocks = [
      { id: "a", startMs: 0, endMs: 5 * H },
      { id: "b", startMs: 10 * H, endMs: 20 * H },
    ]
    const at = jumpTargetOf({ ...blocks[1], fdpEndMs: 19.5 * H }, 30 * H)
    expect(neighbourDuty(blocks, at, -1)?.id).toBe("a")
    expect(neighbourDuty(blocks, jumpTargetOf(blocks[0], 30 * H), 1)?.id).toBe("b")
  })
})

describe("limitSpark — a limit's hours used over its window", () => {
  const periods = [
    duty({ id: "d1", date: "2026-11-01", dutyMinutes: 600, flightMinutes: 420 }),
    duty({ id: "d2", date: "2026-11-03", dutyMinutes: 600, flightMinutes: 420 }),
  ]
  const index = createRollingIndex(buildDutyTimeline(periods, new Map()))

  it("reads hours USED at whole-hour steps — the same line anywhere inside a step", () => {
    const step = sparkStep("duty-14")
    expect(step % 3_600_000).toBe(0)
    const base = Math.floor(at("2026-11-05T00:00:00Z") / step) * step
    const a = limitSpark(index, "duty-14", base)
    const b = limitSpark(index, "duty-14", base + step - 60_000)
    expect(a.points).toEqual(b.points)
    for (const p of a.points) {
      expect(p.t % step).toBe(0)
      expect(p.used).toBeCloseTo(rollingDaysAt(index, "duty14", p.t))
    }
    expect(a.limitMinutes).toBe(90 * 60)
  })

  it("covers the limit's window behind the instant and a little ahead", () => {
    const step = sparkStep("duty-14")
    const t = Math.floor(at("2026-11-05T00:00:00Z") / step) * step
    const s = limitSpark(index, "duty-14", t)
    expect(s.fromMs).toBeLessThanOrEqual(t - 14 * DAY)
    expect(s.toMs).toBeGreaterThan(t)
    // Before any duty nothing is used; after both, 20h.
    expect(s.points[0].used).toBe(0)
    expect(s.points.find((p) => p.t === t)?.used).toBe(1200)
  })
})

describe("limitTicks — where the limits card writes its dates", () => {
  it("each Monday for a window of weeks", () => {
    const ticks = limitTicks("duty-14", at("2026-11-01T05:00:00Z"), at("2026-11-30T00:00:00Z"))
    expect(ticks.map((t) => new Date(t).toISOString().slice(0, 10))).toEqual(["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"])
    for (const t of ticks) expect(new Date(t).getUTCDay()).toBe(1)
  })

  it("the first of every third month for a year", () => {
    const ticks = limitTicks("flight-365", at("2025-11-20T00:00:00Z"), at("2026-12-20T00:00:00Z"))
    expect(ticks.map((t) => new Date(t).toISOString().slice(0, 10))).toEqual(["2026-01-01", "2026-04-01", "2026-07-01", "2026-10-01"])
  })

  it("a start on a quarter's first day counts it", () => {
    const ticks = limitTicks("flight-365", at("2026-01-01T00:00:00Z"), at("2026-04-02T00:00:00Z"))
    expect(ticks.map((t) => new Date(t).toISOString().slice(0, 10))).toEqual(["2026-01-01", "2026-04-01"])
  })
})

describe("nextLimitChange — the next move in a limit's hours", () => {
  // 1 Nov 01:00–11:00 (10h), 3 Nov 01:00–11:00 (10h), 15 Nov 01:00–06:00 (5h).
  const periods = [
    duty({ id: "d1", date: "2026-11-01", reportTime: "01:00", debriefTime: "11:00", dutyMinutes: 600 }),
    duty({ id: "d2", date: "2026-11-03", reportTime: "01:00", debriefTime: "11:00", dutyMinutes: 600 }),
    duty({ id: "d3", date: "2026-11-15", reportTime: "01:00", debriefTime: "06:00", dutyMinutes: 300 }),
  ]
  const index = createRollingIndex(buildDutyTimeline(periods, new Map()))

  it("is what is still to be added on the instant's own day", () => {
    const c = nextLimitChange(index, "duty-14", at("2026-11-03T05:00:00Z"))
    expect(c).toMatchObject({ dayMs: at("2026-11-03T00:00:00Z"), today: true, added: 360, removed: 0 })
  })

  it("is the first day ahead that adds or drops — a day leaving the window is a reduction", () => {
    // 1 Nov leaves the 14-day window at 00:00Z on 15 Nov, the day d3 adds 5h.
    const c = nextLimitChange(index, "duty-14", at("2026-11-04T00:00:00Z"))
    expect(c).toMatchObject({ dayMs: at("2026-11-15T00:00:00Z"), today: false, added: 300, removed: 600 })
  })

  it("is a reduction alone when nothing is rostered that day", () => {
    const c = nextLimitChange(index, "duty-14", at("2026-11-15T12:00:00Z"))
    expect(c).toMatchObject({ dayMs: at("2026-11-17T00:00:00Z"), added: 0, removed: 600 })
  })

  it("is null when nothing moves within the horizon", () => {
    expect(nextLimitChange(index, "duty-14", at("2027-02-01T00:00:00Z"))).toBeNull()
  })
})

describe("tightestLimit — the one the tile shows", () => {
  const row = (id: string, state: "ok" | "caution" | "fail", fraction: number, remainingMinutes: number) =>
    ({ id, label: id, short: id, days: 14, limitMinutes: 0, usedMinutes: 0, remainingMinutes, fraction, state }) as never
  it("is the one with the fewest HOURS left, not the fullest share", () => {
    // A year 85% full (150h left) is further from its limit than 14 days at
    // two thirds of 90h (30h left) — by share it read the other way round.
    expect(tightestLimit([row("12m", "caution", 0.85, 9_000), row("14d", "ok", 0.67, 1_800)])).toMatchObject({ id: "14d" })
  })
  it("an exceeded limit leads (its hours left are below zero)", () => {
    expect(tightestLimit([row("a", "ok", 0.5, 2_700), row("b", "fail", 1.01, -600)])).toMatchObject({ id: "b" })
  })
})

describe("headroom — all four limits in one line", () => {
  // A 10h duty a day for 9 days: 90h in 14 days is the binding window long
  // before 28 days' 180h or a year's 1000h of flight.
  const periods = Array.from({ length: 9 }, (_, i) =>
    duty({ id: `d${i}`, date: `2026-11-${String(i + 1).padStart(2, "0")}`, reportTime: "01:00", debriefTime: "11:00", dutyMinutes: 600 }),
  )
  const index = createRollingIndex(buildDutyTimeline(periods, new Map()))

  it("is the hours left in the window with the fewest, and names it", () => {
    const p = headroomAt(index, at("2026-11-09T12:00:00Z"))
    expect(p.binding).toBe("duty-14")
    expect(p.left).toBeCloseTo(0, 5)
    expect(p.share).toBeCloseTo(1, 5)
  })

  it("is the min of the four at every instant — never more left than any one of them", () => {
    const t = at("2026-11-05T06:00:00Z")
    const p = headroomAt(index, t)
    for (const l of limitsAt(index, t)) expect(p.left).toBeLessThanOrEqual(l.limitMinutes - l.usedMinutes + 1)
    expect(p.left).toBeLessThanOrEqual(headroomCeiling())
  })

  it("is the same line for every instant inside one step, and its runs cover it", () => {
    const a = headroomSeries(index, at("2026-11-05T06:10:00Z"))
    const b = headroomSeries(index, at("2026-11-05T06:10:00Z") + HEADROOM_STEP_MS - 60_000 * 20)
    expect(a.fromMs).toBe(b.fromMs)
    const runs = bindingRuns(a.points)
    expect(runs[0].fromMs).toBe(a.fromMs)
    expect(runs[runs.length - 1].toMs).toBe(a.points[a.points.length - 1].t)
  })
})
