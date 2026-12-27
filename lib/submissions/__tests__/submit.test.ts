/** An aeroplane or airport added with no signal: kept, and sent once there is one. */
import { beforeEach, describe, expect, it, vi } from "vitest"

const reconciled = vi.hoisted(() => ({ aircraft: vi.fn(async () => 1), airport: vi.fn(async () => 0) }))
vi.mock("@/lib/db", () => ({ getUserSession: async () => ({ userId: "u1" }) }))
vi.mock("@/lib/sync", () => ({ syncService: { notifyDataChange: vi.fn() } }))
vi.mock("@/lib/reconciliation/aircraft-reconciliation", () => ({ reconcileFlightsForAircraft: reconciled.aircraft }))
vi.mock("@/lib/reconciliation/airport-reconciliation", () => ({ reconcileFlightsForAirport: reconciled.airport }))

import { flushSubmissions, submitAircraftToServer, submitAirportToServer } from "../submit"
import { readWaiting } from "../outbox"

const answer = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status })
let net: (url: string) => Promise<Response>

beforeEach(() => {
  const kept = new Map<string, string>()
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  })
  vi.spyOn(console, "warn").mockImplementation(() => {})
  vi.stubGlobal("fetch", (url: string) => net(url))
  reconciled.aircraft.mockClear()
})

const NCX = { submissionId: "s1", registration: "9V-NCX", typecode: "A21N" }

describe("what is added by hand", () => {
  it("waits when there is no signal, and goes once there is", async () => {
    net = async () => Promise.reject(new TypeError("network"))
    await submitAircraftToServer(NCX)
    await submitAirportToServer({ submissionId: "s2", icao: "ZZZZ" })
    expect(readWaiting("u1").map((s) => s.kind)).toEqual(["aircraft", "airport"])

    const asked: string[] = []
    net = async (url) => {
      asked.push(url)
      return answer(200, { data: { status: "enriched", enrichedData: { registration: "9V-NCX", typecode: "A21N" } } })
    }
    await flushSubmissions("u1")
    expect(asked).toEqual(["/api/submissions/aircraft", "/api/submissions/airport"])
    expect(reconciled.aircraft).toHaveBeenCalledWith("9V-NCX", { registration: "9V-NCX", typecode: "A21N" })
    expect(readWaiting("u1")).toEqual([])
  })

  it("stops at the first that cannot go, and is let go of when it never will", async () => {
    net = async () => answer(503)
    await submitAircraftToServer(NCX)
    await submitAircraftToServer({ ...NCX, registration: "9V-NCY" })
    let n = 0
    net = async () => (n++, answer(503))
    await flushSubmissions("u1")
    expect(n).toBe(1)
    expect(readWaiting("u1")).toHaveLength(2)
    net = async () => answer(400)
    await flushSubmissions("u1")
    expect(readWaiting("u1")).toEqual([])
  })

  it("is the later one when the same aeroplane is added twice, and only this pilot's", async () => {
    net = async () => answer(401)
    await submitAircraftToServer({ ...NCX, typecode: "A20N" })
    await submitAircraftToServer(NCX)
    expect(readWaiting("u1").map((s) => s.params)).toEqual([NCX])
    expect(readWaiting("u2")).toEqual([])
  })
})
