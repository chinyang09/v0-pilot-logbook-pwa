/** Favourite airports are the account's: carried up once, followed, never another pilot's. */
import "fake-indexeddb/auto"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/sync/sync-trigger-manager", () => ({ getSyncTriggerManager: () => ({ notifyDataChanged() {} }) }))

import { userDb } from "@/lib/db/user-db"
import { referenceDb } from "@/lib/db/reference-db"
import { applyFavoriteAirports, toggleAirportFavorite } from "../favorite-airports"
import { setLastSyncTime } from "../sync-queue.store"
import { writeSettings } from "../settings.store"

const marked = async () => (await referenceDb.airports.toArray()).filter((a) => a.isFavorite).map((a) => a.icao).sort()
const said = async () => (await userDb.settings.get("settings"))?.favoriteAirports

beforeEach(async () => {
  await Promise.all([userDb.settings.clear(), userDb.syncMeta.clear(), userDb.syncQueue.clear(), referenceDb.airports.clear(), referenceDb.metadata.clear()])
  await referenceDb.airports.bulkPut(["WSSS", "WIII", "ZLXY"].map((icao, id) => ({ id, icao, iata: "", name: icao, city: "", state: "", country: "", latitude: 1, longitude: 1, elevation: 0, tz: "UTC" })))
})

describe("favourite airports", () => {
  it("are carried up beside another device's, only once the settings are heard from", async () => {
    await referenceDb.airports.update("WIII", { isFavorite: true })
    expect(await applyFavoriteAirports()).toBe(false)
    expect(await said()).toBeUndefined()
    await setLastSyncTime(Date.now())
    await writeSettings({ favoriteAirports: ["ZLXY"] })
    expect(await applyFavoriteAirports()).toBe(true)
    expect(await said()).toEqual(["ZLXY", "WIII"])
    expect(await marked()).toEqual(["WIII", "ZLXY"])
  })

  it("follow what another device says, off as well as on", async () => {
    await setLastSyncTime(Date.now())
    expect(await toggleAirportFavorite("wsss")).toBe(true)
    expect(await said()).toEqual(["WSSS"])
    await writeSettings({ favoriteAirports: ["WIII"] })
    await applyFavoriteAirports()
    expect(await marked()).toEqual(["WIII"])
    expect(await toggleAirportFavorite("WIII")).toBe(false)
    expect(await said()).toEqual([])
    expect(await marked()).toEqual([])
  })

  it("starred before the first download is done, are carried up after it", async () => {
    expect(await toggleAirportFavorite("WSSS")).toBe(true)
    expect(await said()).toBeUndefined()
    await setLastSyncTime(Date.now())
    await applyFavoriteAirports()
    expect(await said()).toEqual(["WSSS"])
  })
})
