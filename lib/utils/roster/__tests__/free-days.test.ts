import { describe, expect, it } from "vitest"
import type { ScheduleEntry } from "@/types/entities/roster.types"
import { freeDaysBefore } from "@/lib/utils/roster/free-days"

const e = (date: string, dutyType: string, deletedAt: number | null = null) => ({ id: date, date, dutyType, deletedAt }) as unknown as ScheduleEntry

describe("the days off before a document expires", () => {
  const roster = [
    ...["2026-12-19", "2026-12-25", "2026-12-26", "2027-01-05", "2027-01-11", "2027-01-31", "2027-02-01"].map((d) => e(d, "off")),
    ...["2027-01-06", "2027-01-07"].map((d) => e(d, "leave")),
    e("2027-01-12", "off", 1),
    e("2027-01-13", "standby"),
  ]
  it("runs days off and leave together, from tomorrow to the last valid day", () => {
    expect(freeDaysBefore(roster, "2026-12-25", "2027-01-31")).toEqual([
      { from: "2026-12-26", to: "2026-12-26", days: 1 },
      { from: "2027-01-05", to: "2027-01-07", days: 3 },
      { from: "2027-01-11", to: "2027-01-11", days: 1 },
      { from: "2027-01-31", to: "2027-01-31", days: 1 },
    ])
  })
  it("counts one day entered twice once", () => {
    expect(freeDaysBefore([e("2027-01-02", "off"), e("2027-01-02", "leave")], "2027-01-01", "2027-01-31")).toEqual([{ from: "2027-01-02", to: "2027-01-02", days: 1 }])
  })
})
