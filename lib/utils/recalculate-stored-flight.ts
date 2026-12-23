/**
 * A stored flight's derived fields (block, flight and night time, takeoffs and
 * landings, the role times) worked out again after something they depend on was
 * written OUTSIDE the flight form — the Flight Deck's NOW buttons
 * (`hooks/use-stamp-now.ts`), a picker (`assign-to-flight.ts`), a side taken in
 * Discrepancies. The form works them out for itself, but it writes only what
 * the pilot changes in it, so a figure moved by a write made elsewhere is that
 * writer's to store. The pilot's pins are respected (`recalculateFlightFields`).
 */

import { getAirportByIata, getAirportByIcao, getUserPreferences, updateFlight, userDb } from "@/lib/db"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { recalculateFlightFields } from "@/lib/utils/flight-calculations"

async function airportOf(icao?: string, iata?: string, at?: number | null) {
  const byIcao = icao ? await getAirportByIcao(icao) : undefined
  if (byIcao) return byIcao
  return iata ? getAirportByIata(iata, at ?? undefined) : undefined
}

export async function recalculateStoredFlight(id: string): Promise<void> {
  const flight = await userDb.flights.get(id)
  if (!flight) return
  const out = flight.outTime || flight.scheduledOut
  const [dep, arr] = await Promise.all([
    airportOf(flight.departureIcao, flight.departureIata, flightInstantMs(flight.date, out)),
    airportOf(flight.arrivalIcao, flight.arrivalIata, flightInstantMs(flight.date, flight.inTime || flight.scheduledIn || out, out)),
  ])
  const autoFill = (await getUserPreferences().catch(() => null))?.autoFill
  const updates = recalculateFlightFields(flight, dep ?? null, arr ?? null, autoFill)
  if (Object.keys(updates).length > 0) await updateFlight(id, updates)
}
