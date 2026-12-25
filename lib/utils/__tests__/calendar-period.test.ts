import { describe, expect, it } from "vitest"
import { previousMonth, resolveSpan, spanChoices, spanShort } from "../calendar-period"

describe("a calendar month or year as a period", () => {
  it("runs to today while it is running, and to its last day once it is over", () => {
    expect(resolveSpan("2026-12", "2026-12-25")).toEqual({ fromIso: "2026-12-01", toIso: "2026-12-25", label: "December 2026 so far" })
    expect(resolveSpan("2026-12", "2026-12-31")).toEqual({ fromIso: "2026-12-01", toIso: "2026-12-31", label: "December 2026" })
    expect(resolveSpan("2026-12", "2027-01-03")).toMatchObject({ toIso: "2026-12-31", label: "December 2026" })
    expect(resolveSpan("2026", "2026-12-25")).toMatchObject({ fromIso: "2026-01-01", toIso: "2026-12-25", label: "2026 so far" })
    expect(resolveSpan("2026", "2027-01-01")).toMatchObject({ toIso: "2026-12-31", label: "2026" })
  })
  it("knows a leap February", () => {
    expect(resolveSpan("2028-02", "2028-06-01").toIso).toBe("2028-02-29")
    expect(resolveSpan("2027-02", "2028-06-01").toIso).toBe("2027-02-28")
  })
  it("offers last month and last year across New Year", () => {
    expect(spanChoices("2027-01-01").map((c) => [spanShort(c.span), c.hint])).toEqual([
      ["Jan 27", "This month"],
      ["Dec 26", "Last month"],
      ["2027", "This year"],
      ["2026", "Last year"],
    ])
    expect(previousMonth("2026-12")).toBe("2026-11")
  })
})
