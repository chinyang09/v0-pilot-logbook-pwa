/**
 * What a pilot can DO about an import note (Dec 2026).
 *
 * The note's detail offered "Keep Schedule Entry — update logbook if needed"
 * and "Merge Both", and neither changed anything: every choice only marked
 * the note handled, so a pilot who took the schedule's aeroplane went on with
 * the old one logged. A choice now says exactly what it does, by its values,
 * and is only offered where the app can do it.
 */

import type { Discrepancy } from "@/types/entities/roster.types"
import type { FlightLog } from "@/types/entities/flight.types"

/** The fields a note's company value can be written to a flight for. */
export const APPLICABLE_FIELDS = ["aircraftReg", "departureIcao", "arrivalIcao"] as const
export type ApplicableField = (typeof APPLICABLE_FIELDS)[number]

export interface NoteChoice {
  value: "keep_logbook" | "keep_schedule" | "ignored"
  label: string
  description: string
  /** Why it cannot be taken now: a signed or locked flight. */
  blocked?: boolean
}

const applicable = (field: string | undefined): field is ApplicableField =>
  (APPLICABLE_FIELDS as readonly string[]).includes(field ?? "")

const same = (a: string | undefined, b: string | undefined) =>
  (a ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "") === (b ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "")

/** `flight` — the note's flight as it stands now; undefined when it is gone or the note names none. */
export function noteChoices(note: Pick<Discrepancy, "field" | "scheduleValue">, flight: FlightLog | undefined): NoteChoice[] {
  const company = note.scheduleValue
  if (!flight || flight.deletedAt != null || !applicable(note.field) || !company || same(flight[note.field], company)) {
    return [{ value: "ignored", label: "Mark as Handled", description: "Your logbook stays as it is." }]
  }
  const name = flight.flightNumber || "the flight"
  const held = flight[note.field]
  const sealed = flight.signature ? "signed" : flight.isLocked ? "locked" : null
  return [
    { value: "keep_logbook", label: held ? `Keep ${held}` : "Keep As Is", description: "Your logbook stays as it is." },
    {
      value: "keep_schedule",
      label: `Change to ${company}`,
      description: sealed ? `${name} is ${sealed}. Open it to unlock first.` : `Changes ${name} in your logbook.`,
      blocked: sealed !== null,
    },
  ]
}
