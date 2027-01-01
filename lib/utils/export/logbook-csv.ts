/**
 * The logbook as a CSV file — the Import & Export page's Export (Dec 2026; it
 * said "comes in a later build" since the page was made).
 *
 * One row per entry, OLDEST FIRST, as a paper logbook runs. Times are UTC, as
 * the app keeps them; every hour category is named the way the pilot's chosen
 * rules name it (`TIME_CATEGORIES` — "P1" / "P2" under CAAS, "PIC" / "SIC"
 * under FAA), so the file reads like the logbook on screen. The figures are
 * written as STORED — nothing is recomputed on the way out.
 *
 * Pure: the page hands it the flights and the rules; the download is the
 * page's.
 */

import { pilotRemarks } from "@/lib/utils/remarks"
import type { FlightLog } from "@/types/entities/flight.types"
import { TIME_CATEGORIES, categoryLabel, roleLabel, type LogbookAuthority } from "@/lib/utils/logbook-rules"
import { getEntryType } from "@/lib/utils/entry-type"
import { isLoggedFlight } from "@/lib/utils/flight-calculations"
import { isChangedSinceSigned } from "@/lib/utils/signed-figures"
import { sortFlights } from "@/lib/utils/flight-sort"
import { ICAO_CODES, type AirportCodes } from "@/lib/airports/airport-codes"

const ENTRY_LABEL = { flight: "Flight", simulator: "Simulator", positioning: "Positioning" } as const

/**
 * One cell, quoted where it must be. A cell a spreadsheet would read as a
 * FORMULA (=, +, -, @ first) is prefixed with an apostrophe: a remark such as
 * "=HYPERLINK(…)" must stay text (CSV injection).
 */
export function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return ""
  let s = typeof value === "boolean" ? (value ? "Yes" : "No") : String(value)
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const hhmm = (v: string | undefined): string => (v && v !== "00:00" ? v : "")

/**
 * What is a LOGBOOK entry: a sector with its OUT and IN, one kept as a total
 * alone (a migrated paper entry), or a simulator session. A flight still
 * rostered, or never logged, is not — the month ahead went into the file as
 * thirty blank flights (24 Dec 2026).
 */
export function isLogged(f: FlightLog): boolean {
  if (f.deletedAt != null) return false
  return getEntryType(f) === "simulator" || isLoggedFlight(f)
}

/** The header row and a row per entry, oldest first; binned and unflown ones left out. */
export function logbookCsvRows(flights: readonly FlightLog[], authority: LogbookAuthority, codes: AirportCodes = ICAO_CODES): string[][] {
  const live = flights.filter(isLogged)
  const ordered = sortFlights([...live]).reverse()
  const header = [
    // The UTC date of Out, as every date and time in the file.
    "Date (UTC)",
    "Entry",
    "Flight",
    "From",
    "To",
    "Aircraft",
    "Aircraft Type",
    "Out (UTC)",
    "Off (UTC)",
    "On (UTC)",
    "In (UTC)",
    "Block",
    "Flight Time",
    ...TIME_CATEGORIES.map((c) => categoryLabel(c, authority).label),
    "Day T/O",
    "Night T/O",
    "Day LDG",
    "Night LDG",
    "Autolands",
    "Approaches",
    "Holds",
    "Pilot Flying",
    "Role",
    "PIC",
    "SIC",
    "Other Crew",
    "Remarks",
    "Signed",
    // Where a diverted flight was going; "To" is where it landed.
    "Planned To",
  ]
  const rows = ordered.map((f) => [
    f.date,
    ENTRY_LABEL[getEntryType(f)],
    (getEntryType(f) === "simulator" && f.simSessionCode) || (f.flightNumber ?? ""),
    codes.short(f.departureIcao, f.departureIata),
    codes.short(f.arrivalIcao, f.arrivalIata),
    f.aircraftReg ?? "",
    f.aircraftType ?? "",
    f.outTime ?? "",
    f.offTime ?? "",
    f.onTime ?? "",
    f.inTime ?? "",
    hhmm(f.blockTime),
    hhmm(f.flightTime),
    ...TIME_CATEGORIES.map((c) => hhmm(f[c.field] as string | undefined)),
    String(f.dayTakeoffs ?? 0),
    String(f.nightTakeoffs ?? 0),
    String(f.dayLandings ?? 0),
    String(f.nightLandings ?? 0),
    String(f.autolands ?? 0),
    (f.approaches ?? []).map((a) => [a.type, a.runway, codes.short(a.airport)].filter(Boolean).join(" ")).join("; "),
    String(f.holds ?? 0),
    getEntryType(f) === "flight" ? (f.pilotFlying ? "PF" : "PM") : "",
    getEntryType(f) === "flight" && f.pilotRole ? roleLabel(f.pilotRole, authority) : "",
    f.picName ?? "",
    f.sicName ?? "",
    (f.additionalCrew ?? []).map((c) => `${c.name} (${c.role})`).join("; "),
    pilotRemarks(f.remarks),
    f.signature ? (isChangedSinceSigned(f) ? "Yes, changed since" : "Yes") : "",
    codes.short(f.diversion?.icao, f.diversion?.iata),
  ])
  return [header, ...rows]
}

/** The whole file: a UTF-8 BOM (so a spreadsheet reads the names right), CRLF lines. */
export function logbookCsv(flights: readonly FlightLog[], authority: LogbookAuthority, codes?: AirportCodes): string {
  return "﻿" + logbookCsvRows(flights, authority, codes).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n"
}

/** `logbook-2026-12-10.csv` — the day it was written. */
export function logbookCsvName(nowMs: number = Date.now()): string {
  return `logbook-${new Date(nowMs).toISOString().slice(0, 10)}.csv`
}
