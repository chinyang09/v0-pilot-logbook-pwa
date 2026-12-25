/**
 * What a PICKER puts on a flight: its aeroplane, an airport, a crew member.
 *
 * The pickers wrote their own fields and left the rest to the flight form. On a
 * phone the form is not there while a picker is open — it opens again on the
 * way back, and takes what it then works out as "nothing changed", so nothing
 * it works out is written. A destination picked on a flown sector left the
 * record with no night time and no landing (the form SHOWED them), the
 * airport's IATA code blank and the old airport's UTC offset, until some other
 * edit happened to save them. So a pick writes everything that follows from it.
 */

import { getAirportByIcao, getAirportTimeInfo, updateFlight, userDb } from "@/lib/db"
import { assignCrewToFlight } from "@/lib/db/stores/user/flights.store"
import { flightInstantMs } from "@/lib/airports/code-changes"
import type { FlightLog } from "@/types/entities/flight.types"
import { rememberReplacedArrival } from "./replaced-arrival"
import { rememberPick } from "./sector-picks"
import { recalculateStoredFlight } from "./recalculate-stored-flight"
import type { ApplicableField } from "./roster/note-choices"

/** `end` — the form's field the picker was opened for. */
export async function assignAirportToFlight(
  flightId: string,
  end: "departureIcao" | "arrivalIcao",
  icao: string,
  iata?: string,
): Promise<void> {
  const [flight, airport] = await Promise.all([userDb.flights.get(flightId), getAirportByIcao(icao)])
  if (!flight) return
  const out = flight.outTime || flight.scheduledOut
  const code = iata || airport?.iata || ""
  const patch: Partial<FlightLog> = {}
  if (end === "departureIcao") {
    const at = flightInstantMs(flight.date, out)
    patch.departureIcao = icao
    patch.departureIata = code
    // The offset on the DAY it flew, not today's: a summer-time flight logged in winter is an hour out.
    if (airport?.tz) patch.departureTimezone = getAirportTimeInfo(airport.tz, new Date(at ?? Date.now())).offset
  } else {
    const at = flightInstantMs(flight.date, flight.inTime || flight.scheduledIn || out, out)
    // Another arrival on a flight under way is usually a diversion: the form
    // asks (`DivertNote`), so where it was going is not lost with the pick.
    if (flight.diversion) {
      if (icao === flight.diversion.icao) patch.diversion = null
    } else if (flight.arrivalIcao && flight.arrivalIcao !== icao) {
      rememberReplacedArrival(flightId, { icao: flight.arrivalIcao, iata: flight.arrivalIata, timezone: flight.arrivalTimezone })
    }
    patch.arrivalIcao = icao
    patch.arrivalIata = code
    if (airport?.tz) patch.arrivalTimezone = getAirportTimeInfo(airport.tz, new Date(at ?? Date.now())).offset
  }
  await updateFlight(flightId, patch)
  await recalculateStoredFlight(flightId)
}

export async function assignAircraftToFlight(flightId: string, registration: string, typecode: string | undefined): Promise<void> {
  const before = await userDb.flights.get(flightId)
  if (before) rememberPick(before, "aircraft")
  await updateFlight(flightId, { aircraftReg: registration, aircraftType: typecode || "" })
  await recalculateStoredFlight(flightId)
}

/** The ICAO type of a registration: this device's, else a lookup's exact answer, else unknown. */
async function typeOf(registration: string): Promise<string | undefined> {
  const [{ getAircraftByRegistrationFromDB }, { lookup }] = await Promise.all([import("@/lib/db"), import("@/lib/lookup/client")])
  const held = await getAircraftByRegistrationFromDB(registration).catch(() => undefined)
  if (held?.typecode) return held.typecode
  const found = await lookup.aircraftExact(registration).catch(() => null)
  return found?.ok ? found.data?.[0]?.typecode || undefined : undefined
}

/**
 * The company's value of an import note, written to its flight as a pick of it
 * would be. Answers what it could not fill — a registration's type, offline —
 * so the caller can say it: the old aeroplane's type is not the new one's.
 */
export async function applyNoteValue(flightId: string, field: ApplicableField, value: string): Promise<"type" | null> {
  if (field !== "aircraftReg") {
    await assignAirportToFlight(flightId, field, value)
    return null
  }
  const type = await typeOf(value)
  await assignAircraftToFlight(flightId, value, type)
  return type ? null : "type"
}

export async function assignCrew(flightId: string, field: string, crew: { id: string; name: string; isMe?: boolean }): Promise<void> {
  const seat = field === "picId" || field === "pic" ? "pic" : field === "sicId" || field === "sic" ? "sic" : null
  const before = seat && (await userDb.flights.get(flightId))
  if (before) rememberPick(before, seat)
  await assignCrewToFlight(flightId, field, crew)
  await recalculateStoredFlight(flightId)
}
