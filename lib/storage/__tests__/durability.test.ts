import { describe, expect, it } from "vitest"
import { storageIsTight } from "../durability"

describe("storageIsTight", () => {
  const r = (usage: number | null, quota: number | null) => ({
    persisted: true,
    usage,
    quota,
    share: usage != null && quota != null ? usage / quota : null,
  })
  it("trims at 80% of the quota or more", () => {
    expect(storageIsTight(r(79, 100))).toBe(false)
    expect(storageIsTight(r(80, 100))).toBe(true)
    expect(storageIsTight(r(99, 100))).toBe(true)
  })
  it("leaves the caches alone when the browser will not say", () => {
    expect(storageIsTight(r(null, 100))).toBe(false)
    expect(storageIsTight(r(50, null))).toBe(false)
  })
})
