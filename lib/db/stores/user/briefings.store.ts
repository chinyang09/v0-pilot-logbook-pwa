/**
 * Briefing packages, the NOTAM register and the route / airport notes
 * (`lib/briefing/`). Every id is DERIVED (`lib/briefing/ids.ts`), so a record
 * is written the way the settings record is: an UPDATE patch of the fields
 * that moved, from base 0 when this device holds no row yet — the server
 * inserts it if the account has none, and otherwise lays only those fields
 * over what other devices wrote. Two devices importing one PDF, or editing
 * one route's notes, merge instead of racing two creates.
 */

import type { Table } from "dexie"
import { userDb } from "../../user-db"
import type { BriefingNoteRecord, BriefingNoteScope, BriefingRecord, NotamRecord, ProcedureRow } from "@/types/entities/briefing.types"
import type { Briefing, Notam } from "@/lib/briefing/types"
import { briefingId, flightBriefingId, noteId, notamRecordId } from "@/lib/briefing/ids"
import { legBrief } from "@/lib/briefing/leg-brief"
import type { BriefTrip } from "@/lib/briefing/brief-trips"
import { flightClock } from "@/lib/briefing/flight-clock"
import { isLiveFlight } from "./flights.store"
import { expiredBriefings, type KeptBriefing } from "@/lib/briefing/retention"
import { withFrequency } from "@/lib/briefing/frequencies"
import { registerChanges, registerRecordOf } from "@/lib/briefing/notams"
import { diffFields } from "@/lib/sync/changes"
import { purgeEntity, silentDeleteEntity, updateEntity, type SyncableEntity, type SyncableTableName } from "./crud-helpers"
import { addToSyncQueue, enqueueInTransaction, getDeviceId, notifySyncService } from "./sync-queue.store"

/** Write these fields of a derived-id record, creating it as a patch from base 0 when it is not here yet. */
async function upsertDerived<T extends SyncableEntity>(
  table: Table<T, string>,
  name: SyncableTableName,
  id: string,
  patch: Partial<T>,
  defaults: Omit<T, "id" | "createdAt">,
): Promise<T> {
  const deviceId = await getDeviceId()
  const now = Date.now()
  const row = {
    ...defaults,
    ...patch,
    id,
    createdAt: now,
    updatedAt: now,
    deviceId,
    syncStatus: "pending",
  } as unknown as T
  // Looked for and created in one transaction: two first notes on one airport
  // each found nothing, and the second row took the first one's place.
  const existing = await userDb.transaction("rw", [table as unknown as Table, userDb.syncQueue], async () => {
    const held = await table.get(id)
    if (held) return held
    await table.put(row)
    await enqueueInTransaction("update", name, row as never, { changedFields: diffFields({ id } as never, row as never), baseSeq: 0 })
    return null
  })
  if (existing) return (await updateEntity<T>(table as unknown as Table<T>, name, id, patch)) ?? existing
  notifySyncService()
  return row
}

/* ── briefings ───────────────────────────────────────────────────────────── */

export async function getBriefing(id: string): Promise<BriefingRecord | undefined> {
  const r = await userDb.briefings.get(id)
  return r && !r.deletedAt ? r : undefined
}

/**
 * A flight's briefing, asked by the flight's own briefing id — or, where that
 * number has none, the one for its LEG that no flight answers to by number
 * (`legBrief`: the logbook's TR533, the package's TR553).
 */
export async function getFlightBriefing(id: string): Promise<BriefingRecord | undefined> {
  const own = await getBriefing(id)
  const date = id.split(":")[2] ?? ""
  const day = Date.parse(`${date}T00:00:00Z`)
  if (own || !id.startsWith("brief:") || Number.isNaN(day)) return own
  const near = (n: number) => new Date(day + n * 86_400_000).toISOString().slice(0, 10)
  const flights = (await userDb.flights.where("date").between(near(-1), near(1), true, true).toArray()).filter(isLiveFlight)
  const flight = flights.find((f) => !!f.flightNumber && !!f.departureIcao && flightBriefingId(f) === id)
  if (!flight) return undefined
  const dep = flight.departureIcao.toUpperCase()
  const briefs = await userDb.briefings
    .where("dep")
    .equals(dep)
    .filter((r) => !r.deletedAt && r.date >= near(-1) && r.date <= near(1))
    .toArray()
  return legBrief(flight, briefs, flights) ?? undefined
}

/** The flight times planned on the briefs dated from `since` on (`flying-time.ts`). Off the `date` index: one is ~65KB. */
export async function getBriefTrips(since: string): Promise<BriefTrip[]> {
  const rows = await userDb.briefings.where("date").aboveOrEqual(since).toArray()
  return rows.flatMap((r) => {
    const m = r.deletedAt ? null : /^(\d{1,2}):(\d{2})$/.exec(r.data?.fuel?.trip?.time ?? "")
    return m && r.data ? [{ id: r.id, date: r.date, dep: r.dep, arr: r.arr, depMs: flightClock(r.data)?.depMs ?? null, tripMin: Number(m[1]) * 60 + Number(m[2]) }] : []
  })
}

/**
 * The briefings kept for one ROUTE (departure → destination), newest first —
 * the starting points a flight can be prepared from before its own brief
 * arrives (`lib/briefing/prep.ts`). Read off the `dep` index; at most `limit`.
 */
export async function getRouteBriefings(dep: string, arr: string, limit = 12): Promise<BriefingRecord[]> {
  const rows = await userDb.briefings
    .where("dep")
    .equals(dep.toUpperCase())
    .filter((r) => !r.deletedAt && !!r.data && r.arr.toUpperCase() === arr.toUpperCase())
    .toArray()
  rows.sort((a, b) => (a.date === b.date ? b.importedAt - a.importedAt : a.date < b.date ? 1 : -1))
  return rows.slice(0, limit)
}

/** The packages dated from one day to another. Off the `date` index: a few, never the table. */
export async function getBriefingsDated(from: string, to: string): Promise<BriefingRecord[]> {
  return (await userDb.briefings.where("date").between(from, to, true, true).toArray()).filter((r) => !r.deletedAt && !!r.data)
}

/**
 * Keep a parsed package — the flight's briefing, replaced whole by a newer
 * OFP — and fold its NOTAMs into the register. Answers the record and how
 * many of its NOTAMs the register had not seen.
 */
export async function saveBriefing(b: Briefing, fileName: string): Promise<{ record: BriefingRecord; newNotams: number }> {
  const id = briefingId(b.flight.number, b.flight.date, b.flight.dep)
  const now = Date.now()
  const fields: Omit<BriefingRecord, "id" | "createdAt"> = {
    flightNumber: b.flight.number,
    date: b.flight.date,
    dep: b.flight.dep,
    arr: b.flight.arr,
    registration: b.flight.registration,
    aircraftType: b.flight.aircraftType,
    ofpVersion: b.flight.ofpVersion,
    generatedAt: b.flight.generatedAtMs,
    importedAt: now,
    fileName,
    data: b,
  }
  const record = await upsertDerived<BriefingRecord>(userDb.briefings, "briefings", id, { ...fields, deletedAt: null }, fields)
  const newNotams = await foldIntoRegister(b, id, now)
  return { record, newNotams }
}

/** Let go of the packages past their time (`expiredBriefings`). Read by key and small fields: `each` never holds more than one package. */
export async function purgeExpiredBriefings(now = Date.now()): Promise<number> {
  const rows: KeptBriefing[] = []
  await userDb.briefings.each((r) => {
    if (!r.deletedAt) rows.push({ id: r.id, date: r.date, dep: r.dep, arr: r.arr, importedAt: r.importedAt })
  })
  const gone = expiredBriefings(rows, now)
  for (const id of gone) await purgeEntity<BriefingRecord>(userDb.briefings, "briefings", id)
  return gone.length
}

/* ── the NOTAM register ──────────────────────────────────────────────────── */

export async function getNotamRegister(): Promise<Map<string, NotamRecord>> {
  return new Map((await userDb.notams.toArray()).filter((r) => !r.deletedAt).map((r) => [r.id, r]))
}

/** One airport's NOTAMs in the register, off the location index. */
export async function getNotamsAt(icao: string): Promise<NotamRecord[]> {
  return (await userDb.notams.where("location").equals(icao).toArray()).filter((r) => !r.deletedAt)
}

async function foldIntoRegister(b: Briefing, id: string, now: number): Promise<number> {
  const existing = new Map((await userDb.notams.toArray()).map((r) => [r.id, r]))
  const { create, update, purge } = registerChanges(b.notams.items, existing, id, now, b.flight.generatedAtMs)
  const deviceId = await getDeviceId()
  if (create.length) {
    const rows = create.map((c) => ({ ...c, createdAt: now, updatedAt: now, deviceId, syncStatus: "pending" as const }))
    await userDb.notams.bulkPut(rows)
    for (const row of rows) {
      await addToSyncQueue("update", "notams", row, { changedFields: diffFields({ id: row.id } as never, row as never), baseSeq: 0 })
    }
  }
  for (const u of update) await updateEntity<NotamRecord>(userDb.notams, "notams", u.id, u.patch)
  // Housekeeping: what ended a week ago leaves the register (and every device)
  // — never a NOTAM this bulletin carries (`registerChanges`).
  for (const rid of purge) await purgeEntity(userDb.notams, "notams", rid)
  return create.length
}

/**
 * Flag a NOTAM as one that matters, or take the flag off.
 *
 * Written whether or not the register holds it. It was an UPDATE only, and a
 * NOTAM shown on a briefing with no register record (purged by an import —
 * see `registerChanges` — or by another device, or never folded in) read NEW
 * and its bookmark did nothing at all (the owner, Dec 2026: "some new notams
 * cannot be flagged, while some can"). A missing record is created from the
 * NOTAM as this briefing has it, and a binned one is brought back.
 */
export async function setNotamFlag(n: Notam, flagged: boolean, briefingId: string): Promise<void> {
  const now = Date.now()
  const { id, ...defaults } = registerRecordOf(n, briefingId, now)
  await upsertDerived<NotamRecord>(userDb.notams, "notams", id, { flagged, deletedAt: null }, defaults)
}

/* ── notes ───────────────────────────────────────────────────────────────── */

const NOTE_DEFAULTS = (scope: BriefingNoteScope, ref: string): Omit<BriefingNoteRecord, "id" | "createdAt"> => ({
  scope,
  ref: ref.toUpperCase(),
  procedures: null,
  frequencies: [],
  company: "",
  community: "",
  notes: "",
})

export async function getBriefingNote(scope: BriefingNoteScope, ref: string): Promise<BriefingNoteRecord | undefined> {
  const r = await userDb.briefingNotes.get(noteId(scope, ref))
  return r && !r.deletedAt ? r : undefined
}

/** Several notes by record id (`noteId`); a missing or binned one is left out. */
export async function getBriefingNotesByIds(ids: readonly string[]): Promise<BriefingNoteRecord[]> {
  const rows = await userDb.briefingNotes.bulkGet([...ids])
  return rows.filter((r): r is BriefingNoteRecord => !!r && !r.deletedAt)
}

/** Every route's notes — a few dozen small rows, for a procedure noted on another route. */
export async function getRouteNotes(): Promise<BriefingNoteRecord[]> {
  const rows = await userDb.briefingNotes.where("id").startsWith("note:route:").toArray()
  return rows.filter((r) => !r.deletedAt)
}

/** Every route's and airport's notes — the Notes page's list. */
export async function getPlaceNotes(): Promise<BriefingNoteRecord[]> {
  const rows = await userDb.briefingNotes.toArray()
  return rows.filter((r) => !r.deletedAt && (r.scope === "route" || r.scope === "airport"))
}

export async function saveBriefingNote(
  scope: BriefingNoteScope,
  ref: string,
  patch: Partial<Pick<BriefingNoteRecord, "procedures" | "frequencies" | "company" | "community" | "notes" | "blockKg" | "zfwKg">>,
): Promise<BriefingNoteRecord> {
  return upsertDerived<BriefingNoteRecord>(userDb.briefingNotes, "briefingNotes", noteId(scope, ref), patch, NOTE_DEFAULTS(scope, ref))
}

/**
 * One cell of a route's procedures. Laid over the row AS STORED: the table is
 * one field of the record, and a cell saved over the copy on screen put back
 * whatever the cell before it, or another device, had just written.
 */
export async function saveProcedureNote(ref: string, row: ProcedureRow, side: "plan" | "sector", text: string): Promise<BriefingNoteRecord> {
  const stored = (await getBriefingNote("route", ref))?.procedures ?? {}
  const cell = { plan: stored[row]?.plan ?? "", sector: stored[row]?.sector ?? "", [side]: text }
  return saveBriefingNote("route", ref, { procedures: { ...stored, [row]: cell } })
}

/** One waypoint's frequency on a route, laid over the rows AS STORED (see `saveProcedureNote`); `order` is the plan's waypoints. */
export async function saveFrequencyNote(ref: string, point: { wp: string; fir: string; freq?: string }, freq: string, order: readonly string[]): Promise<BriefingNoteRecord> {
  const stored = (await getBriefingNote("route", ref))?.frequencies ?? []
  return saveBriefingNote("route", ref, { frequencies: withFrequency(stored, point, freq, order) })
}

/* ── sync ────────────────────────────────────────────────────────────────── */

export const normalizeBriefingFromServer = (r: BriefingRecord): BriefingRecord => ({ ...r, syncStatus: "synced" })
export const normalizeNotamFromServer = (r: NotamRecord): NotamRecord => ({ ...r, syncStatus: "synced" })
export const normalizeBriefingNoteFromServer = (r: BriefingNoteRecord): BriefingNoteRecord => ({ ...r, syncStatus: "synced" })
export const silentDeleteBriefing = (id: string) => silentDeleteEntity<BriefingRecord>(userDb.briefings, id)
export const silentDeleteNotam = (id: string) => silentDeleteEntity<NotamRecord>(userDb.notams, id)
export const silentDeleteBriefingNote = (id: string) => silentDeleteEntity<BriefingNoteRecord>(userDb.briefingNotes, id)
