/** Putting an accepted duty on the roster, through the real stores on a real IndexedDB. */
import "fake-indexeddb/auto"
import { beforeEach, expect, it, vi } from "vitest"

vi.mock("@/lib/sync", () => ({ syncService: { notifyDataChange: () => {} } }))
vi.mock("@/hooks/data/use-db", () => ({ refreshAllData: async () => {} }))

import { addFlight, addPersonnel, addScheduleEntry, referenceDb, updateFlight, userDb } from "@/lib/db"
import { bulkUpsertScheduleEntries } from "@/lib/db/stores/user/schedule.store"
import { createEmptyFlightLog } from "@/lib/utils/flight-calculations"
import { addToRoster } from "../add-to-roster"
import { entryOf, type AcceptedSector } from "../roster/accepted-duty"
import type { ScheduleEntryCreate } from "@/types/entities/roster.types"

const at = (s: string) => Date.parse(`${s}:00Z`)
const timesOn = () => ({ report: 60, debrief: 30 })
const none = { flightIds: [], entryIds: [] }
const sector = (flightNumber: string, from: string, to: string, out: string, inn: string): AcceptedSector => ({ flightNumber, from, to, outMs: at(out), inMs: at(inn), times: "schedule" })
const live = async () => (await userDb.flights.toArray()).filter((f) => f.deletedAt == null)
const standby = (code: string) => entryOf({ id: "s", kind: "standby", reportMs: at("2026-12-27T22:00"), endMs: at("2026-12-28T10:00"), sectors: 0, flightMinutes: 0 }, code, "", 1)

beforeEach(async () => {
  await Promise.all([userDb.flights, userDb.scheduleEntries, userDb.personnel, userDb.syncQueue, userDb.settings].map((t) => (t as { clear: () => Promise<void> }).clear()))
  await addPersonnel({ name: "Me", isMe: true, defaultSIC: true } as never)
  const place = (icao: string, iata: string, tz: string) => ({ id: 0, icao, iata, name: icao, city: "", state: "", country: "", latitude: 1, longitude: 100, elevation: 0, tz }) as never
  await referenceDb.airports.bulkPut([place("WSSS", "SIN", "Asia/Singapore"), place("VVTS", "SGN", "Asia/Ho_Chi_Minh")])
})

const turnaround = [sector("TR274", "WSSS", "VVTS", "2026-12-27T22:10", "2026-12-28T00:20"), sector("TR275", "VVTS", "WSSS", "2026-12-28T01:05", "2026-12-28T03:20")]

it("adds a flight per sector as this pilot logs one, and takes the replaced duty off", async () => {
  const old = await addFlight({ ...createEmptyFlightLog(), date: "2026-12-28", flightNumber: "TR600", scheduledOut: "02:00", scheduledIn: "04:00" })
  const off = await addScheduleEntry(standby("SBYC"))
  const done = await addToRoster({ flights: [{ sectors: turnaround, reportMs: at("2026-12-27T21:00") }], entries: [], replaced: { flightIds: [old.id], entryIds: [off.id] }, timesOn })
  const rows = (await live()).sort((a, b) => a.date.localeCompare(b.date))
  expect(rows.map((f) => [f.date, f.flightNumber, f.departureIcao, f.arrivalIata, f.arrivalTimezone, f.scheduledOut, f.sicName, f.outTime])).toEqual([
    ["2026-12-27", "TR274", "WSSS", "SGN", 7, "22:10", "Self", ""],
    ["2026-12-28", "TR275", "VVTS", "SIN", 8, "01:05", "Self", ""],
  ])
  // Told to report ten minutes before the first OUT implies: kept.
  expect(rows[0].reportTime).toBe("21:00")
  expect((await userDb.scheduleEntries.get(off.id))?.deletedAt).toBeTruthy()

  // Undone: the old duty back, the new flights gone — but not one with something on it.
  await updateFlight(rows[0].id, { remarks: "mine" })
  await done!.undo()
  expect((await live()).map((f) => f.flightNumber).sort()).toEqual(["TR274", "TR600"])
  expect((await userDb.scheduleEntries.get(off.id))?.deletedAt ?? null).toBeNull()
})

it("writes nothing over a duty that has been flown meanwhile", async () => {
  const old = await addFlight({ ...createEmptyFlightLog(), date: "2026-12-28", flightNumber: "TR600", outTime: "02:05" })
  expect(await addToRoster({ flights: [{ sectors: turnaround, reportMs: at("2026-12-27T21:00") }], entries: [standby("SBY")], replaced: { ...none, flightIds: [old.id] }, timesOn })).toBeNull()
  expect(await live()).toHaveLength(1)
  expect(await userDb.scheduleEntries.count()).toBe(0)
})

it("a standby put on by phone is the one the next roster brings, not a second", async () => {
  await addToRoster({ flights: [], entries: [standby("SBY")], replaced: none, timesOn })
  const { id: _id, ...reported } = { ...standby("SBYC"), id: "", dutyDescription: "TC SBY C: 0600L - 1800L", reportAt: 99 }
  await bulkUpsertScheduleEntries([reported as ScheduleEntryCreate])
  const rows = await userDb.scheduleEntries.toArray()
  expect(rows.map((e) => [e.dutyCode, e.reportAt])).toEqual([["SBYC", 99]])
})
