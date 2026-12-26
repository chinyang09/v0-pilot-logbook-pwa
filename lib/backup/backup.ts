/**
 * Everything the pilot has put in, as one file, and what putting it back would
 * do — PURE (the reading and writing are `store.ts`).
 *
 * The logbook lives on the pilot's devices and on a server whose plan keeps no
 * backups of its own. The CSV and the PDF are for other eyes: neither brings
 * back a signature, a crew card or a route's notes. So: one file, and a restore
 * that ADDS what is missing and changes nothing that is here.
 *
 * | what the backup holds              | restore                                |
 * |------------------------------------|----------------------------------------|
 * | not here                           | added, under its own id                |
 * | here, the same                     | nothing                                |
 * | here, different                    | what is here stays, and is counted     |
 * | in the Bin                         | stays there: it was put there on purpose |
 * | here under another id (typed again, imported again) | not added twice; what pointed at it points at the one here |
 * | a roster day that says something here | not added: the roster has moved on since |
 * | a note since emptied               | its words are put back (a note is in no Bin) |
 */

import { sameValue } from "@/lib/sync/changes"
import type { SyncCollection } from "@/types/sync/sync.types"
import { normalizeRegistration } from "@/lib/utils/string"

export const BACKUP_KIND = "oooi-backup"
export const BACKUP_VERSION = 1

/** Written in this order, so nothing is added before what it points at. */
export const BACKUP_COLLECTIONS = ["settings", "aircraft", "personnel", "scheduleEntries", "currencies", "flights", "discrepancies", "briefingNotes", "notams", "briefings"] as const satisfies readonly SyncCollection[]
export type BackupCollection = (typeof BACKUP_COLLECTIONS)[number]

export type Row = Record<string, unknown> & { id: string }
export type Rows = Partial<Record<BackupCollection, Row[]>>

export interface BackupFile {
  kind: typeof BACKUP_KIND
  version: number
  /** The record shape it was written in (`SYNC_SCHEMA_VERSION`). */
  schema: number
  madeAt: number
  callsign?: string
  data: Rows
}

/** The sync's bookkeeping: this device's and this account's, never the pilot's. */
const BOOKKEEPING = new Set(["userId", "deviceId", "serverSeq", "syncStatus", "syncedAt", "schemaVersion", "fieldVersions", "lastSyncedAt", "_id"])
const bare = (r: Row): Row => Object.fromEntries(Object.entries(r).filter(([k, v]) => !BOOKKEEPING.has(k) && v !== undefined)) as Row

export function makeBackup(rows: Rows, about: { madeAt: number; schema: number; callsign?: string }): BackupFile {
  const data: Rows = {}
  for (const c of BACKUP_COLLECTIONS) data[c] = (rows[c] ?? []).filter((r) => r.deletedAt == null).map(bare)
  return { kind: BACKUP_KIND, version: BACKUP_VERSION, ...about, data }
}

export const backupName = (madeAt: number) => `oooi-backup-${new Date(madeAt).toISOString().slice(0, 10)}.json`

/** The backup in a file's text; throws what to tell the pilot where it is not one that can be read. */
export function readBackup(text: string): BackupFile {
  let raw: Partial<BackupFile> | null = null
  try {
    raw = JSON.parse(text)
  } catch {
    // An interrupted download, most likely: half a backup is not read as one.
    throw new Error("This backup file is damaged or incomplete.")
  }
  if (raw?.kind !== BACKUP_KIND || !raw.data || typeof raw.data !== "object") throw new Error("This file is not an OOOI backup.")
  if (typeof raw.version !== "number" || raw.version > BACKUP_VERSION) throw new Error("This backup is from a newer version of the app. Update it first.")
  const data: Rows = {}
  for (const c of BACKUP_COLLECTIONS) {
    const rows = raw.data[c]
    data[c] = Array.isArray(rows) ? rows.filter((r): r is Row => !!r && typeof r === "object" && typeof r.id === "string" && r.id.length > 0).map(bare) : []
  }
  return { kind: BACKUP_KIND, version: raw.version, schema: raw.schema ?? 0, madeAt: raw.madeAt ?? 0, callsign: raw.callsign, data }
}

const s = (v: unknown) => String(v ?? "").trim().toUpperCase()
/** What makes two records with different ids the same thing; "" = nothing does. */
const SAME: Partial<Record<BackupCollection, (r: Row) => string>> = {
  aircraft: (r) => normalizeRegistration(s(r.registration)),
  personnel: (r) => s(r.crewId).replace(/^0+/, "") || s(r.name),
  currencies: (r) => s(r.code),
  scheduleEntries: (r) => [r.date, r.dutyCode, r.reportTime].map(s).join("|"),
  // A session has no route: its start tells two in a day apart.
  flights: (r) => (!r.flightNumber && !r.outTime && !r.scheduledOut ? "" : [r.date, s(r.flightNumber).replace(/^[A-Z]+0*|^0+/, ""), r.departureIcao, r.arrivalIcao, r.outTime || r.scheduledOut].map(s).join("|")),
}

const blank = (v: unknown): boolean => sameValue(v, null) || v === "" || (typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every(blank))
/** `here` with its blanks taken from `was`; the same object where there are none to take. */
function filled(here: unknown, was: unknown): unknown {
  if (blank(here)) return blank(was) ? here : was
  if (!here || !was || typeof here !== "object" || typeof was !== "object" || Array.isArray(here) || Array.isArray(was)) return here
  const out = { ...(here as Record<string, unknown>) }
  let took = false
  for (const [k, v] of Object.entries(was)) {
    const next = filled(out[k], v)
    if (next !== out[k]) [out[k], took] = [next, true]
  }
  return took ? out : here
}

export interface RestorePlan {
  add: Rows
  /** Notes emptied since, and settings never made here: only the fields taken. */
  patch: { collection: "briefingNotes" | "settings"; id: string; fields: Record<string, unknown> }[]
  /** Here and different: left as they are. */
  differ: number
  /** In the Bin: left there. */
  binned: number
}

export function planRestore(file: BackupFile, held: Rows): RestorePlan {
  const plan: RestorePlan = { add: {}, patch: [], differ: 0, binned: 0 }
  // An id in the backup → the id the same thing has here.
  const now = new Map<string, string>()
  const repoint = (r: Row): Row => {
    if (now.size === 0) return r
    const walk = (v: unknown): unknown =>
      typeof v === "string" ? (now.get(v) ?? v) : Array.isArray(v) ? v.map(walk) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v
    return { ...(walk(r) as Row), id: r.id }
  }
  const spokenFor = new Set([...(held.scheduleEntries ?? []), ...(held.flights ?? [])].filter((r) => r.deletedAt == null).map((r) => r.date))
  const selfHere = (held.personnel ?? []).some((r) => r.isMe === true && r.deletedAt == null)

  for (const c of BACKUP_COLLECTIONS) {
    const here = new Map((held[c] ?? []).map((r) => [r.id, r]))
    const sameAs = SAME[c]
    const known = new Map<string, Row>()
    if (sameAs) for (const r of here.values()) if (r.deletedAt == null && sameAs(r)) known.set(sameAs(r), r)
    const add: Row[] = []
    for (const was of file.data[c] ?? []) {
      const own = here.get(was.id)
      const other = own ? undefined : sameAs && known.get(sameAs(was))
      if (c === "settings" || (own && c === "briefingNotes" && own.deletedAt == null)) {
        const fields = Object.fromEntries(Object.entries(was).filter(([k]) => k !== "id" && k !== "createdAt" && k !== "updatedAt").map(([k, v]) => [k, c === "settings" ? ((own?.[k] ?? null) === null ? v : own![k]) : filled(own![k], v)]).filter(([k, v]) => !sameValue(v, own?.[k as string])))
        if (Object.keys(fields).length > 0) plan.patch.push({ collection: c as "settings" | "briefingNotes", id: was.id, fields })
        else if (own && !sameValue({ ...was, updatedAt: 0 }, { ...bare(own), updatedAt: 0 })) plan.differ++
      } else if (own) {
        if (own.deletedAt != null) plan.binned++
        else if (!sameValue({ ...was, updatedAt: 0 }, { ...bare(own), updatedAt: 0 })) plan.differ++
      } else if (other) now.set(was.id, other.id)
      else if (c === "scheduleEntries" && spokenFor.has(was.date)) plan.differ++
      else {
        const row = repoint(was)
        // One card is the pilot's own, and it is the one here.
        add.push(c === "personnel" && selfHere && row.isMe ? { ...row, isMe: false } : row)
        if (sameAs?.(was)) known.set(sameAs(was), row)
      }
    }
    if (add.length > 0) plan.add[c] = add
  }
  return plan
}

const NAMES: [BackupCollection, string, string][] = [
  ["flights", "flight", "flights"],
  ["personnel", "crew card", "crew cards"],
  ["aircraft", "aircraft", "aircraft"],
  ["scheduleEntries", "roster day", "roster days"],
  ["currencies", "document", "documents"],
  ["briefings", "briefing", "briefings"],
  ["discrepancies", "import note", "import notes"],
]

/** "318 flights, 42 crew cards, 25 notes" — what a restore adds; "" where it adds nothing. */
export function restoreAdds(plan: RestorePlan): string {
  const parts = NAMES.flatMap(([c, one, many]) => {
    const n = plan.add[c]?.length ?? 0
    return n ? [`${n} ${n === 1 ? one : many}`] : []
  })
  const notes = (plan.add.briefingNotes?.length ?? 0) + plan.patch.filter((p) => p.collection === "briefingNotes").length
  if (notes) parts.push(`${notes} ${notes === 1 ? "note" : "notes"}`)
  const marks = plan.add.notams?.length ?? 0
  if (marks) parts.push(`${marks} NOTAM${marks === 1 ? "" : "s"}`)
  if (plan.patch.some((p) => p.collection === "settings")) parts.push("your settings")
  return parts.join(", ")
}
