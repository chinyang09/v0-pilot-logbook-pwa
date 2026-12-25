/**
 * The OFP's aeroplane and the logbook: a blank is filled
 * (`briefingAircraftPatch`) — at a briefing's import, and once per launch for
 * the briefings around today; a DIFFERENT one is never written unasked
 * (`confirmAircraftChanges`, at the import alone).
 * Apart from `import.ts` so the launch pass does not pull in the PDF reader.
 */

import { aircraftQuestion, briefingAircraftChange, briefingAircraftPatch, namedAircraft, type AircraftChange, type BriefingAircraft } from "./aircraft"
import { flightsOfBrief, otherNumber } from "./leg-brief"
import { getAllFlights, updateFlight } from "@/lib/db/stores/user/flights.store"
import { batchGetAircraftByRegistrations } from "@/lib/db/stores/reference/aircraft.store"
import { appConfirm } from "@/lib/utils/app-alert"
import { userDb } from "@/lib/db/user-db"
import type { BriefingRecord } from "@/types/entities/briefing.types"
import type { FlightLog } from "@/types/entities/flight.types"

const knownAircraft = async (registration: string) =>
  [...(await batchGetAircraftByRegistrations([registration]).catch(() => new Map())).values()][0] ?? null

/** An OFP's aeroplane as the logbook writes one (the flight form's Use). */
export async function resolveOfpAircraft(b: BriefingAircraft) {
  return namedAircraft(b, await knownAircraft(b.registration))
}

/**
 * The OFP's aeroplane onto its logbook flight — the flight whose briefing id
 * this is (`flightsOfBrief`), through `updateFlight` so it syncs as a field
 * patch. Answers how many flights had a blank filled, and the flights that
 * name another aeroplane — for the caller to ask about, not written here.
 */
export async function applyBriefingAircraft(
  record: Pick<BriefingRecord, "id" | "date" | "dep" | "arr" | "data" | "registration" | "aircraftType" | "ofpVersion">,
  all?: readonly FlightLog[],
): Promise<{ filled: number; changes: AircraftChange[] }> {
  const out: { filled: number; changes: AircraftChange[] } = { filled: 0, changes: [] }
  if (!record.registration?.trim()) return out
  const flights = flightsOfBrief(record, all ?? (await getAllFlights()))
  if (flights.length === 0) return out
  const known = await knownAircraft(record.registration)
  for (const f of flights) {
    const patch = briefingAircraftPatch(f, record, known)
    if (patch && (await updateFlight(f.id, patch))) out.filled++
    const change = briefingAircraftChange(f, record, known)
    if (change) out.changes.push({ flightId: f.id, flightNumber: f.flightNumber, ofp: record.ofpVersion, ...change })
  }
  return out
}

/** A flight whose number the OFP has otherwise: the same leg, TR533 in the logbook and TR553 on the plan. */
export interface NumberChange {
  flightId: string
  logged: string
  ofp: string
  signedBy: string | null
  locked: boolean
}

export async function briefingNumberChanges(record: Pick<BriefingRecord, "id" | "date" | "dep" | "arr" | "data" | "flightNumber">): Promise<NumberChange[]> {
  return flightsOfBrief(record, await getAllFlights()).flatMap((f) => {
    const ofp = otherNumber(f, record)
    return ofp ? [{ flightId: f.id, logged: f.flightNumber, ofp, signedBy: f.signature ? f.signature.signerName || "the captain" : null, locked: !!f.isLocked }] : []
  })
}

/** Ask which number is right; answers whether anything was written. A locked flight is not asked about. */
export async function confirmNumberChanges(changes: readonly NumberChange[]): Promise<boolean> {
  let changed = false
  for (const c of changes) {
    if (c.locked) continue
    const yes = await appConfirm({
      title: `${c.logged} or ${c.ofp}?`,
      message: `Your logbook has ${c.logged} for this leg. Its OFP is ${c.ofp}.${c.signedBy ? `\nSigned by ${c.signedBy}; the signature stays.` : ""}`,
      confirmLabel: `Change to ${c.ofp}`,
      cancelLabel: `Keep ${c.logged}`,
    })
    if (yes && (await updateFlight(c.flightId, { flightNumber: c.ofp }))) changed = true
  }
  return changed
}

/** Ask before a logbook aeroplane is replaced by an OFP's; answers whether anything was written. */
export async function confirmAircraftChanges(changes: readonly AircraftChange[]): Promise<boolean> {
  const question = aircraftQuestion(changes)
  if (!question || !(await appConfirm(question))) return false
  for (const c of changes) {
    await updateFlight(c.flightId, c.to.aircraftType ? c.to : { aircraftReg: c.to.aircraftReg })
  }
  return true
}

/**
 * The BLANKS of the last few days' flights and the days' ahead, once per
 * launch: a briefing imported before its flight was (a roster import
 * after the PDF), or pulled from another device, reaches the flight too.
 * An aeroplane already named is left alone — this pass has nobody to ask.
 * Read by the `date` index — a briefing is ~65KB, never the whole table.
 */
export async function applyRecentBriefingAircraft(now = Date.now()): Promise<number> {
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  const recent = (await userDb.briefings.where("date").between(day(now - 3 * 86_400_000), day(now + 3 * 86_400_000), true, true).toArray()).filter(
    (r) => !r.deletedAt && !!r.registration,
  )
  if (recent.length === 0) return 0
  const flights = await getAllFlights()
  let moved = 0
  for (const r of recent) moved += (await applyBriefingAircraft(r, flights)).filled
  return moved
}
