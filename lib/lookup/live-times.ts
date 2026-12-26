/**
 * What is known of a flight NOW, put together from the sources — each read for
 * what it really records (measured on 73 flights, 26 Dec 2026):
 *
 * | source | its "actual" departure | its "actual" arrival |
 * |---|---|---|
 * | the flight-status page | the OUT, from pushback on (72 of 72 that had gone), and the OFF beside it | the ON, and the IN beside it |
 * | the flight's own record | the OUT until take-off, then the OFF in its place | the ON, then a "gate" time: the IN at CGK, BKK and HKG, the landing over again at DPS, DAD and MNL |
 * | the tracker | the OFF | the ON |
 *
 * So a take-off is never an OUT: read as one, a flight that pushed back on time
 * was "+0:19" late, and 69 of those 73 read ten minutes late or more where 35
 * were. The status page is asked once a flight is due out, and says the OUT.
 *
 * Pure, tested (`__tests__/live-times.test.ts`).
 */

import type { FlightTimesLive } from "./flight-suggest"
import type { FlightTimesRecord } from "./flightstats"
import type { FlightViewFlight } from "./flightview"
import { TAXI_IN_MIN, TAXI_OUT_MIN } from "./taxi"

/**
 * An airport's average delay AT THE STAND. The source measures it to the
 * take-off and the landing: Changi read "Dep 41m", amber, on a day Scoot's 34
 * left their stands 13 minutes late on average and were airborne 36 late.
 */
export const lateAtStand = (averageMinutes: number, end: "arr" | "dep"): number =>
  Math.max(0, averageMinutes + (end === "dep" ? -TAXI_OUT_MIN : TAXI_IN_MIN))

/** The tracker's own times for the flight — a list row, a board's row, the live flight. */
export interface TrackerTimes {
  estimatedDeparture: string | null
  actualDeparture: string | null
  estimatedArrival: string | null
  actualArrival: string | null
}

export function liveTimes(
  tracker: TrackerTimes | null,
  record: FlightViewFlight | null,
  statusPage: FlightTimesRecord | null,
  nowMs: number,
): FlightTimesLive {
  const page = statusPage && statusPage.status !== "cancelled" ? statusPage : null
  const takeOff = page?.off ?? record?.departure.runwayTime ?? tracker?.actualDeparture ?? null
  const landing = page?.on ?? record?.arrival.runwayTime ?? tracker?.actualArrival ?? null
  const out = page?.out ?? record?.departure.gateTime ?? null
  // The record's "gate" time within a minute of the landing is the landing.
  const gate = record?.arrival.gateTime ?? null
  const inn = page?.in ?? (gate && !(landing && Date.parse(gate) - Date.parse(landing) <= 60_000) ? gate : null)
  // Due out and still at the gate, by the one source that sees every pushback.
  // TR435, 72 minutes past its time, was "estimated" on schedule by all of them.
  const atGate = page?.status === "scheduled" && !out && !takeOff && !landing
  return {
    // The record's first: it is the one that moves with an announced delay.
    estimatedDeparture: record?.departure.estimated ?? page?.estimatedOut ?? tracker?.estimatedDeparture ?? null,
    actualDeparture: out,
    takeOff,
    estimatedArrival: record?.arrival.estimated ?? page?.estimatedIn ?? tracker?.estimatedArrival ?? null,
    landing,
    actualArrival: inn,
    atGateAt: atGate ? new Date(nowMs).toISOString() : null,
    source: record || page ? "airport" : "tracker",
  }
}

/**
 * Cancelled, by a source that says so — and none that says it is going, flying
 * or down: a number retimed or replaced can be cancelled in one and not the
 * other, and a pilot is not told it is off on half an answer.
 */
export function saysCancelled(trackerStatus: string, record: FlightViewFlight | null, statusPage: FlightTimesRecord | null): boolean {
  const said = [record?.status, statusPage?.status].filter((s) => s && s !== "unknown")
  if (said.some((s) => s !== "cancelled")) return false
  return said.length > 0 || /cancel/i.test(trackerStatus)
}
