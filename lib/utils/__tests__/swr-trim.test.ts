/**
 * SWR never forgets a key, and the Flight Deck's lookups and the briefings are
 * keyed by what is on screen. `idleKeysToDrop` bounds the ones nobody is
 * reading — and must never touch a key a mounted hook reads, or a fixed key.
 */

import { describe, it, expect } from "vitest"
import { idleKeysToDrop } from "../swr-trim"

const lookups = (n: number) => Array.from({ length: n }, (_, i) => `lookup:wx:S${i}`)

describe("idleKeysToDrop", () => {
  it("keeps the newest idle answers and drops the oldest", () => {
    expect(idleKeysToDrop(lookups(5), () => false, 2)).toEqual(["lookup:wx:S0", "lookup:wx:S1", "lookup:wx:S2"])
  })

  it("never drops a key a mounted hook is reading", () => {
    const keys = lookups(5)
    const drop = idleKeysToDrop(keys, (k) => k === "lookup:wx:S0" || k === "lookup:wx:S3", 1)
    expect(drop).toEqual(["lookup:wx:S1", "lookup:wx:S2"])
  })

  it("considers only the keys made from what is on screen", () => {
    const keys = ["idb:flights", "idb:crew", "idb:notams", "idb:schedule", "lookup:airlines", "idb:briefing:a", "idb:aircraft-records:9VNCA"]
    expect(idleKeysToDrop(keys, () => false, 0)).toEqual(["lookup:airlines", "idb:briefing:a", "idb:aircraft-records:9VNCA"])
  })

  it("drops nothing while there are no more idle keys than are kept", () => {
    expect(idleKeysToDrop(lookups(3), () => false, 24)).toEqual([])
  })
})
