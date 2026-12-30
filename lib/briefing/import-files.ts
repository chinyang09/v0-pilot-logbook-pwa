/**
 * Briefing PDFs, as many as were chosen: a turnaround's two arrive together.
 * Each is read and kept on its own, so one that cannot be read is named and
 * the rest are still saved; then what only the pilot can answer is asked, once
 * for all of them: another aeroplane than the logbook's, another flight number.
 * One routine for the briefing page and the Import page.
 */

import { briefingNumberChanges, confirmAircraftChanges, confirmNumberChanges, type NumberChange } from "./apply-aircraft"
import { importBriefingFile, type BriefingImport } from "./import"
import { flightBriefingId } from "./ids"
import { flightAhead, flightsOfBrief } from "./leg-brief"
import { importsMessage, nextToFly } from "./revision"
import { keepStartingPick } from "./starting-pick"
import { getAllFlights } from "@/lib/db"
import { formatDay } from "@/lib/utils/date"

export interface BriefingImports {
  saved: BriefingImport[]
  /** Why each of the others was not. */
  failed: string[]
  /** The legs the logbook has under another number, and whether any was changed. */
  numbers: NumberChange[]
  renumbered: boolean
  /** A logbook flight was written: its lists are to be read again. */
  logbook: boolean
}

export async function importBriefingFiles(files: readonly File[], { onSaved, asStart = false }: { /** Once they are kept, before anything is asked. */ onSaved?: () => Promise<unknown>; /** Another flight's brief, to prepare from: nothing is asked of its number. */ asStart?: boolean } = {}): Promise<BriefingImports> {
  const saved: BriefingImport[] = []
  const failed: string[] = []
  for (const f of files) {
    try {
      saved.push(await importBriefingFile(f))
    } catch (e) {
      failed.push(e instanceof Error ? e.message : `${f.name} could not be read.`)
    }
  }
  if (saved.length) await onSaved?.()
  const changed = await confirmAircraftChanges(saved.flatMap((s) => s.aircraftChanges))
  const numbers: NumberChange[] = []
  let renumbered = false
  for (const s of asStart ? [] : saved) {
    const mine = await briefingNumberChanges(s.record)
    numbers.push(...mine)
    renumbered = (await confirmNumberChanges(mine)) || renumbered
  }
  return { saved, failed, numbers, renumbered, logbook: changed || renumbered || saved.some((s) => s.aircraft > 0) }
}

const day = (iso: string) => formatDay(iso, { weekday: false, year: false })

/**
 * Where to go once they are saved, and what to say: the sector flown next — or,
 * for another day's packages, the pilot's OWN flights on those routes, prepared
 * from them. `here` is the flight on screen, which stays if one was for it.
 */
export async function afterImport(saved: readonly BriefingImport[], here?: string | null): Promise<{ id: string; message: string }> {
  const flights = await getAllFlights()
  const now = Date.now()
  const mine = saved.flatMap(({ record }) => {
    const f = flightAhead(record, flights, now)
    return f ? [{ record, id: flightBriefingId(f), date: flightBriefingId(f).split(":")[2] }] : []
  })
  // A later day's is a starting point only when it is picked; an earlier one is by itself.
  for (const m of mine) keepStartingPick(m.id, m.record.date >= m.date ? m.record.id : null)
  // One of them a flight of the pilot's own: that is what they came for.
  const own = saved.filter(({ record }) => flightsOfBrief(record, flights).length > 0)
  const next = nextToFly(own.length ? own : saved, now)!.record
  if (!mine.length || own.length) return { id: next.id, message: importsMessage(saved) }
  const first = mine.find((m) => m.id === here) ?? mine.reduce((a, b) => (b.date < a.date ? b : a), mine.find((m) => m.record.id === next.id) ?? mine[0])
  return { id: first.id, message: `${mine.map((m) => m.record.flightNumber).join(", ")} of ${day(first.record.date)} saved · yours is ${day(first.date)}` }
}
