/**
 * What a company report changed on flights already held: said, never silent
 * (the owner, 29 Dec 2026: an OUT moved from 1153 to 1154 and the finished
 * import read "1 updated"). What was BLANK and is now filled is no change,
 * nor what the pilot was asked about, except the crew. Pure.
 */

import type { AdditionalCrew, CabinCrewMember, FlightLog } from "@/types/entities/flight.types"
import { isSamePersonName } from "@/lib/utils/parsers/shared/name-normalize"
import type { FieldDiff } from "./reconciler"

export interface FlightChange {
  flightId: string
  flightNumber: string
  /** The UTC date the times are on. */
  date: string
  /** `clock`: both sides are a UTC "HH:MM". */
  lines: Array<{ field: string; from: string; to: string; clock?: true }>
}

const CLOCKS = new Set(["outTime", "offTime", "onTime", "inTime", "scheduledOut", "scheduledIn", "reportTime"])
const WORDS = new Set(["flightNumber", "aircraftReg", "picName", "sicName"])

export function flightChange(flight: FlightLog, changes: readonly FieldDiff[]): FlightChange | null {
  const lines: FlightChange["lines"] = []
  for (const { field, from, to, value } of changes) {
    if (field === "additionalCrew") {
      const was = flight.additionalCrew ?? []
      const now = (value as AdditionalCrew[] | undefined) ?? []
      const gone = was.filter((a) => !now.some((b) => a.name === b.name))
      const came = now.filter((a) => !was.some((b) => a.name === b.name))
      if (gone.length || came.length) lines.push({ field, from: gone.map((c) => c.name).join(", "), to: came.map((c) => c.name).join(", ") })
    } else if (field === "cabinCrew") {
      const was = flight.cabinCrew ?? []
      const now = (value as CabinCrewMember[] | undefined) ?? []
      const gone = was.filter((a) => !now.some((b) => a.crewId === b.crewId))
      const came = now.filter((a) => !was.some((b) => a.crewId === b.crewId))
      if (was.length && (gone.length || came.length)) lines.push({ field, from: gone.map((c) => c.name).join(", "), to: came.map((c) => c.name).join(", ") })
    } else if (!from || from === to) {
      continue
    } else if (CLOCKS.has(field)) {
      lines.push({ field, from, to, clock: true })
    } else if (WORDS.has(field)) {
      // A cut name given in full is the same person.
      if ((field === "picName" || field === "sicName") && isSamePersonName(from, to)) continue
      lines.push({ field, from, to })
    }
  }
  return lines.length ? { flightId: flight.id, flightNumber: flight.flightNumber, date: flight.date, lines } : null
}
