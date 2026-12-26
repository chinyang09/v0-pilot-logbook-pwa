/**
 * What two devices wrote into ONE field, put together — PURE.
 *
 * The sync merges by field, and a genuine conflict on one goes to the later
 * edit. That is right for a time or a runway. It is wrong for a field that is
 * really several things: a route's `procedures` hold its taxi, SID, STAR and
 * approach notes, so a SID written on the phone and a STAR on the iPad, both
 * offline in the cockpit, were one field in conflict, and one of the two was
 * gone with nothing said. Notes are the pilot's own words and are in no Bin.
 *
 * So for the pilot's notes a conflict keeps BOTH sides: a row only one of them
 * holds stays, a row both wrote keeps the later one's words and any whole line
 * only the other has. The one cost: a line taken off on one device while the
 * other was typing in the same note comes back, to be taken off again.
 */

import type { SyncCollection } from "@/types/sync/sync.types"

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v)
const blank = (v: unknown) => v === null || v === undefined || (typeof v === "string" && !v.trim())

/** `winner` with what only `loser` holds put in after what it followed there. */
function weave<T>(winner: readonly T[], loser: readonly T[], keyOf: (v: T) => string): T[] {
  const out = [...winner]
  const at = (key: string) => out.findIndex((v) => keyOf(v) === key)
  let after = -1
  for (const v of loser) {
    const key = keyOf(v)
    if (!key) continue
    const held = at(key)
    if (held >= 0) after = held
    else out.splice(++after, 0, v)
  }
  return out
}

const mergeText = (winner: string, loser: string): string =>
  blank(winner) ? loser : blank(loser) ? winner : weave(winner.split("\n"), loser.split("\n"), (l) => l.trim().toUpperCase()).join("\n")

function merge(winner: unknown, loser: unknown): unknown {
  if (blank(winner)) return loser
  if (blank(loser)) return winner
  if (typeof winner === "string" && typeof loser === "string") return mergeText(winner, loser)
  if (Array.isArray(winner) && Array.isArray(loser)) {
    // Frequencies: a row is its FIR and waypoint (and its frequency where no waypoint is named).
    const s = (v: unknown) => String(v ?? "").trim().toUpperCase()
    return weave(winner as Obj[], loser as Obj[], (r) => (s(r?.wp) ? `${s(r?.fir)}|${s(r?.wp)}` : `${s(r?.fir)}||${s(r?.freq)}`))
  }
  if (isObj(winner) && isObj(loser)) {
    return Object.fromEntries([...new Set([...Object.keys(loser), ...Object.keys(winner)])].map((k) => [k, merge(winner[k], loser[k])]))
  }
  return winner
}

const PARTS: Partial<Record<SyncCollection, ReadonlySet<string>>> = {
  briefingNotes: new Set(["procedures", "frequencies", "company", "community", "notes"]),
  personnel: new Set(["comment"]),
}

/** Both sides of a contested field as one, or `undefined` where the later edit simply stands. */
export function mergeParts(collection: SyncCollection | undefined, field: string, winner: unknown, loser: unknown): unknown {
  return collection && PARTS[collection]?.has(field) ? merge(winner, loser) : undefined
}
