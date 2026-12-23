/**
 * Bringing a briefing PDF in, from wherever it is chosen — the logbook's
 * import button (`import-flow.tsx`, which asks `isBriefingFile` first) or the
 * flight's own Briefing row. Read on the device (`pdfToPages`, offline),
 * parsed (`parseBriefing`), compared with the plan already held for the flight
 * (`reviseBriefing`), kept (`saveBriefing`), its NOTAMs folded into the register.
 */

import { pdfToPages } from "./pdf-lines"
import { isBriefingPackage, parseBriefing } from "./parse"
import { briefingId } from "./ids"
import { reviseBriefing, type ImportOutcome } from "./revision"
import { getBriefing, saveBriefing } from "@/lib/db/stores/user/briefings.store"
import type { BriefingRecord } from "@/types/entities/briefing.types"
import type { AircraftChange } from "./aircraft"
import { applyBriefingAircraft } from "./apply-aircraft"

/** Whether a chosen file is a company briefing package — read off its first pages only. */
export async function isBriefingFile(file: File): Promise<boolean> {
  if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return false
  try {
    // The OFP opens on the second page of the packages seen, after "Important
    // files" — a package with more attachments listed pushes it later.
    const head = await pdfToPages(new Uint8Array(await file.arrayBuffer()), 10)
    return isBriefingPackage(head)
  } catch {
    return false
  }
}

export interface BriefingImport extends ImportOutcome {
  record: BriefingRecord
  /** How many logbook flights had a blank aeroplane filled (`applyBriefingAircraft`). */
  aircraft: number
  /** The flights logged on ANOTHER aeroplane than the OFP's — for the caller to ask about (`confirmAircraftChanges`). */
  aircraftChanges: AircraftChange[]
}

export async function importBriefingFile(file: File): Promise<BriefingImport> {
  const pages = await pdfToPages(new Uint8Array(await file.arrayBuffer()))
  if (!isBriefingPackage(pages)) throw new Error(`${file.name} isn't a briefing package (no OFP found).`)
  const briefing = parseBriefing(pages)
  if (!briefing.flight.dep || !briefing.flight.date) throw new Error(`${file.name}: the OFP's flight could not be read.`)
  const held = await getBriefing(briefingId(briefing.flight.number, briefing.flight.date, briefing.flight.dep))
  const outcome = reviseBriefing(held?.data ?? null, briefing, pages)
  const plan = briefing.flight.ofpVersion
  const notams = briefing.notams.items.length
  // A newer plan is held already: it stays, whichever order two PDFs are read in.
  if (outcome.kind === "older" && held) return { kind: "older", plan, record: held, notams, newNotams: 0, aircraft: 0, aircraftChanges: [] }
  const { record, newNotams } = await saveBriefing(outcome.kind === "older" ? briefing : outcome.briefing, file.name)
  const { filled: aircraft, changes: aircraftChanges } = await applyBriefingAircraft(record).catch((e) => {
    console.warn("[Briefing] aircraft not applied", e)
    return { filled: 0, changes: [] }
  })
  return { kind: outcome.kind, plan, record, notams, newNotams, aircraft, aircraftChanges }
}
