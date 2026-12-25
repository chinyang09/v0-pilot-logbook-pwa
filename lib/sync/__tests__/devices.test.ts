/**
 * Several devices on one account, through the REAL client engine (each on an
 * IndexedDB of its own) and the REAL `/api/sync` route: random edits, bins,
 * restores, purges and register writes, on and off the network, with requests
 * lost on the way out, answers lost on the way back, and clocks that are wrong. Afterwards every
 * device holds what the server holds, nothing is left in a queue, and a field
 * only one device ever wrote still says what that device wrote last.
 *
 * Seeded, so a failure names the seed that repeats it. `SYNC_FUZZ=200` runs
 * more of them.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import Dexie from "dexie"
import { IDBFactory, IDBKeyRange } from "fake-indexeddb"
import { FakeDb, fakeClient } from "../server/__tests__/fake-mongo"

import { createEmptyFlightLog } from "@/lib/utils/flight-calculations"

const USER = "user-1"
const server = vi.hoisted(() => ({ db: null as unknown }))
vi.mock("@/lib/mongodb", () => ({ getMongoClient: async () => ({ ...(server as { client?: object }).client, db: () => server.db }) }))
vi.mock("@/lib/auth/server/session", () => ({
  validateRequestSession: async () => ({ userId: "user-1" }),
  assertSameOrigin: () => true,
}))
vi.mock("@/lib/sync/sync-trigger-manager", () => ({ getSyncTriggerManager: () => ({ notifyDataChanged() {} }) }))

type Json = Record<string, unknown>
interface Device {
  name: string
  online: boolean
  /** What the next request meets: lost before the server, or its answer lost after. */
  fault: "" | "lost" | "deaf"
  /** How far its clock is out, ms — and it is put right (or wrong) as it goes. */
  skew: number
  userDb: typeof import("@/lib/db/user-db").userDb
  flights: typeof import("@/lib/db/stores/user/flights.store")
  briefings: typeof import("@/lib/db/stores/user/briefings.store")
  sync: () => Promise<unknown>
}

let current: Device | null = null
let skew = 0
const realNow = Date.now.bind(Date)
let POST: (req: never) => Promise<Response>

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

async function boot(name: string): Promise<Device> {
  vi.resetModules()
  Dexie.dependencies.indexedDB = new IDBFactory()
  Dexie.dependencies.IDBKeyRange = IDBKeyRange
  const { userDb } = await import("@/lib/db/user-db")
  const { syncService } = await import("@/lib/sync/sync-service")
  const flights = await import("@/lib/db/stores/user/flights.store")
  const briefings = await import("@/lib/db/stores/user/briefings.store")
  await userDb.open()
  await userDb.userSession.put({ id: "current", userId: USER, callsign: "T", expiresAt: Date.now() + 1e9 } as never)
  const d: Device = {
    name, online: true, fault: "", skew: 0, userDb, flights, briefings,
    sync: async () => {
      current = d
      skew = d.skew
      try {
        return await syncService.fullSync()
      } finally {
        current = null
      }
    },
  }
  return d
}

beforeEach(async () => {
  skew = 0
  vi.spyOn(Date, "now").mockImplementation(() => realNow() + skew)
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
  const memory = new FakeDb()
  memory.collection("counters").docs.push({ _id: USER, seq: 0, backfillState: "done" })
  server.db = memory
  ;(server as { client?: object }).client = fakeClient as object
  ;({ POST } = (await import("@/app/api/sync/route")) as never)
  vi.stubGlobal("navigator", { get onLine() { return current?.online ?? true } })
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    const d = current!
    if (url !== "/api/sync") return Response.json({ records: [], hasMore: false })
    const fault = d.fault
    d.fault = ""
    if (fault === "lost") throw new TypeError("network")
    skew = 0 // the server's own clock
    const res = await POST({ json: async () => JSON.parse(init.body) } as never)
    const body = JSON.stringify(await res.json())
    skew = d.skew
    if (fault === "deaf") throw new TypeError("network")
    return new Response(body, { status: res.status, headers: { "Content-Type": "application/json" } })
  })
})

const SKIP = new Set(["syncStatus", "serverSeq", "syncedAt", "schemaVersion", "fieldVersions", "_id", "userId", "createdAt", "updatedAt", "deviceId"])
/** A record as a pilot sees it: a blank in any spelling is a blank. */
const seen = (r: Json) => {
  const out: Json = {}
  for (const k of Object.keys(r).sort()) {
    const v = r[k]
    if (SKIP.has(k) || v == null || v === "" || v === 0 || v === false || v === "00:00" || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length)) continue
    out[k] = v
  }
  return out
}
const byId = (rows: Json[]) => Object.fromEntries(rows.map((r) => [r.id as string, seen(r)]).sort((a, b) => ((a[0] as string) < (b[0] as string) ? -1 : 1)))

const NOTAM = (n: number) => ({ id: `A${n}/26`, key: `WADD-${n}`, location: "WADD", text: `RWY ${n} CLSD`, category: "", section: "", fromMs: 1, toMs: 2, schedule: "", lower: "", upper: "" })

/** Each device's own field: nobody else writes it, so nothing may take it away. */
const OWN = ["remarks", "sicName", "flightNumber"] as const

async function run(seed: number, steps = Number(process.env.SYNC_FUZZ_STEPS ?? 60)) {
  const rand = rng(seed)
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]
  const devices = [await boot("phone"), await boot("ipad"), await boot("laptop")]
  const wrote = new Map<string, unknown>()
  const purged = new Set<string>()
  let n = 0

  for (let s = 0; s < steps; s++) {
    const i = Math.floor(rand() * devices.length)
    const d = devices[i]
    const rows = (await d.userDb.flights.toArray()) as { id: string; deletedAt?: number | null }[]
    const live = rows.filter((r) => !r.deletedAt)
    const binned = rows.filter((r) => r.deletedAt)
    const act = async () => {
      const x = rand()
      if (x < 0.14 || !live.length) {
        const f = await d.flights.addFlight({ ...createEmptyFlightLog(), entryType: "flight", isSimulator: false, pilotRole: "SIC", date: "2026-12-2" + Math.floor(rand() * 9), departureIcao: "WSSS", arrivalIcao: "WADD", isLocked: false } as never)
        wrote.set(`${f.id}:made`, true)
      } else if (x < 0.62) {
        const id = pick(live).id
        const v = `${d.name}-${++n}`
        await d.flights.updateFlight(id, { [OWN[i]]: v } as never)
        wrote.set(`${id}:${OWN[i]}`, v)
      } else if (x < 0.72) {
        await d.flights.updateFlight(pick(live).id, { pilotRole: pick(["PIC", "SIC", "PICUS"]) } as never)
      } else if (x < 0.8) await d.flights.deleteFlight(pick(live).id)
      else if (x < 0.87 && binned.length) await d.flights.restoreFlight(pick(binned).id)
      else if (x < 0.9 && binned.length) {
        const id = pick(binned).id
        await d.flights.permanentlyDeleteFlight(id)
        purged.add(id)
      } else await d.briefings.setNotamFlag(NOTAM(Math.floor(rand() * 3)) as never, rand() < 0.5, "brief:1")
    }
    const y = rand()
    if (y < 0.08) d.online = !d.online
    if (y > 0.3 && y < 0.36) d.skew = Math.round((rand() - 0.5) * 4 * 3_600_000)
    skew = d.skew
    if (y > 0.92) d.fault = pick(["lost", "deaf"])
    if (rand() < 0.3) await Promise.all([d.sync(), act()])
    else {
      await act()
      if (rand() < 0.5) await d.sync()
    }
  }
  for (const d of devices) Object.assign(d, { online: true, fault: "" })
  for (let k = 0; k < 4; k++) for (const d of devices) await d.sync()

  const mongo = server.db as { collection: (n: string) => { docs: Json[] } }
  for (const c of ["flights", "notams"] as const) {
    const truth = byId(mongo.collection(c).docs)
    for (const d of devices) {
      expect(byId((await (d.userDb[c] as { toArray(): Promise<unknown> }).toArray()) as Json[]), `seed ${seed}: ${d.name} ${c}`).toEqual(truth)
      expect(await d.userDb.syncQueue.count(), `seed ${seed}: ${d.name} queue`).toBe(0)
    }
    if (c === "flights") {
      for (const [key, v] of wrote) {
        const [id, field] = key.split(":")
        if (purged.has(id)) continue
        expect(truth[id], `seed ${seed}: flight ${id} is gone`).toBeTruthy()
        if (field !== "made") expect(truth[id][field], `seed ${seed}: ${field}`).toBe(v)
      }
    }
  }
}

const flight = (over: Json = {}) => ({ ...createEmptyFlightLog(), entryType: "flight", isSimulator: false, pilotRole: "SIC", date: "2026-12-23", departureIcao: "WSSS", arrivalIcao: "WADD", ...over }) as never

describe("what the phone was not told", () => {
  it("a new flight whose answer was lost does not take back what another device added", async () => {
    const [phone, ipad] = [await boot("phone"), await boot("ipad")]
    const f = await phone.flights.addFlight(flight())
    phone.fault = "deaf"
    await phone.sync()
    await ipad.sync()
    await ipad.flights.updateFlight(f.id, { remarks: "Radar deferred" })
    await ipad.sync()
    skew = 60_000
    await phone.flights.updateFlight(f.id, { flightNumber: "TR288" })
    await phone.sync()
    await ipad.sync()
    for (const d of [phone, ipad]) expect(await d.userDb.flights.get(f.id)).toMatchObject({ remarks: "Radar deferred", flightNumber: "TR288" })
  })

  it("a flight destroyed before its first answer came stays destroyed", async () => {
    const phone = await boot("phone")
    const f = await phone.flights.addFlight(flight())
    phone.fault = "deaf"
    await phone.sync()
    await phone.flights.permanentlyDeleteFlight(f.id)
    await phone.sync()
    await phone.sync()
    expect(await phone.userDb.flights.get(f.id)).toBeUndefined()
  })

  it("an iPad left in a drawer for forty days keeps its unsent edit and drops what is gone", async () => {
    const [phone, ipad] = [await boot("phone"), await boot("ipad")]
    const kept = await phone.flights.addFlight(flight())
    const gone = await phone.flights.addFlight(flight({ date: "2026-12-24" }))
    await phone.sync()
    await ipad.sync()
    ipad.online = false
    await ipad.flights.updateFlight(kept.id, { remarks: "Written offline" })
    await phone.flights.permanentlyDeleteFlight(gone.id)
    await phone.sync()
    // The tombstone has expired with it.
    const later = 40 * 86_400_000
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + later + skew)
    ;(server.db as { collection: (n: string) => { docs: Json[] } }).collection("deletions").docs.length = 0
    await ipad.userDb.userSession.update("current", { expiresAt: realNow() + later * 2 })
    await phone.userDb.userSession.update("current", { expiresAt: realNow() + later * 2 })
    await phone.flights.updateFlight(kept.id, { flightNumber: "TR288" })
    await phone.sync()
    ipad.online = true
    await ipad.sync()
    await phone.sync()
    for (const d of [phone, ipad]) {
      expect(await d.userDb.flights.toArray()).toHaveLength(1)
      expect(await d.userDb.flights.get(kept.id)).toMatchObject({ remarks: "Written offline", flightNumber: "TR288" })
    }
  })
})

describe("three devices, one logbook", () => {
  const seeds = Number(process.env.SYNC_FUZZ ?? 6)
  const from = Number(process.env.SYNC_FUZZ_FROM ?? 1)
  for (let s = from; s < from + seeds; s++) it(`agree, and lose nothing (seed ${s})`, () => run(s), 30_000)
})
