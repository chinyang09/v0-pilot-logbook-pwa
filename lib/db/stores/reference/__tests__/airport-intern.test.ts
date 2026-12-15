/**
 * The airport table is read whole into memory, and each row from IndexedDB is
 * a fresh copy of every string it holds. `internAirportStrings` points the
 * repeated fields at one copy. It must change NOTHING a reader can see: the
 * same rows, in the same order, every field equal to what it was.
 */

import { describe, it, expect, vi } from "vitest"

vi.mock("../../../reference-db", () => ({
  referenceDb: {
    airports: {},
    getMetadata: async () => undefined,
    setMetadata: async () => undefined,
  },
}))

import { internAirportStrings } from "../airports.store"

const row = (icao: string, tz: string, country: string, state: string, city: string) => ({
  icao,
  tz: tz.slice(0, 0) + tz, // a distinct string object, as a read from the table gives
  country,
  state,
  city,
  latitude: 1.35,
})

describe("internAirportStrings", () => {
  it("keeps every row and every value exactly as it was", () => {
    const rows = [
      row("WSSS", "Asia/Singapore", "SG", "", "Singapore"),
      row("WSSL", "Asia/Singapore", "SG", "", "Singapore"),
      row("VTBS", "Asia/Bangkok", "TH", "Samut Prakan", "Bangkok"),
      { icao: "XXXX", tz: undefined, country: 7 } as unknown as ReturnType<typeof row>,
    ]
    const before = JSON.parse(JSON.stringify(rows))
    const out = internAirportStrings(rows)
    expect(out).toBe(rows)
    expect(JSON.parse(JSON.stringify(out))).toEqual(before)
  })

  it("handles an empty table", () => {
    expect(internAirportStrings([])).toEqual([])
  })
})
