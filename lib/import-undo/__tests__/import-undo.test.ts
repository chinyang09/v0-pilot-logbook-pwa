/** An import taken back, through the real stores on a real IndexedDB. */
import "fake-indexeddb/auto"
import { beforeEach, expect, it, vi } from "vitest"

vi.mock("@/lib/sync", () => ({ syncService: { notifyDataChange: () => {} } }))
vi.mock("@/lib/sync/before-import", () => ({ catchUpBeforeImport: async () => {} }))

import { addFlight, addPersonnel, addScheduleEntry, deleteFlight, updateFlight, updatePersonnel, userDb } from "@/lib/db"
import { getMetaValue, setMetaValue } from "@/lib/db/stores/user/sync-queue.store"
import { createEmptyFlightLog } from "@/lib/utils/flight-calculations"
import { IMPORT_UNDO_MS, undoLine } from "../plan"
import { getImportUndo, undoable, undoImport } from "../store"

const flight = (flightNumber: string, more: object = {}) => addFlight({ ...createEmptyFlightLog(), date: "2026-12-29", flightNumber, ...more } as never)
const say = async () => (await userDb.flights.toArray()).filter((f) => f.deletedAt == null).map((f) => `${f.flightNumber} ${f.outTime || "-"}`).sort()

beforeEach(async () => {
  await Promise.all([userDb.flights, userDb.scheduleEntries, userDb.personnel, userDb.syncQueue, userDb.syncMeta, userDb.discrepancies, userDb.currencies].map((t) => (t as { clear: () => Promise<void> }).clear()))
})

it("puts back what it changed, takes off what it made, and leaves what was there", async () => {
  const held = await flight("TR134", { outTime: "11:53", picName: "Wong" })
  const dropped = await flight("TR308")
  await flight("TR600")
  await setMetaValue("lastRosterRead", { generatedAt: 1 })
  await undoable(async () => {
    const pic = await addPersonnel({ name: "Tan Ah Kow" } as never)
    await updateFlight(held.id, { outTime: "11:54", picName: "Tan Ah Kow", picId: pic.id } as never)
    await flight("TR135", { picId: pic.id })
    await deleteFlight(dropped.id)
    await addScheduleEntry({ date: "2026-12-30", dutyType: "standby", dutyCode: "SBYC" } as never)
    await setMetaValue("lastRosterRead", { generatedAt: 2 })
  })
  expect(undoLine((await getImportUndo())!)).toBe("1 flight added · 1 flight changed · 1 flight taken off · 1 roster day changed")
  expect(await say()).toEqual(["TR134 11:54", "TR135 -", "TR600 -"])

  expect(await undoImport()).toEqual({ kept: 0 })
  expect(await say()).toEqual(["TR134 11:53", "TR308 -", "TR600 -"])
  expect((await userDb.flights.get(held.id))?.picName).toBe("Wong")
  expect(await userDb.scheduleEntries.count()).toBe(0)
  // Made by the import and named by no flight that stays.
  expect(await userDb.personnel.count()).toBe(0)
  expect(await getMetaValue("lastRosterRead")).toEqual({ generatedAt: 1 })
  // Once only.
  expect(await getImportUndo()).toBeNull()
})

it("leaves what the pilot did since: a time logged, a new flight flown, a signature, a crew card still named", async () => {
  const typed = await flight("TR1", { outTime: "01:00" })
  const signed = await flight("TR2", { outTime: "02:00" })
  let made = ""
  let pic = ""
  await undoable(async () => {
    pic = (await addPersonnel({ name: "Tan" } as never)).id
    await updateFlight(typed.id, { outTime: "01:10", inTime: "03:00" })
    await updateFlight(signed.id, { outTime: "02:10" })
    made = (await flight("TR3", { picId: pic })).id
  })
  // Later clocks, whatever the machine's speed.
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000)
  await updateFlight(typed.id, { inTime: "03:05" })
  await updateFlight(signed.id, { signature: { strokes: [] } } as never)
  await updateFlight(made, { outTime: "05:00" })
  expect(await undoImport()).toEqual({ kept: 3 })
  vi.restoreAllMocks()
  const t = await userDb.flights.get(typed.id)
  expect([t?.outTime, t?.inTime]).toEqual(["01:00", "03:05"])
  expect((await userDb.flights.get(signed.id))?.outTime).toBe("02:10")
  expect((await userDb.flights.get(made))?.outTime).toBe("05:00")
  expect(await userDb.personnel.get(pic)).toBeTruthy()
})

it("an import that changed nothing leaves the one before it to undo; one that failed half way can be undone", async () => {
  await expect(
    undoable(async () => {
      await flight("TR9")
      throw new Error("the phone is full")
    }),
  ).rejects.toThrow("full")
  await undoable(async () => 0)
  expect(undoLine((await getImportUndo())!)).toBe("1 flight added")
  await undoImport()
  expect(await say()).toEqual([])
})

it("is offered for a fortnight", async () => {
  await undoable(() => flight("TR9"))
  expect(await getImportUndo(Date.now() + IMPORT_UNDO_MS - 60_000)).toBeTruthy()
  expect(await getImportUndo(Date.now() + IMPORT_UNDO_MS + 60_000)).toBeNull()
  expect(await userDb.syncMeta.get("lastImportUndo")).toBeUndefined()
})

it("a row another device wrote while it ran is not the import's", async () => {
  const me = await addPersonnel({ name: "Me", isMe: true } as never)
  await undoable(async () => {
    await userDb.flights.put({ ...createEmptyFlightLog(), id: "ipad", flightNumber: "TR5", deviceId: "ipad", updatedAt: Date.now() + 5, createdAt: 1 } as never)
    await updatePersonnel(me.id, { crewId: "9766" } as never)
  })
  const undo = await getImportUndo()
  expect(undo?.changes.map((c) => c.collection)).toEqual(["personnel"])
})
