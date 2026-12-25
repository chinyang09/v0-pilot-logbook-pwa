/**
 * Everything stored is UTC (the owner, 25 Dec 2026), whatever clock a report
 * is printed in. The same days printed in UTC, in the base's clock and in each
 * station's own go through BOTH real parsers, and what comes out — each date
 * as well as each time — must be the same: a red-eye, a morning departure
 * whose UTC date is the day before, a half-hour zone, an early standby.
 */
import { describe, expect, it, vi } from "vitest"

const ZONES: Record<string, { tz: string; icao: string; latitude: number; longitude: number }> = {
  SIN: { tz: "Asia/Singapore", icao: "WSSS", latitude: 1.36, longitude: 103.99 },
  BKK: { tz: "Asia/Bangkok", icao: "VTBS", latitude: 13.69, longitude: 100.75 },
  CJB: { tz: "Asia/Kolkata", icao: "VOCB", latitude: 11.03, longitude: 77.04 },
  PEN: { tz: "Asia/Kuala_Lumpur", icao: "WMKP", latitude: 5.3, longitude: 100.28 },
}
const HOURS: Record<string, number> = { SIN: 8, BKK: 7, CJB: 5.5, PEN: 8 }
const SELF = { id: "self", name: "Lim Chin Yang", crewId: "9766", organization: "Scoot", roles: ["SIC"], isMe: true, createdAt: 0, syncStatus: "pending" as const }

const held = vi.hoisted(() => ({ flights: [] as unknown[] }))
vi.mock("@/lib/db", () => ({
  userDb: { flights: { toArray: vi.fn(async () => []) } },
  isLiveFlight: () => true,
  getAllFlights: vi.fn(async () => held.flights),
  getAirportByIata: vi.fn(async (iata: string) => ZONES[iata?.toUpperCase()] ?? null),
  getAirportTimeInfo: vi.fn((tz: string) => ({ offset: HOURS[Object.keys(ZONES).find((k) => ZONES[k].tz === tz) ?? "SIN"] })),
  getAllPersonnel: vi.fn(async () => []),
  getCurrentUserPersonnel: vi.fn(async () => SELF),
  getLoggingProfile: vi.fn(async () => SELF),
  getUserPreferences: vi.fn(async () => null),
  DEFAULT_IMPORT_DEFAULTS: { nonPicPfRole: "SIC" as const },
}))
vi.mock("../shared/airport-enricher", () => ({
  enrichAirportBatch: vi.fn(async () => ({ enriched: new Map(Object.entries(ZONES)), codeConflicts: [] })),
  codeConflictMessage: () => "",
}))
vi.mock("../shared/aircraft-enricher", () => ({
  enrichAircraftBatch: vi.fn(async () => ({ enriched: new Map(), failedRegs: [], stats: { localHits: 0, serverBatchHits: 0, fr24Hits: 0, failed: 0 } })),
}))

import { extractCsvRows } from "../extractors/csv.extractor"
import { parseLogbookV2 } from "../logbook-parser-v2"
import { parseScheduleCSV } from "../schedule-parser"

type Frame = "UTC" | "Local Base" | "Local Station"
const FRAMES: Frame[] = ["UTC", "Local Base", "Local Station"]

/** number, from, OUT, to, IN (both instants) */
const FLIGHTS: [string, string, string, string, string][] = [
  ["602", "SIN", "2026-04-02T04:49Z", "BKK", "2026-04-02T07:22Z"],
  ["603", "BKK", "2026-04-02T08:24Z", "SIN", "2026-04-02T10:56Z"],
  ["540", "SIN", "2026-04-03T13:02Z", "CJB", "2026-04-03T17:13Z"],
  ["541", "CJB", "2026-04-03T18:20Z", "SIN", "2026-04-03T22:31Z"],
  // 0710 in Singapore on the 7th: the 6th in UTC, and on blocks on the 7th.
  ["420", "SIN", "2026-04-06T23:10Z", "PEN", "2026-04-07T00:31Z"],
]
const offsetIn = (frame: Frame, at: string) => (frame === "UTC" ? 0 : frame === "Local Base" ? 8 : HOURS[at])
const wall = (instant: string, hours: number) => new Date(Date.parse(instant) + hours * 3_600_000).toISOString()
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const utc = (instant: string) => instant.slice(11, 16)

const stored = FLIGHTS.map(([, dep, out, arr, inn]) => [out.slice(0, 10), dep, utc(out), arr, utc(inn)])

function schedule(frame: Frame) {
  const rows = FLIGHTS.map(([n, dep, out, arr, inn]) => {
    const o = wall(out, offsetIn(frame, dep))
    const i = wall(inn, offsetIn(frame, arr))
    const next = i.slice(0, 10) > o.slice(0, 10) ? "⁺¹" : ""
    const report = wall(new Date(Date.parse(out) - 3_600_000).toISOString(), offsetIn(frame, dep)).slice(11, 16)
    return `${dmy(o)} Thu,${n} [320],${dep} - ${arr},${report},A${o.slice(11, 16)} - A${i.slice(11, 16)}${next},,,FO - 9766 - Lim Chin Yang`
  })
  // 0600–1800 at home on the 9th.
  const from = wall("2026-04-08T22:00Z", frame === "UTC" ? 0 : 8)
  const to = wall("2026-04-09T10:00Z", frame === "UTC" ? 0 : 8)
  rows.push(`${dmy(from)} Thu,SBYC,Standby,${from.slice(11, 16)} - ${to.slice(11, 16)},,,,`)
  const rawText = [
    `Scoot Pte Ltd Personal Crew Schedule Report 01/04/2026 - 30/04/2026 (All times in ${frame})`,
    "9766 Lim Chin Yang SIN-FO-32N",
    "Schedule Details",
    "Date,Duties,Details,Report times,Actual times/Delays,Debrief times,Indicators,Crew",
    ...rows,
    '"Generated on  May 09, 2026 02:48"',
  ].join("\n")
  return { format: "csv" as const, reportType: "schedule" as const, rows: extractCsvRows(rawText).rows, rawText, fileName: "s.csv" }
}

function logbook(frame: Frame, says = "") {
  const rows = FLIGHTS.map(([, dep, out, arr, inn]) => {
    const o = wall(out, offsetIn(frame, dep))
    const i = wall(inn, offsetIn(frame, arr))
    const block = new Date(Date.parse(inn) - Date.parse(out)).toISOString().slice(11, 16)
    const d = `${o.slice(8, 10)}/${o.slice(5, 7)}/${o.slice(2, 4)}`
    return `${d},${dep},${o.slice(11, 16)},${arr},${i.slice(11, 16)},32N,9V-TNA,${block},Yu Shuqing,1,0,1,0,,,,,`
  })
  const rawText = [`Crew Logbook Report 01/04/2026 - 30/04/2026 ${says}`, "Date,Airport,Time,Airport,Time,Type,Reg,Time,Name,,,,,,,,,", ...rows, '"Generated on  May 09, 2026 02:48"'].join("\n")
  return { format: "csv" as const, reportType: "logbook" as const, rows: extractCsvRows(rawText).rows, rawText, fileName: "l.csv" }
}

describe("a schedule report in any clock is stored in UTC", () => {
  for (const frame of FRAMES) {
    it(frame, async () => {
      const plan = await parseScheduleCSV(schedule(frame))
      expect(plan.errors).toEqual([])
      const sectors = plan.operations.flatMap((o) => ("sector" in o && o.sector ? [o.sector] : []))
      expect(sectors.map((s) => [s.date, s.departureIata, s.actualOut, s.arrivalIata, s.actualIn])).toEqual(stored)
      expect(sectors.map((s) => s.reportTime)).toEqual(["03:49", "07:24", "12:02", "17:20", "22:10"])
      expect(plan.groundDuties.map((d) => [d.date, d.dutyCode, d.startTime, d.endTime])).toEqual([["2026-04-08", "SBYC", "22:00", "10:00"]])
    })
  }
})

describe("a crew logbook report in any clock is stored in UTC", () => {
  const read = async (doc: ReturnType<typeof logbook>) => {
    const plan = await parseLogbookV2(doc)
    expect(plan.errors).toEqual([])
    return { times: plan.sectors.map((s) => [s.date, s.departureIata, s.outTime, s.arrivalIata, s.inTime]), said: plan.warnings.map((w) => w.message) }
  }

  it("in UTC, as the company issues it: untouched, nothing said", async () => {
    expect(await read(logbook("UTC"))).toEqual({ times: stored, said: [] })
  })

  it("in station time, known by its block times", async () => {
    const { times, said } = await read(logbook("Local Station"))
    expect(times).toEqual(stored)
    expect(said).toEqual([expect.stringContaining("in local time at each airport, not UTC, and were converted")])
  })

  it("in the base's clock, known by the flights already logged", async () => {
    held.flights = FLIGHTS.map(([, dep, out, arr]) => ({ date: out.slice(0, 10), outTime: utc(out), departureIata: dep, arrivalIata: arr }))
    const { times, said } = await read(logbook("Local Base"))
    held.flights = []
    expect(times).toEqual(stored)
    expect(said).toEqual([expect.stringContaining("in Singapore time, not UTC, and were converted")])
  })

  it("in the clock it states", async () => {
    expect((await read(logbook("Local Base", "(All times in Local Base)"))).times).toEqual(stored)
  })
})
