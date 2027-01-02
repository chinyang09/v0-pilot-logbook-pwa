/**
 * Taking an import back — PURE (the writes are `store.ts`).
 *
 * A report can change dozens of flights, roster days, crew cards and dates in
 * one go, and until now each had to be found and put back by hand. What an
 * import did is the difference between the tables before it and after it, so
 * it is READ off them rather than reported by each of the executor's writers:
 * a writer added later is covered without knowing this exists.
 *
 * What was done since stands. A field is put back only while it still holds
 * what the import wrote, a record the import made goes only if nothing has
 * touched it, and a flight signed or locked since is left whole.
 */

import { sameValue } from "@/lib/sync/changes"

/** Every table an import writes, flights first: what may go depends on which of them stay. */
export const UNDO_COLLECTIONS = ["flights", "scheduleEntries", "currencies", "discrepancies", "aircraft", "personnel"] as const
export type UndoCollection = (typeof UNDO_COLLECTIONS)[number]

export type Row = Record<string, unknown> & { id: string }
export type Tables = Partial<Record<UndoCollection, readonly Row[]>>

/** How long an import can be taken back: after that the next roster has usually been read over it. */
export const IMPORT_UNDO_MS = 14 * 24 * 60 * 60 * 1000

/** Who wrote a row and when is not part of what it says. */
const BOOKKEEPING = new Set(["id", "userId", "createdAt", "updatedAt", "deviceId", "syncStatus", "serverSeq", "lastSyncedAt"])

export type ImportChange = { collection: UndoCollection; id: string } & (
  | { kind: "created"; updatedAt: unknown }
  | { kind: "changed"; fields: Record<string, { from: unknown; to: unknown }> }
  | { kind: "removed"; row: Row }
)

export interface ImportUndo {
  at: number
  changes: ImportChange[]
  /** What the Import page and the older-report check said before it, by key. */
  meta: Record<string, unknown>
}

/**
 * What the import changed. A row another device wrote while it ran (a pull)
 * is not the import's: only this device's writes since it began are.
 */
export function readChanges(before: Tables, after: Tables, by: { deviceId: string; since: number }): ImportChange[] {
  const out: ImportChange[] = []
  for (const collection of UNDO_COLLECTIONS) {
    const was = new Map((before[collection] ?? []).map((r) => [r.id, r]))
    const still = new Set<string>()
    for (const row of after[collection] ?? []) {
      still.add(row.id)
      if (row.deviceId !== by.deviceId || !(Number(row.updatedAt ?? row.createdAt) >= by.since)) continue
      const old = was.get(row.id)
      if (!old) {
        out.push({ collection, id: row.id, kind: "created", updatedAt: row.updatedAt })
        continue
      }
      const fields: Record<string, { from: unknown; to: unknown }> = {}
      for (const k of new Set([...Object.keys(old), ...Object.keys(row)])) {
        if (!BOOKKEEPING.has(k) && !sameValue(old[k], row[k])) fields[k] = { from: old[k], to: row[k] }
      }
      if (Object.keys(fields).length > 0) out.push({ collection, id: row.id, kind: "changed", fields })
    }
    for (const row of before[collection] ?? []) if (!still.has(row.id)) out.push({ collection, id: row.id, kind: "removed", row })
  }
  return out
}

export interface UndoPlan {
  /** Made by the import and untouched since. */
  drop: { collection: UndoCollection; id: string }[]
  patch: { collection: UndoCollection; id: string; fields: Record<string, unknown> }[]
  /** Destroyed by the import, whole. */
  restore: { collection: UndoCollection; row: Row }[]
  /** Flights and roster days changed since, left as they are (in part or whole). */
  kept: number
}

const sealed = (row: Row) => !!row.signature || row.isLocked === true

/** Crew ids and registrations the flights that stay still name. */
function namedBy(flights: readonly Row[]): { crew: Set<string>; regs: Set<string> } {
  const crew = new Set<string>()
  const regs = new Set<string>()
  for (const f of flights) {
    for (const k of ["picId", "sicId"]) if (typeof f[k] === "string" && f[k]) crew.add(f[k] as string)
    for (const c of Array.isArray(f.additionalCrew) ? f.additionalCrew : []) if (c?.id) crew.add(c.id)
    if (typeof f.aircraftReg === "string") regs.add(regKey(f.aircraftReg))
  }
  return { crew, regs }
}
const regKey = (reg: string) => reg.toUpperCase().replace(/[^A-Z0-9]/g, "")

export function planUndo(undo: Pick<ImportUndo, "changes">, now: Tables): UndoPlan {
  const plan: UndoPlan = { drop: [], patch: [], restore: [], kept: 0 }
  const held = new Map(UNDO_COLLECTIONS.map((c) => [c, new Map((now[c] ?? []).map((r) => [r.id, r]))]))
  const counts = (c: UndoCollection) => c === "flights" || c === "scheduleEntries"
  const dropped = new Set<string>()
  const crewAfter = new Map<string, Record<string, unknown>>()

  for (const c of undo.changes) {
    const row = held.get(c.collection)!.get(c.id)
    if (c.kind === "removed") {
      if (!row) plan.restore.push({ collection: c.collection, row: c.row })
      continue
    }
    // Destroyed since, by the pilot or a sync: nothing to put back.
    if (!row) continue
    if (c.collection === "flights" && sealed(row) && !(c.kind === "changed" && ("signature" in c.fields || "isLocked" in c.fields))) {
      plan.kept++
      continue
    }
    if (c.kind === "created") {
      if (c.collection === "personnel" || c.collection === "aircraft") continue
      if (row.updatedAt === c.updatedAt) {
        plan.drop.push({ collection: c.collection, id: c.id })
        if (c.collection === "flights") dropped.add(c.id)
      } else if (counts(c.collection)) plan.kept++
      continue
    }
    const fields: Record<string, unknown> = {}
    let moved = false
    for (const [k, v] of Object.entries(c.fields)) {
      if (sameValue(row[k], v.to)) fields[k] = k === "deletedAt" ? (v.from ?? null) : v.from
      else moved = true
    }
    if (Object.keys(fields).length > 0) {
      plan.patch.push({ collection: c.collection, id: c.id, fields })
      if (c.collection === "flights") crewAfter.set(c.id, fields)
    }
    if (moved && counts(c.collection)) plan.kept++
  }

  // A crew card or an aeroplane the import made goes only where no flight that stays still names it.
  const staying = (now.flights ?? []).filter((f) => !dropped.has(f.id)).map((f) => ({ ...f, ...crewAfter.get(f.id) }) as Row)
  const { crew, regs } = namedBy(staying)
  for (const c of undo.changes) {
    if (c.kind !== "created" || (c.collection !== "personnel" && c.collection !== "aircraft")) continue
    const row = held.get(c.collection)!.get(c.id)
    if (!row || row.updatedAt !== c.updatedAt) continue
    const named = c.collection === "personnel" ? crew.has(c.id) : regs.has(regKey(String(row.registration ?? "")))
    if (!named) plan.drop.push({ collection: c.collection, id: c.id })
  }
  // A note filed afterwards about a flight that goes has nothing left to open.
  const going = new Set(plan.drop.map((d) => d.id))
  for (const d of now.discrepancies ?? []) {
    if (!going.has(d.id) && !d.resolved && dropped.has(String(d.flightLogId ?? ""))) plan.drop.push({ collection: "discrepancies", id: d.id })
  }
  return plan
}

const some = (n: number, one: string, done: string) => (n ? [`${n} ${n === 1 ? one : `${one}s`} ${done}`] : [])

/** "2 flights added · 5 flights changed · 3 roster days": what there is to take back. */
export function undoLine(undo: Pick<ImportUndo, "changes">): string {
  const of = (c: UndoCollection, kind?: ImportChange["kind"]) => undo.changes.filter((x) => x.collection === c && (!kind || x.kind === kind))
  const binned = of("flights", "changed").filter((x) => x.kind === "changed" && x.fields.deletedAt?.to != null).length
  const parts = [
    ...some(of("flights", "created").length, "flight", "added"),
    ...some(of("flights", "changed").length - binned, "flight", "changed"),
    ...some(binned, "flight", "taken off"),
    ...some(of("scheduleEntries").length, "roster day", "changed"),
  ]
  if (parts.length) return parts.join(" · ")
  const rest = undo.changes.length
  return rest ? `${rest} ${rest === 1 ? "record" : "records"} changed` : ""
}
