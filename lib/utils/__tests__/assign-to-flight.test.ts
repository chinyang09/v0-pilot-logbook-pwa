/**
 * What a picker leaves on the record, through the real stores on a real
 * IndexedDB: on a phone the form is not there to work the rest out and save it.
 */
import "fake-indexeddb/auto"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/sync", () => ({ syncService: { notifyDataChange: () => {} } }))

import { addFlight, referenceDb, userDb } from "@/lib/db"
import { createEmptyFlightLog } from "@/lib/utils/flight-calculations"
import type { Airport } from "@/types/entities/airport.types"
import type { FlightLog } from "@/types/entities/flight.types"
import { assignAircraftToFlight, assignAirportToFlight } from "../assign-to-flight"

const airport = (icao: string, iata: string, latitude: number, longitude: number, tz: string) =>
  ({ id: 0, icao, iata, name: icao, city: "", state: "", country: "", latitude, longitude, elevation: 0, tz }) as Airport

beforeAll(async () => {
  await referenceDb.airports.bulkPut([
    airport("WSSS", "SIN", 1.35, 103.99, "Asia/Singapore"),
    airport("WMKP", "PEN", 5.3, 100.28, "Asia/Kuala_Lumpur"),
    airport("YMML", "MEL", -37.67, 144.84, "Australia/Melbourne"),
  ])
})
beforeEach(async () => {
  await userDb.flights.clear()
})

const flown = (over: Partial<FlightLog> = {}) =>
  addFlight({
    ...createEmptyFlightLog({ pilotFlying: true, pilotRole: "SIC" }),
    date: "2026-12-10",
    departureIcao: "WSSS",
    departureIata: "SIN",
    departureTimezone: 8,
    arrivalIcao: "WSSS",
    arrivalIata: "SIN",
    arrivalTimezone: 8,
    outTime: "13:00",
    offTime: "13:12",
    onTime: "14:20",
    inTime: "14:28",
    ...over,
  })

describe("an airport picked for a flight already flown", () => {
  it("stores the night, the landing and the code that follow from it", async () => {
    const f = await flown()
    await assignAirportToFlight(f.id, "arrivalIcao", "WMKP")
    // 21:00–22:28 in Singapore and Penang: night throughout.
    expect(await userDb.flights.get(f.id)).toMatchObject({
      arrivalIcao: "WMKP",
      arrivalIata: "PEN",
      blockTime: "01:28",
      nightTime: "01:28",
      dayTime: "00:00",
      nightTakeoffs: 1,
      nightLandings: 1,
      crossCountryTime: "01:28",
    })
  })

  it("takes the airport's offset on the day it flew, not today's", async () => {
    const summer = await flown({ date: "2026-01-15" })
    const winter = await flown({ date: "2026-07-15" })
    await assignAirportToFlight(summer.id, "arrivalIcao", "YMML")
    await assignAirportToFlight(winter.id, "arrivalIcao", "YMML")
    expect((await userDb.flights.get(summer.id))?.arrivalTimezone).toBe(11)
    expect((await userDb.flights.get(winter.id))?.arrivalTimezone).toBe(10)
  })

  it("leaves a figure the pilot pinned", async () => {
    const f = await flown({ nightTime: "00:40", manualOverrides: { nightTime: true } })
    await assignAirportToFlight(f.id, "arrivalIcao", "WMKP")
    expect(await userDb.flights.get(f.id)).toMatchObject({ nightTime: "00:40", dayTime: "00:48" })
  })
})

it("an aeroplane picked brings the multi-pilot time its type asks for", async () => {
  const f = await flown({ pilotRole: "PIC" })
  await assignAircraftToFlight(f.id, "9V-NCA", "A20N")
  expect(await userDb.flights.get(f.id)).toMatchObject({ aircraftReg: "9V-NCA", multiPilotTime: "01:28" })
})
