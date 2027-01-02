/** When a brief's flight leaves and lands, off its OFP. On its own: the stores ask it, and need nothing else of the bulletin's reader. */

import type { Briefing } from "./types"

const DAY = 86_400_000

export interface FlightClock {
  depMs: number
  arrMs: number
}

/** The OFP's schedule as instants; null where it gives none. */
export function flightClock(b: Briefing): FlightClock | null {
  const read = (hm: string) => {
    const m = hm.match(/^(\d{2}):?(\d{2})$/)
    return m && b.flight.date ? Date.parse(`${b.flight.date}T${m[1]}:${m[2]}:00Z`) : NaN
  }
  const depMs = read(b.route.schedDep)
  let arrMs = read(b.route.schedArr)
  if (Number.isNaN(depMs) || Number.isNaN(arrMs)) return null
  if (arrMs < depMs) arrMs += DAY
  return { depMs, arrMs }
}
