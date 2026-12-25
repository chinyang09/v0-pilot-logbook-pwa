import { describe, expect, it } from "vitest"
import { discrepancyLine } from "@/lib/utils/roster/discrepancy-kinds"
import type { Discrepancy } from "@/types/entities/roster.types"

const d = (over: Partial<Discrepancy>) => ({ id: Math.random().toString(), type: "pilot_flying_mismatch", resolved: false, ...over }) as Discrepancy

describe("the Discrepancies row on Import & Export", () => {
  it("counts flights, not fields, and only a note asks for anything", () => {
    const held = [d({ flightLogId: "f1", holding: "logbook" }), d({ flightLogId: "f1", holding: "logbook" }), d({ flightLogId: "f2", holding: "schedule" })]
    expect(discrepancyLine(held, true)).toEqual({ text: "1 flight differs · 1 accepted", asks: false })
    expect(discrepancyLine([d({ type: "aircraft_mismatch" }), ...held], true)).toEqual({ text: "1 note to look at · 1 flight differs · 1 accepted", asks: true })
  })
  it("says a clean match only once a report has been read", () => {
    expect(discrepancyLine([], true).text).toBe("Your entries match every report")
    expect(discrepancyLine([], false).text).toBe("Where a report differs from your logbook")
  })
})
