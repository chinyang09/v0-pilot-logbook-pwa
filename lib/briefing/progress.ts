/**
 * Where the flight IS, for a brief read again in the air: off the times on the
 * logbook's own flight, laid against the plan. The page opens on what is
 * needed next and the plan's points carry the time they are due. Pure.
 */

import { instantOnFlight } from "@/lib/utils/flight-calculations"
import { TAXI_OUT_MIN } from "@/lib/lookup/taxi"
import type { FlightLog } from "@/types/entities/flight.types"

export type BriefPage = "brief" | "departure" | "route" | "arrival" | "mcdu"

export interface FlightProgress {
  /** The page to open on. */
  page: BriefPage
  /** Take-off: logged, or off blocks and a taxi. Null until it has left. */
  offMs: number | null
  /** Taken from OUT, not from OFF. */
  about: boolean
  /** Minutes since take-off while it is flying; null on the ground. */
  elapsedMin: number | null
}

/** Off blocks to off the ground where OFF is not logged: a guess, and said as one. */
const TAXI_MIN = TAXI_OUT_MIN
/** The arrival is briefed again about here, before the descent. */
const ARRIVAL_FROM_END_MIN = 45

type Times = Pick<FlightLog, "date" | "outTime" | "offTime" | "onTime" | "inTime">

export function flightProgress(flight: Times | null, plan: { total: number } | null, schedule: { depMs: number; arrMs: number } | null, nowMs: number, goneMs?: number, airborneMs?: number, landed = false): FlightProgress {
  const none: FlightProgress = { page: "brief", offMs: null, about: false, elapsedMin: null }
  if (!flight || flight.inTime) return none
  // Not logged yet: a source has seen it go (most log the times after landing).
  const out = flight.outTime ? instantOnFlight(flight.date, flight.outTime).getTime() : (goneMs ?? null)
  const off = flight.offTime ? instantOnFlight(flight.date, flight.offTime, flight.outTime).getTime() : (airborneMs ?? null)
  if (out === null && off === null) {
    // Nothing logged, and by the schedule it should be flying: the page a pilot aloft wants, with no time made up for it.
    const aloft = !!schedule && nowMs > schedule.depMs + 30 * 60_000 && nowMs < schedule.arrMs
    return aloft ? { ...none, page: "route" } : none
  }
  const offMs = off ?? out! + TAXI_MIN * 60_000
  const about = off === null
  if (flight.onTime) return { page: "arrival", offMs, about, elapsedMin: null }
  if (nowMs < offMs) return { page: "departure", offMs, about, elapsedMin: null }
  const elapsedMin = Math.floor((nowMs - offMs) / 60_000)
  const total = plan?.total ?? (schedule ? (schedule.arrMs - schedule.depMs) / 60_000 : null)
  // Long past the plan and nothing logged since: it is not in the air still.
  if (total !== null && elapsedMin > total + 180) return none
  // A source has seen it down: the way in to the gate, no descent still to come.
  if (landed) return { page: "arrival", offMs, about, elapsedMin: null }
  return { page: total !== null && elapsedMin > total - ARRIVAL_FROM_END_MIN ? "arrival" : "route", offMs, about, elapsedMin }
}
