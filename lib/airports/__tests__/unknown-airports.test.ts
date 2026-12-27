/** An airport another device added by hand: asked for once this logbook names it. */
import "fake-indexeddb/auto"
import { beforeEach, describe, expect, it, vi } from "vitest"

const asks = vi.hoisted(() => ({ enrich: vi.fn(async (codes: string[]) => ({ enriched: new Map(codes.filter((c) => c === "ZQQQ").map((c) => [c, {}])) })) }))
vi.mock("@/lib/utils/parsers/shared/airport-enricher", () => ({ enrichAirportBatch: asks.enrich }))
vi.mock("@/lib/db/stores/reference/airports.store", () => ({ isAirportTableSeeded: () => true }))
vi.mock("@/lib/db/stores/user/flights.store", () => ({ isLiveFlight: (f: { deletedAt?: number }) => f.deletedAt == null }))

import { userDb } from "@/lib/db/user-db"
import { referenceDb } from "@/lib/db/reference-db"
import { learnUnknownAirports } from "../unknown-airports"

const fly = (id: string, departureIcao: string, arrivalIcao: string, more = {}) =>
  userDb.flights.put({ id, date: "2026-12-31", departureIcao, arrivalIcao, ...more } as never)

beforeEach(async () => {
  asks.enrich.mockClear()
  vi.stubGlobal("navigator", { onLine: true })
  await Promise.all([userDb.flights.clear(), referenceDb.airports.clear(), referenceDb.metadata.clear()])
  await referenceDb.airports.put({ icao: "WSSS", id: 1 } as never)
})

describe("airports the logbook names and the device lacks", () => {
  it("asks for those alone, and for one nobody knows not again within the hour", async () => {
    await fly("a", "WSSS", "ZQQQ")
    await fly("b", "WSSS", "ZZZZ")
    await fly("c", "WSSS", "XBIN", { deletedAt: 1 })
    await fly("d", "WSSS", "")
    expect(await learnUnknownAirports()).toEqual(["ZQQQ"])
    expect(asks.enrich.mock.calls[0][0].sort()).toEqual(["ZQQQ", "ZZZZ"])
    await referenceDb.airports.put({ icao: "ZQQQ", id: 2 } as never)
    expect(await learnUnknownAirports()).toEqual([])
    expect(asks.enrich).toHaveBeenCalledTimes(1)
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2 * 3_600_000)
    await learnUnknownAirports()
    expect(asks.enrich.mock.calls[1][0]).toEqual(["ZZZZ"])
    vi.restoreAllMocks()
  })

  it("asks nobody with no signal", async () => {
    vi.stubGlobal("navigator", { onLine: false })
    await fly("a", "WSSS", "ZQQQ")
    expect(await learnUnknownAirports()).toEqual([])
    expect(asks.enrich).not.toHaveBeenCalled()
  })
})
