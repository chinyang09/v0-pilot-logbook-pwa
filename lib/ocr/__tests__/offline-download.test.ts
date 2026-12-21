import { describe, expect, it } from "vitest"
import { OFFLINE_OCR_BYTES, connectionIsMetered, storageHasRoom } from "../offline-download"

describe("when the offline photo reader may be fetched unasked", () => {
  it("waits on a metered or data-saving connection", () => {
    expect(connectionIsMetered({ type: "cellular" })).toBe(true)
    expect(connectionIsMetered({ saveData: true, type: "wifi" })).toBe(true)
    expect(connectionIsMetered({ effectiveType: "2g" })).toBe(true)
  })

  it("goes ahead on Wi-Fi, and where the browser does not say", () => {
    expect(connectionIsMetered({ type: "wifi", effectiveType: "4g" })).toBe(false)
    expect(connectionIsMetered(undefined)).toBe(false)
  })

  it("needs room for the files several times over", () => {
    const quota = 1_000_000_000
    expect(storageHasRoom(quota - OFFLINE_OCR_BYTES, quota)).toBe(false)
    expect(storageHasRoom(100_000_000, quota)).toBe(true)
    expect(storageHasRoom(null, null)).toBe(true)
  })
})
