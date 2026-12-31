/**
 * MongoDB client connection
 * SERVER-ONLY module
 */

import { MongoClient, type Db } from "mongodb"
import { after } from "next/server"
import { SYNC_COLLECTIONS } from "@/lib/sync/schema"
import { newestCopies } from "@/lib/sync/server/plan"
import {
  INDEX_MARKER_COLLECTION,
  INDEX_MARKER_ID,
  indexSetSignature,
  runIndexSteps,
  type IndexMarker,
  type IndexStep,
} from "./index-runner"

const uri = process.env.MONGODB_URI || ""

let client: MongoClient | undefined = undefined
let clientPromise: Promise<MongoClient> | undefined = undefined

if (!uri) {
  console.warn("MONGODB_URI environment variable is not set")
}

const options = {
  compressors: [] as ("none" | "snappy" | "zlib" | "zstd")[],
  minPoolSize: 0,
  maxPoolSize: 10,
}

let indexesEnsured = false

/**
 * Remove every superseded copy of a record, keeping the one the engine already
 * treats as the record (`newestCopies` — highest `serverSeq`). Every read and
 * write has gone to that copy since the engine learned about duplicates, so
 * the others are stale by construction; they are only what stops the unique
 * index being built. Each delete is by `_id` AND the seq it was read at, so a
 * copy written to in the meantime is left for the next attempt.
 */
async function collapseDuplicateCopies(db: Db, coll: string): Promise<number> {
  const groups = await db
    .collection(coll)
    .aggregate<{ _id: { userId: string; id: string } }>([
      { $group: { _id: { userId: "$userId", id: "$id" }, copies: { $sum: 1 } } },
      { $match: { copies: { $gt: 1 } } },
    ])
    .toArray()
  let removed = 0
  for (const { _id: key } of groups) {
    const copies = await db.collection(coll).find({ userId: key.userId, id: key.id }).toArray()
    const { superseded } = newestCopies(copies)
    for (const stale of superseded) {
      const res = await db.collection(coll).deleteOne({ _id: stale._id, serverSeq: stale.serverSeq })
      removed += res.deletedCount
    }
  }
  return removed
}

/**
 * The indexes the sync/submission paths rely on, as steps run one at a time
 * by `runIndexSteps` (see ./index-runner). `createIndex` is a no-op when the
 * index already exists, and each step is isolated so one failure (e.g. a
 * pre-existing duplicate blocking a unique index) never prevents the others.
 */
function indexSteps(db: Db): IndexStep[] {
  const step = (label: string, run: () => Promise<unknown>): IndexStep => ({ label, run })
  return [
    ...SYNC_COLLECTIONS.flatMap((coll) => [
      // One document per record. It CANNOT be built while a collection holds
      // a duplicate, and until it exists every push looks a record up by
      // scanning the user's documents and nothing stops two concurrent first
      // pushes inserting a copy each — which is how production came to hold
      // duplicates in the first place. The engine copes with them
      // (`newestCopies`); here the superseded copies are removed and the
      // index built.
      step(`${coll}.userId+id`, async () => {
        try {
          await db.collection(coll).createIndex({ userId: 1, id: 1 }, { unique: true })
        } catch (err) {
          if ((err as { code?: number }).code !== 11000) throw err
          const removed = await collapseDuplicateCopies(db, coll)
          console.warn(`[Mongo] ${coll}: removed ${removed} superseded duplicate copies to build the unique index`)
          await db.collection(coll).createIndex({ userId: 1, id: 1 }, { unique: true })
        }
      }),
      // Server-authored monotonic version — the delta-pull keyset cursor.
      step(`${coll}.userId+serverSeq+_id`, () =>
        db.collection(coll).createIndex({ userId: 1, serverSeq: 1, _id: 1 }),
      ),
      // The `userId+syncedAt` and `userId+createdAt` indexes backed the
      // wall-clock delta query every route has since moved off. No query
      // filters or sorts on either field; the planner only ever picked them
      // for a bare `userId` prefix, where the serverSeq index (and `userId+id`)
      // tie with them exactly (explained 21 Oct 2026). Every write still paid
      // to maintain them, so they go.
      ...["userId_1_syncedAt_1", "userId_1_createdAt_1"].map((name) =>
        step(`${coll}.drop ${name}`, () =>
          db.collection(coll).dropIndex(name).catch((err: { codeName?: string }) => {
            if (err?.codeName !== "IndexNotFound" && err?.codeName !== "NamespaceNotFound") throw err
          }),
        ),
      ),
    ]),
    // Tombstones — TTL + delta-sync lookups (mirrors /api/sync/setup-ttl).
    step("deletions.ttl", () =>
      db
        .collection("deletions")
        .createIndex({ deletedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 }),
    ),
    step("deletions.unique", () =>
      db
        .collection("deletions")
        .createIndex({ userId: 1, collection: 1, recordId: 1 }, { unique: true }),
    ),
    step("deletions.delta", () =>
      db.collection("deletions").createIndex({ userId: 1, collection: 1, deletedAt: 1 }),
    ),
    // The losing side of field conflicts (lib/sync/server/engine.ts), kept 90
    // days so a value overwritten by a concurrent edit can still be recovered.
    step("syncConflicts.ttl", () =>
      db.collection("syncConflicts").createIndex({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 }),
    ),
    step("syncConflicts.record", () =>
      db.collection("syncConflicts").createIndex({ userId: 1, collection: 1, recordId: 1, createdAt: -1 }),
    ),
    // Tombstones ride the same per-user seq counter as records (/api/sync).
    step("deletions.seq", () =>
      db.collection("deletions").createIndex({ userId: 1, serverSeq: 1 }),
    ),
    // In-app feedback (/api/feedback): a report is keyed by the id the device
    // gave it, so a resend from the outbox lands on the same document.
    step("feedback.id", () =>
      db.collection("feedback").createIndex({ userId: 1, id: 1 }, { unique: true }),
    ),
    step("feedback.triage", () => db.collection("feedback").createIndex({ status: 1, createdAt: -1 })),
    // Signing by link (lib/signing/): opened by the hash of its secret, listed
    // for the pilot who sent it, and gone 90 days after it runs out.
    step("signatureRequests.token", () =>
      db.collection("signatureRequests").createIndex({ tokenHash: 1 }, { unique: true }),
    ),
    step("signatureRequests.user", () => db.collection("signatureRequests").createIndex({ userId: 1, createdAt: -1 })),
    step("signatureRequests.ttl", () =>
      db.collection("signatureRequests").createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    ),
    // Notifications (lib/alerts/): one row a push address; what was told goes a week after the flight.
    step("pushSubscriptions.endpoint", () => db.collection("pushSubscriptions").createIndex({ endpoint: 1 }, { unique: true })),
    step("pushSubscriptions.user", () => db.collection("pushSubscriptions").createIndex({ userId: 1 })),
    step("alertLog.ttl", () => db.collection("alertLog").createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 })),
    // Auth: expire WebAuthn challenges automatically (they are also consumed via
    // findOneAndDelete, but this sweeps abandoned ceremonies). `expiresAt` is a
    // BSON Date, so a 0-second TTL deletes each doc at its own expiry instant.
    step("challenges.ttl", () =>
      db.collection("challenges").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ),
    // A TTL index only expires a BSON Date. An early build stored a challenge's
    // `expiresAt` as epoch millis, so those rows were never going to go.
    step("challenges.legacy", () =>
      db.collection("challenges").deleteMany({ expiresAt: { $type: "number", $lt: Date.now() } }),
    ),
    // Auth: enforce one account per normalized callsign atomically (registration
    // also checks, but the unique index closes the begin→complete race).
    step("users.searchKey", () =>
      db.collection("users").createIndex({ "identity.searchKey": 1 }, { unique: true }),
    ),
    // Auth: passkey login looks up the owning user by credential id.
    step("users.passkeyId", () =>
      db.collection("users").createIndex({ "auth.passkeys.id": 1 }),
    ),
    // Auth: session lookups by token (every authed request).
    step("sessions.token", () =>
      db.collection("sessions").createIndex({ token: 1 }, { unique: true }),
    ),
    step("sessions.userDevice", () =>
      db.collection("sessions").createIndex({ userId: 1, deviceId: 1 }),
    ),
    // Expired sessions are never read (every lookup filters `expiresAt > now`)
    // but nothing removed them either — 13 of 15 rows in production were dead.
    // `expiresAt` is a BSON Date, which is what a TTL index needs.
    step("sessions.ttl", () =>
      db.collection("sessions").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ),
    // Submission dedup — back the upsert-by-key race fix.
    step("aircraftSubmissions.reg", () =>
      db
        .collection("aircraftSubmissions")
        .createIndex({ registrationNormalized: 1 }, { unique: true }),
    ),
    step("airportSubmissions.icao", () =>
      db.collection("airportSubmissions").createIndex({ icao: 1 }, { unique: true }),
    ),
    step("airportSubmissions.status", () =>
      db.collection("airportSubmissions").createIndex({ status: 1, enrichedAt: -1 }),
    ),
  ]
}

/**
 * Bump when a step's options change under the same label, so the setup runs
 * again. Adding, removing or renaming a step changes the signature by itself.
 */
const INDEX_SET_REVISION = 1

/** Best-effort: never blocks or fails a request. */
async function ensureIndexes(mongoClient: MongoClient): Promise<void> {
  if (indexesEnsured) return
  indexesEnsured = true

  const db = mongoClient.db("skylog")
  const steps = indexSteps(db)
  const markers = db.collection<IndexMarker>(INDEX_MARKER_COLLECTION)
  await runIndexSteps(steps, indexSetSignature(INDEX_SET_REVISION, steps), {
    read: () => markers.findOne({ _id: INDEX_MARKER_ID }),
    write: (signature) =>
      markers.updateOne(
        { _id: INDEX_MARKER_ID },
        { $set: { signature, appliedAt: new Date() } },
        { upsert: true },
      ),
  })
}

/**
 * Run the index check after the response, but keep the function alive until
 * it finishes. Left unawaited, it was suspended with its connections
 * half-open and failed on the next wake. Outside a request (a script) `after`
 * throws, and the check simply runs.
 */
function scheduleIndexSetup(mongoClient: MongoClient): void {
  const work = () =>
    ensureIndexes(mongoClient).catch((err) => console.error("[Mongo] ensureIndexes failed:", err))
  try {
    after(work)
  } catch {
    void work()
  }
}

export async function getMongoClient(): Promise<MongoClient> {
  if (!uri) {
    throw new Error("MONGODB_URI environment variable is not set")
  }

  if (client) {
    return client
  }

  if (!clientPromise) {
    client = new MongoClient(uri, options)
    clientPromise = client.connect().then((connected) => {
      // Never blocks the first query; runs after the response (see above).
      scheduleIndexSetup(connected)
      return connected
    })
  }

  return clientPromise
}

export async function getDB(): Promise<Db> {
  const mongoClient = await getMongoClient()
  return mongoClient.db("skylog")
}
