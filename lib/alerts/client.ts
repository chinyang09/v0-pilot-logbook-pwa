"use client"

/**
 * Notifications on THIS device: whether it can have them, whether they are on,
 * and turning them on and off. What is asked of the server is only its address;
 * what is told, and when, is `lib/alerts/server.ts`.
 */

import { askServer } from "@/lib/utils/ask-server"
import { getOrCreateDeviceId } from "@/lib/utils/device"

/** `install`: an iPhone or iPad has them only for the installed app. `blocked`: turned off in the device's settings. */
export type PushState = "unsupported" | "install" | "blocked" | "off" | "on"

const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window

export async function pushState(): Promise<PushState> {
  if (!canPush()) return "standalone" in navigator && !(navigator as { standalone?: boolean }).standalone ? "install" : "unsupported"
  if (Notification.permission === "denied") return "blocked"
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()
  return sub && Notification.permission === "granted" ? "on" : "off"
}

/** What the worker in charge can show: 0 nothing (an older build's shows the browser's own words), 1 ours, 2 declarative ones too. */
function workerShows(worker: ServiceWorker): Promise<number> {
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve(0), 1500)
    channel.port1.onmessage = (e) => {
      clearTimeout(timer)
      resolve(Number(e.data) || 1)
    }
    worker.postMessage({ type: "CAN_NOTIFY" }, [channel.port2])
  })
}

/** This device's address kept by the server, with how it may be told. */
const keep = (subscription: PushSubscription | null | undefined, shows: number) =>
  askServer("/api/alerts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ deviceId: getOrCreateDeviceId(), subscription, declarative: shows >= 2 }),
  })

const bytesOf = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))

/** "" once on; else why it is not. The permission is asked inside the tap. */
export async function turnOnPush(): Promise<string> {
  if ((await Notification.requestPermission()) !== "granted") return Notification.permission === "denied" ? "Blocked in this device's settings" : "Not allowed"
  const registration = await navigator.serviceWorker.getRegistration()
  const shows = registration?.active ? await workerShows(registration.active) : 0
  if (!registration || !shows) return "Update the app first"
  try {
    const answer = await askServer("/api/alerts")
    const { key } = (await answer.json()) as { key?: string }
    if (!answer.ok || !key) return "Couldn't reach the server"
    const applicationServerKey = bytesOf(key)
    // One made with another key is of no use to this server.
    const held = await registration.pushManager.getSubscription()
    const heldKey = held?.options.applicationServerKey
    if (held && heldKey && String(new Uint8Array(heldKey)) !== String(applicationServerKey)) await held.unsubscribe()
    const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
    if ((await keep(subscription, shows)).ok) return ""
    await subscription.unsubscribe()
    return "Couldn't be turned on"
  } catch {
    return navigator.onLine ? "Couldn't be turned on" : "No connection"
  }
}

/** Off on the device at once; the server forgets the address when told, or when it next finds it gone. */
export async function turnOffPush(): Promise<void> {
  if (!canPush()) return
  await (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.unsubscribe()
}

export async function forgetPush(): Promise<void> {
  await turnOffPush().catch(() => undefined)
  await askServer(`/api/alerts?device=${encodeURIComponent(getOrCreateDeviceId())}`, { method: "DELETE" }).catch(() => undefined)
}

/** Whether a test went out to this device. */
export async function sendTestPush(): Promise<boolean> {
  try {
    const answer = await askServer("/api/alerts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: getOrCreateDeviceId(), test: true }),
    })
    return answer.ok && ((await answer.json()) as { sent?: number }).sent! > 0
  } catch {
    return false
  }
}

/**
 * Whether the server is looking, for a device that has them on: its silence is
 * read as a landing. Null where it could not be asked. An address the server
 * has lost is given again.
 */
export async function isWatched(): Promise<boolean | null> {
  const ask = async () => {
    const answer = await askServer(`/api/alerts?device=${encodeURIComponent(getOrCreateDeviceId())}`)
    return answer.ok ? ((await answer.json()) as { watching?: string }).watching : undefined
  }
  let said = await ask()
  if (said === "unknown") {
    await keepPush(true)
    said = await ask()
  }
  return said === undefined ? null : said === "yes"
}

const KEPT_KEY = "ooo:push-kept-at"

/** Once a day, and `now` after signing in, where they are on: a push address can be changed by the browser, and the server's copy lost. */
export async function keepPush(now = false): Promise<void> {
  const last = Number(localStorage.getItem(KEPT_KEY) || 0)
  if (!navigator.onLine || (!now && Date.now() - last < 86_400_000) || (await pushState()) !== "on") return
  const registration = await navigator.serviceWorker.getRegistration()
  const kept = await keep(await registration?.pushManager.getSubscription(), registration?.active ? await workerShows(registration.active) : 0)
  if (kept.ok) localStorage.setItem(KEPT_KEY, String(Date.now()))
}
