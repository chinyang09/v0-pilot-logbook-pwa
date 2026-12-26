/** Who is signed in on this device, on a real IndexedDB: an iPad opened in the air after a long leave. */
import "fake-indexeddb/auto"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/sync", () => ({ syncService: { notifyDataChange: () => {} } }))

import { userDb } from "../../../user-db"
import { getUserSession, saveUserSession } from "../sessions.store"

describe("the session kept on the device", () => {
  it("still says who, long after the server was last reached, and is not deleted for it", async () => {
    await saveUserSession({ userId: "u", callsign: "TEST", expiresAt: Date.now() - 10 * 86_400_000 })
    expect(await getUserSession()).toMatchObject({ userId: "u", callsign: "TEST" })
    expect(await userDb.userSession.count()).toBe(1)
  })

  it("nobody, once signed out", async () => {
    await userDb.userSession.clear()
    expect(await getUserSession()).toBeUndefined()
  })
})
