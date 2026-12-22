/**
 * A leg's aeroplane TYPE from the logbook when nobody has named its
 * registration yet (the owner, 22 Dec 2026: "instead of aircraft TBA — get
 * info from logbook. It could be A20N, A21N etc."):
 *
 * | | |
 * |---|---|
 * | 1 | the leg's own type, where it has one |
 * | 2 | the type last LOGGED on the same flight number — the route is usually flown on one type |
 * | 3 | the type last logged on any flight — the fleet the pilot flies now |
 *
 * Simulators and binned entries never count. Pure, so it is tested.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import { isSimulatorEntry } from "@/lib/utils/entry-type"

const compactNumber = (n: string) => {
  const c = (n || "").toUpperCase().replace(/[^A-Z0-9]/g, "")
  const m = /^([A-Z0-9]{2})(\d+)([A-Z]?)$/.exec(c)
  return m ? `${m[1]}${String(Number(m[2]))}${m[3]}` : c
}

export interface LoggedType {
  type: string
  /** Where it came from: the leg itself, the same flight number, or the logbook at large. */
  from: "leg" | "number" | "logbook"
}

export function loggedTypeFor(leg: FlightLog, flights: readonly FlightLog[]): LoggedType | null {
  const own = (leg.aircraftType || "").trim()
  if (own) return { type: own.toUpperCase(), from: "leg" }
  const number = compactNumber(leg.flightNumber || "")
  let sameNumber: FlightLog | null = null
  let any: FlightLog | null = null
  for (const f of flights) {
    if (f.id === leg.id || f.deletedAt || isSimulatorEntry(f) || !(f.aircraftType || "").trim()) continue
    // A flight that has flown: it carries an OUT or a block.
    if (!f.outTime && !(f.blockTime && f.blockTime !== "00:00")) continue
    if (!any || f.date > any.date) any = f
    if (number && compactNumber(f.flightNumber || "") === number && (!sameNumber || f.date > sameNumber.date)) sameNumber = f
  }
  if (sameNumber) return { type: sameNumber.aircraftType.trim().toUpperCase(), from: "number" }
  if (any) return { type: any.aircraftType.trim().toUpperCase(), from: "logbook" }
  return null
}
