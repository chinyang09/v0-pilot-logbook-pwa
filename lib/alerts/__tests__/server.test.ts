import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Db } from "mongodb"
import { FakeDb } from "@/lib/sync/server/__tests__/fake-mongo"
import type { AircraftMovement } from "@/lib/lookup/aircraft-whereabouts"

const push = vi.hoisted(() => ({ sent: [] as { endpoint: string; body: { title: string; body: string; tag: string }; opts: { TTL: number; topic: string } }[], fail: 0 }))
vi.mock("web-push", () => ({
  default: {
    generateVAPIDKeys: () => ({ publicKey: "pub", privateKey: "priv" }),
    sendNotification: async (s: { endpoint: string }, body: string, opts: { TTL: number; topic: string }) => {
      if (push.fail) throw Object.assign(new Error("no"), { statusCode: push.fail })
      push.sent.push({ endpoint: s.endpoint, body: JSON.parse(body), opts })
    },
  },
}))

import { addSubscription, dropSubscriptions, isWatching, messageFor, notify, publicKey, readSubscription, runAlerts } from "@/lib/alerts/server"

const U = "pilot"
const at = (hhmm: string) => Date.parse(`2026-12-31T${hhmm}:00Z`)
const iso = (hhmm: string) => new Date(at(hhmm)).toISOString()
const sub = (n: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: "BPx_-", auth: "a1" } })
const flight = (id: string, over: object = {}) => ({ id, userId: U, date: "2026-12-31", flightNumber: id, departureIcao: "WSSS", departureIata: "SIN", arrivalIcao: "VHHH", scheduledOut: "08:00", scheduledIn: "12:35", outTime: "", inTime: "", entryType: "flight", deletedAt: null, ...over })
const moving = (over: Partial<AircraftMovement> = {}): AircraftMovement => ({
  flightNumber: "TR119",
  origin: null,
  destination: { icao: "WSSS", iata: "SIN", name: "" },
  scheduledDeparture: iso("02:50"),
  scheduledArrival: iso("06:35"),
  actualDeparture: iso("03:22"),
  actualArrival: null,
  estimatedArrival: iso("06:52"),
  status: "airborne",
  arrival: iso("06:52"),
  ...over,
})

let fake: FakeDb
let db: Db
const read = vi.fn()
const round = (hhmm: string) => runAlerts(db, at(hhmm), read)

beforeEach(async () => {
  fake = new FakeDb()
  db = fake as unknown as Db
  push.sent = []
  push.fail = 0
  read.mockReset().mockResolvedValue({ movement: moving(), standing: "ours" })
  await addSubscription(db, U, "device-1", sub("a"))
  await fake.collection("flights").insertMany([flight("TR982"), flight("TR983", { departureIcao: "VHHH", arrivalIcao: "WSSS", scheduledOut: "14:00", scheduledIn: "18:15" })])
})

describe("the notifications' clock", () => {
  it("tells the first leg's aircraft at the line, once, then that it is down", async () => {
    expect(await round("06:10")).toMatchObject({ watched: 0, told: 0 })
    expect(read).not.toHaveBeenCalled()
    expect(await round("06:15")).toMatchObject({ watched: 1, told: 1 })
    expect(push.sent[0].body).toMatchObject({ title: "TR982 · aircraft not landed", tag: "aircraft:pilot:TR982" })
    expect(await round("06:20")).toMatchObject({ watched: 1, told: 0 })
    read.mockResolvedValue({ movement: moving({ status: "landed", actualArrival: iso("06:51"), arrival: iso("06:51") }), standing: "ours" })
    expect(await round("06:55")).toMatchObject({ told: 1 })
    expect(push.sent[1].body.title).toBe("TR982 · aircraft landed")
    expect(await round("07:00")).toMatchObject({ watched: 0 })
  })

  it("goes by the pilot's own minutes, clock and report", async () => {
    await fake.collection("settings").insertMany([{ id: "settings", userId: U, duty_aircraftAlertMin: 60, display_useZuluTime: false, display_clockSeparator: "none" }])
    fake.collection("flights").docs[0].reportTime = "07:30"
    expect(await round("06:25")).toMatchObject({ watched: 0 })
    expect(await round("06:30")).toMatchObject({ told: 1 })
    expect(push.sent[0].body.body).toContain("lands about 1452.")
  })

  it("asks nothing once it has gone, is binned, or where no device is registered", async () => {
    read.mockResolvedValue("gone")
    expect(await round("06:20")).toMatchObject({ watched: 1, told: 0 })
    expect(await round("06:25")).toMatchObject({ watched: 0 })
    fake.collection("alertLog").docs = []
    fake.collection("flights").docs[0].deletedAt = 5
    expect(await round("06:25")).toMatchObject({ watched: 0 })
    await dropSubscriptions(db, U, "device-1")
    expect(await round("06:25")).toEqual({ pilots: 0, watched: 0, told: 0 })
  })

  it("says it again next round where no device took it, and forgets one that is gone", async () => {
    push.fail = 500
    expect(await round("06:15")).toMatchObject({ told: 0 })
    push.fail = 0
    expect(await round("06:20")).toMatchObject({ told: 1 })
    push.fail = 410
    expect(await notify(db, U, { title: "", body: "" }, "t")).toBe(0)
    expect(fake.collection("pushSubscriptions").docs).toHaveLength(0)
  })
})

describe("the day's reminders", () => {
  const medical = { id: "m", userId: U, code: "MEDICAL", description: "Medical", expiryDate: "2027-01-20", warningDays: 30, criticalDays: 7, deletedAt: null }
  beforeEach(async () => {
    fake.collection("flights").docs = []
    await fake.collection("currencies").insertMany([medical])
  })

  it("come once a day from noon at home, and again the next round where no device took one", async () => {
    expect(await round("03:55")).toMatchObject({ told: 0 })
    push.fail = 500
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    expect(await round("04:00")).toMatchObject({ told: 0 })
    push.fail = 0
    expect(await round("04:05")).toMatchObject({ told: 1 })
    expect(push.sent[0].body).toMatchObject({ title: "Medical · 20 days left", tag: "documents:pilot" })
    expect(await round("04:10")).toMatchObject({ told: 0 })
    expect(await runAlerts(db, at("04:00") + 86_400_000, read)).toMatchObject({ told: 0 })
  })

  it("are off where the pilot has turned them off, and not about a deleted document", async () => {
    await fake.collection("settings").insertMany([{ id: "settings", userId: U, duty_documentAlert: false, duty_aircraftAlertMin: 0 }])
    await fake.collection("flights").insertMany([flight("TR982")])
    expect(await round("06:15")).toMatchObject({ watched: 0, told: 0 })
    fake.collection("settings").docs = []
    fake.collection("alertLog").docs = []
    fake.collection("flights").docs = []
    fake.collection("currencies").docs[0].deletedAt = 5
    expect(await round("06:15")).toMatchObject({ told: 0 })
  })

  it("say a full backup is due", async () => {
    fake.collection("currencies").docs = []
    await fake.collection("flights").insertMany(Array.from({ length: 30 }, (_, i) => flight(`F${i}`, { date: "2026-06-01" })))
    expect(await round("05:00")).toMatchObject({ told: 1 })
    expect(push.sent[0].body.title).toBe("Full backup due")
    expect(await round("05:05")).toMatchObject({ told: 0 })
  })
})

describe("whether a device is being watched for", () => {
  it("is yes while the rounds go on, and says when they have stopped", async () => {
    // Just turned on, before its first round.
    expect(await isWatching(db, U, "device-1", Date.now())).toBe("yes")
    const later = Date.now() + 3_600_000
    expect(await isWatching(db, U, "device-1", later)).toBe("stopped")
    await runAlerts(db, later, read)
    expect(await isWatching(db, U, "device-1", later + 5 * 60_000)).toBe("yes")
    expect(await isWatching(db, U, "device-1", later + 16 * 60_000)).toBe("stopped")
  })

  it("is not for a round that could not read the pilot's flights, nor a device that is not registered", async () => {
    const later = Date.now() + 3_600_000
    vi.spyOn(fake.collection("flights"), "find").mockImplementation(() => {
      throw new Error("down")
    })
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    await runAlerts(db, later, read)
    expect(await isWatching(db, U, "device-1", later)).toBe("stopped")
    expect(await isWatching(db, U, "device-2", later)).toBe("unknown")
    expect(await isWatching(db, "other", "device-1", later)).toBe("unknown")
  })
})

describe("what a device is sent", () => {
  const words = { title: "TR982 · aircraft not landed", body: "TR119 lands about 0652Z." }

  it("is declarative for an iPhone or iPad whose worker reads one, and plain everywhere else", () => {
    const apple = { endpoint: "https://web.push.apple.com/abc" }
    const plain = { ...words, tag: "t" }
    expect(JSON.parse(messageFor({ ...apple, declarative: true }, words, "t", "https://app.test"))).toEqual({
      web_push: 8030,
      mutable: true,
      notification: { ...plain, navigate: "https://app.test/" },
    })
    expect(JSON.parse(messageFor(apple, words, "t", "https://app.test"))).toEqual(plain)
    expect(JSON.parse(messageFor({ ...sub("a"), declarative: true }, words, "t", "https://app.test"))).toEqual(plain)
  })

  it("waits for a device out of reach until the departure, the newest of a flight alone", async () => {
    await notify(db, U, words, "aircraft:pilot:TR982", { untilMs: Date.now() + 90 * 60_000 })
    await notify(db, U, words, "aircraft:pilot:TR982", { untilMs: Date.now() - 60_000 })
    await notify(db, U, words, "test")
    const [a, b, c] = push.sent.map((s) => s.opts)
    expect(a.TTL).toBeGreaterThan(5390)
    expect(b.TTL).toBe(1800)
    expect(a.topic).toMatch(/^[\w-]{32}$/)
    expect(b.topic).toBe(a.topic)
    expect(c.topic).not.toBe(a.topic)
  })
})

describe("a device's address", () => {
  it("is a browser's push service and nothing else", () => {
    expect(readSubscription(sub("a"))).not.toBeNull()
    expect(readSubscription({ ...sub("a"), endpoint: "https://web.push.apple.com/abc" })).not.toBeNull()
    for (const endpoint of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/x", "https://fcm.googleapis.com.evil.test/x", "https://fcm.googleapis.com:8443/x", "nonsense"])
      expect(readSubscription({ ...sub("a"), endpoint })).toBeNull()
    expect(readSubscription({ endpoint: sub("a").endpoint, keys: { p256dh: "x y", auth: "a" } })).toBeNull()
  })

  it("is one a device, and the pilot's who is signed in on it now", async () => {
    await addSubscription(db, U, "device-1", sub("b"))
    await addSubscription(db, "other", "device-1", sub("b"))
    expect(fake.collection("pushSubscriptions").docs).toMatchObject([{ userId: "other", endpoint: sub("b").endpoint }])
    expect(await publicKey(db)).toBe("pub")
  })
})
