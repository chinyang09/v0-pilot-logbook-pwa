/**
 * What a stored flight field is CALLED where a pilot reads it.
 *
 * A comparison, an import note and the import review all name the field that
 * differs, and each surface kept its own short list — so anything off that
 * list reached the screen as the stored key ("outTime", "departureIcao").
 * Hour categories are not here: they are named by the pilot's logbook rules
 * (`TIME_CATEGORIES`), and a surface that shows them asks that table first.
 */

const FIELD_LABELS: Record<string, string> = {
  flightNumber: "Flight Number",
  date: "Date",
  outTime: "OUT",
  offTime: "OFF",
  onTime: "ON",
  inTime: "IN",
  scheduledOut: "Scheduled Out",
  scheduledIn: "Scheduled In",
  reportTime: "Report",
  blockTime: "Block Time",
  flightTime: "Flight Time",
  dayTime: "Day",
  nightTime: "Night",
  aircraftReg: "Registration",
  aircraftType: "Aircraft Type",
  departureIcao: "Departure (ICAO)",
  arrivalIcao: "Arrival (ICAO)",
  departureIata: "Departure (IATA)",
  arrivalIata: "Arrival (IATA)",
  pilotFlying: "Pilot Flying",
  pilotRole: "Role",
  dayTakeoffs: "Day Takeoffs",
  nightTakeoffs: "Night Takeoffs",
  dayLandings: "Day Landings",
  nightLandings: "Night Landings",
  picName: "PIC",
  sicName: "SIC",
  additionalCrew: "Other Crew",
  cabinCrew: "Cabin Crew",
  remarks: "Remarks",
  diversion: "Diversion",
}

/** The pilot-facing name of a flight field; an unknown key is spelled out ("someField" → "Some Field"). */
export function flightFieldLabel(field: string): string {
  const known = FIELD_LABELS[field]
  if (known) return known
  const words = field
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase()
  return words ? words.replace(/\b[a-z]/g, (c) => c.toUpperCase()) : field
}
