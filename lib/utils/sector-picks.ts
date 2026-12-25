/**
 * A captain or an aeroplane picked for ONE sector of a duty, and the duty's
 * other sectors that still hold what it replaced.
 *
 * A captain falls ill, the aeroplane is swapped at the gate: it is the DUTY
 * that changed, and the logbook holds it once a sector — four times on a
 * four-sector day, each opened, picked and closed by hand. The form offers the
 * rest (`also-sectors-note.tsx`); nothing is changed by itself.
 *
 * What a pick replaced is remembered here for as long as the app is open, as
 * the arrival is (`replaced-arrival.ts`). Nothing is stored.
 */
import type { FlightLog } from "@/types/entities/flight.types"
import { dutySectorsOf } from "@/lib/utils/dashboard/duty-flights"
import { normalizeRegistration } from "@/lib/utils/string"

export type PickKind = "aircraft" | "pic" | "sic"

type Held = Pick<FlightLog, "aircraftReg" | "picName" | "sicName">

/** What a flight holds there, spelled so two sectors can be compared. */
export function heldValue(f: Held, kind: PickKind): string {
  if (kind === "aircraft") return normalizeRegistration(f.aircraftReg || "")
  return ((kind === "pic" ? f.picName : f.sicName) || "").trim().toUpperCase()
}

/** The same, as it is read on screen. */
export const heldText = (f: Held, kind: PickKind): string =>
  (kind === "aircraft" ? f.aircraftReg : kind === "pic" ? f.picName : f.sicName) || ""

const replaced = new Map<string, string>()
const keyOf = (flightId: string, kind: PickKind) => `${flightId}|${kind}`

/** The FIRST value replaced stands: a second pick corrects the first. */
export function rememberPick(before: FlightLog, kind: PickKind): void {
  const key = keyOf(before.id, kind)
  if (!replaced.has(key)) replaced.set(key, heldValue(before, kind))
}

export function replacedPick(flightId: string | undefined, kind: PickKind): string | null {
  return (flightId && replaced.get(keyOf(flightId, kind))) ?? null
}

/** The other sectors put back as they were: the offer stands again. */
export function recallPick(flightId: string, kind: PickKind, was: string): void {
  replaced.set(keyOf(flightId, kind), was)
}

export function forgetPick(flightId: string, kind: PickKind): void {
  replaced.delete(keyOf(flightId, kind))
}

/**
 * The sectors of `flight`'s duty still on what the pick replaced. One flown
 * BEFORE it is not offered: that is how it was flown, and the change came
 * after. A signed or locked one is never offered.
 */
export function sectorsStillOn(flights: readonly FlightLog[], flight: FlightLog, kind: PickKind, was: string): FlightLog[] {
  if (!heldValue(flight, kind) || heldValue(flight, kind) === was) return []
  const sectors = dutySectorsOf(flights, flight)
  const at = sectors.indexOf(flight)
  return sectors.filter((f, i) => f !== flight && !f.signature && !f.isLocked && (i > at || !f.outTime) && heldValue(f, kind) === was)
}

/** The pick, for another sector: the same three fields a picker writes. */
export function pickPatch(from: FlightLog, kind: PickKind): Partial<FlightLog> {
  if (kind === "aircraft") return { aircraftReg: from.aircraftReg, aircraftType: from.aircraftType }
  return kind === "pic" ? { picId: from.picId, picName: from.picName } : { sicId: from.sicId, sicName: from.sicName }
}
