/**
 * What a signature was put to, and what has changed under it since.
 *
 * A captain signs a sector as it stands. Eight of the owner's thirty-three signed
 * sectors were changed afterwards — a report's OUT and IN, a flight number
 * typed over, PM and back — and the signature stood over the new figures with
 * nothing said (Dec 2026). So the figures signed are kept WITH the signature
 * (`FlightSignature.certified`) and the form says what is no longer them. A
 * signature from before has none, and nothing is said of it. Pure.
 */

import type { FlightLog, SignedFigures } from "@/types/entities/flight.types"
import { hhmmToMinutes } from "@/lib/utils/time"

const FIELDS = [
  "date",
  "flightNumber",
  "departureIcao",
  "arrivalIcao",
  "aircraftReg",
  "picName",
  "pilotFlying",
  "pilotRole",
  "outTime",
  "inTime",
  "picusTime",
  "dayTakeoffs",
  "nightTakeoffs",
  "dayLandings",
  "nightLandings",
] as const satisfies readonly (keyof FlightLog)[]

export type SignedField = (typeof FIELDS)[number]

/** A company's record of the same minute differs by a few: nobody signs again for it. */
export const SAME_TIME_MIN = 5

export function figuresToSign(f: Partial<FlightLog>): SignedFigures {
  return Object.fromEntries(FIELDS.map((k) => [k, f[k] ?? null])) as SignedFigures
}

export interface SignedChange {
  field: SignedField
  was: string | number | boolean
  now: string | number | boolean | null
  /** Not the few minutes two records of one time differ by. */
  matters: boolean
}

const blank = (v: unknown) => v === null || v === undefined || v === "" || v === "00:00"

/** Is the signature over something it was not put to: said wherever it is shown, on paper too. */
export const isChangedSinceSigned = (f: Partial<FlightLog>): boolean => changedSinceSigned(f).some((c) => c.matters)

/** Each figure that is not what was signed. One not in yet when it was signed is not a change. */
export function changedSinceSigned(f: Partial<FlightLog>): SignedChange[] {
  const signed = f.signature?.certified
  if (!signed) return []
  const out: SignedChange[] = []
  for (const field of FIELDS) {
    const was = signed[field]
    const now = f[field] ?? null
    if (was === null || was === undefined || blank(was) || was === now) continue
    // The hours follow the times and the role: said only where neither moved.
    if (field === "picusTime" && out.some((c) => c.field === "outTime" || c.field === "inTime" || c.field === "pilotRole")) continue
    let matters = true
    if ((field === "outTime" || field === "inTime" || field === "picusTime") && !blank(now)) {
      const apart = Math.abs(hhmmToMinutes(String(was)) - hhmmToMinutes(String(now)))
      matters = Math.min(apart, 1440 - apart) > SAME_TIME_MIN
    }
    out.push({ field, was, now, matters })
  }
  return out
}
