/**
 * The crew logbook report as the company prints it (27 Dec 2026, the owner's own
 * of nineteen months): whose it is, what its last line adds up to, a push-back
 * and return listed as a flight, and day or night asked of the wheels.
 */
import { describe, expect, it, vi } from "vitest"

const AT: Record<string, { iata: string; tz: string; icao: string; latitude: number; longitude: number }> = {
  SIN: { iata: "SIN", tz: "Asia/Singapore", icao: "WSSS", latitude: 1.36, longitude: 103.99 },
  SGN: { iata: "SGN", tz: "Asia/Ho_Chi_Minh", icao: "VVTS", latitude: 10.82, longitude: 106.65 },
  BKK: { iata: "BKK", tz: "Asia/Bangkok", icao: "VTBS", latitude: 13.69, longitude: 100.75 },
}
const SELF = { id: "self", name: "Lim Chin Yang", crewId: "9766", isMe: true, createdAt: 0, syncStatus: "pending" as const }
const held = vi.hoisted(() => ({ flights: [] as unknown[] }))
vi.mock("@/lib/db", () => ({
  getAllFlights: vi.fn(async () => held.flights),
  getAirportTimeInfo: vi.fn((tz: string) => ({ offset: tz === "Asia/Singapore" ? 8 : 7 })),
  getAllPersonnel: vi.fn(async () => []),
  getCurrentUserPersonnel: vi.fn(async () => SELF),
}))
vi.mock("../shared/airport-enricher", () => ({
  enrichAirportBatch: vi.fn(async () => ({ enriched: new Map(Object.entries(AT)), codeConflicts: [] })),
  codeConflictMessage: () => "",
}))
vi.mock("../shared/aircraft-enricher", () => ({
  enrichAircraftBatch: vi.fn(async () => ({ enriched: new Map(), failedRegs: [], stats: { localHits: 0, serverBatchHits: 0, fr24Hits: 0, failed: 0 } })),
}))

import { logbookSectorToParsedSector } from "../cross-hydrate"
import { extractCsvRows } from "../extractors/csv.extractor"
import { parseLogbookV2 } from "../logbook-parser-v2"
import { notYours, reportSubjects } from "../shared/report-subject"
import { reconcileRoster } from "@/lib/utils/roster/reconciler"
import type { FlightLog } from "@/types/entities/flight.types"

const doc = (rows: string[], { crew = "9766 Lim Chin Yang (SIN-318-FO)", totals = "" } = {}) => {
  const rawText = ["Scoot Pte Ltd", ",,,,,,,,01/08/2025 - 31/10/2026", "Date,Airport,Time,Airport,Time,Type,Reg.,Flt time,Name PIC,Day,Night,Day,Night,PIC,Co-Plt,Instr,Time,Type", `${crew},,,,,,,,,,,,,,,,,`, ...rows, ...(totals ? [totals] : []), "Generated on Dec 27, 2026 02:28"].join("\n")
  return { format: "csv" as const, reportType: "logbook" as const, rows: extractCsvRows(rawText).rows, rawText, fileName: "l.csv" }
}
const DUSK = "06/08/25,SGN,11:33,SIN,13:34,32Q,9VNCB,02:01,Ching Rong Zheng Aar,,1,,1,,02:01,,,"
const RAMP = "06/10/26,BKK,13:39,BKK,14:02,32N,9VTNE,00:23,A Captain,,,,,,00:23,,,"

describe("whose report it is", () => {
  it("is read off both reports' own lines", () => {
    expect(reportSubjects([{ raw: "9766 Lim Chin Yang (SIN-318-FO),,,," }, { raw: "9766 Lim Chin Yang (SIN-318-FO),,,," }])).toEqual([
      { crewId: "9766", name: "Lim Chin Yang", base: "SIN", role: "FO", aircraftType: "318" },
    ])
    expect(reportSubjects([{ raw: "9766 Lim Chin Yang SIN-FO-32N" }])[0]).toMatchObject({ crewId: "9766", base: "SIN", role: "FO", aircraftType: "32N" })
  })
  it("a colleague's is refused, an id nobody knows is not", async () => {
    const plan = await parseLogbookV2(doc([DUSK], { crew: "1234 Somebody Else (SIN-32N-FO)" }))
    expect(plan.errors[0].message).toContain("belongs to crew 1234 (Somebody Else)")
    expect(plan.sectors).toEqual([])
    expect(notYours({ crewId: "1234", name: "" }, "")).toBeNull()
  })
})

describe("its own totals", () => {
  const totals = (block: string) => `Totals :,,,,,,,${block},,0,1,0,1,,${block},,04:00,`
  const sim = "13/10/26,SIN,02:30,SIN,06:30,318,,,,,,,,,,,04:00,EBTO"
  it("agree with the rows read, and are said when they do not", async () => {
    const ok = await parseLogbookV2(doc([DUSK, sim], { totals: totals("02:01") }))
    expect(ok.printedTotals).toMatchObject({ blockMinutes: 121, nightTakeoffs: 1, nightLandings: 1, simMinutes: 240 })
    expect(ok.warnings).toEqual([])
    const short = await parseLogbookV2(doc([DUSK, sim], { totals: totals("04:07") }))
    expect(short.warnings.map((w) => w.message)).toEqual(["The report totals 4:07 block and the rows read come to 2:01. Some may be missing."])
  })
})

describe("day or night", () => {
  it("is asked of the wheels: off blocks before dusk, airborne after it, as the company had it", async () => {
    const { sectors } = await parseLogbookV2(doc([DUSK]))
    expect(sectors[0]).toMatchObject({ nightTakeoffs: 1, toLdgContext: { offUtc: "11:48", onUtc: "13:28", depSunStatus: "night" } })
    expect(sectors[0].suggestedDayTakeoffs).toBeUndefined()
  })
  it("and of the flight's own OFF where it has one", async () => {
    const { sectors } = await parseLogbookV2(doc([DUSK]))
    const flight = { id: "f", date: "2025-08-06", flightNumber: "TR303", departureIata: "SGN", arrivalIata: "SIN", departureIcao: "VVTS", arrivalIcao: "WSSS", outTime: "11:33", offTime: "11:35", onTime: "13:28", inTime: "13:34", blockTime: "02:01", aircraftReg: "9V-NCB", aircraftType: "A21N", pilotFlying: true, pilotRole: "SIC", dayTakeoffs: 1, nightTakeoffs: 0, dayLandings: 0, nightLandings: 1, picName: "Ching Rong Zheng Aaron", manualOverrides: {} } as unknown as FlightLog
    const ops = reconcileRoster({ sectors: sectors.map(logbookSectorToParsedSector), existingFlights: [flight], csvDateRange: { start: "2025-08-01", end: "2026-10-31" }, reportGeneratedAt: Date.now(), useLegacyUpdateConflict: false } as never)
    // Airborne at 1135, before dusk at 1141: the pilot's day takeoff stands, the company's night is not proposed.
    expect(ops[0].kind).toBe("skip_identical")
  })
})

describe("a return to ramp", () => {
  it("is numbered off the flight that then went, not logged as a flight of 23 minutes", async () => {
    const { sectors } = await parseLogbookV2(doc([RAMP]))
    const went = { id: "f", date: "2026-10-06", flightNumber: "TR627", departureIata: "BKK", arrivalIata: "SIN", outTime: "14:29", inTime: "17:01" } as unknown as FlightLog
    const ops = reconcileRoster({ sectors: sectors.map(logbookSectorToParsedSector), existingFlights: [went], csvDateRange: { start: "2026-10-06", end: "2026-10-06" }, useLegacyUpdateConflict: false } as never)
    expect(ops.find((o) => o.kind === "create")).toMatchObject({ sector: { flightNumber: "TR627R" } })
  })
})

describe("an aeroplane nothing on the device can look up", () => {
  it("is the one the logbook has, else as it is painted", async () => {
    held.flights = [{ date: "2026-01-01", aircraftReg: "9V-NCB", aircraftType: "A21N", departureIata: "SIN", arrivalIata: "SGN", outTime: "01:00" }]
    const { sectors } = await parseLogbookV2(doc([DUSK, RAMP]))
    held.flights = []
    expect(sectors.map((s) => [s.aircraftReg, s.aircraftType])).toEqual([["9V-NCB", "A21N"], ["9V-TNE", "A20N"]])
  })
})
