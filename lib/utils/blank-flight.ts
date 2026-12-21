/**
 * The blank flight Add made, remembered on the device until it is either
 * filled in or taken back (Muse audit, Dec 2026). The logbook takes back an
 * untouched one 1.5s after the pilot leaves it (`discardUntouchedFlight`), but
 * an app CLOSED with the blank still open never got there, and a date-only
 * flight stayed in the logbook. The next launch finishes the job
 * (`BlankFlightJanitor`). Kept per device: the blank was made here.
 */

import type { FlightLog } from "@/types/entities/flight.types"

const KEY = "ooo:blank-flight"

export function rememberBlankFlight(flight: FlightLog): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(flight))
  } catch {
    // Storage blocked: the leave-time discard still runs.
  }
}

export function forgetBlankFlight(id?: string): void {
  try {
    if (id) {
      const held = readBlankFlight()
      if (held && held.id !== id) return
    }
    localStorage.removeItem(KEY)
  } catch {}
}

export function readBlankFlight(): FlightLog | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed.id === "string" ? (parsed as FlightLog) : null
  } catch {
    return null
  }
}
