/**
 * Signing by link, the server's half (SERVER-ONLY).
 *
 * The link carries 192 random bits (`signPath`); what is kept is their
 * SHA-256. The link alone opens nothing: the signer gives their STAFF NUMBER (on every
 * captain's crew card, off the company's own reports), or a code the pilot
 * sends apart where the card has none, and five wrong ones lock it.
 *
 * A link reads and signs the flights it was made for and nothing else. They
 * are read LIVE, so a slip the captain points out is put right on the same
 * link; what is signed is the figures they were shown (`digest`), kept with
 * the signature as for any other (`certified`). The signature goes onto the
 * flight as a field patch through the sync engine, so every device pulls it.
 */

import { createHash, randomBytes, randomInt } from "node:crypto"
import type { Db, Document, MongoClient } from "mongodb"
import type { FlightLog, FlightSignature, SignerRole } from "@/types/entities/flight.types"
import type { Personnel } from "@/types/entities/crew.types"
import { createId } from "@/lib/auth/shared/cuid"
import { resolveSettings } from "@/lib/settings/user-settings"
import { applyPush, prepareUser } from "@/lib/sync/server/engine"
import { newestCopies, type PushItem } from "@/lib/sync/server/plan"
import { toWireRecord } from "@/lib/sync/schema"
import type { SyncCollection } from "@/types/sync/sync.types"
import { pickSelfCard } from "@/lib/utils/self-card"
import { figuresToSign } from "@/lib/utils/signed-figures"
import { type RoleNames, type SignChanges, isAmended, readChanges } from "./amend"
import type { Amendment, CheckKind, NewSignRequest, OpenAnswer, SignEntry, SignRequest, SubmitAnswer } from "./types"
import { LINK_DAYS, MAX_FLIGHTS, MAX_OPEN, MAX_TRIES, canBeSent, cleanLine, entryOf, licenceProblem, nameProblem, normalizeCheck, readSignature, roleNamesOf } from "./rules"

export const SIGN_REQUESTS = "signatureRequests"
const DAY_MS = 86_400_000
/** A finished link's row is a record of who opened and signed what; then it goes (TTL). */
const KEEP_DAYS = 90

const sha = (s: string) => createHash("sha256").update(s).digest("hex")
/** Salted with the link's own secret, which is not stored: four digits are not to be read back out of the database. */
const checkHashOf = (token: string, check: string) => sha(`${token}:${normalizeCheck(check)}`)

interface RequestDoc extends Document {
  id: string
  userId: string
  tokenHash: string
  checkHash: string
  checkKind: CheckKind
  pilot: string
  signer: { personId: string; name: string; role: SignerRole }
  flightIds: string[]
  signedIds: string[]
  notes: { flightId: string; text: string; at: Date }[]
  amended?: Amendment[]
  roles?: RoleNames
  tries: number
  createdAt: Date
  expiresAt: Date
  purgeAt: Date
  openedAt?: Date | null
  signedAt?: Date | null
  closed?: "cancelled" | "replaced" | null
}

const ROLES: readonly SignerRole[] = ["pic", "sic", "instructor", "examiner"]

async function flightsOf(db: Db, userId: string, ids: string[]): Promise<Map<string, FlightLog & { serverSeq?: number }>> {
  const docs = await db.collection("flights").find({ userId, id: { $in: ids } }).toArray()
  const { byId } = newestCopies(docs)
  return new Map([...byId].map(([id, d]) => [id, { ...toWireRecord(d), serverSeq: d.serverSeq } as unknown as FlightLog & { serverSeq?: number }]))
}

async function pilotOf(db: Db, userId: string, callsign: string): Promise<string> {
  const cards = await db.collection("personnel").find({ userId, isMe: true }).toArray()
  return pickSelfCard(cards.map((c) => toWireRecord(c) as unknown as Personnel))?.name || callsign
}

async function authorityOf(db: Db, userId: string) {
  const row = await db.collection("settings").findOne({ userId, id: "settings" })
  return resolveSettings(row as Record<string, unknown> | null).logging.authority
}

/** Signed with changes, and waiting for the pilot. */
const amendedIds = (d: RequestDoc) => new Set((d.amended ?? []).flatMap((a) => a.flights.map((f) => f.flightId)))

const digestOf = (e: Omit<SignEntry, "digest">) => sha(JSON.stringify(e)).slice(0, 32)

export function requestOf(d: RequestDoc, now = Date.now()): SignRequest {
  const at = (v: Date | null | undefined) => (v ? new Date(v).getTime() : null)
  const amended = amendedIds(d)
  const allSigned = d.flightIds.every((id) => d.signedIds.includes(id) || amended.has(id))
  return {
    id: d.id,
    signer: d.signer,
    flightIds: d.flightIds,
    signedIds: d.signedIds,
    notes: d.notes.map((n) => ({ flightId: n.flightId, text: n.text, at: at(n.at) ?? 0 })),
    amended: d.amended ?? [],
    roles: d.roles ?? roleNamesOf("CAAS"),
    createdAt: at(d.createdAt) ?? 0,
    expiresAt: at(d.expiresAt) ?? 0,
    openedAt: at(d.openedAt),
    signedAt: at(d.signedAt),
    state: allSigned ? "signed" : d.closed ? "cancelled" : d.tries >= MAX_TRIES ? "locked" : (at(d.expiresAt) ?? 0) <= now ? "expired" : d.openedAt ? "opened" : "waiting",
  }
}

// ─── The pilot's side ──────────────────────────────────────────────────

export async function createSignRequest(
  client: MongoClient,
  db: Db,
  session: { userId: string; callsign: string },
  input: { flightIds?: unknown; signer?: unknown },
): Promise<NewSignRequest | { error: string }> {
  const { userId } = session
  const ids = Array.isArray(input.flightIds) ? [...new Set(input.flightIds.filter((x): x is string => typeof x === "string" && x.length <= 200))] : []
  if (ids.length === 0) return { error: "Choose the flights to send" }
  if (ids.length > MAX_FLIGHTS) return { error: `Send up to ${MAX_FLIGHTS} flights at a time` }
  const raw = (input.signer ?? {}) as Record<string, unknown>
  const role = ROLES.includes(raw.role as SignerRole) ? (raw.role as SignerRole) : "pic"
  const personId = typeof raw.personId === "string" ? raw.personId.slice(0, 200) : ""
  const name = cleanLine(raw.name, 80)
  if (!name) return { error: "The flight names nobody to sign it" }

  await prepareUser(client, db, userId)
  const held = await flightsOf(db, userId, ids)
  const sendable = ids.filter((id) => held.has(id) && canBeSent(held.get(id)!))
  if (sendable.length === 0) return { error: "Nothing here is left to sign" }

  const requests = db.collection<RequestDoc>(SIGN_REQUESTS)
  const now = new Date()
  const open = (await requests.find({ userId, expiresAt: { $gt: now } }).toArray()).filter((d) => ["waiting", "opened"].includes(requestOf(d as RequestDoc, now.getTime()).state)) as RequestDoc[]
  if (open.length >= MAX_OPEN) return { error: "Too many links are out. Cancel one first." }

  const card = personId ? newestCopies(await db.collection("personnel").find({ userId, id: personId }).toArray()).byId.get(personId) : undefined
  const staff = normalizeCheck(typeof card?.crewId === "string" ? card.crewId : "")
  const check = staff.length >= 3 ? { kind: "staff" as const, value: String(card!.crewId).trim() } : { kind: "code" as const, value: String(randomInt(100_000, 1_000_000)) }

  const token = randomBytes(24).toString("base64url")
  const doc: RequestDoc = {
    id: createId(),
    userId,
    tokenHash: sha(token),
    checkHash: checkHashOf(token, check.value),
    checkKind: check.kind,
    pilot: await pilotOf(db, userId, session.callsign),
    signer: { personId, name, role },
    flightIds: sendable,
    signedIds: [],
    notes: [],
    amended: [],
    roles: roleNamesOf(await authorityOf(db, userId)),
    tries: 0,
    createdAt: now,
    expiresAt: new Date(now.getTime() + LINK_DAYS * DAY_MS),
    purgeAt: new Date(now.getTime() + (LINK_DAYS + KEEP_DAYS) * DAY_MS),
    openedAt: null,
    signedAt: null,
    closed: null,
  }
  await requests.insertMany([doc] as never)
  // A newer link for the same person takes the place of one it covers, so one message is right and not two.
  for (const d of open) {
    const same = d.signer.role === role && (personId ? d.signer.personId === personId : d.signer.name === name)
    const covered = d.flightIds.every((id) => d.signedIds.includes(id) || sendable.includes(id))
    if (same && covered) await requests.updateOne({ id: d.id, userId }, { $set: { closed: "replaced" } })
  }
  return { request: requestOf(doc), token, check, left: ids.length - sendable.length }
}

export async function listSignRequests(db: Db, userId: string): Promise<SignRequest[]> {
  const docs = await db.collection<RequestDoc>(SIGN_REQUESTS).find({ userId }).sort({ createdAt: -1 }).limit(200).toArray()
  // One taken back is over; one that ran out with something still to sign is said.
  return docs.map((d) => requestOf(d as RequestDoc)).filter((r) => r.state !== "cancelled" || r.signedIds.length > 0 || r.notes.length > 0 || r.amended.length > 0)
}

export async function cancelSignRequest(db: Db, userId: string, id: string): Promise<void> {
  await db.collection<RequestDoc>(SIGN_REQUESTS).updateOne({ userId, id }, { $set: { closed: "cancelled" } })
}

/**
 * A flight sent back or amended, dealt with by the pilot: the note is done
 * with, the amendment DECLINED (an accepted one is a signature on the flight,
 * and needs nothing here). Declined, the flight is unsigned on the link again.
 */
export async function settleFlight(db: Db, userId: string, id: string, flightId: string): Promise<void> {
  const requests = db.collection<RequestDoc>(SIGN_REQUESTS)
  const doc = (await requests.findOne({ userId, id })) as RequestDoc | null
  if (!doc) return
  await requests.updateOne(
    { userId, id },
    {
      $set: {
        notes: doc.notes.filter((n) => n.flightId !== flightId),
        amended: (doc.amended ?? []).map((a) => ({ ...a, flights: a.flights.filter((f) => f.flightId !== flightId) })).filter((a) => a.flights.length > 0),
      },
    },
  )
}

// ─── The signer's side ─────────────────────────────────────────────────

const TOKEN = /^[A-Za-z0-9_-]{32}$/

/**
 * Lets a signer in, or says why not. A try is counted BEFORE it is compared,
 * by a conditional update, so tries sent side by side cannot pass the limit.
 */
async function admit(db: Db, token: unknown, check: unknown): Promise<{ doc: RequestDoc } | { answer: Extract<OpenAnswer, { state: "closed" | "check" }> }> {
  const closed = (why: Extract<OpenAnswer, { state: "closed" }>["why"]) => ({ answer: { state: "closed" as const, why } })
  if (typeof token !== "string" || !TOKEN.test(token)) return closed("unknown")
  const requests = db.collection<RequestDoc>(SIGN_REQUESTS)
  const filter = { tokenHash: sha(token) }
  const doc = (await requests.findOne(filter)) as RequestDoc | null
  if (!doc) return closed("unknown")
  if (doc.closed) return closed(doc.closed)
  if (new Date(doc.expiresAt).getTime() <= Date.now()) return closed("expired")
  if (doc.tries >= MAX_TRIES) return closed("locked")
  const ask = { state: "check" as const, kind: doc.checkKind, pilot: doc.pilot }
  if (typeof check !== "string" || !normalizeCheck(check)) return { answer: ask }

  const counted = await requests.findOneAndUpdate({ ...filter, tries: { $lt: MAX_TRIES } }, { $inc: { tries: 1 } }, { returnDocument: "after" })
  if (!counted) return closed("locked")
  if (checkHashOf(token, check) !== doc.checkHash) {
    const left = MAX_TRIES - (counted.tries as number)
    return left > 0 ? { answer: { ...ask, left } } : closed("locked")
  }
  await requests.updateOne(filter, { $set: { tries: 0, openedAt: doc.openedAt ?? new Date() } })
  return { doc }
}

async function entriesOf(db: Db, doc: RequestDoc) {
  const held = await flightsOf(db, doc.userId, doc.flightIds)
  const authority = await authorityOf(db, doc.userId)
  const entries: SignEntry[] = []
  const waiting = amendedIds(doc)
  for (const id of doc.flightIds) {
    const f = held.get(id)
    if (!f || !canBeSent(f) || waiting.has(id)) continue
    const e = entryOf(f, doc.pilot, authority)
    entries.push({ ...e, digest: digestOf(e) })
  }
  entries.sort((a, b) => a.date.localeCompare(b.date) || a.out.localeCompare(b.out))
  return { held, entries, authority }
}

export async function openSignRequest(db: Db, body: { token?: unknown; check?: unknown }): Promise<OpenAnswer> {
  const door = await admit(db, body.token, body.check)
  if ("answer" in door) return door.answer
  const { doc } = door
  const { held, entries, authority } = await entriesOf(db, doc)
  return {
    state: "open",
    pilot: doc.pilot,
    signer: { name: doc.signer.name, role: doc.signer.role },
    entries,
    signed: doc.signedIds.length,
    // Of those with changes, the ones the pilot has not accepted yet.
    amended: [...amendedIds(doc)].filter((id) => !held.get(id)?.signature).length,
    roles: roleNamesOf(authority),
    expiresAt: new Date(doc.expiresAt).getTime(),
  }
}

export async function submitSignRequest(client: MongoClient, db: Db, body: Record<string, unknown>, userAgent: string): Promise<SubmitAnswer> {
  const door = await admit(db, body.token, body.check)
  if ("answer" in door) return door.answer
  const { doc } = door
  const mine = new Set(doc.flightIds)
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, MAX_FLIGHTS) : []) as Record<string, unknown>[]

  const notes = new Map<string, string>()
  for (const n of list(body.notes)) if (typeof n?.id === "string" && mine.has(n.id)) notes.set(n.id, cleanLine(n.text, 300))
  const sign = new Map<string, { digest: unknown; changes: unknown }>()
  for (const s of list(body.sign)) if (typeof s?.id === "string" && mine.has(s.id) && !notes.has(s.id)) sign.set(s.id, { digest: s.digest, changes: s.changes })
  if (sign.size === 0 && notes.size === 0) return { state: "invalid", reason: "Nothing was chosen to sign" }

  const name = cleanLine(body.name, 80)
  const licence = cleanLine(body.licence, 40)
  let signed: string[] = []
  let amended: string[] = []
  let amendment: Amendment | null = null
  if (sign.size > 0) {
    const drawing = readSignature(body.signature)
    const problem = nameProblem(name) ?? licenceProblem(licence) ?? (drawing ? null : "Sign on the screen")
    if (problem) return { state: "invalid", reason: problem }

    await prepareUser(client, db, doc.userId)
    const { held, entries } = await entriesOf(db, doc)
    const shown = new Map(entries.map((e) => [e.id, e]))
    // The answer to an earlier send was lost on the way: those are signed.
    const already = [...sign.keys()].filter((id) => held.get(id)?.signature?.link === doc.id)
    const waiting = [...sign.keys()].filter((id) => amendedIds(doc).has(id) && !already.includes(id))
    const fresh = [...sign].filter(([id]) => !already.includes(id) && !waiting.includes(id))
    if (fresh.some(([id, s]) => shown.get(id)?.digest !== s.digest)) return { state: "changed" }
    const changes = new Map<string, SignChanges>()
    for (const [id, s] of fresh) {
      const c = readChanges(s.changes, shown.get(id)!)
      if (!c) return { state: "invalid", reason: `Check what you changed on ${shown.get(id)!.flightNumber || "the flight"}` }
      if (isAmended(c)) changes.set(id, c)
    }
    const todo = fresh.filter(([id]) => !changes.has(id))

    const now = Date.now()
    const signature: FlightSignature = {
      ...drawing!,
      capturedAt: now,
      ...(doc.signer.personId ? { signerId: doc.signer.personId } : {}),
      signerRole: doc.signer.role,
      signerName: name,
      signerLicenseNumber: licence,
      link: doc.id,
    }
    const patch = (collection: SyncCollection, id: string, seq: unknown, field: string, value: unknown): PushItem => ({
      id: `sign:${doc.id}:${id}`,
      type: "update",
      timestamp: now,
      collection,
      data: { id, [field]: value, updatedAt: now, deviceId: `sign:${doc.id}` },
      changedFields: [field],
      baseSeq: typeof seq === "number" ? seq : 0,
    })
    const byCollection = new Map<SyncCollection, PushItem[]>()
    if (todo.length) {
      byCollection.set("flights", todo.map(([id]) => patch("flights", id, held.get(id)!.serverSeq, "signature", { ...signature, certified: figuresToSign(held.get(id)!) })))
    }
    // Their card's licence number, where it has none: the next one is signed on the pilot's own phone.
    if (doc.signer.personId) {
      const cards = await db.collection("personnel").find({ userId: doc.userId, id: doc.signer.personId }).toArray()
      const card = newestCopies(cards).byId.get(doc.signer.personId)
      if (card && !card.licenceNumber && card.deletedAt == null) byCollection.set("personnel", [patch("personnel", doc.signer.personId, card.serverSeq, "licenceNumber", licence)])
    }
    const { results } = await applyPush(client, db, doc.userId, byCollection, "merge")
    const wrote = new Set(results.filter((r) => r.success && !r.rejected && !r.stale).map((r) => r.queueItemId))
    const done = todo.map(([id]) => id).filter((id) => wrote.has(`sign:${doc.id}:${id}`))
    if (done.length < todo.length) throw new Error(`[Signing] ${todo.length - done.length} of ${todo.length} signatures were not written`)
    signed = [...already, ...done]
    amended = [...waiting, ...changes.keys()]
    // Signed for figures the logbook does not hold: kept here until the pilot takes them.
    if (changes.size) {
      amendment = {
        at: now,
        signature,
        flights: [...changes].map(([id, c]) => {
          const { digest: _, ...entry } = shown.get(id)!
          return { flightId: id, entry, base: figuresToSign(held.get(id)!), changes: c }
        }),
      }
    }
  }

  const at = new Date()
  const kept = doc.notes.filter((n) => !notes.has(n.flightId) && !signed.includes(n.flightId) && !amended.includes(n.flightId))
  await db.collection<RequestDoc>(SIGN_REQUESTS).updateOne(
    { id: doc.id },
    {
      $set: {
        signedIds: [...new Set([...doc.signedIds, ...signed])],
        notes: [...kept, ...[...notes].map(([flightId, text]) => ({ flightId, text, at }))],
        ...(amendment ? { amended: [...(doc.amended ?? []), amendment] } : {}),
        ...(signed.length || amended.length ? { signedAt: at, signedAs: { name, licence, userAgent: cleanLine(userAgent, 300) } } : {}),
      },
    },
  )
  return { state: "done", signed: signed.length, amended: amended.length, returned: notes.size }
}
