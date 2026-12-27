/**
 * Each leg's gates as the Flight Deck draws them: published, taken across a
 * short turn, or last seen. Pure, so it is tested.
 */

import type { DutyLookups } from "@/hooks/use-duty-lookups"
import type { FlightLog } from "@/types/entities/flight.types"
import { scheduledInMs, scheduledOutMs } from "@/lib/utils/flight-day"
import { normalizeRegistration } from "@/lib/utils/string"
import { gateKey, type SeenGates } from "@/lib/utils/dashboard/gate-changes"

/** What the duty band shows under the chain, from the duty's lookups. */
export interface DutyInfo {
  /**
   * Each leg's departure and arrival gate, in leg order ("" until published);
   * a gate taken across a short turn (`acrossTurns`) names the flight it is
   * that flight's gate (`depFrom` / `arrFrom`).
   */
  legGates: LegGates[]
  loading: boolean
  onRefresh: () => void
}

export interface LegGates {
  dep: string
  arr: string
  /** The departure gate is the leg before's ARRIVAL gate — this flight number arrives there. */
  depFrom?: string
  /** The arrival gate is the leg after's DEPARTURE gate — this flight number leaves from it. */
  arrFrom?: string
}

/** A turn short enough that the aeroplane stays on its stand: up to this long on the ground. */
export const SAME_STAND_TURN_MIN = 180

/**
 * The gates across each short TURN (the owner, Nov 2026: "If 698 goes into
 * 699 and 699 is B14 we can safely assume that 698 will go into B14 … having
 * B14 is better than no bay"). Where a leg arrives where the next one leaves,
 * on the same aeroplane (or one not yet named), and the scheduled turn is
 * at most `SAME_STAND_TURN_MIN`, an arrival gate not yet published is the
 * next leg's departure gate, and a departure gate not yet published the
 * leg before's arrival gate — marked with the flight it was taken from, never
 * stated as published.
 */
export function acrossTurns(legs: FlightLog[], gates: LegGates[]): LegGates[] {
  const out = gates.map((g) => ({ ...g }))
  for (let i = 0; i + 1 < legs.length; i++) {
    const a = legs[i]
    const b = legs[i + 1]
    if (!a.arrivalIcao || a.arrivalIcao !== b.departureIcao) continue
    const ra = normalizeRegistration(a.aircraftReg || "")
    const rb = normalizeRegistration(b.aircraftReg || "")
    if (ra && rb && ra !== rb) continue
    const inMs = scheduledInMs(a)
    const outMs = scheduledOutMs(b)
    if (inMs === null || outMs === null) continue
    const turn = (outMs - inMs) / 60_000
    if (turn < 0 || turn > SAME_STAND_TURN_MIN) continue
    if (!out[i].arr && gates[i + 1]?.dep) {
      out[i].arr = gates[i + 1].dep
      out[i].arrFrom = b.flightNumber || "the next leg"
    }
    if (!out[i + 1].dep && gates[i]?.arr) {
      out[i + 1].dep = gates[i].arr
      out[i + 1].depFrom = a.flightNumber || "the leg before"
    }
  }
  return out
}

/**
 * `seen` — the gates the deck has seen published (`gate-changes.ts`): an end
 * the lookups leave blank takes the one last seen there (the owner, 22 Dec
 * 2026: "gate does [not] stay when I go offline in the air … old flights'
 * gate are no longer available"). A gate does not stop being where the
 * aeroplane went because the phone lost its signal or the sources forgot it.
 */
export function describeDuty(
  legs: FlightLog[],
  lookups: DutyLookups | null,
  loading: boolean,
  onRefresh: () => void,
  seen?: SeenGates,
): DutyInfo {
  const last = (id: string, end: "dep" | "arr") => seen?.[gateKey(id, end)]?.gate ?? ""
  const legGates = acrossTurns(
    legs,
    legs.map((f) => {
      const g = lookups?.gates[f.id]
      const dep = g?.status === "done" ? g.gates.departure.gate : ""
      const arr = g?.status === "done" ? g.gates.arrival.gate : ""
      return { dep: dep || last(f.id, "dep"), arr: arr || last(f.id, "arr") }
    }),
  )
  return { legGates, loading, onRefresh }
}
