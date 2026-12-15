import { describe, expect, it } from "vitest"
import { keyNeedsRefresh } from "../refresh-keys"

const only = (...c: string[]) => new Set(c)

describe("keyNeedsRefresh", () => {
  it("re-reads every idb key when what changed is unknown", () => {
    for (const k of ["idb:flights", "idb:personnel", "idb:stats", "idb:airports"]) expect(keyNeedsRefresh(k, null)).toBe(true)
  })

  it("never touches a key outside idb:", () => {
    expect(keyNeedsRefresh("lookup:weather:WSSS", null)).toBe(false)
    expect(keyNeedsRefresh(["idb:flights"], only("flights"))).toBe(false)
  })

  it("re-reads a base list only when its collection changed", () => {
    expect(keyNeedsRefresh("idb:flights", only("personnel"))).toBe(false)
    expect(keyNeedsRefresh("idb:flights", only("flights"))).toBe(true)
    expect(keyNeedsRefresh("idb:personnel", only("personnel"))).toBe(true)
    expect(keyNeedsRefresh("idb:schedule", only("scheduleEntries"))).toBe(true)
    expect(keyNeedsRefresh("idb:discrepancies:unresolved", only("flights"))).toBe(false)
    expect(keyNeedsRefresh("idb:discrepancies:unresolved", only("discrepancies"))).toBe(true)
    expect(keyNeedsRefresh("idb:briefing:brief:288:2026-12-01:WSSS", only("briefings"))).toBe(true)
    expect(keyNeedsRefresh("idb:briefing:some:a|b", only("flights"))).toBe(false)
  })

  it("does not mistake a longer key for a base one", () => {
    // `idb:aircraft-records:…` is not `idb:aircraft`: it is derived, so always re-read.
    expect(keyNeedsRefresh("idb:aircraft-records:9V-NCA", only("flights"))).toBe(true)
    expect(keyNeedsRefresh("idb:aircraft", only("flights"))).toBe(false)
  })

  it("re-reads derived keys after every sync", () => {
    expect(keyNeedsRefresh("idb:stats", only("settings"))).toBe(true)
    expect(keyNeedsRefresh("idb:aircraft-reference:type-index", only("aircraftReference"))).toBe(true)
    expect(keyNeedsRefresh("idb:aircraft-reference:type-index", only("flights"))).toBe(false)
  })

  it("leaves the airport table to the writes that change it", () => {
    expect(keyNeedsRefresh("idb:airports", only("flights", "settings"))).toBe(false)
  })
})
