import { describe, expect, it } from "vitest"
import { expiredBriefings, type KeptBriefing } from "@/lib/briefing/retention"

const at = (iso: string) => Date.parse(`${iso}T06:00:00Z`)
const brief = (date: string, dep: string, arr: string, imported = date): KeptBriefing => ({
  id: `${date}:${dep}-${arr}`, date, dep, arr, importedAt: at(imported),
})
const NOW = at("2027-04-01")

describe("how long a briefing is kept", () => {
  it("keeps 90 days, and the newest on each route however old", () => {
    const rows = [
      brief("2026-11-23", "WSSS", "WADD"),
      brief("2026-12-20", "WSSS", "WADD"),
      brief("2026-12-20", "WADD", "WSSS"), // the way back is a route of its own
      brief("2027-01-20", "WSSS", "WIII"),
      brief("2027-03-20", "WSSS", "WIII"),
    ]
    expect(expiredBriefings(rows, NOW)).toEqual(["2026-11-23:WSSS-WADD"])
  })

  it("never takes away a PDF just brought in to be read back", () => {
    const rows = [brief("2026-10-01", "WSSS", "VTCC", "2027-03-30"), brief("2027-03-01", "WSSS", "VTCC")]
    expect(expiredBriefings(rows, NOW)).toEqual([])
  })

  it("keeps a row whose date it cannot read", () => {
    expect(expiredBriefings([{ ...brief("", "WSSS", "VTCC"), importedAt: 0 }, brief("2027-03-01", "WSSS", "VTCC")], NOW)).toEqual([])
  })
})
