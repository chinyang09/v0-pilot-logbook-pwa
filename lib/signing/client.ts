/**
 * The pilot's end of signing by link (`lib/signing/server.ts`), on the device:
 * making a link, how the ones out are getting on, taking one back.
 */

import { userDb } from "@/lib/db/user-db"
import { syncService } from "@/lib/sync"
import { askServer, NO_ANSWER } from "@/lib/utils/ask-server"
import type { SignerRole } from "@/types/entities/flight.types"
import type { NewSignRequest, SignRequest } from "./types"

/** What this device last knew of each link that is out: signed, and sent back. Its presence is what says to ask. */
const SEEN_KEY = "ooo:sign-links:v1"
type Seen = Record<string, [signed: number, returned: number]>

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

/** A link made on another device: watched here too from now on, with nothing said of what it has already brought. */
export function knowOf(requests: readonly SignRequest[]) {
  const seen = readSeen()
  const fresh = requests.filter((r) => isOut(r) && !seen[r.id])
  if (fresh.length) writeSeen({ ...seen, ...Object.fromEntries(fresh.map((r) => [r.id, [r.signedIds.length, r.notes.length]])) })
}

export const isOut = (r: SignRequest) => r.state === "waiting" || r.state === "opened"

/** What has come back since this device last looked, a line a signer, and what to look at next time. Pure. */
export function newsOf(requests: readonly SignRequest[], seen: Seen): { news: string[]; seen: Seen } {
  const by = new Map<string, { signed: number; back: number }>()
  const next: Seen = {}
  for (const r of requests) {
    const was = seen[r.id]
    if (was) {
      const to = by.get(r.signer.name) ?? { signed: 0, back: 0 }
      to.signed += Math.max(0, r.signedIds.length - was[0])
      to.back += Math.max(0, r.notes.length - was[1])
      by.set(r.signer.name, to)
    }
    if (isOut(r)) next[r.id] = [r.signedIds.length, r.notes.length]
  }
  const news = [...by].flatMap(([name, { signed, back }]) =>
    signed + back === 0 ? [] : [`${[signed && `${signed} signed`, back && `${back} sent back`].filter(Boolean).join(", ")} by ${name}`],
  )
  return { news, seen: next }
}

async function ask<T>(input: string, init?: RequestInit): Promise<T> {
  const res = await askServer(input, { cache: "no-store", ...init })
  const body = await res.json().catch(() => null)
  if (!res.ok || !body) throw new Error((body?.error as string) || NO_ANSWER)
  return body as T
}

export const fetchSignRequests = async (): Promise<SignRequest[]> => (await ask<{ requests: SignRequest[] }>("/api/signatures")).requests

export function settleNews(requests: readonly SignRequest[]): string[] {
  const { news, seen } = newsOf(requests, readSeen())
  writeSeen(seen)
  return news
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
  writeSeen({ ...readSeen(), [made.request.id]: [0, 0] })
  return { ...made, url: `${window.location.origin}/sign#${made.token}` }
}

export const cancelSignLink = (id: string) => ask<{ ok: true }>(`/api/signatures?id=${encodeURIComponent(id)}`, { method: "DELETE" })
/** A flight they sent back, dealt with. */
export const settleSentBack = (id: string, flightId: string) => ask<{ ok: true }>(`/api/signatures?id=${encodeURIComponent(id)}&flight=${encodeURIComponent(flightId)}`, { method: "DELETE" })
