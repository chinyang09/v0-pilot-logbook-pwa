/**
 * The real app in a real browser, for what no test of the logic can see: that
 * a page opens, a tap does what it says, and a record typed on one device is on
 * the other.
 *
 * Nothing outside is needed. The browser's calls to the app's own API are
 * answered HERE, and the sync by the real route on an in-memory database (the
 * one the engine's own tests use), so two devices are two browser profiles and
 * the server between them is the code that is deployed. Everything else the app
 * asks (weather, lookups) gets no answer, as in the air.
 */

import { chromium, type Browser, type BrowserContext, type Page } from "playwright"
import { vi } from "vitest"
import { FakeDb, fakeClient } from "@/lib/sync/server/__tests__/fake-mongo"
import { createEmptyFlightLog } from "@/lib/utils/flight-calculations"
import { PORT } from "./serve"

const USER = "user-1"
const BASE = `http://localhost:${PORT}`
const held = vi.hoisted(() => {
  const held = { db: null as unknown, client: null as unknown, mongo: () => ({ getMongoClient: async () => ({ ...(held.client as object), db: () => held.db }) }) }
  return held
})
vi.mock("@/lib/mongodb", () => held.mongo())
vi.mock("@/lib/mongodb/client", () => held.mongo())
vi.mock("@/lib/auth/server/session", () => ({
  validateRequestSession: async () => ({ userId: "user-1" }),
  validateSession: async () => ({ userId: "user-1" }),
  assertSameOrigin: () => true,
}))

// The worker's own requests (a page stored for offline) go through the same answers.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1"

let browser: Browser | null = null
const contexts: BrowserContext[] = []

/** A new account with nothing in it. */
export function newAccount() {
  const db = new FakeDb()
  db.collection("counters").docs.push({ _id: USER, seq: 0, backfillState: "done" } as never)
  held.db = db
  held.client = fakeClient
  return {
    /** What the server holds of one collection, the newest word on each record. */
    rows: (collection: string) => (db.collection(collection).docs as unknown as Record<string, unknown>[]).filter((r) => r.deletedAt == null),
    /** Put records on the server, as another device would have. */
    async put(collection: string, rows: object[]) {
      const now = Date.now() - 60_000
      await sync({
        schemaVersion: (await import("@/lib/sync/schema")).SYNC_SCHEMA_VERSION,
        userId: USER,
        items: rows.map((r, i) => ({ id: `seed-${collection}-${i}`, type: "create", collection, data: { createdAt: now, updatedAt: now, deviceId: "seed", ...r }, timestamp: now })),
        cursors: {},
        tombSeq: 0,
        since: 0,
        knownSeq: 0,
      })
    },
  }
}

async function sync(body: unknown) {
  const { POST } = await import("@/app/api/sync/route")
  return (POST as unknown as (r: unknown) => Promise<Response>)({ json: async () => body })
}

async function answer(path: string, method: string, body: unknown): Promise<{ status: number; json: unknown }> {
  const said = async (r: Response) => ({ status: r.status, json: await r.json() })
  if (path === "/api/auth/session") return { status: 200, json: { authenticated: true, user: { id: USER, callsign: "TEST" }, expiresAt: Date.now() + 2e9 } }
  if (path === "/api/sync") return said(await sync(body))
  if (path === "/api/sync/conflicts") {
    const route = await import("@/app/api/sync/conflicts/route")
    const request = { json: async () => body } as Request
    return said(await (method === "POST" ? route.POST(request) : route.GET(request)))
  }
  return { status: 503, json: { error: "no answer in the tests" } }
}

export interface Device {
  page: Page
  context: BrowserContext
  /** What went wrong on the page: every test ends by asking that nothing did. */
  errors: string[]
  offline(on: boolean): Promise<void>
}

const PHONE = { viewport: { width: 411, height: 850 }, hasTouch: true, isMobile: true }
const IPAD = { viewport: { width: 1180, height: 820 }, hasTouch: true }

/** One device, signed in, its first sync done. `worker` lets the service worker run (the offline and update tests). */
export async function device({ ipad = false, worker = false } = {}): Promise<Device> {
  browser ??= await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] })
  const context = await browser.newContext({ ...(ipad ? IPAD : PHONE), serviceWorkers: worker ? "allow" : "block", timezoneId: "Asia/Singapore", locale: "en-SG", acceptDownloads: true })
  contexts.push(context)
  context.setDefaultTimeout(15_000)
  let online = true
  await context.route("**/*", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!online) return route.abort("internetdisconnected")
    if (url.origin !== BASE || !url.pathname.startsWith("/api/") || url.pathname === "/api/manifest") return route.continue()
    const { status, json } = await answer(url.pathname, request.method(), request.postData() ? request.postDataJSON() : null)
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(json) })
  })
  const page = await context.newPage()
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(`${BASE}/login`)
  // The session the sign-in would have left on the device (a passkey needs a person).
  await page.waitForFunction(async () => (await indexedDB.databases()).some((d) => d.name === "PilotLogbook_User"))
  await page.evaluate(
    (userId) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("PilotLogbook_User")
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction("userSession", "readwrite")
          tx.objectStore("userSession").put({ id: "current", userId, callsign: "TEST", expiresAt: Date.now() + 2e9, createdAt: Date.now() })
          tx.oncomplete = () => {
            open.result.close()
            resolve()
          }
        }
      }),
    USER,
  )
  await page.goto(`${BASE}/`)
  await page.getByText("SGT").first().waitFor()
  return {
    page,
    context,
    errors,
    async offline(on) {
      online = !on
      await context.setOffline(on)
    },
  }
}

export const open = (d: Pick<Device, "page">, path: string) => d.page.goto(`${BASE}${path}`)

/** For `afterEach`. Where the test failed, each device's screen as it stood is kept in `e2e/failed/`. */
export async function closeAll({ task }: { task: { name: string; result?: { state?: string } } }) {
  if (task.result?.state === "fail") {
    for (const [i, c] of contexts.entries()) for (const p of c.pages()) await p.screenshot({ path: `e2e/failed/${task.name.slice(0, 60).replace(/[^a-z0-9]+/gi, "-")}-${i + 1}.png` }).catch(() => {})
  }
  await Promise.all(contexts.splice(0).map((c) => c.close()))
}
export async function closeBrowser() {
  await browser?.close()
  browser = null
}

/** Asked again until it holds: what one device did reaches the server, or the other, in its own time. */
export async function until<T>(read: () => T | Promise<T>, holds: (v: T) => boolean, what: string, ms = 20_000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const v = await read()
    if (holds(v)) return v
    if (Date.now() > end) throw new Error(`Never came: ${what}. Last: ${JSON.stringify(v)?.slice(0, 400)}`)
    await new Promise((r) => setTimeout(r, 200))
  }
}

export const dayFromNow = (days: number) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10)

/** A sector flown, as the logbook holds one. */
export const flown = (id: string, flightNumber: string, days: number, more: object = {}) => ({
  ...createEmptyFlightLog(),
  id,
  flightNumber,
  date: dayFromNow(days),
  aircraftReg: "9V-TNA",
  aircraftType: "A20N",
  departureIcao: "WSSS",
  departureIata: "SIN",
  arrivalIcao: "WMKK",
  arrivalIata: "KUL",
  departureTimezone: 8,
  arrivalTimezone: 8,
  scheduledOut: "01:00",
  scheduledIn: "02:05",
  outTime: "01:00",
  offTime: "01:12",
  onTime: "01:52",
  inTime: "02:00",
  blockTime: "01:00",
  flightTime: "00:40",
  multiPilotTime: "01:00",
  picName: "Alan Sample",
  picId: "c1",
  sicName: "Self",
  sicId: "me",
  pilotRole: "SIC",
  sicTime: "01:00",
  ...more,
})

export const ME = { id: "me", name: "Test Pilot", crewId: "1000", isMe: true, defaultSIC: true, roles: ["SIC"] }
export const CAPTAIN = { id: "c1", name: "Alan Sample", crewId: "2000", roles: ["PIC"] }
