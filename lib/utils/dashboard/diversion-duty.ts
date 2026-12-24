/**
 * What the duty comes to with a diverted flight and the leg on in it — read
 * BEFORE either is written, so the pilot sees whether flying on still fits
 * inside the maximum FDP while that is still a decision. PURE.
 *
 * It is the app's own pipeline over the flights as they would stand, not a
 * second calculation: the figures here are the ones the Flight Deck shows once
 * the diversion is recorded.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import type { ScheduleEntry } from "@/types/entities/roster.types"
import type { CheckTimesOn } from "@/lib/utils/roster/duty-times"
import { runFDPPipeline } from "@/lib/utils/roster/fdp-pipeline"
import { fdpMinutesOf } from "@/lib/utils/roster/fdp-calculator"
import { dutyWindow } from "./duty-status"
import { dutyFlights } from "./duty-flights"
import { estimateDutyIn } from "./estimated-in"

const MIN = 60_000

export interface DiversionDuty {
  sectors: number
  fdpMin: number
  maxMin: number
  /** The latest last on-blocks the maximum allows. */
  latestMs: number
  /** The duty's last on-blocks as now expected. */
  inMs: number
}

export function diversionDuty(
  flights: readonly FlightLog[],
  scheduleEntries: readonly ScheduleEntry[],
  flightId: string,
  nowMs: number,
  timesOn: CheckTimesOn,
): DiversionDuty | null {
  const { allDutyPeriods } = runFDPPipeline([...flights], [...scheduleEntries], new Map(), nowMs, timesOn)
  const dp = allDutyPeriods.find((d) => d.flightIds.includes(flightId))
  const w = dp ? dutyWindow(dp) : null
  if (!dp || !w || !(dp.maxFdpMinutes > 0)) return null
  const atReport = dp.fdpElapsedAtReport ?? 0
  const openMs = w.startMs - atReport * MIN
  const plannedInMs = openMs + fdpMinutesOf(dp) * MIN
  // A sector after the leg on may now leave after it, later than its schedule.
  const est = estimateDutyIn(dutyFlights(flights, w.startMs), {})
  const inMs = Math.max(plannedInMs, est?.ms ?? plannedInMs)
  return { sectors: dp.sectorCount, fdpMin: Math.round((inMs - openMs) / MIN), maxMin: dp.maxFdpMinutes, latestMs: openMs + dp.maxFdpMinutes * MIN, inMs }
}
