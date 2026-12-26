/**
 * Briefing PDFs, as many as were chosen: a turnaround's two arrive together.
 * Each is read and kept on its own, so one that cannot be read is named and
 * the rest are still saved; then what only the pilot can answer is asked, once
 * for all of them: another aeroplane than the logbook's, another flight number.
 * One routine for the briefing page and the Import page.
 */

import { briefingNumberChanges, confirmAircraftChanges, confirmNumberChanges, type NumberChange } from "./apply-aircraft"
import { importBriefingFile, type BriefingImport } from "./import"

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
