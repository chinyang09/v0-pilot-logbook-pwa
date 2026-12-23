/**
 * Two writers on one record, against a REAL IndexedDB (`fake-indexeddb` under
 * the app's own Dexie schema). Every store write reads the row, lays an edit
 * over it and puts the whole row back, so two of them at once — the form's
 * auto-save, a NOW tap on the Flight Deck, tracked times landing, a pull — used
 * to end with one edit gone, on the device and on the queue alike.
 */
import "fake-indexeddb/auto"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/sync", () => ({ syncService: { notifyDataChange: () => {} } }))

import { userDb } from "../../../user-db"
import { addFlight, updateFlight, permanentlyDeleteFlight } from "../flights.store"
import { incrementRetryCount } from "../sync-queue.store"
import { saveBriefingNote, saveProcedureNote } from "../briefings.store"
import { createEmptyFlightLog } from "@/lib/utils/flight-calculations"
import type { FlightLog } from "@/types/entities/flight.types"

const make = (over: Partial<FlightLog> = {}) => addFlight({ ...createEmptyFlightLog(), date: "2026-12-23", ...over })

/** As if the create had been pushed: what follows is edits. */
const settle = async (id: string) => {
  await userDb.syncQueue.clear()
  await userDb.flights.update(id, { syncStatus: "synced", serverSeq: 7 })
}

beforeEach(async () => {
  await Promise.all([userDb.flights.clear(), userDb.syncQueue.clear(), userDb.briefingNotes.clear()])
})

describe("two writes to one flight at once", () => {
  it("keeps both, on the device and on the queue", async () => {
    const f = await make()
    await settle(f.id)
    await Promise.all([
      updateFlight(f.id, { outTime: "11:09" }),
      updateFlight(f.id, { trackedTimes: { at: 1, inTime: "15:59" } }),
      updateFlight(f.id, { remarks: "Diverted" }),
    ])
    const row = await userDb.flights.get(f.id)
    expect(row).toMatchObject({ outTime: "11:09", remarks: "Diverted", trackedTimes: { inTime: "15:59" } })
    const queue = await userDb.syncQueue.toArray()
    expect(queue).toHaveLength(1)
    expect(queue[0].changedFields).toEqual(["outTime", "remarks", "trackedTimes"])
    expect(queue[0].data).toMatchObject({ outTime: "11:09", remarks: "Diverted" })
    expect(queue[0].baseSeq).toBe(7)
  })

  it("holds for any mix of writers", async () => {
    const fields = ["outTime", "offTime", "onTime", "inTime", "remarks", "flightNumber", "aircraftReg", "picName", "sicName", "holds"] as const
    let seed = 20261223
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    for (let round = 0; round < 25; round++) {
      const f = await make()
      await settle(f.id)
      const wrote: Record<string, unknown> = {}
      await Promise.all(
        fields
          .filter(() => rnd() < 0.7)
          .map((k) => {
            wrote[k] = k === "holds" ? 1 + Math.floor(rnd() * 8) : /Time$/.test(k) ? `1${Math.floor(rnd() * 9)}:0${Math.floor(rnd() * 9)}` : `v${Math.floor(rnd() * 1e6)}`
            return updateFlight(f.id, { [k]: wrote[k] } as Partial<FlightLog>)
          }),
      )
      expect(await userDb.flights.get(f.id)).toMatchObject(wrote)
      const [q] = await userDb.syncQueue.where("[collection+recordId]").equals(["flights", f.id]).toArray()
      if (Object.keys(wrote).length) expect(q.data).toMatchObject(wrote)
    }
  })

  it("a failed push counted while the pilot edits does not put the old edit back on the queue", async () => {
    const f = await make()
    await settle(f.id)
    await updateFlight(f.id, { remarks: "one" })
    const [q] = await userDb.syncQueue.toArray()
    await Promise.all([incrementRetryCount(q.id), updateFlight(f.id, { remarks: "two", holds: 2 })])
    const [after] = await userDb.syncQueue.toArray()
    expect(after.data).toMatchObject({ remarks: "two", holds: 2 })
    expect(after.changedFields).toEqual(["holds", "remarks"])
  })

  it("an edit racing a purge does not bring the flight back", async () => {
    const f = await make()
    await settle(f.id)
    await Promise.all([permanentlyDeleteFlight(f.id), updateFlight(f.id, { remarks: "late" })])
    expect(await userDb.flights.get(f.id)).toBeUndefined()
    expect((await userDb.syncQueue.toArray()).map((r) => r.type)).toEqual(["delete"])
  })
})

describe("a route's notes", () => {
  it("two first notes on one airport both land", async () => {
    await Promise.all([saveBriefingNote("airport", "WBGG", { company: "A" }), saveBriefingNote("airport", "WBGG", { community: "B" })])
    expect(await userDb.briefingNotes.get("note:airport:WBGG")).toMatchObject({ company: "A", community: "B" })
  })
  it("a procedure cell leaves the others as they are stored", async () => {
    await saveProcedureNote("WSSS-WBGG", "sid", "plan", "MERSING 1A")
    await saveProcedureNote("WSSS-WBGG", "star", "sector", "expect vectors")
    await saveProcedureNote("WSSS-WBGG", "sid", "sector", "early turn")
    expect((await userDb.briefingNotes.get("note:route:WSSS-WBGG"))?.procedures).toEqual({
      sid: { plan: "MERSING 1A", sector: "early turn" },
      star: { plan: "", sector: "expect vectors" },
    })
  })
})
