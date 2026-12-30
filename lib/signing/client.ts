/**
 * The pilot's end of signing by link (`lib/signing/server.ts`), on the device:
 * making a link, how the ones out are getting on, taking one back.
 */

import { userDb } from "@/lib/db/user-db"
import { syncService } from "@/lib/sync"
import { askServer, NO_ANSWER } from "@/lib/utils/ask-server"
import type { SignerRole } from "@/types/entities/flight.types"
import { signPath } from "./public-path"
import type { NewSignRequest, SignRequest } from "./types"

/**
 * What this device last knew of each link it has something to ask about: how
 * many signed, left unsigned and amended, and whether it is still out.
 */
const SEEN_KEY = "ooo:sign-links:v1"
type Seen = Record<string, [signed: number, returned: number, amended?: number, out?: 0 | 1]>

export function readSeen(): Seen {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}") as unknown
    return v && typeof v === "object" ? (v as Seen) : {}
  } catch {
    return {}
  }
}
const writeSeen = (seen: Seen) => {
  try {
    if (Object.keys(seen).length) localStorage.setItem(SEEN_KEY, JSON.stringify(seen))
    else localStorage.removeItem(SEEN_KEY)
  } catch {}
}

export const isOut = (r: SignRequest) => r.state === "waiting" || r.state === "opened"
const amendedCount = (r: SignRequest) => r.amended.reduce((n, a) => n + a.flights.length, 0)
const wanted = (r: SignRequest) => isOut(r) || r.notes.length > 0 || r.amended.length > 0
const seenOf = (r: SignRequest): Seen[string] => [r.signedIds.length, r.notes.length, amendedCount(r), isOut(r) ? 1 : 0]

/** Whether any link may still bring something: one over, with only an amendment to decide, does not. */
export const isWatching = (seen: Seen) => Object.values(seen).some((s) => s[3] !== 0)

/** A link made on another device: watched here too from now on, with nothing said of what it has already brought. */
export function knowOf(requests: readonly SignRequest[]) {
  const seen = readSeen()
  const fresh = requests.filter((r) => wanted(r) && !seen[r.id])
  if (fresh.length) writeSeen({ ...seen, ...Object.fromEntries(fresh.map((r) => [r.id, seenOf(r)])) })
}

/**
 * What has come back since this device last looked, a line a signer, and what
 * to look at next time. `act` where something in it is the pilot's to settle:
 * a flight simply signed asks nothing of them. Pure.
 */
export function newsOf(requests: readonly SignRequest[], seen: Seen): { news: string[]; act: boolean; seen: Seen } {
  const by = new Map<string, { signed: number; back: number; amended: number }>()
  const next: Seen = {}
  for (const r of requests) {
    const was = seen[r.id]
    const now = seenOf(r)
    if (was) {
      const to = by.get(r.signer.name) ?? { signed: 0, back: 0, amended: 0 }
      to.signed += Math.max(0, now[0] - was[0])
      to.back += Math.max(0, now[1] - was[1])
      to.amended += Math.max(0, now[2]! - (was[2] ?? 0))
      by.set(r.signer.name, to)
    }
    if (wanted(r)) next[r.id] = now
  }
  const news = [...by].flatMap(([name, { signed, back, amended }]) =>
    signed + back + amended === 0 ? [] : [`${[amended && `${amended} amended`, signed && `${signed} signed`, back && `${back} not signed`].filter(Boolean).join(", ")} by ${name}`],
  )
  return { news, act: [...by.values()].some((v) => v.back + v.amended > 0), seen: next }
}

async function ask<T>(input: string, init?: RequestInit): Promise<T> {
  const res = await askServer(input, { cache: "no-store", ...init })
  const body = await res.json().catch(() => null)
  if (!res.ok || !body) throw new Error((body?.error as string) || NO_ANSWER)
  return body as T
}

export const fetchSignRequests = async (): Promise<SignRequest[]> => (await ask<{ requests: SignRequest[] }>("/api/signatures")).requests

export function settleNews(requests: readonly SignRequest[]): { news: string[]; act: boolean } {
  const { news, act, seen } = newsOf(requests, readSeen())
  writeSeen(seen)
  knowOf(requests)
  return { news, act }
}

/**
 * A link for these flights. They are read off the SERVER by whoever opens it,
 * so what this device has not sent yet goes first: a captain was not to be
 * shown figures the pilot has already put right.
 */
export async function makeSignLink(flightIds: string[], signer: { personId: string; name: string; role: SignerRole }): Promise<NewSignRequest & { url: string }> {
  await syncService.flushBeforeSignOut(15_000)
  const ids = new Set(flightIds)
  const waiting = await userDb.syncQueue.filter((q) => q.collection === "flights" && ids.has(String((q.data as { id?: string })?.id))).count()
  if (waiting > 0) throw new Error("Your latest changes haven't synced yet. Try again when you are online.")
  const made = await ask<NewSignRequest>("/api/signatures", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ flightIds, signer }) })
  writeSeen({ ...readSeen(), [made.request.id]: [0, 0, 0, 1] })
  return { ...made, url: `${window.location.origin}${signPath(made.token)}` }
}

export const cancelSignLink = (id: string) => ask<{ ok: true }>(`/api/signatures?id=${encodeURIComponent(id)}`, { method: "DELETE" })
/** A flight they left unsigned, dealt with; or one they amended, declined. */
export const settleFlight = (id: string, flightId: string) => ask<{ ok: true }>(`/api/signatures?id=${encodeURIComponent(id)}&flight=${encodeURIComponent(flightId)}`, { method: "DELETE" })
