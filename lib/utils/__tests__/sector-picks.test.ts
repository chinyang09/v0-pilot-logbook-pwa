/** A captain or an aeroplane changed on the day: which other sectors are offered the same change. */
import "fake-indexeddb/auto"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/sync", () => ({ syncService: { notifyDataChange: () => {} } }))

import { addFlight, updateFlight, userDb } from "@/lib/db"
import { createEmptyFlightLog } from "@/lib/utils/flight-calculations"
import type { FlightLog } from "@/types/entities/flight.types"
import { assignAircraftToFlight, assignCrew } from "../assign-to-flight"
import { forgetPick, pickPatch, replacedPick, sectorsStillOn, type PickKind } from "../sector-picks"

const leg = (flightNumber: string, departureIcao: string, arrivalIcao: string, scheduledOut: string, scheduledIn: string, over: Partial<FlightLog> = {}) =>
  addFlight({
    ...createEmptyFlightLog({ pilotFlying: true, pilotRole: "SIC" }),
    date: "2027-01-26",
    flightNumber,
    departureIcao,
    arrivalIcao,
    scheduledOut,
    scheduledIn,
    picId: "wong",
    picName: "Wong Seng Loong",
    sicId: "me",
    sicName: "Self",
    ...over,
  })

/** The owner's four sectors of 26 Jan 27, and another day's flight with the same captain. */
async function day(over: Partial<FlightLog>[] = []) {
  const legs = [
    await leg("TR424", "WSSS", "WMKP", "06:50", "08:25", over[0]),
    await leg("TR425", "WMKP", "WSSS", "09:25", "10:55", over[1]),
    await leg("TR434", "WSSS", "WBGG", "11:55", "13:25", over[2]),
    await leg("TR435", "WBGG", "WSSS", "14:25", "15:55", over[3]),
  ]
  await leg("TR278", "WSSS", "WIII", "10:25", "12:10", { date: "2027-01-31" })
  return legs.map((f) => f.id)
}
const tan = { id: "tan", name: "Tan Wei Ming" }

async function offered(id: string, kind: PickKind) {
  const all = await userDb.flights.toArray()
  const self = all.find((f) => f.id === id)!
  const was = replacedPick(id, kind)
  return was === null ? null : sectorsStillOn(all, self, kind, was).map((f) => f.flightNumber)
}

beforeEach(async () => {
  await userDb.flights.clear()
})

describe("another captain picked for one sector", () => {
  it("offers the duty's other sectors, and no other day's", async () => {
    const ids = await day()
    expect(await offered(ids[0], "pic")).toBeNull()
    await assignCrew(ids[0], "picId", tan)
    expect(await offered(ids[0], "pic")).toEqual(["TR425", "TR434", "TR435"])
  })

  it("never offers one flown before the change, a signed or a locked one", async () => {
    const ids = await day([{ outTime: "06:55", inTime: "08:20" }, {}, { isLocked: true }])
    await assignCrew(ids[1], "picId", tan)
    expect(await offered(ids[1], "pic")).toEqual(["TR435"])
  })

  it("offers a sector flown AFTER it: a captain put right once the day is over", async () => {
    const ids = await day([{ outTime: "06:55", inTime: "08:20" }, { outTime: "09:20", inTime: "10:50" }])
    await assignCrew(ids[0], "picId", tan)
    expect(await offered(ids[0], "pic")).toEqual(["TR425", "TR434", "TR435"])
  })

  it("offers nothing once they all agree, or once it is picked back", async () => {
    const ids = await day()
    await assignCrew(ids[0], "picId", tan)
    const self = (await userDb.flights.get(ids[0]))!
    for (const id of ids.slice(1)) await updateFlight(id, pickPatch(self, "pic"))
    expect((await userDb.flights.toArray()).filter((f) => f.date === "2027-01-26").map((f) => f.picId)).toEqual(["tan", "tan", "tan", "tan"])
    expect(await offered(ids[0], "pic")).toEqual([])
    await assignCrew(ids[1], "picId", { id: "wong", name: "Wong Seng Loong" })
    await assignCrew(ids[1], "picId", tan)
    expect(await offered(ids[1], "pic")).toEqual([])
  })

  it("a second pick corrects the first: the sectors are still on the captain first replaced", async () => {
    const ids = await day()
    await assignCrew(ids[0], "picId", tan)
    await assignCrew(ids[0], "picId", { id: "lim", name: "Lim" })
    expect(await offered(ids[0], "pic")).toEqual(["TR425", "TR434", "TR435"])
    forgetPick(ids[0], "pic")
    expect(await offered(ids[0], "pic")).toBeNull()
  })

  it("a relief pilot's pick says nothing of the seats", async () => {
    const ids = await day()
    await assignCrew(ids[0], "additionalCrew:Relief Pilot", tan)
    expect(await offered(ids[0], "pic")).toBeNull()
  })
})

describe("another aeroplane picked for one sector", () => {
  it("offers the sectors on the old one however it is spelled, and not one on a third", async () => {
    const ids = await day([{ aircraftReg: "9V-NCA" }, { aircraftReg: "9VNCA" }, { aircraftReg: "9V-TNG" }, { aircraftReg: "9V-TNG" }])
    await assignAircraftToFlight(ids[0], "9V-NCH", "A21N")
    expect(await offered(ids[0], "aircraft")).toEqual(["TR425"])
  })

  it("offers the sectors with none yet when the first is given one", async () => {
    const ids = await day()
    await assignAircraftToFlight(ids[0], "9V-NCH", "A21N")
    expect(await offered(ids[0], "aircraft")).toEqual(["TR425", "TR434", "TR435"])
  })
})
