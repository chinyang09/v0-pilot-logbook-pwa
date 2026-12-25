/**
 * Sharing a flight from the logbook's hold preview (Dec 2026). The button was
 * there from the start and did nothing at all when tapped.
 *
 * What is shared is the flight as plain text — a message, a note — through the
 * phone's own share sheet, or the clipboard where there is none. Crew names
 * and remarks are left out: they are other people's, and the pilot's own.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import { getEntryType } from "@/lib/utils/entry-type"
import { formatDay } from "@/lib/utils/date"
import { formatHHMMDisplay } from "@/lib/utils/time"
import { ICAO_CODES, type AirportCodes } from "@/lib/airports/airport-codes"

/** The flight in a few lines. Times are UTC, as the logbook keeps them. */
export function flightShareText(f: FlightLog, codes: AirportCodes = ICAO_CODES): string {
  const kind = getEntryType(f)
  const name = kind === "simulator" ? `Simulator${f.simSessionCode ? ` ${f.simSessionCode}` : ""}` : f.flightNumber || "Flight"
  const from = codes.short(f.departureIcao, f.departureIata)
  const to = codes.short(f.arrivalIcao, f.arrivalIata)
  const times = ([["Out", f.outTime], ["Off", f.offTime], ["On", f.onTime], ["In", f.inTime]] as const).filter(([, t]) => t)
  const scheduled = f.scheduledOut || f.scheduledIn
  const block = f.blockTime && f.blockTime !== "00:00" ? `Block ${formatHHMMDisplay(f.blockTime)}` : ""
  return [
    `${name} · ${formatDay(f.date)}${kind === "positioning" ? " · Positioning" : ""}`,
    from || to ? `${from || "—"}–${to || "—"}` : "",
    times.length
      ? times.map(([l, t]) => `${l} ${t}Z`).join(" · ")
      : scheduled
        ? `Scheduled ${f.scheduledOut || "--:--"}–${f.scheduledIn || "--:--"}Z`
        : "",
    [f.aircraftReg, f.aircraftType].filter(Boolean).join(" "),
    block,
  ]
    .filter(Boolean)
    .join("\n")
}

/** The share sheet, else the clipboard. `null` — the pilot closed the sheet. */
export function shareFlight(f: FlightLog, codes?: AirportCodes) {
  return shareText(flightShareText(f, codes))
}

export async function shareText(text: string): Promise<"shared" | "copied" | "failed" | null> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text })
      return "shared"
    } catch (error) {
      if ((error as DOMException)?.name === "AbortError") return null
      // Not allowed here, or nothing to share to: copy it instead.
    }
  }
  try {
    await navigator.clipboard.writeText(text)
    return "copied"
  } catch {
    return "failed"
  }
}
