import { describe, expect, it } from "vitest"
import { isUntouchedSince } from "../untouched-record"

const created = {
  id: "f1",
  date: "2026-12-21",
  flightNumber: "",
  pilotRole: "SIC",
  remarks: "",
  approaches: [] as string[],
  endorsements: null as string | null,
  createdAt: 1,
  updatedAt: 1,
  syncStatus: "pending",
}

describe("isUntouchedSince", () => {
  it("is untouched when only the sync's stamps moved", () => {
    expect(isUntouchedSince(created, { ...created, updatedAt: 9, syncStatus: "synced", serverSeq: 4, mongoId: "m", lastSyncedAt: 9 })).toBe(true)
  })

  it("treats null, an empty list and a missing field as the same nothing", () => {
    const { approaches: _a, endorsements: _e, ...without } = created
    expect(isUntouchedSince(created, without)).toBe(true)
  })

  it("is touched by any typed field", () => {
    expect(isUntouchedSince(created, { ...created, flightNumber: "TR308" })).toBe(false)
  })

  it("is touched by a changed date alone", () => {
    expect(isUntouchedSince(created, { ...created, date: "2026-12-20" })).toBe(false)
  })
})
