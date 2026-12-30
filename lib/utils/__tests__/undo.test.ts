/**
 * An Undo leaves the flight as it was, every figure of it: an IN stamped on
 * the Flight Deck and taken back left its block, night and landing in the
 * logbook with no IN (27 Dec 2026). Through the real stores.
 */
import "fake-indexeddb/auto"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/sync", () => ({ syncService: { notifyDataChange: () => {} } }))
vi.mock("@/hooks/data/use-db", () => ({ refreshAllData: async () => {} }))

import { addFlight, referenceDb, updateFlight, userDb } from "@/lib/db"
import { cancelFlights } from "@/lib/utils/cancel-flight"
import { recordDiversion } from "@/lib/utils/divert-flight"
import { createEmptyFlightLog } from "@/lib/utils/flight-calculations"
import { nowStampPatch, undoStampPatch } from "@/lib/utils/oooi-now"
import { recalculateStoredFlight } from "@/lib/utils/recalculate-stored-flight"
import { acceptAmendment } from "@/lib/signing/accept"
import { figuresToSign } from "@/lib/utils/signed-figures"
import type { FlightLog } from "@/types/entities/flight.types"

const airport = (icao: string, iata: string, latitude: number, longitude: number, tz: string) => ({ icao, iata, name: icao, city: "", state: "", country: "", latitude, longitude, altitude: 0, elevation: 0, tz, timezone: tz })
const BOOKKEEPING = ["updatedAt", "deviceId", "syncStatus"]
const said = (f: FlightLog | undefined) =>
  Object.fromEntries(
    Object.entries(f ?? {})
      .filter(([k, v]) => !BOOKKEEPING.includes(k) && v != null)
      .map(([k, v]) => [k, k === "manualOverrides" ? Object.keys(v as object).filter((p) => (v as Record<string, boolean>)[p]) : v]),
  )
const leg = (over: Partial<FlightLog> = {}) =>
  addFlight({
    ...createEmptyFlightLog(), date: "2026-12-26", flightNumber: "TR536", departureIcao: "WSSS", departureIata: "SIN", arrivalIcao: "VVTS", arrivalIata: "SGN",
    departureTimezone: 8, arrivalTimezone: 7, scheduledOut: "22:50", scheduledIn: "01:05", pilotFlying: true, pilotRole: "PICUS", aircraftType: "A21N", ...over,
  } as never)
const at = (iso: string) => Date.parse(iso)

beforeEach(async () => {
  await Promise.all([userDb.flights.clear(), userDb.scheduleEntries.clear(), userDb.syncQueue.clear()])
  await referenceDb.airports.bulkPut([
    airport("WSSS", "SIN", 1.359, 103.989, "Asia/Singapore"),
    airport("VVTS", "SGN", 10.819, 106.652, "Asia/Ho_Chi_Minh"),
    airport("VVCR", "CXR", 11.998, 109.219, "Asia/Ho_Chi_Minh"),
  ] as never)
})

/** A NOW tap as the deck makes it (`use-stamp-now.ts`), and its Undo. */
async function stamp(id: string, field: "outTime" | "offTime" | "onTime" | "inTime", iso: string) {
  const before = (await userDb.flights.get(id))!
  await updateFlight(id, nowStampPatch(before, field, at(iso))!)
  await recalculateStoredFlight(id)
  return async () => {
    await updateFlight(id, undoStampPatch(before, field))
    await recalculateStoredFlight(id)
  }
}

describe("Undo", () => {
  it("of each NOW, back to the flight before it", async () => {
    const { id } = await leg()
    for (const [field, iso] of [["outTime", "2026-12-26T22:55:00Z"], ["offTime", "2026-12-26T23:10:00Z"], ["onTime", "2026-12-27T00:58:00Z"], ["inTime", "2026-12-27T01:04:00Z"]] as const) {
      const was = said(await userDb.flights.get(id))
      const undo = await stamp(id, field, iso)
      if (field !== "outTime") expect(said(await userDb.flights.get(id))).not.toEqual(was)
      await undo()
      expect(said(await userDb.flights.get(id)), field).toEqual(was)
      await stamp(id, field, iso)
    }
    expect(await userDb.flights.get(id)).toMatchObject({ blockTime: "02:09", picusTime: "02:09", dayTakeoffs: 1, dayLandings: 1 })
  })

  it("the takeoff counts on a flight whose count was tapped up and down the night before", async () => {
    const { id } = await leg({ manualOverrides: { dayTakeoffs: true } })
    await stamp(id, "outTime", "2026-12-26T22:55:00Z")
    await stamp(id, "offTime", "2026-12-26T23:10:00Z")
    await stamp(id, "onTime", "2026-12-27T00:58:00Z")
    expect(await userDb.flights.get(id)).toMatchObject({ dayTakeoffs: 1, dayLandings: 1 })
  })

  it("of a diversion, with its leg on", async () => {
    const { id } = await leg({ outTime: "22:55", offTime: "23:10" })
    const was = said(await userDb.flights.get(id))
    const done = await recordDiversion({ flightId: id, icao: "VVCR", onward: { flightNumber: "TR536", outMs: at("2026-12-27T02:00:00Z"), inMs: at("2026-12-27T03:00:00Z") } })
    expect(await userDb.flights.count()).toBe(2)
    await done!.undo()
    expect(said(await userDb.flights.get(id))).toEqual(was)
    expect(await userDb.flights.count()).toBe(1)
  })

  it("of a cancelled duty", async () => {
    const { id } = await leg()
    const was = said(await userDb.flights.get(id))
    const done = await cancelFlights([id], { date: "2026-12-26", timeReference: "UTC", dutyType: "ground", dutyCode: "CNX", dutyDescription: "", reportTime: "21:50", debriefTime: "23:30", sectors: [], crew: [], importedAt: 1 } as never)
    await done!.undo()
    expect(said(await userDb.flights.get(id))).toEqual(was)
    expect(await userDb.scheduleEntries.count()).toBe(0)
  })

  it("of a signer's changes accepted: the figures, what follows them and the signature", async () => {
    // The night is the pilot's own figure, not the one worked out.
    const flown = { outTime: "22:55", offTime: "23:10", onTime: "00:58", inTime: "01:04", blockTime: "02:09", flightTime: "01:48", picusTime: "02:09", nightTime: "00:07", dayTakeoffs: 1, dayLandings: 1 }
    for (const changes of [{ in: "01:20", landing: "night" }, { flying: false }, { out: "00:05" }, { reg: "9V-TNB", flightNumber: "TR636" }] as const) {
      const { id } = await leg(flown)
      const before = (await userDb.flights.get(id))!
      const undo = await acceptAmendment(id, { signature: { strokes: [], capturedAt: 5, signerName: "CAPT" }, base: figuresToSign(before), changes })
      const now = (await userDb.flights.get(id))!
      expect(now.signature).toMatchObject({ signerName: "CAPT", certified: figuresToSign(now) })
      if ("in" in changes) expect(now).toMatchObject({ inTime: "01:20", blockTime: "02:25", picusTime: "02:25", dayLandings: 0, nightLandings: 1 })
      if ("flying" in changes) expect(now).toMatchObject({ pilotRole: "SIC", picusTime: "00:00", sicTime: "02:09", dayTakeoffs: 0, dayLandings: 0 })
      if ("out" in changes) expect(now).toMatchObject({ date: "2026-12-27", blockTime: "00:59" })
      if ("reg" in changes) expect(now).toMatchObject({ aircraftReg: "9V-TNB", aircraftType: "", flightNumber: "TR636" })
      await undo!()
      expect(said(await userDb.flights.get(id)), JSON.stringify(changes)).toEqual(said(before))
    }
    // Signed, locked or changed under it since: not taken.
    const { id } = await leg({ ...flown, isLocked: true })
    const locked = (await userDb.flights.get(id))!
    expect(await acceptAmendment(id, { signature: { strokes: [], capturedAt: 5 }, base: figuresToSign(locked), changes: { in: "01:20" } })).toBeNull()
    await updateFlight(id, { isLocked: false, outTime: "22:30" })
    expect(await acceptAmendment(id, { signature: { strokes: [], capturedAt: 5 }, base: figuresToSign(locked), changes: { in: "01:20" } })).toBeNull()
  })
})
