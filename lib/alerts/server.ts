/**
 * Notifications to a phone with the app closed (SERVER-ONLY).
 *
 * A device that turns them on registers its push address (`pushSubscriptions`,
 * one row an address). Every five minutes the gateway Worker's clock calls
 * `/api/alerts/run` (the hosting plan's own clock runs once a day), which looks
 * at the next duty of each pilot with a device registered and, from the line
 * their settings name to its departure, asks where the aircraft is: the Flight
 * Deck's own reading (`fetchDutyLookups`). What was told is kept per flight
 * (`alertLog`), so nothing is said twice. Once a day, at noon at home, the same
 * clock looks at the documents and the last full backup (`reminders.ts`).
 *
 * The signing key is made once, by the first device to ask, and kept in the
 * database (`appSecrets`); it never leaves the server.
 */

import { createHash } from "node:crypto"
import type { Db } from "mongodb"
import webpush from "web-push"
import { flightAsks, fetchDutyLookups } from "@/lib/lookup/duty-lookups"
import { lookupFromEdge } from "@/lib/lookup/handoff"
import { standingOf } from "@/lib/lookup/aircraft-whereabouts"
import { airportCodes } from "@/lib/airports/airport-codes"
import { resolveSettings, type SyncedPreferences } from "@/lib/settings/user-settings"
import { newestCopies } from "@/lib/sync/server/plan"
import { toWireRecord } from "@/lib/sync/schema"
import { isOperatedFlight } from "@/lib/utils/entry-type"
import { dutySectorsOf } from "@/lib/utils/dashboard/duty-flights"
import { reportMinutesOf, scheduledOutMs } from "@/lib/utils/flight-day"
import { utcMidnightMs } from "@/lib/utils/date"
import { checkTimesOf } from "@/lib/utils/roster/duty-times"
import { formatInstant } from "@/lib/utils/tz-format"
import type { FlightLog } from "@/types/entities/flight.types"
import type { Currency } from "@/types/entities/roster.types"
import { backupReminder, documentReminder, reminderHours, type RemindersSaid } from "./reminders"
import { WATCH_AFTER_STD_MS, alertStep, alertWords, type AlertQuestion, type AlertState, type AlertWords } from "./inbound-alert"

export const PUSH_SUBSCRIPTIONS = "pushSubscriptions"
const ALERT_LOG = "alertLog"
const SECRETS = "appSecrets"
const MIN = 60_000
const DAY = 86_400_000
/** A pilot's phones and tablets; more than this is not one pilot's. */
const MAX_DEVICES = 10
/** How long the push service holds one for a device out of reach, where nothing says. */
const PUSH_TTL_S = 30 * 60
/** Three rounds missed: the clock has stopped, and silence says nothing. */
const STOPPED_MS = 15 * MIN

interface PushRow {
  _id?: unknown
  userId: string
  deviceId: string
  endpoint: string
  keys: { p256dh: string; auth: string }
  /** Its worker reads a declarative message (`messageFor`). */
  declarative?: boolean
  createdAt: Date
  /** The last round this pilot's flights were looked at in. */
  lookedAt?: Date
}
interface VapidRow {
  _id: string
  publicKey: string
  privateKey: string
}

/** The browsers' own push services, and nothing else: the server posts to what it is given. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^(web|api)\.push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/]

export function readSubscription(v: unknown): Pick<PushRow, "endpoint" | "keys"> | null {
  const s = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null
  if (typeof s?.endpoint !== "string" || s.endpoint.length > 1000) return null
  let url: URL
  try {
    url = new URL(s.endpoint)
  } catch {
    return null
  }
  if (url.protocol !== "https:" || url.port || !PUSH_HOSTS.some((h) => h.test(url.hostname))) return null
  const { p256dh, auth } = s.keys ?? {}
  const key = (k: unknown, max: number): k is string => typeof k === "string" && k.length > 0 && k.length <= max && /^[\w+/=-]+$/.test(k)
  return key(p256dh, 120) && key(auth, 60) ? { endpoint: s.endpoint, keys: { p256dh, auth } } : null
}

async function vapid(db: Db): Promise<VapidRow> {
  const secrets = db.collection<VapidRow>(SECRETS)
  const held = await secrets.findOne({ _id: "vapid" })
  if (held) return held
  // Two devices at once: one key is kept, and both read it back.
  await secrets.updateOne({ _id: "vapid" }, { $setOnInsert: webpush.generateVAPIDKeys() }, { upsert: true }).catch(() => undefined)
  return (await secrets.findOne({ _id: "vapid" }))!
}

export const publicKey = async (db: Db): Promise<string> => (await vapid(db)).publicKey

export async function addSubscription(db: Db, userId: string, deviceId: string, input: unknown, declarative = false): Promise<boolean> {
  const sub = readSubscription(input)
  if (!sub || !/^[\w-]{8,64}$/.test(deviceId)) return false
  const rows = db.collection<PushRow>(PUSH_SUBSCRIPTIONS)
  // One address a device, and one pilot an address: whoever is signed in on it now.
  await rows.deleteMany({ $or: [{ deviceId, endpoint: { $ne: sub.endpoint } }, { endpoint: sub.endpoint, userId: { $ne: userId } }] })
  if ((await rows.countDocuments({ userId, endpoint: { $ne: sub.endpoint } })) >= MAX_DEVICES) return false
  await rows.updateOne({ endpoint: sub.endpoint }, { $set: { userId, deviceId, keys: sub.keys, declarative }, $setOnInsert: { createdAt: new Date() } }, { upsert: true })
  return true
}

/** Whether this device will be told: registered, and its pilot's flights being looked at. */
export async function isWatching(db: Db, userId: string, deviceId: string, nowMs: number): Promise<"yes" | "stopped" | "unknown"> {
  const row = await db.collection<PushRow>(PUSH_SUBSCRIPTIONS).findOne({ userId, deviceId })
  if (!row) return "unknown"
  return nowMs - Math.max(new Date(row.lookedAt ?? 0).getTime(), new Date(row.createdAt).getTime()) < STOPPED_MS ? "yes" : "stopped"
}

export async function dropSubscriptions(db: Db, userId: string, deviceId?: string): Promise<void> {
  await db.collection<PushRow>(PUSH_SUBSCRIPTIONS).deleteMany(deviceId ? { userId, deviceId } : { userId })
}

/**
 * What a device is sent. An iPhone or iPad has it DECLARATIVELY: the worker is
 * still asked first (`mutable`, so a tap brings the app forward as it stands),
 * and where it does not run, its storage cleared after weeks unopened, the
 * system shows the same words itself.
 */
export function messageFor(device: Pick<PushRow, "endpoint" | "declarative">, words: AlertWords, tag: string, site: string): string {
  if (!device.declarative || !new URL(device.endpoint).hostname.endsWith(".push.apple.com")) return JSON.stringify({ ...words, tag })
  return JSON.stringify({ web_push: 8030, mutable: true, notification: { ...words, tag, navigate: `${site}/` } })
}

/**
 * To each of a pilot's devices; how many took it. A device that is gone is
 * forgotten. One out of reach is told when it is back, until `untilMs`, and only
 * the newest of a tag (the push service keeps one message a topic).
 */
export async function notify(db: Db, userId: string, words: AlertWords, tag: string, to: { deviceId?: string; untilMs?: number; quiet?: boolean } = {}): Promise<number> {
  const { deviceId, untilMs, quiet } = to
  const rows = db.collection<PushRow>(PUSH_SUBSCRIPTIONS)
  const devices = await rows.find(deviceId ? { userId, deviceId } : { userId }).limit(MAX_DEVICES).toArray()
  if (devices.length === 0) return 0
  const { publicKey: pub, privateKey } = await vapid(db)
  const site = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || "localhost"}`
  const TTL = Math.max(PUSH_TTL_S, untilMs ? Math.round((untilMs - Date.now()) / 1000) : 0)
  const topic = createHash("sha256").update(tag).digest("base64url").slice(0, 32)
  const sent = await Promise.all(
    devices.map(async (d) => {
      try {
        await webpush.sendNotification({ endpoint: d.endpoint, keys: d.keys }, messageFor(d, words, tag, site), {
          vapidDetails: { subject: site, publicKey: pub, privateKey },
          TTL,
          topic,
          urgency: quiet ? "normal" : "high",
          timeout: 10_000,
        })
        return true
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) await rows.deleteOne({ endpoint: d.endpoint })
        else console.error("[Alerts] Push not taken:", status ?? (err as Error).message)
        return false
      }
    }),
  )
  return sent.filter(Boolean).length
}

/** The report, as every other page has it: moved by the company, else the company's minutes before the schedule. */
export function reportMsOf(f: FlightLog, settings: SyncedPreferences): number | null {
  const std = scheduledOutMs(f)
  if (std === null) return null
  const moved = reportMinutesOf(f)
  const day = utcMidnightMs(f.date)
  return moved !== null && Number.isFinite(day) ? day + moved * MIN : std - checkTimesOf(settings.dutyTimeDefaults)(f.date).report * MIN
}

/** The first leg of a duty not gone yet, whose aircraft is watched at `nowMs`. */
export function watchedLegs(flights: readonly FlightLog[], settings: SyncedPreferences, nowMs: number): { flight: FlightLog; reportMs: number; stdMs: number }[] {
  const lead = settings.dutyTimeDefaults.aircraftAlertMin
  if (!lead) return []
  return flights.flatMap((flight) => {
    if (!isOperatedFlight(flight) || !flight.flightNumber || flight.outTime) return []
    const stdMs = scheduledOutMs(flight)
    const reportMs = reportMsOf(flight, settings)
    if (stdMs === null || reportMs === null || nowMs < reportMs - lead * MIN || nowMs > stdMs + WATCH_AFTER_STD_MS) return []
    return dutySectorsOf(flights, flight)[0]?.id === flight.id ? [{ flight, reportMs, stdMs }] : []
  })
}

const asks = flightAsks((route, params) => lookupFromEdge(route, params))

/** Where the aircraft for `flight` is; null where nothing says, "gone" once it has left or is cancelled. */
async function readInbound(flight: FlightLog, stdMs: number, nowMs: number): Promise<AlertQuestion["inbound"] | "gone"> {
  const l = await fetchDutyLookups([flight], asks, { onward: false })
  const g = l.gates[flight.id]
  const gates = g?.status === "done" ? g.gates : null
  if (gates?.cancelled || gates?.times?.actualDeparture || gates?.times?.takeOff) return "gone"
  const movement = l.inbound?.status === "done" ? l.inbound.whereabouts.inbound : null
  if (!movement) return null
  const dep = { icao: flight.departureIcao, iata: flight.departureIata }
  return { movement, standing: standingOf(movement, { dep, depGate: gates?.departure.gate, offMs: stdMs, nowMs }) }
}

type LogRow = AlertState & { _id: string; userId: string; purgeAt: Date }

type ReminderRow = RemindersSaid & { _id: string; userId: string; day: string; purgeAt: Date }
/** What was said of a document outlasts its longest warning. */
const REMINDERS_KEPT_MS = 400 * DAY

/** The day's reminders, once a day: the documents and the backup. */
async function remind(db: Db, userId: string, settings: SyncedPreferences, nowMs: number): Promise<number> {
  const { documentAlert, backupAlert } = settings.dutyTimeDefaults
  if ((!documentAlert && !backupAlert) || !reminderHours(nowMs)) return 0
  const log = db.collection<ReminderRow>(ALERT_LOG)
  const _id = `reminders:${userId}`
  const today = new Date(nowMs).toISOString().slice(0, 10)
  const was = await log.findOne({ _id })
  if (was?.day === today) return 0
  const [docs, flights] = await Promise.all([
    documentAlert ? db.collection("currencies").find({ userId }).toArray() : [],
    backupAlert ? db.collection("flights").countDocuments({ userId, deletedAt: null }) : 0,
  ])
  const held = [...newestCopies(docs).byId.values()].map((d) => toWireRecord(d) as unknown as Currency).filter((c) => c.deletedAt == null)
  const documents = documentAlert ? documentReminder(held, nowMs, was?.documents) : { words: null, said: was?.documents ?? {} }
  const backup = backupAlert ? backupReminder(settings.backupAt, flights, nowMs, was?.backup) : { words: null, said: was?.backup }
  // Kept before they are sent, as a flight's are.
  await log.updateOne({ _id }, { $set: { userId, day: today, documents: documents.said, backup: backup.said ?? "", purgeAt: new Date(nowMs + REMINDERS_KEPT_MS) } }, { upsert: true })
  const send = async (words: AlertWords | null, tag: string, undo: Partial<ReminderRow>) => {
    if (!words) return 0
    if ((await notify(db, userId, words, tag, { untilMs: nowMs + DAY, quiet: true })) > 0) return 1
    await log.updateOne({ _id }, { $set: { ...undo, day: was?.day ?? "" } })
    return 0
  }
  const told = await send(documents.words, `documents:${userId}`, { documents: was?.documents ?? {} })
  return told + (await send(backup.words, `backup:${userId}`, { backup: was?.backup ?? "" }))
}

/** One round of the clock. `read` is given by the tests. */
export async function runAlerts(db: Db, nowMs: number, read: typeof readInbound = readInbound): Promise<{ pilots: number; watched: number; told: number }> {
  const users = (await db.collection<PushRow>(PUSH_SUBSCRIPTIONS).distinct("userId")) as string[]
  const out = { pilots: users.length, watched: 0, told: 0 }
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  for (const userId of users) {
    try {
      const [row, docs] = await Promise.all([
        db.collection("settings").findOne({ userId, id: "settings" }),
        db.collection("flights").find({ userId, date: { $gte: day(nowMs - DAY), $lte: day(nowMs + DAY) } }).toArray(),
      ])
      const settings = resolveSettings(row as Record<string, unknown> | null)
      const flights = [...newestCopies(docs).byId.values()].map((d) => toWireRecord(d) as unknown as FlightLog).filter((f) => f.deletedAt == null)
      const log = db.collection<LogRow>(ALERT_LOG)
      for (const { flight, reportMs, stdMs } of watchedLegs(flights, settings, nowMs)) {
        const _id = `aircraft:${userId}:${flight.id}`
        const was: AlertState = (await log.findOne({ _id })) ?? { said: "none" }
        if (was.said === "done") continue
        out.watched++
        const inbound = await read(flight, stdMs, nowMs)
        const q: AlertQuestion = {
          nowMs,
          reportMs,
          stdMs,
          leadMin: settings.dutyTimeDefaults.aircraftAlertMin,
          dep: { icao: flight.departureIcao, iata: flight.departureIata },
          inbound: inbound === "gone" ? null : inbound,
        }
        const { tell, next } = inbound === "gone" ? { tell: null, next: { said: "done" as const } } : alertStep(q, was)
        // Kept before it is sent: a round cut short says nothing twice.
        await log.updateOne({ _id }, { $set: { userId, ...next, purgeAt: new Date(stdMs + 7 * DAY) } }, { upsert: true })
        if (!tell) continue
        const words = alertWords(tell, { ...q, flightNumber: flight.flightNumber, registration: flight.aircraftReg }, (ms) => formatInstant(ms, settings.display), airportCodes(settings.display.airportIdentifier).short)
        if ((await notify(db, userId, words, _id, { untilMs: stdMs })) > 0) out.told++
        // No device took it: said again next round, not counted as said.
        else await log.updateOne({ _id }, { $set: { said: was.said, landMs: was.landMs ?? null } })
      }
      out.told += await remind(db, userId, settings, nowMs)
      await db.collection<PushRow>(PUSH_SUBSCRIPTIONS).updateMany({ userId }, { $set: { lookedAt: new Date(nowMs) } })
    } catch (err) {
      console.error("[Alerts] A pilot was not looked at:", (err as Error).message)
    }
  }
  return out
}
