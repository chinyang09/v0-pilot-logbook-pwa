import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Db } from "mongodb"
import { FakeDb } from "@/lib/sync/server/__tests__/fake-mongo"
import type { AircraftMovement } from "@/lib/lookup/aircraft-whereabouts"

const push = vi.hoisted(() => ({ sent: [] as { endpoint: string; body: { title: string; body: string; tag: string } }[], fail: 0 }))
vi.mock("web-push", () => ({
  default: {
    generateVAPIDKeys: () => ({ publicKey: "pub", privateKey: "priv" }),
    sendNotification: async (s: { endpoint: string }, body: string) => {
      if (push.fail) throw Object.assign(new Error("no"), { statusCode: push.fail })
      push.sent.push({ endpoint: s.endpoint, body: JSON.parse(body) })
    },
  },
}))

import { addSubscription, dropSubscriptions, notify, publicKey, readSubscription, runAlerts } from "@/lib/alerts/server"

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
