/**
 * Airport flight reconciliation
 *
 * When airport data is enriched (lat/lon, timezone, IATA),
 * find all flights referencing that airport and recalculate derived fields.
 *
 * Client-side only — uses Dexie (IndexedDB) directly.
 */

import { userDb } from "@/lib/db/user-db"
import { updateFlight, isLiveFlight } from "@/lib/db/stores/user/flights.store"
import { getAirportByIcao } from "@/lib/db/stores/reference/airports.store"
import { getAirportTimeInfo } from "@/lib/db/stores/reference/airports.store"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { recalculateFlightFields } from "@/lib/utils/flight-calculations"
import { getUserPreferences } from "@/lib/db/stores/user/preferences.store"
import type { FlightLog } from "@/types/entities/flight.types"
import type { Airport } from "@/types/entities/airport.types"

/**
 * Reconcile flights when airport enrichment data arrives.
 *
 * Matches flights by departure or arrival ICAO code.
 * Updates:
 *   - departureIata / arrivalIata (if enriched)
 *   - departureTimezone / arrivalTimezone (from IANA timezone)
 *   - nightTime, dayTime, day/night takeoffs/landings (recalculated with airport lat/lon)
 *
 * Respects manualOverrides — recalculateFlightFields() handles this automatically.
 * A SIGNED or LOCKED flight is the pilot's certified record and is left alone:
 * nobody is asked here, so nothing it states may move.
 *
 * Returns the number of flights updated.
 */
export async function reconcileFlightsForAirport(
  icao: string,
  enrichedData: {
    latitude: number
    longitude: number
    timezone: string
    iata?: string
  }
): Promise<number> {
  const icaoUpper = icao.toUpperCase()

  // Find all flights referencing this airport. The recycle bin is skipped —
  // enriching a flight the user deleted would only bring it back changed.
  const allFlights = (await userDb.flights.toArray()).filter((f: FlightLog) => isLiveFlight(f) && !f.signature && !f.isLocked)
  const matchingFlights = allFlights.filter(
    (f: FlightLog) => f.departureIcao === icaoUpper || f.arrivalIcao === icaoUpper
  )

  if (matchingFlights.length === 0) return 0

  // Build a virtual airport object from enriched data for recalculation
  const enrichedAirport: Airport = {
    id: 0,
    icao: icaoUpper,
    iata: enrichedData.iata || "",
    name: "",
    city: "",
    state: "",
    country: "",
    latitude: enrichedData.latitude,
    longitude: enrichedData.longitude,
    elevation: 0,
    tz: enrichedData.timezone,
  }

  // The offset in force when each flight flew — today's is an hour out for a
  // flight on the other side of a summer-time change.
  const offsetAt = (ms: number | null) =>
    enrichedData.timezone ? getAirportTimeInfo(enrichedData.timezone, new Date(ms ?? Date.now())).offset : 0

  const autoFill = (await getUserPreferences().catch(() => null))?.autoFill
  let updatedCount = 0
  for (const flight of matchingFlights) {
    const updates: Partial<FlightLog> = {}
    let hasChanges = false

    const isDep = flight.departureIcao === icaoUpper
    const isArr = flight.arrivalIcao === icaoUpper

    // Update IATA code if enriched and currently empty
    if (enrichedData.iata) {
      if (isDep && !flight.departureIata) {
        updates.departureIata = enrichedData.iata
        hasChanges = true
      }
      if (isArr && !flight.arrivalIata) {
        updates.arrivalIata = enrichedData.iata
        hasChanges = true
      }
    }

    // Update timezone offset
    const out = flight.outTime || flight.scheduledOut
    if (isDep && flight.departureTimezone === 0) {
      const offset = offsetAt(flightInstantMs(flight.date, out))
      if (offset !== 0) {
        updates.departureTimezone = offset
        hasChanges = true
      }
    }
    if (isArr && flight.arrivalTimezone === 0) {
      const offset = offsetAt(flightInstantMs(flight.date, flight.inTime || flight.scheduledIn || out, out))
      if (offset !== 0) {
        updates.arrivalTimezone = offset
        hasChanges = true
      }
    }

    // Recalculate night time, takeoffs/landings with correct airport coordinates
    if (enrichedData.latitude !== 0 && enrichedData.longitude !== 0) {
      const depAirport = isDep
        ? enrichedAirport
        : await getAirportByIcao(flight.departureIcao) ?? null
      const arrAirport = isArr
        ? enrichedAirport
        : await getAirportByIcao(flight.arrivalIcao) ?? null

      if (depAirport && arrAirport) {
        const recalculated = recalculateFlightFields(flight, depAirport, arrAirport, autoFill)

        // Merge recalculated values (respects manualOverrides)
        if (recalculated.nightTime !== undefined && recalculated.nightTime !== flight.nightTime) {
          updates.nightTime = recalculated.nightTime
          hasChanges = true
        }
        if (recalculated.dayTime !== undefined && recalculated.dayTime !== flight.dayTime) {
          updates.dayTime = recalculated.dayTime
          hasChanges = true
        }
        if (recalculated.dayTakeoffs !== undefined && recalculated.dayTakeoffs !== flight.dayTakeoffs) {
          updates.dayTakeoffs = recalculated.dayTakeoffs
          hasChanges = true
        }
        if (recalculated.nightTakeoffs !== undefined && recalculated.nightTakeoffs !== flight.nightTakeoffs) {
          updates.nightTakeoffs = recalculated.nightTakeoffs
          hasChanges = true
        }
        if (recalculated.dayLandings !== undefined && recalculated.dayLandings !== flight.dayLandings) {
          updates.dayLandings = recalculated.dayLandings
          hasChanges = true
        }
        if (recalculated.nightLandings !== undefined && recalculated.nightLandings !== flight.nightLandings) {
          updates.nightLandings = recalculated.nightLandings
          hasChanges = true
        }
      }
    }

    if (hasChanges) {
      await updateFlight(flight.id, updates)
      updatedCount++
    }
  }

  if (updatedCount > 0) {
    console.log(
      `[Reconciliation] Updated ${updatedCount} flights for airport ${icaoUpper}`
    )
  }

  return updatedCount
}
