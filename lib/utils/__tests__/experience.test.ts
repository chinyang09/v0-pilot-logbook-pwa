import { describe, expect, it } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import { experienceOf, isCertified, monthsBefore, overlapOf, parseHours, readBroughtForward, unsignedWith, windowFrom, type BroughtForward } from "../experience"
import { experienceText } from "../share-experience"

const flight = (o: Partial<FlightLog>): FlightLog =>
  ({
    id: "f", date: "2026-12-01", entryType: "flight", isSimulator: false, flightNumber: "TR1", departureIcao: "WSSS", arrivalIcao: "WMKK", departureIata: "SIN", arrivalIata: "KUL",
    aircraftReg: "9V-NCA", aircraftType: "A20N", outTime: "01:00", inTime: "03:00", blockTime: "02:00", picTime: "00:00", sicTime: "02:00", picusTime: "00:00", nightTime: "00:30",
    dayTakeoffs: 1, nightTakeoffs: 0, dayLandings: 0, nightLandings: 1, autolands: 0, picName: "", picId: "", ...o,
  }) as unknown as FlightLog
const typeOf = (f: FlightLog) => f.aircraftType
const TODAY = "2026-12-24"
const run = (flights: FlightLog[], before: BroughtForward[] = []) => experienceOf(flights, before, TODAY, typeOf)

describe("experienceOf", () => {
  it("adds up what was flown, and nothing else", () => {
    const e = run([
      flight({}),
      flight({ id: "pos", entryType: "positioning", blockTime: "02:00" }),
      flight({ id: "sim", entryType: "simulator", isSimulator: true, blockTime: "00:00", simulatedInstrumentTime: "04:00" }),
      flight({ id: "plan", date: "2026-12-30", outTime: "", inTime: "", blockTime: "00:00" }),
      flight({ id: "gone", deletedAt: 5 }),
    ])
    expect(e.total.hours).toMatchObject({ block: 120, sicTime: 120, nightTime: 30, sim: 240 })
    expect(e.total.counts).toMatchObject({ sectors: 1, dayTakeoffs: 1, nightLandings: 1 })
  })

  it("counts the approaches flown, by type, and when each was last", () => {
    const ap = (...types: string[]) => types.map((type, i) => ({ id: String(i), type, category: "precision", runway: "20R", airport: "WSSS" })) as FlightLog["approaches"]
    const e = run([
      flight({ approaches: ap("ILS") }),
      flight({ id: "two", date: "2026-12-10", approaches: ap("ILS", "Visual") }),
      flight({ id: "old", date: "2025-06-19", approaches: ap("RNP", "VISUAL") }),
      flight({ id: "plan", date: "2026-12-30", outTime: "", inTime: "", blockTime: "00:00", approaches: ap("RNP") }),
    ])
    expect(e.approaches).toEqual([
      { type: "ILS", total: 2, period: 2, last: "2026-12-10" },
      { type: "Visual", total: 2, period: 1, last: "2026-12-10" },
      { type: "RNP", total: 1, period: 0, last: "2025-06-19" },
    ])
  })

  it("puts the hours from before the logbook in the total and on their type, never in a recent window", () => {
    const e = run([flight({})], [
      { id: "a", type: "A20N", until: "2026-01-01", hours: { block: 60_000, picTime: 30_000 }, counts: { sectors: 300, dayLandings: 100 } },
      { id: "b", type: "", until: "", hours: { block: 600 }, counts: {} },
    ])
    expect(e.total.hours.block).toBe(120 + 60_600)
    expect(e.logged.hours.block).toBe(120)
    expect(e.period.hours.block).toBe(120)
    expect(e.recent.map((w) => w.block)).toEqual([120, 120, 120, 120])
    expect(e.types).toHaveLength(1)
    expect(e.types[0]).toMatchObject({ type: "A20N", periodBlock: 120, last: "2026-12-01" })
    expect(e.types[0].hours.block).toBe(60_120)
  })

  it("adds up each calendar year and month, by the flight's UTC date, without the hours from before", () => {
    const before = [{ id: "b", type: "A320", until: "2025-12-01", hours: { block: 60_000 }, counts: {} }]
    const e = experienceOf(
      [
        flight({ date: "2025-12-31", blockTime: "02:00", dayLandings: 1 }),
        flight({ date: "2026-01-01", blockTime: "03:00" }),
        flight({ date: "2026-12-23", blockTime: "04:30", nightLandings: 1 }),
        flight({ date: "2026-12-23", blockTime: "04:50" }),
        flight({ date: "2026-12-26", entryType: "positioning", blockTime: "00:00" }),
        flight({ date: "2026-12-28", outTime: "", inTime: "", offTime: "", onTime: "", blockTime: "00:00" }),
      ],
      before,
      "2026-12-31",
      () => "A320",
    )
    expect(e.years.map((y) => [y.span, y.block, y.sectors, y.landings])).toEqual([
      ["2026", 740, 3, 3],
      ["2025", 120, 1, 2],
    ])
    expect(e.years[0].months.map((m) => [m.span, m.block, m.sectors])).toEqual([
      ["2026-12", 560, 2],
      ["2026-01", 180, 1],
    ])
  })

  it("counts each window to the day", () => {
    // 28 days ending on the 24th begin on 27 Nov.
    const e = run([flight({ id: "1", date: "2026-11-27" }), flight({ id: "2", date: "2026-11-26" }), flight({ id: "3", date: "2025-12-25" }), flight({ id: "4", date: "2025-12-24" })])
    expect(e.recent.map((w) => w.block / 120)).toEqual([1, 2, 2, 3])
    expect(e.logged.counts.sectors).toBe(4)
    expect(monthsBefore("2026-08-31", 6)).toBe("2026-02-28")
  })

  it("counts the period asked about beside the total, both its days in it", () => {
    const fs = [
      flight({ id: "1", date: "2026-11-30", blockTime: "01:00" }),
      flight({ id: "2", date: "2026-12-01", blockTime: "02:00" }),
      flight({ id: "3", date: "2026-12-31", blockTime: "04:00", aircraftType: "A21N" }),
      flight({ id: "4", date: "2027-01-01", blockTime: "08:00" }),
      flight({ id: "s", date: "2026-12-05", entryType: "simulator", isSimulator: true, simulatedInstrumentTime: "04:00" }),
    ]
    const before = [{ id: "b", type: "A20N", until: "", hours: { block: 6000 }, counts: {} }]
    const e = experienceOf(fs, before, "2027-01-02", typeOf, { from: "2026-12-01", to: "2026-12-31" })
    expect(e.period.hours).toMatchObject({ block: 360, sim: 240 })
    expect(e.period.counts.sectors).toBe(2)
    expect(e.total.hours.block).toBe(900 + 6000)
    expect(e.types.map((t) => [t.type, t.periodBlock, t.hours.block])).toEqual([["A20N", 120, 6660], ["A21N", 240, 240]])
  })

  it("does not call hood time on a flight a simulator", () => {
    expect(run([flight({ simulatedInstrumentTime: "00:30" })]).period.hours).toMatchObject({ sim: 0, simulatedInstrumentTime: 30 })
  })

  it("begins each window on the day the Summary's period does", () => {
    expect((["7d", "28d", "90d", "6m", "12m"] as const).map((w) => windowFrom(w, TODAY))).toEqual(["2026-12-18", "2026-11-27", "2026-09-26", "2026-06-25", "2025-12-25"])
  })

  it("splits PIC under supervision by the captain's signature, the unsigned by captain", () => {
    const u = (o: Partial<FlightLog>) => flight({ sicTime: "00:00", picusTime: "02:00", ...o })
    const sig = (signerRole: string) => ({ strokes: [], signerRole }) as unknown as FlightLog["signature"]
    const e = run([
      u({ id: "ok", signature: sig("pic") }),
      u({ id: "own", signature: sig("sic"), picName: "Tan", picId: "7" }),
      u({ id: "a", picName: "Tan", picId: "7", date: "2026-12-02" }),
      u({ id: "b", picName: "Lee" }),
      u({ id: "c", picName: "Self" }),
    ])
    expect(e.supervised.certified).toBe(120)
    expect(e.supervised.unsigned).toBe(480)
    expect(e.supervised.groups.map((g) => [g.picName, g.minutes, g.flights.map((f) => f.id)])).toEqual([
      ["Tan", 240, ["a", "own"]],
      ["Lee", 120, ["b"]],
      ["", 120, ["c"]],
    ])
    expect(isCertified({ signature: undefined })).toBe(false)
  })

  it("counts under a signature what it was put to, and the rest as not signed", () => {
    const signed = (was: string, now: string) =>
      flight({ id: was, picName: "Tan", picId: "7", sicTime: "00:00", picusTime: now, signature: { strokes: [], signerRole: "pic", certified: { picusTime: was } } as unknown as FlightLog["signature"] })
    const e = run([signed("04:00", "06:00"), signed("02:00", "02:04"), signed("03:00", "02:30")])
    expect(e.supervised).toMatchObject({ certified: 240 + 124 + 150, unsigned: 120 })
    expect(e.supervised.groups.map((g) => [g.minutes, g.flights.map((f) => f.id)])).toEqual([[120, ["04:00"]]])
  })

  it("counts a flight kept as a total alone, and not one still to fly", () => {
    const bare = { outTime: "", inTime: "", offTime: "", onTime: "" }
    const e = run([flight({}), flight({ id: "paper", ...bare, blockTime: "01:30" }), flight({ id: "plan", ...bare, blockTime: "00:00" })])
    expect(e.total).toMatchObject({ hours: { block: 210 }, counts: { sectors: 2 } })
  })

  it("says how many flights an entry's dates already cover", () => {
    const fs = [flight({ date: "2026-01-01" }), flight({ date: "2026-01-02", aircraftType: "A21N" }), flight({ date: "2026-01-03" })]
    expect(overlapOf({ type: "", until: "2026-01-02" }, fs, typeOf)).toBe(2)
    expect(overlapOf({ type: "A20N", until: "2026-01-02" }, fs, typeOf)).toBe(1)
    expect(overlapOf({ type: "", until: "" }, fs, typeOf)).toBe(0)
  })
})

describe("hours typed off a paper logbook", () => {
  it.each([["3200", 192_000], ["3,200:30", 192_030], ["3200.5", 192_030], ["0:05", 5], ["", 0]])("%s", (text, min) => expect(parseHours(text)).toBe(min))
  it.each(["12:75", "12:5", "abc", "1:2:3", "-4"])("%s is not hours", (text) => expect(parseHours(text)).toBeNull())
  it("reads a stored list back, and drops what is not an entry", () => {
    expect(readBroughtForward([null, { type: "A320" }, { id: "x", type: "a320", hours: { block: 60, picTime: "9", junk: 4 }, counts: { sectors: -1 } }])).toEqual([
      { id: "x", type: "A320", until: "", hours: { block: 60 }, counts: {} },
    ])
    expect(readBroughtForward(undefined)).toEqual([])
  })
  it("shares the figures under the names the pilot's rules give them", () => {
    const text = experienceText(run([flight({ autolands: 1 })]), TODAY, "CAAS")
    expect(text).toContain("Total 2:00")
    expect(text).toContain("P2 2:00")
    expect(text).toContain("Landings 1 (1 night)")
    expect(text).toContain("A20N 2:00")
  })
})

describe("a captain's sectors still to sign", () => {
  const picus = (o: Partial<FlightLog>) => flight({ picId: "k", picName: "Kao Wen Fei", sicTime: "00:00", picusTime: "02:00", ...o })
  const captain = { personId: "k", name: "Kao Wen Fei" }

  it("is what was flown under them and not signed, newest first", () => {
    const g = unsignedWith(
      [
        picus({ id: "old", date: "2026-11-01" }),
        picus({ id: "new", date: "2026-12-23" }),
        picus({ id: "signed", signature: { signerRole: "pic" } as never }),
        picus({ id: "locked", isLocked: true }),
        picus({ id: "ahead", date: "2026-12-30", outTime: "", inTime: "", blockTime: "00:00" }),
        picus({ id: "gone", deletedAt: 5 }),
        picus({ id: "tracked", provisional: ["inTime"] } as never),
        picus({ id: "other", picId: "x" }),
        flight({ id: "pm", picId: "k", picName: "Kao Wen Fei" }),
      ],
      captain,
    )
    expect(g?.flights.map((f) => f.id)).toEqual(["new", "old"])
    expect(g?.minutes).toBe(240)
  })
  it("goes by name where a flight has no crew card, and is nothing when all is signed", () => {
    expect(unsignedWith([picus({ picId: "", picName: "KAO WEN FEI" })], captain)?.flights).toHaveLength(1)
    expect(unsignedWith([picus({ picId: "", picName: "" })], { personId: null, name: "" })).toBeNull()
    expect(unsignedWith([], captain)).toBeNull()
  })
})
