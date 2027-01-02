/** The pilot's records open whatever becomes of the airports (2 Jan 2027). */
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import "fake-indexeddb/auto"

const kept = new Map<string, string>()
beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ["setTimeout"] })
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A launch whose airport database will not open until it has been deleted. */
async function launch() {
  const ref = await import("../reference-db")
  const open = ref.referenceDb.open.bind(ref.referenceDb)
  let damaged = true
  vi.spyOn(ref.referenceDb, "open").mockImplementation((() => (damaged ? Promise.reject(new Error("UnknownError")) : open())) as never)
  const deleted = vi.spyOn(ref.referenceDb, "delete").mockImplementation((async () => void (damaged = false)) as never)
  const { initializeDB } = await import("../init")
  const logbook = await initializeDB()
  const before = kept.get("ooo:reference-db-failed")
  // Two more tries, each a while later; done when this launch has been noted.
  for (let n = 0; n < 200 && kept.get("ooo:reference-db-failed") === before; n++) {
    await vi.advanceTimersByTimeAsync(500)
    await new Promise((r) => setImmediate(r))
  }
  return { logbook, deleted: deleted.mock.calls.length, failed: ref.isReferenceDBFailed }
}

describe("a damaged airport database", () => {
  it("leaves the logbook open and is said, then is made anew on the next launch", async () => {
    const first = await launch()
    expect(first).toMatchObject({ logbook: true, deleted: 0 })
    await vi.waitFor(() => expect(first.failed()).toBe(true))
    vi.resetModules()
    const second = await launch()
    expect(second).toMatchObject({ logbook: true, deleted: 1 })
    await vi.waitFor(() => expect(kept.has("ooo:reference-db-failed")).toBe(false))
    expect(second.failed()).toBe(false)
  })
})
