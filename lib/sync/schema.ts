/**
 * The canonical SERVER document shape for every synced collection — PURE,
 * shared by the client and the server.
 *
 * Before this, a MongoDB document was whatever JSON a client happened to send:
 * an old row carried the fields that existed when it was written, a new one
 * carried the ones that exist now, `JSON.stringify` dropped every `undefined`
 * on the way, and an update could only ever ADD keys (`$set` of the payload).
 * Two flights in the same collection could differ by thirty keys, and a field a
 * client cleared stayed set on the server forever.
 *
 * Now every document in a collection has EXACTLY the same keys, in the same
 * order:
 *
 *   _id                                            (Mongo)
 *   id, userId, schemaVersion,                     ┐
 *   createdAt, updatedAt, deletedAt,               │ the ENVELOPE — identical
 *   deviceId, serverSeq, syncedAt, fieldVersions   ┘ across all six collections
 *   …every field of the entity, in declared order  the PAYLOAD — per collection
 *
 * A field with no value is stored as its default — `""`, `0`, `[]`, or `null`
 * for anything optional — never absent. `null` is stripped again on the way
 * DOWN (`toWireRecord`), so the client sees exactly the shape it always has.
 *
 * The field tables below are `satisfies`-checked against the entity types:
 * adding a field to `FlightLog` and not here is a compile error, which is what
 * keeps the server shape from drifting behind the app again.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import type { Aircraft } from "@/types/entities/aircraft.types"
import type { Personnel } from "@/types/entities/crew.types"
import type { ScheduleEntry, Currency, Discrepancy } from "@/types/entities/roster.types"
import type { SyncCollection } from "@/types/sync/sync.types"
import { toTimestamp } from "./authorship"
import { getEntryType } from "@/lib/utils/entry-type"
import { inferPilotFlying, inferPilotRole, inferMultiPilotTime } from "@/lib/utils/flight-evidence"
import { SETTINGS_FIELD_KEYS } from "@/lib/settings/user-settings"
import type { BriefingRecord, NotamRecord, BriefingNoteRecord } from "@/types/entities/briefing.types"

/**
 * Bump when a field table below changes in a way the server must rewrite
 * existing documents for (a new field needs its default written into every
 * document). The server migrates each user's documents lazily up to this
 * version, and a client declares the version it was built with on every push
 * so the server knows whether the payload is COMPLETE (see `writeMode`).
 *
 * 1 is the implicit legacy version: no envelope, no defaults.
 * 2 is the canonical envelope + field tables.
 * 3 fills the self card's `pfRole`/`pfRoleFrom` (added after 2 had already
 *   run, so no stored crew card carried them), settles a flight's
 *   `entryType`/`isSimulator`/`isLocked` and a crew card's switches to one
 *   representation each (`NORMALIZE`), retires the dead `isDraft` key (`RETIRED_KEYS`),
 *   and declares a type for every field (`opt`, `conformValue`). It also
 *   brings the `settings` collection, which needs no rewrite (it is new).
 * 4 adds a flight's `multiPilotTime` (EASA's multi-pilot column, CAAS's
 *   multi-crew time), filled from each flight's own crew evidence.
 * 5 adds a flight's `soloTime`. (The `positioning` entry type needs no
 *   rewrite: `entryType` was already an optional string.)
 * 6 adds a flight's `cabinCrew` (the schedule report's cabin crew, for the
 *   Flight Deck; never a seat).
 * 7 adds the settings' `display_runwayLength` (feet or metres; null until chosen).
 * 8 adds a flight's `trackedTimes` (the OUT / OFF / ON / IN flight tracking
 *   wrote once the flight arrived; null when nothing was tracked).
 * 9 adds a briefing note's `blockKg` and `zfwKg` (a flight's own fuel and load
 *   decision; null = as the OFP plans).
 * 10 adds the settings' `duty_changes` and `duty_warmUp*` (dated report and
 *   debrief times, the engine warm-up rule; null until chosen).
 * 11 adds a flight's `diversion` (where a diverted flight was going) and the
 *   settings' `experienceBefore` (hours flown before this logbook).
 * 12 adds a roster day's `reportAt` (the report it was last read from).
 * 13 adds a flight's `discretion` (the commander's, for its duty; null = none).
 * 14 words the settings' engine warm-up as remarks (`duty_warmUpRemark`,
 *   `duty_warmUpFor`, `duty_warmUpCeoRemark`), in place of two figures nobody
 *   had set.
 * 15 adds the settings' `favoriteAirports` (they were each device's own).
 * 16 adds the settings' `duty_aircraftAlertMin`.
 * 17 adds the settings' `backupAt` (when a full backup was last saved).
 * 18 adds the settings' `duty_documentAlert` and `duty_backupAlert`.
 */
export const SYNC_SCHEMA_VERSION = 18

/**
 * Push/pull order: dependency-light collections first, so a flight never
 * arrives referencing an aircraft or crew member the other side hasn't seen.
 */
export const SYNC_COLLECTIONS: readonly SyncCollection[] = [
  "settings",
  "aircraft",
  "personnel",
  "scheduleEntries",
  "currencies",
  "discrepancies",
  "flights",
  // A flight's briefing package, the NOTAM register and the route / airport
  // notes (lib/briefing/) — new, so no rewrite; nothing depends on them.
  "briefingNotes",
  "notams",
  "briefings",
]

export function isSyncCollection(v: unknown): v is SyncCollection {
  return typeof v === "string" && (SYNC_COLLECTIONS as readonly string[]).includes(v)
}

/** Keys every collection shares. Built by `buildEnvelope`, never by a field table. */
export const ENVELOPE_KEYS = [
  "id",
  "userId",
  "schemaVersion",
  "createdAt",
  "updatedAt",
  "deletedAt",
  "deviceId",
  "serverSeq",
  "syncedAt",
  "fieldVersions",
] as const

/** Device-local bookkeeping — never stored on the server. */
const CLIENT_ONLY_KEYS = ["syncStatus"] as const

/** Server-only bookkeeping — never sent to a client. */
const SERVER_ONLY_KEYS = ["_id", "syncedAt", "schemaVersion", "fieldVersions"] as const

const RESERVED = new Set<string>([...ENVELOPE_KEYS, ...CLIENT_ONLY_KEYS, "_id"])

type EnvelopeKey = (typeof ENVELOPE_KEYS)[number] | (typeof CLIENT_ONLY_KEYS)[number]
type PayloadKeys<T> = Exclude<keyof T, EnvelopeKey>

/**
 * A field's default. A FUNCTION default is computed from the record being
 * built (and returns a fresh value, so an array default is never shared
 * between two documents).
 */
type FieldDefault = string | number | boolean | null | Optional | ((src: Record<string, unknown>) => unknown)
type FieldTable<T> = { [K in PayloadKeys<T>]-?: FieldDefault }

/**
 * THE TYPE RULE — every field has one type and one way of saying "nothing":
 *
 * | declared as | the field is | "nothing" is |
 * |---|---|---|
 * | a value (`""`, `0`, `false`, `"00:00"`, `emptyArray`, …) | REQUIRED, of that value's type | its default — never `null` |
 * | `opt(kind)` | OPTIONAL, of that kind | `null` |
 * | `null` | OPTIONAL, any type — kept for a value whose type genuinely varies | `null` |
 *
 * So a switch is `true` or `false`, never `null` (production held "unlocked"
 * as both `false` and `null`); a list is `[]`, never `null`; a time is
 * "00:00". An optional fact that was never recorded is `null`, and a recorded
 * one has its declared type.
 *
 * `canonicalizeDocument` enforces it on every write (`conformField`). A value of the wrong type is
 * CONVERTED when that is unambiguous (`"true"` → `true`, `"90"` → `90`,
 * `8` → `"8"`) — and when it is not, the value is not thrown away: it goes to
 * `schemaRejects` on the document and the field takes its default. Unknown
 * keys are kept as ever, which is the room a future build needs.
 */
type Kind = "string" | "number" | "boolean" | "array" | "object"
interface Optional {
  optional: Kind
}
const opt = (kind: Kind): Optional => ({ optional: kind })
const isOptional = (d: unknown): d is Optional => !!d && typeof d === "object" && "optional" in (d as object)

/** Where a value that could not be made to fit its field is kept. */
export const SCHEMA_REJECTS_KEY = "schemaRejects"

function kindOf(def: FieldDefault): Kind | null {
  if (def === null) return null
  if (isOptional(def)) return def.optional
  const value = typeof def === "function" ? def({}) : def
  if (Array.isArray(value)) return "array"
  if (value === null || value === undefined) return null
  return typeof value === "object" ? "object" : (typeof value as Kind)
}

/** The value as `kind`, or `undefined` when it cannot honestly be one. */
export function conformValue(value: unknown, kind: Kind): unknown {
  switch (kind) {
    case "string":
      if (typeof value === "string") return value
      if (typeof value === "number" && Number.isFinite(value)) return String(value)
      if (typeof value === "boolean") return String(value)
      return undefined
    case "number":
      if (typeof value === "number") return Number.isFinite(value) ? value : undefined
      if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value)
      return undefined
    case "boolean":
      if (typeof value === "boolean") return value
      if (value === "true" || value === 1) return true
      if (value === "false" || value === 0) return false
      return undefined
    case "array":
      return Array.isArray(value) ? value : undefined
    case "object":
      return value && typeof value === "object" && !Array.isArray(value) ? value : undefined
  }
}

const emptyArray = () => []
const emptyObject = () => ({})
const ZERO_TIME = "00:00"

/**
 * Required fields take the default the client's normalizer already fills on
 * pull (so writing it server-side changes nothing a device would read);
 * optional fields take `null`.
 */
const FLIGHT_FIELDS = {
  date: "",
  flightNumber: "",
  aircraftReg: "",
  aircraftType: "",
  departureIcao: "",
  departureIata: "",
  arrivalIcao: "",
  arrivalIata: "",
  departureTimezone: 0,
  arrivalTimezone: 0,
  reportTime: opt("string"),
  scheduledOut: "",
  scheduledIn: "",
  outTime: "",
  offTime: "",
  onTime: "",
  inTime: "",
  blockTime: ZERO_TIME,
  flightTime: ZERO_TIME,
  nightTime: ZERO_TIME,
  dayTime: ZERO_TIME,
  picId: "",
  picName: "",
  sicId: "",
  sicName: "",
  additionalCrew: emptyArray,
  cabinCrew: emptyArray,
  // Filled from the record's own figures when a push omits them — a constant
  // here filed every such flight as flown, in command (`flight-evidence.ts`).
  pilotFlying: (src) => inferPilotFlying(src),
  pilotRole: (src) => inferPilotRole(src),
  picTime: ZERO_TIME,
  sicTime: ZERO_TIME,
  picusTime: ZERO_TIME,
  dualTime: ZERO_TIME,
  instructorTime: ZERO_TIME,
  dayTakeoffs: 0,
  dayLandings: 0,
  nightTakeoffs: 0,
  nightLandings: 0,
  autolands: 0,
  remarks: "",
  endorsements: "",
  manualOverrides: emptyObject,
  ifrTime: ZERO_TIME,
  actualInstrumentTime: ZERO_TIME,
  simulatedInstrumentTime: ZERO_TIME,
  crossCountryTime: ZERO_TIME,
  // A flight stored before the field existed: its block time when its own
  // record shows a multi-pilot crew, the rule auto-fill applies to a new one.
  multiPilotTime: (src) => inferMultiPilotTime(src),
  soloTime: ZERO_TIME,
  approaches: emptyArray,
  holds: 0,
  ipcIcc: false,
  isLocked: false,
  signature: opt("object"),
  lastSyncedAt: opt("number"),
  reportGeneratedAt: opt("number"),
  scheduleReportAt: opt("number"),
  logbookReportAt: opt("number"),
  importSource: opt("string"),
  trackedTimes: opt("object"),
  diversion: opt("object"),
  discretion: opt("object"),
  toLdgDecidedAt: opt("number"),
  importDecisions: opt("object"),
  entryType: opt("string"),
  isSimulator: opt("boolean"),
  simSessionCode: opt("string"),
} satisfies FieldTable<FlightLog>

const AIRCRAFT_FIELDS = {
  registration: "",
  type: "",
  typeDesignator: "",
  model: "",
  category: "",
  // Unknown until the type says (DOC 8643). A constant "SEP" filed an
  // unclassified airliner as a single-engine piston, where the dashboard would
  // otherwise have read the engine off the type's description.
  engineType: opt("string"),
  isComplex: false,
  isHighPerformance: false,
  serialNumber: opt("string"),
  operator: opt("string"),
  owner: opt("string"),
  year: opt("string"),
  notes: opt("string"),
} satisfies FieldTable<Aircraft>

const PERSONNEL_FIELDS = {
  name: "",
  crewId: opt("string"),
  organization: opt("string"),
  roles: emptyArray,
  licenceNumber: opt("string"),
  contact: emptyObject,
  comment: opt("string"),
  isMe: false,
  favorite: false,
  defaultPIC: false,
  defaultSIC: false,
  pfRole: opt("string"),
  pfRoleFrom: opt("string"),
} satisfies FieldTable<Personnel>

const SCHEDULE_ENTRY_FIELDS = {
  date: "",
  timeReference: opt("string"),
  reportTime: opt("string"),
  debriefTime: opt("string"),
  dutyType: opt("string"),
  dutyCode: opt("string"),
  dutyDescription: opt("string"),
  sectors: emptyArray,
  crew: emptyArray,
  indicators: opt("array"),
  memo: opt("string"),
  training: opt("object"),
  standbyWindow: opt("object"),
  linkedFlightIds: opt("array"),
  sourceFile: opt("string"),
  importedAt: (src) => toTimestamp(src.createdAt) ?? 0,
  reportAt: opt("number"),
} satisfies FieldTable<ScheduleEntry>

const CURRENCY_FIELDS = {
  code: "",
  description: "",
  expiryDate: "",
  warningDays: 30,
  criticalDays: 7,
  issuedDate: opt("string"),
  issuingAuthority: opt("string"),
  documentNumber: opt("string"),
  notes: opt("string"),
  autoUpdate: true,
  lastUpdatedFrom: opt("string"),
} satisfies FieldTable<Currency>

const DISCREPANCY_FIELDS = {
  type: opt("string"),
  severity: "info",
  scheduleEntryId: opt("string"),
  flightLogId: opt("string"),
  field: opt("string"),
  scheduleValue: null,
  logbookValue: null,
  message: opt("string"),
  holding: opt("string"),
  acceptedAt: opt("number"),
  resolved: false,
  resolvedAt: opt("number"),
  resolvedBy: opt("string"),
  resolutionNotes: opt("string"),
} satisfies FieldTable<Discrepancy>

/**
 * A user's settings record is SPARSE by design: every field is `null` until
 * the pilot sets it, and null reads as the app default. Writing the defaults
 * themselves would make a new device's untouched settings look like choices.
 * The keys come from `lib/settings/user-settings.ts`, which derives them from
 * the preference groups' default objects.
 */
const SETTINGS_FIELDS: Record<string, FieldDefault> = Object.fromEntries(SETTINGS_FIELD_KEYS.map((k) => [k, null]))

/** A flight's briefing package as read (`lib/briefing/types.ts`), one object. */
const BRIEFING_FIELDS = {
  flightNumber: "",
  date: "",
  dep: "",
  arr: "",
  registration: "",
  aircraftType: "",
  ofpVersion: "",
  generatedAt: opt("number"),
  importedAt: 0,
  fileName: "",
  data: opt("object"),
} satisfies FieldTable<BriefingRecord>

/** One NOTAM the pilot has met, by what it says where (`lib/briefing/notams.ts`). */
const NOTAM_FIELDS = {
  key: "",
  notamId: "",
  location: "",
  locationName: "",
  category: "",
  section: "",
  fromMs: opt("number"),
  toMs: opt("number"),
  toText: "",
  schedule: "",
  limits: "",
  text: "",
  flagged: false,
  firstBriefingId: "",
  firstSeenAt: 0,
  lastSeenAt: 0,
} satisfies FieldTable<NotamRecord>

/** A route's or an airport's notes — the pilot's and the community's. */
const BRIEFING_NOTE_FIELDS = {
  scope: "",
  ref: "",
  procedures: opt("object"),
  frequencies: emptyArray,
  company: "",
  community: "",
  notes: "",
  blockKg: opt("number"),
  zfwKg: opt("number"),
} satisfies FieldTable<BriefingNoteRecord>

/**
 * Fields a table cannot give ONE default, because the right value follows from
 * another field — applied to every document written, so a collection never
 * holds the same fact two ways. Production carried `entryType` on 14 flights
 * and `null` on 307, `isSimulator` the same, and `isLocked` as `false` on 250
 * and `null` on 71: three ways of saying "an ordinary unlocked flight", which
 * any query on those fields had to know about.
 */
const NORMALIZE: Partial<Record<SyncCollection, (doc: Doc) => void>> = {
  flights: (doc) => {
    const type = getEntryType(doc as Pick<FlightLog, "entryType" | "isSimulator">)
    doc.entryType = type
    doc.isSimulator = type === "simulator"
  },
}

/**
 * Keys a collection once carried that nothing reads or writes any more. The
 * rule is that an UNKNOWN key is kept (it may be a newer build's field), so a
 * key is only dropped by being named here — after checking it is dead. `isDraft`
 * was on 213 flights, every one of them `false`, and no code in this repo
 * mentions it.
 */
const RETIRED_KEYS: Partial<Record<SyncCollection, ReadonlySet<string>>> = {
  flights: new Set(["isDraft"]),
  settings: new Set(["duty_warmUpLongMin", "duty_warmUpShortMin"]),
}

export const SYNC_FIELDS: Record<SyncCollection, Record<string, FieldDefault>> = {
  flights: FLIGHT_FIELDS,
  aircraft: AIRCRAFT_FIELDS,
  personnel: PERSONNEL_FIELDS,
  scheduleEntries: SCHEDULE_ENTRY_FIELDS,
  currencies: CURRENCY_FIELDS,
  discrepancies: DISCREPANCY_FIELDS,
  settings: SETTINGS_FIELDS,
  briefings: BRIEFING_FIELDS,
  notams: NOTAM_FIELDS,
  briefingNotes: BRIEFING_NOTE_FIELDS,
}

export interface Envelope {
  id: string
  userId: string
  schemaVersion: number
  createdAt: number
  updatedAt: number
  deletedAt: number | null
  deviceId: string | null
  serverSeq: number
  syncedAt: number
  /**
   * Which write last changed each field — `{ seq, at, by }` per field that has
   * been edited since the record was created. It is what lets the server tell
   * a genuine conflict (the same field edited on two devices) from two edits
   * to different fields, which simply merge. Server-only: never sent down.
   */
  fieldVersions: Record<string, unknown>
}

type Doc = Record<string, unknown>

/**
 * Build the envelope for a document being written.
 *
 * `createdAt` is the EXISTING document's when there is one — a client can't
 * move when a record was created. `updatedAt` is the authoring device's clock,
 * because it is what last-write-wins compares.
 */
export function buildEnvelope(args: {
  id: string
  userId: string
  /** The write's author side: `updatedAt` and `deviceId` come from here. */
  incoming: Doc
  existing?: Doc | null
  /** The record's resulting state, for `deletedAt` (defaults to `incoming`). */
  state?: Doc
  serverSeq: number
  now: number
  fieldVersions?: Record<string, unknown>
}): Envelope {
  const { id, userId, incoming, existing, serverSeq, now } = args
  const state = args.state ?? incoming
  const createdAt =
    toTimestamp(existing?.createdAt) ?? toTimestamp(incoming.createdAt) ?? toTimestamp(incoming.updatedAt) ?? now
  const existingFv = existing?.fieldVersions
  return {
    id,
    userId,
    schemaVersion: SYNC_SCHEMA_VERSION,
    createdAt,
    updatedAt: toTimestamp(incoming.updatedAt) ?? createdAt,
    deletedAt: toTimestamp(state.deletedAt) ?? null,
    deviceId: typeof incoming.deviceId === "string" && incoming.deviceId ? incoming.deviceId : null,
    serverSeq,
    syncedAt: now,
    fieldVersions:
      args.fieldVersions ??
      (existingFv && typeof existingFv === "object" && !Array.isArray(existingFv) ? (existingFv as Record<string, unknown>) : {}),
  }
}

/**
 * Lay a record out in the canonical shape: envelope, then every field of the
 * collection in declared order (missing → its default), then any key the
 * table doesn't know.
 *
 * Unknown keys are KEPT, at the end, rather than dropped: one is either a
 * field a newer build added (which this build must not destroy) or legacy
 * data nobody has looked at yet. Dropping either silently is data loss.
 */
export function canonicalizeDocument(collection: SyncCollection, source: Doc, envelope: Envelope): Doc {
  const out: Doc = { ...envelope }
  const rejects: Doc = {}
  for (const [key, def] of Object.entries(SYNC_FIELDS[collection])) {
    out[key] = conformField(source[key], def, source, (bad) => (rejects[key] = bad))
  }
  const retired = RETIRED_KEYS[collection]
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || RESERVED.has(key) || key in out || retired?.has(key)) continue
    out[key] = value
  }
  if (Object.keys(rejects).length > 0) {
    const earlier = out[SCHEMA_REJECTS_KEY]
    out[SCHEMA_REJECTS_KEY] = { ...(earlier && typeof earlier === "object" ? (earlier as Doc) : {}), ...rejects }
  }
  NORMALIZE[collection]?.(out)
  return out
}

/** One field under the type rule (see `Optional`). */
function conformField(value: unknown, def: FieldDefault, source: Doc, reject: (bad: unknown) => void): unknown {
  const fallback = () => (isOptional(def) || def === null ? null : typeof def === "function" ? def(source) : def)
  if (value === undefined || value === null) return fallback()
  const kind = kindOf(def)
  if (!kind) return value
  const fitted = conformValue(value, kind)
  if (fitted !== undefined) return fitted
  reject(value)
  return fallback()
}

/** The keys of `doc` that the field table does not know (excluding reserved). */
export function extraKeys(collection: SyncCollection, doc: Doc): string[] {
  const fields = SYNC_FIELDS[collection]
  const retired = RETIRED_KEYS[collection]
  return Object.keys(doc).filter((k) => !RESERVED.has(k) && !(k in fields) && !retired?.has(k))
}

/**
 * How an incoming payload is combined with the document already stored.
 *
 * - `replace` — the client sent a COMPLETE entity under the current schema, so
 *   the payload IS the record: a key it omits has been cleared. This is what
 *   finally lets a sync clear a field (`$set` never could).
 * - `merge` — the client is older than the server's schema (or didn't say), so
 *   a key it omits may simply be one it doesn't know about. Keep the stored
 *   value for those; overlay what it sent. That is the old `$set` behaviour,
 *   and the reason an outdated device can't wipe fields a newer one wrote.
 *
 * In both, unknown extra keys on the stored document survive.
 */
export type WriteMode = "replace" | "merge"

export function writeMode(clientSchemaVersion: unknown): WriteMode {
  return typeof clientSchemaVersion === "number" && clientSchemaVersion >= SYNC_SCHEMA_VERSION
    ? "replace"
    : "merge"
}

/** The payload a write is canonicalized FROM, per `writeMode`. */
export function writeSource(collection: SyncCollection, mode: WriteMode, incoming: Doc, existing?: Doc | null): Doc {
  if (!existing) return incoming
  if (mode === "merge") return { ...existing, ...incoming }
  const preserved: Doc = {}
  for (const key of extraKeys(collection, existing)) preserved[key] = existing[key]
  return { ...preserved, ...incoming }
}

/**
 * A stored document as a client receives it: server-only bookkeeping removed,
 * `null` placeholders removed (the client has always represented "no value" as
 * an absent key), and `syncStatus` set.
 *
 * Removing `deletedAt: null` is safe: a pulled record REPLACES the local row
 * whole, so an absent `deletedAt` is a restored record.
 */
export function toWireRecord(doc: Doc): Doc {
  const out: Doc = {}
  for (const [key, value] of Object.entries(doc)) {
    if (value === null || value === undefined) continue
    if ((SERVER_ONLY_KEYS as readonly string[]).includes(key)) continue
    out[key] = value
  }
  out.syncStatus = "synced"
  return out
}

/** Approximate serialized size, for keeping a request/response under a byte budget. */
export function approxBytes(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0
  } catch {
    return 0
  }
}
