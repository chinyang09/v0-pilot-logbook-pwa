/**
 * Where one duty ends and the next begins: eight hours on the ground, not the
 * ten of a minimum rest — or a rest cut short is never seen as one.
 */
import { describe, expect, it, vi } from "vitest"
import type { FlightLog } from "@/types/entities/flight.types"
import { buildDutyTimeline } from "../duty-timeline"
import { runFDPPipeline } from "../fdp-pipeline"
import { rosterFindings } from "../roster-findings"

vi.mock("@/lib/db", () => ({}))

const leg = (n: number, date: string, from: string, to: string, out: string, inn: string, over: Partial<FlightLog> = {}) =>
  ({
    id: `f${n}`, date, flightNumber: `TR${n}`, departureIcao: from, arrivalIcao: to, departureTimezone: 8, arrivalTimezone: 8,
    scheduledOut: out, scheduledIn: inn, outTime: out, offTime: "", onTime: "", inTime: inn, entryType: "flight", isSimulator: false, blockTime: "01:05", ...over,
  }) as unknown as FlightLog

const read = (flights: FlightLog[], now: string) => {
  const nowMs = Date.parse(now)
  const run = runFDPPipeline(flights, [], new Map(), nowMs)
  const blocks = buildDutyTimeline(run.allDutyPeriods, new Map(flights.map((f) => [f.id, f])))
  const findings = rosterFindings({ blocks, exceedances: run.forecast.exceedances, currencies: [], nowMs, duration: (m) => `${Math.floor(m / 60)}:${String(Math.round(m) % 60).padStart(2, "0")}` })
  return { blocks, findings }
}

// Three hours late home, on blocks at 1500Z; the next report stands at 0030Z.
const late = [
  leg(1, "2027-01-14", "WSSS", "WMKK", "07:00", "08:05", { outTime: "10:00", inTime: "11:05" }),
  leg(2, "2027-01-14", "WMKK", "WSSS", "09:00", "10:05", { outTime: "13:55", inTime: "15:00" }),
  leg(3, "2027-01-15", "WSSS", "WMKK", "01:30", "02:35", { outTime: "01:31", inTime: "02:34" }),
  leg(4, "2027-01-15", "WMKK", "WSSS", "03:30", "04:35", { outTime: "03:31", inTime: "04:34" }),
]

describe("a duty ends at eight hours on the ground", () => {
  it("says a rest cut to 8:00 is short, and leaves two duties", () => {
    const { blocks, findings } = read(late, "2027-01-15T06:00:00Z")
    expect(blocks.map((b) => [b.sectors.length, b.fdpMinutes])).toEqual([[2, 9 * 60], [2, 4 * 60 + 4]])
    const rest = blocks[1].restBefore
    expect([rest?.minutes, rest?.compliant]).toEqual([8 * 60, false])
    expect(findings.map((f) => f.text).join()).toMatch(/[Rr]est/)
  })

  it("keeps a long turn round, and an overnight one, in one duty", () => {
    const turn = [
      leg(1, "2027-01-14", "WSSS", "WMKK", "14:00", "15:05"),
      leg(2, "2027-01-14", "WMKK", "WSSS", "22:30", "23:35"),
    ]
    expect(read(turn, "2027-01-15T06:00:00Z").blocks).toHaveLength(1)
    const overnight = [leg(1, "2027-01-14", "WSSS", "VOTV", "18:00", "22:30"), leg(2, "2027-01-15", "VOTV", "WSSS", "00:10", "04:30")]
    expect(read(overnight, "2027-01-15T06:00:00Z").blocks).toHaveLength(1)
  })

  it("never makes one duty of more than a day", () => {
    const day = [
      leg(1, "2027-01-14", "WSSS", "ZGHA", "04:00", "08:30"),
      leg(2, "2027-01-14", "ZGHA", "WSSS", "09:30", "14:00"),
      leg(3, "2027-01-14", "WSSS", "ZGHA", "21:50", "02:20"),
      leg(4, "2027-01-15", "ZGHA", "WSSS", "03:20", "07:50"),
    ]
    const { blocks } = read(day, "2027-01-15T12:00:00Z")
    expect(blocks.length).toBeGreaterThan(1)
    expect(blocks.every((b) => b.dutyMinutes < 1440)).toBe(true)
    expect(new Date(blocks[blocks.length - 1].endMs).toISOString()).toBe("2027-01-15T08:20:00.000Z")
  })
})
