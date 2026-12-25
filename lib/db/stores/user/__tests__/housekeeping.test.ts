/** What a launch lets go of, on a real IndexedDB (`fake-indexeddb`). */
import "fake-indexeddb/auto"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/sync", () => ({ syncService: { notifyDataChange: () => {} } }))

import { userDb } from "../../../user-db"
import { letGoOfExpired } from "../../../housekeeping"

const DAY = 86_400_000
const now = Date.now()
const day = (ago: number) => new Date(now - ago * DAY).toISOString().slice(0, 10)
const row = (over: Record<string, unknown>) => ({ createdAt: 1, updatedAt: 1, syncStatus: "synced", serverSeq: 3, ...over }) as never

beforeEach(async () => {
  await Promise.all([userDb.flights.clear(), userDb.discrepancies.clear(), userDb.briefings.clear(), userDb.syncQueue.clear()])
})

describe("a launch lets go of what is past its time", () => {
  it("the Bin's 30 days, though the Bin is never opened", async () => {
    await userDb.flights.bulkPut([
      row({ id: "old", date: day(60), deletedAt: now - 31 * DAY }),
      row({ id: "recent", date: day(60), deletedAt: now - 5 * DAY }),
      row({ id: "live", date: day(900), deletedAt: null }),
    ])
    expect(await letGoOfExpired()).toBe(1)
    expect((await userDb.flights.toArray()).map((f) => f.id).sort()).toEqual(["live", "recent"])
    // The other devices are told.
    expect(await userDb.syncQueue.toArray()).toMatchObject([{ type: "delete", collection: "flights" }])
  })

  it("handled notes after 90 days; never an open one, the pilot's own standing figure, or a note raised once", async () => {
    const old = now - 100 * DAY
    await userDb.discrepancies.bulkPut([
      row({ id: "handled", type: "time_mismatch", resolved: true, resolvedAt: old }),
      row({ id: "just", type: "time_mismatch", resolved: true, resolvedAt: now - DAY }),
      row({ id: "open", type: "time_mismatch", resolved: false, createdAt: old }),
      row({ id: "mismatch:f1:pilotFlying", type: "pilot_flying_mismatch", resolved: false, holding: "logbook", createdAt: old }),
      row({ id: "mismatch:f2:pilotFlying", type: "pilot_flying_mismatch", resolved: false, holding: "schedule", acceptedAt: old }),
      row({ id: "airport-code:f3:arrival", type: "other", resolved: true, resolvedAt: old }),
    ])
    await letGoOfExpired()
    expect((await userDb.discrepancies.toArray()).map((d) => d.id).sort()).toEqual(["airport-code:f3:arrival", "just", "mismatch:f1:pilotFlying", "open"])
  })

  it("old briefings, the newest on each route kept", async () => {
    const brief = (id: string, ago: number, dep = "WSSS", arr = "WADD") => row({ id, date: day(ago), dep, arr, importedAt: now - ago * DAY, data: {} })
    await userDb.briefings.bulkPut([brief("a", 200), brief("b", 120), brief("c", 100, "WADD", "WSSS")])
    await letGoOfExpired()
    expect((await userDb.briefings.toArray()).map((b) => b.id).sort()).toEqual(["b", "c"])
  })
})
