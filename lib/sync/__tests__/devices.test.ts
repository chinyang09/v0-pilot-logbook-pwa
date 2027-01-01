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

// Three engines and a server: seconds on a busy machine, and one cut short leaves its records to the next.
vi.setConfig({ testTimeout: 30_000 })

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
  backup: typeof import("@/lib/backup/store")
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
  const backup = await import("@/lib/backup/store")
  await userDb.open()
  await userDb.userSession.put({ id: "current", userId: USER, callsign: "T", expiresAt: Date.now() + 1e9 } as never)
  const d: Device = {
    name, online: true, fault: "", skew: 0, userDb, flights, briefings, backup,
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

describe("a device a month behind, on a link that drops half way", () => {
  /** Two devices with twelve flights, one purged elsewhere, forty days on. */
  async function behind() {
    const [phone, ipad] = [await boot("phone"), await boot("ipad")]
    const ids: string[] = []
    for (let i = 1; i <= 12; i++) ids.push((await phone.flights.addFlight(flight({ date: `2026-11-${String(i).padStart(2, "0")}` }))).id)
    await phone.sync()
    await ipad.sync()
    await phone.flights.permanentlyDeleteFlight(ids[0])
    await phone.sync()
    const later = 40 * 86_400_000
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + later + skew)
    ;(server.db as { collection: (n: string) => { docs: Json[] } }).collection("deletions").docs.length = 0
    for (const d of [phone, ipad]) await d.userDb.userSession.update("current", { expiresAt: realNow() + later * 2 })
    return { phone, ipad, ids }
  }
  const whole = async (d: Device) => ((await d.userDb.syncMeta.get("lastSync")) as { lastSyncAt?: number } | undefined)?.lastSyncAt !== 0

  it("keeps what it has until all of it has arrived, then lets go of what is gone", async () => {
    const { ipad, ids } = await behind()
    // The answer that says "start again" gets through; the next one does not.
    const send = globalThis.fetch
    let asks = 0
    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
      if (url === "/api/sync" && ++asks === 2) throw new TypeError("network")
      return send(url, init as never)
    })
    expect(await ipad.sync()).toMatchObject({ ok: false })
    expect(await ipad.userDb.flights.count()).toBe(12)
    expect(await whole(ipad)).toBe(false)

    // A flight added here meanwhile, pushed in the same cycle as the rest comes down.
    const mine = await ipad.flights.addFlight(flight({ date: "2027-01-20", flightNumber: "TR999" }))
    expect(await ipad.sync()).toMatchObject({ ok: true })
    expect(await whole(ipad)).toBe(true)
    const held = new Set((await ipad.userDb.flights.toArray()).map((f) => f.id))
    expect(held.has(ids[0])).toBe(false)
    expect(held.has(mine.id)).toBe(true)
    expect(held.size).toBe(12)
    // Finished: the next purge elsewhere comes as a tombstone, not as another sweep.
    expect((await ipad.userDb.syncMeta.get("resync"))?.value).toBeNull()
  })

  it("remembers what has come when the app is closed between two pages", async () => {
    const { ipad, ids } = await behind()
    const send = globalThis.fetch
    let asks = 0
    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
      if (url !== "/api/sync") return send(url, init as never)
      // Four flights a page, and nothing after the second.
      if (++asks === 4) throw new TypeError("network")
      return send(url, { ...init, body: JSON.stringify({ ...JSON.parse(init.body), limit: 4 }) } as never)
    })
    await ipad.sync()
    expect(await ipad.userDb.flights.count()).toBe(12)
    const { value } = (await ipad.userDb.syncMeta.get("resync")) as { value: Record<string, string[]> }
    expect(value.flights.length).toBeGreaterThan(0)
    expect(value.flights.length).toBeLessThan(11)
    await ipad.sync()
    expect((await ipad.userDb.flights.toArray()).map((f) => f.id).sort()).toEqual(ids.slice(1).sort())
  })
})

describe("another pilot's session on this phone", () => {
  it("takes nothing of this logbook, and the edit waits here", async () => {
    const a = await boot("a")
    const kept = () => (server.db as FakeDb).collection("flights").docs as Json[]
    // Signed in here as somebody else: the cookie is USER's, the logbook is not.
    await a.userDb.userSession.put({ id: "current", userId: "someone-else", callsign: "S", expiresAt: Date.now() + 1e9 } as never)
    await a.flights.addFlight(flight())
    expect(await a.sync()).toMatchObject({ ok: false })
    expect(kept()).toHaveLength(0)
    expect(await a.userDb.syncQueue.count()).toBe(1)
    // The right pilot signed in again: it goes.
    await a.userDb.userSession.put({ id: "current", userId: USER, callsign: "T", expiresAt: Date.now() + 1e9 } as never)
    expect(await a.sync()).toMatchObject({ ok: true })
    expect(kept()).toHaveLength(1)
  })
})

describe("one route's notes, written on two devices with no signal", () => {
  it("keeps both: the SID off the phone, the STAR off the iPad, a frequency and a line each", async () => {
    const [phone, ipad] = [await boot("phone"), await boot("ipad")]
    await phone.briefings.saveProcedureNote("WSSS-VVTS", "sid", "sector", "02: 6A")
    await phone.briefings.saveBriefingNote("airport", "VVTS", { community: "Vacate left" })
    await phone.sync()
    await ipad.sync()
    phone.online = ipad.online = false
    await phone.briefings.saveProcedureNote("WSSS-VVTS", "sid", "sector", "02: 6A\n20: 9B")
    await phone.briefings.saveBriefingNote("route", "WSSS-VVTS", { frequencies: [{ fir: "WSJC", wp: "DOLOX", freq: "134.9" }] })
    await phone.briefings.saveBriefingNote("airport", "VVTS", { community: "Vacate left\nGND 121.9" })
    await ipad.briefings.saveProcedureNote("WSSS-VVTS", "star", "sector", "25R: 2D")
    await ipad.briefings.saveBriefingNote("route", "WSSS-VVTS", { frequencies: [{ fir: "VVTS", wp: "ESPOB", freq: "120.1" }] })
    await ipad.briefings.saveBriefingNote("airport", "VVTS", { community: "Vacate left\nAPU on stand" })
    phone.online = ipad.online = true
    await phone.sync()
    await ipad.sync()
    await phone.sync()
    for (const d of [phone, ipad]) {
      const route = (await d.briefings.getBriefingNote("route", "WSSS-VVTS"))!
      expect(route.procedures).toMatchObject({ sid: { sector: "02: 6A\n20: 9B" }, star: { sector: "25R: 2D" } })
      expect(route.frequencies.map((r) => r.freq).sort()).toEqual(["120.1", "134.9"])
      const field = (await d.briefings.getBriefingNote("airport", "VVTS"))!.community.split("\n")
      expect(field).toHaveLength(3)
      expect(field).toEqual(expect.arrayContaining(["Vacate left", "GND 121.9", "APU on stand"]))
    }
    // A line taken off with nobody else writing stays off.
    await phone.briefings.saveBriefingNote("airport", "VVTS", { community: "GND 121.9" })
    await phone.sync()
    await ipad.sync()
    expect((await ipad.briefings.getBriefingNote("airport", "VVTS"))!.community).toBe("GND 121.9")
  })
})

describe("a backup put back", () => {
  it("brings back a flight destroyed on every device, and a second restore adds nothing", async () => {
    const [phone, ipad] = [await boot("phone"), await boot("ipad")]
    const f = await phone.flights.addFlight(flight())
    const other = await phone.flights.addFlight(flight({ date: "2026-12-24" }))
    await phone.sync()
    await ipad.sync()
    const file = JSON.parse(JSON.stringify(await phone.backup.takeBackup()))
    await phone.flights.updateFlight(other.id, { remarks: "Since the backup" })
    await phone.flights.permanentlyDeleteFlight(f.id)
    await phone.sync()
    await ipad.sync()
    expect(await ipad.userDb.flights.toArray()).toHaveLength(1)
    const plan = await ipad.backup.readyRestore(file)
    expect(plan.add.flights).toHaveLength(1)
    expect(plan.differ).toBe(1)
    await ipad.backup.applyRestore(plan)
    await ipad.flights.updateFlight(f.id, { remarks: "Back" })
    await ipad.sync()
    await phone.sync()
    await ipad.sync()
    for (const d of [phone, ipad]) {
      expect(await d.userDb.flights.get(f.id)).toMatchObject({ remarks: "Back" })
      expect(await d.userDb.flights.get(other.id)).toMatchObject({ remarks: "Since the backup" })
      expect(await d.userDb.syncQueue.count()).toBe(0)
    }
    expect((await phone.backup.readyRestore(file)).add).toEqual({})
  })

  it("goes onto a new, empty account", async () => {
    const old = await boot("old")
    const f = await old.flights.addFlight(flight())
    await old.briefings.saveProcedureNote("WSSS-VVTS", "sid", "sector", "02: 6A")
    const file = JSON.parse(JSON.stringify(await old.backup.takeBackup()))
    const phone = await boot("new phone")
    await phone.sync()
    await phone.backup.applyRestore(await phone.backup.readyRestore(file))
    await phone.sync()
    const ipad = await boot("ipad")
    await ipad.sync()
    expect(await ipad.userDb.flights.get(f.id)).toMatchObject({ flightNumber: f.flightNumber })
    expect((await ipad.briefings.getBriefingNote("route", "WSSS-VVTS"))!.procedures!.sid!.sector).toBe("02: 6A")
  })

  it("waits until this device has heard the account", async () => {
    const phone = await boot("phone")
    await expect(phone.backup.readyRestore(await phone.backup.takeBackup())).rejects.toThrow(/sync once/)
  })
})

describe("a server that answers and cannot save", () => {
  /** The database refuses what `refuse` says, inside the transaction. */
  const failing = (refuse: (op: Json) => boolean) => {
    const coll = (server.db as { collection: (n: string) => { bulkWrite: (ops: Json[], o: unknown) => Promise<unknown> } }).collection("flights")
    const write = coll.bulkWrite.bind(coll)
    coll.bulkWrite = async (ops, o) => {
      if (ops.some(refuse)) throw new Error("you are over your space quota")
      return write(ops, o)
    }
    return () => void (coll.bulkWrite = write)
  }
  const isFlight = (id: string) => (op: Json) => (op.replaceOne as { replacement?: { id?: string } })?.replacement?.id === id

  it("keeps the edit, counted as unsent, for as long as it takes, and under the other device's changes", async () => {
    const [phone, ipad] = [await boot("phone"), await boot("ipad")]
    const f = await phone.flights.addFlight(flight())
    await phone.sync()
    await ipad.sync()
    const mend = failing(() => true)
    await phone.flights.updateFlight(f.id, { remarks: "Radar deferred" })
    for (let n = 0; n < 8; n++) await phone.sync()
    expect(await phone.userDb.syncQueue.count()).toBe(1)
    mend()
    await ipad.flights.updateFlight(f.id, { flightNumber: "TR288" })
    await ipad.sync()
    await phone.sync()
    await ipad.sync()
    for (const d of [phone, ipad]) expect(await d.userDb.flights.get(f.id)).toMatchObject({ remarks: "Radar deferred", flightNumber: "TR288" })
    expect(await phone.userDb.syncQueue.count()).toBe(0)
  })

  it("lets everything else through past the one record it cannot take, and still hears the other device", async () => {
    const [phone, ipad] = [await boot("phone"), await boot("ipad")]
    const made = []
    for (let n = 0; n < 30; n++) made.push(await phone.flights.addFlight(flight({ flightNumber: `TR${n}` })))
    const bad = made[7].id
    failing(isFlight(bad))
    for (let n = 0; n < 5; n++) await phone.sync()
    const theirs = await ipad.flights.addFlight(flight({ flightNumber: "TR999" }))
    await ipad.sync()
    await phone.sync()
    expect((await phone.userDb.syncQueue.toArray()).map((q) => q.recordId)).toEqual([bad])
    expect(await phone.userDb.flights.get(theirs.id)).toBeTruthy()
    expect(await ipad.userDb.flights.count()).toBe(30)
  })

  it("sends again what an earlier build gave up on", async () => {
    const phone = await boot("phone")
    const f = await phone.flights.addFlight(flight())
    await phone.sync()
    await phone.flights.updateFlight(f.id, { remarks: "Radar deferred" })
    await phone.userDb.syncQueue.clear()
    await phone.userDb.flights.update(f.id, { syncStatus: "error" })
    skew = phone.skew = 120_000
    await phone.sync()
    const docs = (server.db as { collection: (n: string) => { docs: Json[] } }).collection("flights").docs
    expect(docs.find((d) => d.id === f.id)).toMatchObject({ remarks: "Radar deferred" })
  })
})

describe("three devices, one logbook", () => {
  const seeds = Number(process.env.SYNC_FUZZ ?? 6)
  const from = Number(process.env.SYNC_FUZZ_FROM ?? 1)
  for (let s = from; s < from + seeds; s++) it(`agree, and lose nothing (seed ${s})`, () => run(s), 30_000)
})
