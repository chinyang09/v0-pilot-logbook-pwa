/**
 * A flight the company has RETIMED since the roster was read: the live
 * schedule for that number, day and airport is not the logbook's. Checked on
 * the owner's own flights, a week back to three weeks ahead: 18 of 18 the same
 * at both ends, so a difference is a retime. Said on the leg and offered, never
 * taken; one gone EARLIER is the one that matters most. Pure.
 */

import { scheduleAgainst, type OtherSchedule } from "@/lib/briefing/leg-brief"
import type { FlightGates } from "@/lib/lookup/flight-suggest"
import type { FlightLog } from "@/types/entities/flight.types"

const MIN = 60_000
/** Under this at both ends it is a rounding, not a retime. */
const RETIME_MIN = 5
/** Further off than this it is another flight under the same number. */
const RETIME_MAX = 6 * 60

export function retimedTo(f: Pick<FlightLog, "date" | "scheduledOut" | "scheduledIn" | "outTime" | "inTime" | "departureIata" | "departureIcao">, gates: Pick<FlightGates, "flight"> | null | undefined): OtherSchedule | null {
  const live = gates?.flight
  if (!live || live.basis !== "scheduled" || f.outTime || f.inTime) return null
  const from = live.origin
  if (from && ![from.iata, from.icao].filter(Boolean).some((c) => c === f.departureIata || c === f.departureIcao)) return null
  const [depMs, arrMs] = [Date.parse(live.scheduledDeparture ?? ""), Date.parse(live.scheduledArrival ?? "")]
  if (!Number.isFinite(depMs) || !Number.isFinite(arrMs)) return null
  const other = scheduleAgainst(f, { depMs, arrMs })
  if (!other) return null
  const off = [other.dep, other.arr].map((e) => (e ? Math.abs(e.ofp - e.logged) / MIN : 0))
  return Math.max(...off) >= RETIME_MIN && Math.max(...off) <= RETIME_MAX ? other : null
}
