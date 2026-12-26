import { describe, expect, it } from "vitest"
import { compareWithCompany, correctionsText, differenceText, type CompanyFlight, type LogbookRead } from "../logbook-compare"
import type { FlightLog } from "@/types/entities/flight.types"

const row = (date: string, dep: string, out: string, arr: string, inn: string, counts: [number, number, number, number]): CompanyFlight => ({
  date, dep, arr, out, in: inn, block: "02:00", dayTakeoffs: counts[0], nightTakeoffs: counts[1], dayLandings: counts[2], nightLandings: counts[3],
})
const mine = (c: CompanyFlight, over: Partial<FlightLog> = {}): FlightLog =>
  ({ id: `${c.date}${c.out}`, date: c.date, flightNumber: "TR1", departureIata: c.dep, arrivalIata: c.arr, outTime: c.out, inTime: c.in, blockTime: c.block, entryType: "flight", pilotFlying: c.dayTakeoffs + c.nightTakeoffs + c.dayLandings + c.nightLandings > 0, dayTakeoffs: c.dayTakeoffs, nightTakeoffs: c.nightTakeoffs, dayLandings: c.dayLandings, nightLandings: c.nightLandings, ...over }) as FlightLog
const read = (flights: CompanyFlight[]): LogbookRead => ({ generatedAt: Date.parse("2026-12-26T18:28:00Z"), importedAt: 0, range: { start: "2025-05-01", end: "2027-01-31" }, flights })

const night = row("2025-07-02", "CJB", "18:19", "SIN", "23:02", [1, 0, 1, 0])
const half = row("2025-07-22", "BKI", "04:57", "SIN", "07:29", [1, 0, 0, 0])
const pm = row("2026-07-10", "SIN", "00:18", "SUB", "02:28", [0, 0, 0, 0])

describe("the company's logbook against the pilot's", () => {
  it("each kind of difference, and nothing where they agree", () => {
    const same = row("2025-08-01", "SIN", "08:40", "KUL", "09:47", [0, 0, 0, 0])
    const c = compareWithCompany(read([night, half, pm, same]), [
      mine(night, { dayTakeoffs: 0, nightTakeoffs: 1 }),
      mine(half, { dayLandings: 1 }),
      mine(pm, { pilotFlying: true, dayTakeoffs: 1, dayLandings: 1 }),
      mine(same, { inTime: "09:49" }),
    ])
    expect(c.dayNight.map((d) => differenceText(d))).toEqual([["Landing Day, company none"], ["Takeoff Night, company Day"]])
    // Who flew is said once, not again as a takeoff and a landing.
    expect(c.flew.map((d) => differenceText(d))).toEqual([["You PF, company PM"]])
    expect(c.times.map((d) => differenceText(d))).toEqual([["In 09:49Z, company 09:47Z"]])
    expect([c.onlyCompany, c.onlyMine]).toEqual([[], []])
    expect(c.totals.company).toMatchObject({ flights: 4, blockMinutes: 480, dayTakeoffs: 2, nightTakeoffs: 0 })
    expect(c.totals.mine).toMatchObject({ dayTakeoffs: 2, nightTakeoffs: 1 })
  })
  it("a route flown twice a day pairs by its times; one missing on either side is said", () => {
    const am = row("2025-06-21", "SIN", "03:19", "PEN", "04:40", [0, 0, 0, 0])
    const later = row("2025-06-21", "SIN", "08:43", "PEN", "10:01", [1, 0, 1, 0])
    const c = compareWithCompany(read([am, later]), [mine(later), mine(row("2025-06-23", "SIN", "20:53", "KUL", "21:48", [0, 0, 0, 0]))])
    expect(c.onlyCompany).toEqual([am])
    expect(c.onlyMine.map((f) => f.date)).toEqual(["2025-06-23"])
    expect(c.dayNight).toEqual([])
  })
  it("says nothing of a flight still in the air when the report was made, or of a simulator", () => {
    const tonight = row("2026-12-26", "SIN", "17:00", "SGN", "19:05", [0, 0, 0, 0])
    expect(compareWithCompany(read([]), [mine(tonight), mine(night, { entryType: "simulator" })]).onlyMine).toEqual([])
  })
  it("the message for crew records, oldest first", () => {
    const c = compareWithCompany(read([half, night]), [mine(night, { dayTakeoffs: 0, nightTakeoffs: 1 }), mine(half, { dayLandings: 1 })])
    expect(correctionsText(c.dayNight, (d) => `${d.company.dep}-${d.company.arr}`, (d) => d).split("\n").slice(2)).toEqual([
      "2025-07-02 TR1 CJB-SIN 18:19-23:02: takeoff night (recorded day)",
      "2025-07-22 TR1 BKI-SIN 04:57-07:29: landing day (not recorded)",
    ])
  })
})
