/**
 * What the logbook says of one airport or one aeroplane: when the pilot was
 * last there or on it, how often, and when next. A crew card has always said
 * this (`crew-history.ts`); the airport's page held its coordinates and the
 * aeroplane's its hex address, and "have I been here before, and when" meant a
 * search of the logbook (the audit, 25 Dec 2026).
 *
 * Counted as everywhere else: a flight OPERATED and flown (OUT and IN).
 * Positioning in is not flying in, a simulator is nowhere, and a flight still
 * to fly is the NEXT one. An airport's flights are the ones that ARRIVED
 * there, the Flight Deck's "Last there" (`destinationVisits`). Pure.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import { crewFlight, type FlightTogether } from "@/lib/utils/crew-history"
import { isLoggedFlight } from "@/lib/utils/flight-calculations"
import { hhmmToMinutes } from "@/lib/utils/time"
import { getEntryType } from "@/lib/utils/entry-type"
import { normalizeRegistration } from "@/lib/utils/string"
import { formatDay } from "@/lib/utils/date"

export interface FlightHistory {
  count: number
  /** Flown in the 365 days to today. */
  year: number
  /** Landings the pilot made themselves on those flights. */
  landings: number
  blockMinutes: number
  last: FlightTogether | null
  next: FlightTogether | null
}

function historyOf(flights: readonly FlightLog[], touches: (f: FlightLog) => boolean, today: string): FlightHistory {
  const out: FlightHistory = { count: 0, year: 0, landings: 0, blockMinutes: 0, last: null, next: null }
  let lastKey = ""
  let nextKey = ""
  const yearAgo = today ? new Date(Date.parse(`${today}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10) : ""
  for (const f of flights) {
    if (f.deletedAt != null || getEntryType(f) !== "flight" || !touches(f)) continue
    const key = `${f.date} ${f.outTime || f.scheduledOut || ""}`
    if (isLoggedFlight(f)) {
      out.count++
      if (f.date > yearAgo) out.year++
      out.landings += (f.dayLandings || 0) + (f.nightLandings || 0)
      out.blockMinutes += hhmmToMinutes(f.blockTime)
      if (key > lastKey) {
        lastKey = key
        out.last = crewFlight(f)
      }
    } else if (f.date >= today && (!nextKey || key < nextKey)) {
      nextKey = key
      out.next = crewFlight(f)
    }
  }
  return out
}

export function airportHistory(flights: readonly FlightLog[], icao: string, today: string): FlightHistory {
  const code = icao.toUpperCase()
  return historyOf(flights, (f) => (f.arrivalIcao || "").toUpperCase() === code, today)
}

export function aircraftHistory(flights: readonly FlightLog[], registration: string, today: string): FlightHistory {
  const reg = normalizeRegistration(registration)
  return historyOf(flights, (f) => !!f.aircraftReg && normalizeRegistration(f.aircraftReg) === reg, today)
}

/** Every aeroplane flown, by registration key, as its row says it: "Flown 8× · 23 Dec 26". One pass, for a list. */
export function flownByAircraft(flights: readonly FlightLog[], dayOf: (f: FlightLog) => string = (f) => f.date): Map<string, string> {
  const seen = new Map<string, { n: number; last: string }>()
  for (const f of flights) {
    if (f.deletedAt != null || !f.aircraftReg || getEntryType(f) !== "flight" || !isLoggedFlight(f)) continue
    const key = normalizeRegistration(f.aircraftReg)
    const s = seen.get(key)
    if (!s) seen.set(key, { n: 1, last: dayOf(f) })
    else {
      s.n++
      const day = dayOf(f)
      if (day > s.last) s.last = day
    }
  }
  return new Map([...seen].map(([key, s]) => [key, `Flown ${s.n}× · ${formatDay(s.last, { weekday: false })}`]))
}
