/**
 * What LOST when two devices changed the same field — PURE.
 *
 * The sync merges by field, so two edits to one flight both stand; only the
 * same field typed on both is a conflict, and the later edit wins. The other
 * value is kept on the server for ninety days, and nothing said so: an OUT
 * corrected on the phone with no signal, and again on the iPad, left one of
 * the two in a collection nobody reads.
 *
 * Shown only where it is the pilot's to weigh: something typed, not a figure
 * worked out from it or a stamp; still the value that won (one changed since
 * has been settled by that); and not a note, where the merge keeps both sides
 * (`merge-parts.ts`). In two months of real use that is nothing at all, which
 * is why it has no page of its own.
 */

import { sameValue } from "./changes"

export interface ConflictRow {
  id: string
  collection: string
  recordId: string
  field: string
  kept: unknown
  lost: unknown
  at: number
}

export const LOST_COLLECTIONS = ["flights", "scheduleEntries", "currencies", "personnel"] as const
export type LostCollection = (typeof LOST_COLLECTIONS)[number]

/** What a pilot types, by table. What follows from a field goes back with it. */
const FIELDS: Record<LostCollection, Record<string, readonly string[]>> = {
  flights: {
    flightNumber: [],
    date: [],
    outTime: [],
    offTime: [],
    onTime: [],
    inTime: [],
    scheduledOut: [],
    scheduledIn: [],
    reportTime: [],
    aircraftReg: ["aircraftType"],
    departureIcao: ["departureIata", "departureTimezone"],
    arrivalIcao: ["arrivalIata", "arrivalTimezone"],
    pilotFlying: ["pilotRole"],
    pilotRole: [],
    picName: ["picId"],
    sicName: ["sicId"],
    additionalCrew: [],
    approaches: [],
    remarks: [],
    signature: [],
  },
  scheduleEntries: { dutyCode: ["dutyType", "dutyDescription"], startTime: [], endTime: [] },
  currencies: { expiryDate: ["issueDate"], description: [] },
  personnel: { name: [], crewId: [], organization: [], licenceNumber: [] },
}
/** A name never goes back under somebody else's id. */
const BLANK_WITHOUT: ReadonlySet<string> = new Set(["picId", "sicId"])

export interface LostValue {
  /** Every conflict row it settles. */
  ids: string[]
  collection: LostCollection
  recordId: string
  field: string
  kept: unknown
  lost: unknown
  /** The edit that takes the lost value, and the one that puts the kept one back. */
  use: Record<string, unknown>
  undo: Record<string, unknown>
}

type Row = Record<string, unknown>

export function lostValues(conflicts: readonly ConflictRow[], find: (collection: LostCollection, id: string) => Row | undefined): LostValue[] {
  const out = new Map<string, LostValue>()
  const follows = new Set<string>()
  const newest = [...conflicts].sort((a, b) => b.at - a.at)
  for (const c of newest) {
    const collection = c.collection as LostCollection
    const companions = FIELDS[collection]?.[c.field]
    if (!companions) continue
    const key = `${collection}:${c.recordId}:${c.field}`
    const held = out.get(key)
    // The same field fought over again: the newest is the one to weigh, and settles the rest.
    if (held) {
      held.ids.push(c.id)
      continue
    }
    const row = find(collection, c.recordId)
    if (!row || row.deletedAt != null || !sameValue(row[c.field], c.kept) || sameValue(c.kept, c.lost)) continue
    const use: Record<string, unknown> = { [c.field]: c.lost }
    const ids = [c.id]
    for (const f of companions) {
      const with_ = newest.find((o) => o.at === c.at && o.recordId === c.recordId && o.field === f)
      if (with_) {
        use[f] = with_.lost
        ids.push(with_.id)
        follows.add(`${collection}:${c.recordId}:${f}`)
      } else if (BLANK_WITHOUT.has(f)) use[f] = ""
    }
    out.set(key, { ids, collection, recordId: c.recordId, field: c.field, kept: c.kept, lost: c.lost, use, undo: Object.fromEntries(Object.keys(use).map((f) => [f, row[f]])) })
  }
  return [...out].filter(([key]) => !follows.has(key)).map(([, v]) => v)
}
