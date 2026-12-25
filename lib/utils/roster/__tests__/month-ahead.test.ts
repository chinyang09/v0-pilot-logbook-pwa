/**
 * What a new roster comes to, off duties the REAL pipeline builds from
 * scheduled rows — months are home's, though everything stored is UTC.
 */
import { describe, expect, it } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import type { Currency, ScheduleEntry } from "@/types/entities/roster.types"
import { buildDutyTimeline } from "../duty-timeline"
import { runFDPPipeline } from "../fdp-pipeline"
import { homeMonthOf, isOvernight, monthsAhead } from "../month-ahead"
import { rosterFindings } from "../roster-findings"

const NOW = Date.parse("2026-12-25T04:00:00Z")
const leg = (date: string, n: number, from: string, to: string, out: string, inn: string, over: Partial<FlightLog> = {}) =>
  ({
    id: `${date}-${n}`, date, flightNumber: `TR${n}`, departureIcao: from, arrivalIcao: to, departureTimezone: 8, arrivalTimezone: 8,
    scheduledOut: out, scheduledIn: inn, outTime: "", offTime: "", onTime: "", inTime: "", entryType: "flight", isSimulator: false, blockTime: "00:00",
    picId: "wong", picName: "Wong Seng Loong", sicName: "Self", ...over,
  }) as unknown as FlightLog
const day = (date: string, dutyType: string, over: Partial<ScheduleEntry> = {}) =>
  ({ id: `${date}${dutyType}`, date, dutyType, timeReference: "UTC", sectors: [], crew: [], ...over }) as unknown as ScheduleEntry
const people = [{ id: "wong", name: "Wong Seng Loong", isMe: false }, { id: "thien", name: "Thien Philip", isMe: false }]

const flown = [
  leg("2026-12-20", 700, "WSSS", "WMKK", "02:00", "03:05", { outTime: "02:01", inTime: "03:04", blockTime: "01:03" }),
  leg("2026-12-20", 701, "WMKK", "WSSS", "04:00", "05:05", { outTime: "04:01", inTime: "05:04", blockTime: "01:03" }),
]
const ahead = [
  leg("2026-12-28", 700, "WSSS", "WMKK", "02:00", "03:05"),
  leg("2026-12-28", 701, "WMKK", "WSSS", "04:00", "05:05"),
  // Reports at 0630 on 1 January at home: 2230Z on 31 December.
  leg("2026-12-31", 510, "WSSS", "RPLC", "23:30", "03:10", { picId: "thien", picName: "Thien Philip" }),
  leg("2027-01-01", 511, "RPLC", "WSSS", "04:00", "07:40", { picId: "thien", picName: "Thien Philip" }),
  leg("2027-01-15", 882, "WSSS", "ROAH", "00:00", "05:00"),
  leg("2027-01-16", 883, "ROAH", "WSSS", "06:00", "11:10"),
]
const entries = [
  day("2026-12-26", "off"), day("2027-01-03", "off"), day("2027-01-04", "off"), day("2027-01-05", "leave"), day("2027-01-05", "off"),
  day("2026-12-10", "off"), day("2027-01-20", "standby", { reportTime: "22:00", debriefTime: "10:00" }),
]

function read(flights = [...flown, ...ahead], rows = entries, currencies: Currency[] = []) {
  const run = runFDPPipeline(flights, rows, new Map(), NOW)
  const blocks = buildDutyTimeline(run.allDutyPeriods, new Map(flights.map((f) => [f.id, f])))
  return {
    months: monthsAhead({ flights, entries: rows, blocks, personnel: people, nowMs: NOW }),
    findings: rosterFindings({ blocks, exceedances: run.forecast.exceedances, currencies, nowMs: NOW, duration: (m) => `${Math.floor(m / 60)}:${String(Math.round(m) % 60).padStart(2, "0")}` }),
  }
}

describe("the months ahead", () => {
  it("a duty is an overnight one by the hours it is worked through, at home", () => {
    const at = (t: string) => Date.parse(`${t}:00Z`)
    // The owner's TR135, 0055 to 0820 at home: no take-off or landing in the window, and all of it worked.
    expect(isOvernight(at("2026-12-29T16:55"), at("2026-12-30T00:20"))).toBe(true)
    expect(isOvernight(at("2026-12-28T10:15"), at("2026-12-28T17:15"))).toBe(false) // home by 0115
    expect(isOvernight(at("2026-12-26T21:50"), at("2026-12-27T04:40"))).toBe(false) // from 0550
  })

  it("counts a duty in the month it reports in at home", () => {
    const { months } = read()
    expect(months.map((m) => [m.month, m.rest, m.duties, m.sectors, m.blockMinutes])).toEqual([
      ["2026-12", true, 1, 2, 130],
      ["2027-01", false, 3, 4, 3 * 60 + 40 + 3 * 60 + 40 + 5 * 60 + 5 * 60 + 10],
    ])
  })

  it("a Backup day and an Available Day are neither off nor a standby with hours", () => {
    const [m] = monthsAhead({ flights: [], entries: [day("2026-12-28", "standby"), day("2026-12-29", "ground", { dutyDescription: "Available Day" })], blocks: [], personnel: [], nowMs: Date.parse("2026-12-26T00:00:00Z") })
    expect([m.daysOff, m.standbys, m.backups, m.available]).toEqual([0, 0, 1, 1])
  })

  it("counts days off from today, a day with leave on it as leave, and standbys apart", () => {
    const { months } = read()
    expect(months.map((m) => [m.daysOff, m.leave, m.standbys])).toEqual([[1, 0, 0], [2, 1, 1]])
  })

  it("names the nights away, the early mornings, and what is new", () => {
    const [dec, jan] = read().months
    expect(jan.layovers).toEqual([{ at: "ROAH", day: "2027-01-15" }])
    expect(jan.early).toEqual({ count: 1, earliestMs: Date.parse("2026-12-31T22:30:00Z") })
    expect(jan.overnight).toEqual([])
    expect(jan.newPlaces).toEqual(["RPLC", "ROAH"])
    expect(jan.newCrew).toEqual(["Thien Philip"])
    expect([dec.newPlaces, dec.newCrew, dec.layovers, dec.early]).toEqual([[], [], [], null])
  })

  it("calls work through the small hours overnight, not an early report", () => {
    // Report 0055 at home on the 13th; report 2205 on the 20th, home at 0600; report 0500.
    const nights = [
      leg("2027-01-12", 508, "WSSS", "RPLC", "17:55", "21:35"), leg("2027-01-12", 509, "RPLC", "WSSS", "22:20", "01:50"),
      leg("2027-01-20", 134, "WSSS", "WADD", "15:05", "17:45"), leg("2027-01-20", 135, "WADD", "WSSS", "18:40", "21:20"),
      leg("2027-01-24", 700, "WSSS", "WMKK", "22:00", "23:05"), leg("2027-01-25", 701, "WMKK", "WSSS", "00:00", "01:05"),
    ]
    const [jan] = read(nights, []).months
    expect(jan.overnight).toEqual(["2027-01-13", "2027-01-20"])
    expect(jan.early).toEqual({ count: 1, earliestMs: Date.parse("2027-01-24T21:00:00Z") })
  })

  it("says nothing of a month holding days off alone, or with nothing ahead", () => {
    expect(read(flown, [day("2027-01-03", "off")]).months).toEqual([])
    expect(read(flown, []).months).toEqual([])
  })
})

describe("what is wrong with it", () => {
  it("is empty for a legal roster", () => {
    expect(read().findings).toEqual([])
  })

  it("finds a rest too short and a document gone by the flight", () => {
    // Debrief 1540Z, the next report 0200Z: 9:20 of rest.
    const tight = [leg("2027-01-10", 700, "WSSS", "WMKK", "13:00", "14:05"), leg("2027-01-10", 701, "WMKK", "WSSS", "14:20", "15:10"), leg("2027-01-11", 702, "WSSS", "WMKK", "03:00", "04:05"), leg("2027-01-11", 703, "WMKK", "WSSS", "05:00", "06:05")]
    const medical = { id: "m", code: "MEDIC", description: "Medical", expiryDate: "2027-01-14", warningDays: 30, criticalDays: 7 } as unknown as Currency
    const { findings } = read([...flown, ...ahead, ...tight], entries, [medical])
    expect(findings.map((f) => [f.source, f.severity, homeMonthOf(f.atMs)])).toEqual([
      ["Para 3", "violation", "2027-01"],
      ["Valid to 14 Jan", "violation", "2027-01"],
    ])
  })
})
