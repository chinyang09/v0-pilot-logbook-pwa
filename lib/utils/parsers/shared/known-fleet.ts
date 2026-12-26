import { normalizeRegistration } from "@/lib/utils/string"
import type { FlightLog } from "@/types/entities/flight.types"

/**
 * The aeroplanes the logbook already names, by registration without its dash.
 * The crew logbook report prints none ("9VTNL"), and offline or on a new phone
 * nothing else on the device can say how one is spelled or what type it is.
 */
export function knownFleet(flights: ReadonlyArray<Pick<FlightLog, "aircraftReg" | "aircraftType">>): Map<string, { registration: string; type: string }> {
  const fleet = new Map<string, { registration: string; type: string }>()
  for (const { aircraftReg, aircraftType } of flights) {
    const key = normalizeRegistration(aircraftReg || "")
    if (!key) continue
    const held = fleet.get(key)
    // The spelling with its dash, and a type where any flight has one.
    const registration = held?.registration.includes("-") ? held.registration : aircraftReg
    fleet.set(key, { registration, type: held?.type || aircraftType || "" })
  }
  return fleet
}

/** A Singapore registration nobody could look up, as it is painted. */
export const spelled = (reg: string): string => (/^9V[A-Z]{3}$/.test(reg) ? `9V-${reg.slice(2)}` : reg)
