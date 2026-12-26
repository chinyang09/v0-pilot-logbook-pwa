import { describe, expect, it } from "vitest"
import { currencyFindings, currencyLapses, lapseOf } from "../currency-lapses"
import type { DutyBlock } from "../duty-timeline"
import type { Currency } from "@/types/entities/roster.types"

const cur = (o: Partial<Currency>): Currency =>
  ({ id: "med", code: "MED", description: "Medical", expiryDate: "2026-11-21", warningDays: 30, criticalDays: 7, autoUpdate: false, createdAt: 0, syncStatus: "synced", ...o }) as Currency

const block = (id: string, startIso: string, sector: Record<string, unknown> = {}): DutyBlock =>
  ({
    id,
    kind: "flight",
    startMs: Date.parse(startIso),
    endMs: Date.parse(startIso) + 6 * 3_600_000,
    route: "WSSS-WIII-WSSS",
    sectors: [{ id: `${id}-s`, flightNumber: `TR${id}`, positioning: false, simulator: false, ...sector }],
  }) as unknown as DutyBlock

describe("currencies on the FDP page", () => {
  it("lapses at 00:00 Singapore the day after the last valid day", () => {
    expect(new Date(lapseOf("2026-11-21")!).toISOString()).toBe("2026-11-21T16:00:00.000Z")
  })

  const now = Date.parse("2026-11-18T10:00:00Z")

  it("flags the first duty that flies on an expired document — and only that one", () => {
    const blocks = [block("274", "2026-11-18T22:55:00Z"), block("438", "2026-11-22T21:30:00Z"), block("552", "2026-11-25T00:00:00Z")]
    expect(currencyFindings([cur({})], blocks, now)).toEqual([
      { key: "cur-med", atMs: Date.parse("2026-11-22T21:30:00Z"), severity: "violation", text: "TR438 after Medical expires", source: "Valid to 21 Nov" },
    ])
  })

  it("leaves a duty on the last valid day alone, and a simulator session — it may be the renewal", () => {
    const blocks = [block("274", "2026-11-21T15:00:00Z"), block("sim", "2026-11-23T00:00:00Z", { simulator: true })]
    expect(currencyFindings([cur({})], blocks, now)).toEqual([
      { key: "cur-med", atMs: Date.parse("2026-11-21T04:00:00Z"), severity: "caution", text: "Medical expires", source: "Last valid day" },
    ])
  })

  it("flags a duty begun on the last valid day that lands after midnight at home, and one down before it not", () => {
    const ms = Date.parse
    const red = block("125", "2026-11-21T09:15:00Z", { outMs: ms("2026-11-21T15:05:00Z"), inMs: ms("2026-11-21T20:50:00Z") })
    expect(currencyFindings([cur({})], [red], now)[0]).toMatchObject({ severity: "violation", text: "TR125 lands after Medical expires" })
    const down = block("279", "2026-11-21T09:15:00Z", { outMs: ms("2026-11-21T13:10:00Z"), inMs: ms("2026-11-21T15:10:00Z") })
    expect(currencyFindings([cur({})], [down], now)[0]).toMatchObject({ severity: "caution", text: "Medical expires" })
  })

  it("says nothing of a document outside its warning window, or binned", () => {
    expect(currencyFindings([cur({ expiryDate: "2027-06-01" }), cur({ id: "x", deletedAt: 1 })], [], now)).toEqual([])
  })

  it("lists the lapses soonest first", () => {
    expect(currencyLapses([cur({ id: "a", expiryDate: "2027-01-01" }), cur({ id: "b" })]).map((l) => l.id)).toEqual(["b", "a"])
  })

  it("flags the chart with the code only where the name would be cut", () => {
    const short = (o: Partial<Currency>) => currencyLapses([cur(o)])[0].short
    expect(short({})).toBe("Medical")
    expect(short({ code: "DG", description: "Dangerous Goods" })).toBe("DG")
    expect(short({ code: "CUSTOM", description: "Dangerous Goods" })).toBe("Dangerous Goods")
    expect(short({ code: "", description: "Dangerous Goods" })).toBe("Dangerous Goods")
  })
})
