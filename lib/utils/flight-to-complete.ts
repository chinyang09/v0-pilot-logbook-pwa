/**
 * Which flight a photo of the times is FOR, when the photo comes from outside
 * the flight (the Capture Times shortcut, a photo shared into the app).
 *
 * The pilot photographs the MCDU or the EFB at the end of the sector they just
 * flew. That sector is the one that has begun — its OUT, else its scheduled
 * OUT, else its day, is behind us (a little ahead is allowed: a photo taken
 * on blocks before a delayed schedule) — and still lacks one of OUT / OFF /
 * ON / IN. Of those, the LATEST to begin; nothing older than a day and a half
 * (an unlogged sector from last week is the pilot's to open, not a guess). Only
 * a FLIGHT: a simulator holds no OOOI, and positioning is flown from the
 * cabin, with no MCDU to photograph. Null: no such sector — the caller
 * adds a new flight, as New Flight does.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import { getEntryType } from "./entry-type"
import { scheduledOutMs } from "./flight-day"

/** How far back a sector still counts as the one just flown. */
export const COMPLETE_WINDOW_MS = 36 * 3600_000
/** How far ahead of its time a sector may already be the one photographed. */
export const COMPLETE_EARLY_MS = 60 * 60_000

const OOOI = ["outTime", "offTime", "onTime", "inTime"] as const

type Candidate = Pick<FlightLog, "id" | "date" | "outTime" | "offTime" | "onTime" | "inTime" | "scheduledOut" | "scheduledIn" | "entryType" | "isSimulator">

const isClock = (t?: string | null): t is string => !!t && /^\d{1,2}:\d{2}$/.test(t)

/** When the sector began, or was to: its OUT on its date, its scheduled OUT, else its day's start. */
export function sectorStartMs(f: Candidate): number | null {
  const midnight = Date.parse(`${f.date}T00:00:00Z`)
  if (!Number.isFinite(midnight)) return null
  if (isClock(f.outTime)) {
    const [h, m] = f.outTime.split(":").map(Number)
    return midnight + (h * 60 + m) * 60_000
  }
  return scheduledOutMs(f) ?? midnight
}

export function flightToComplete<F extends Candidate>(flights: readonly F[], nowMs: number): F | null {
  let best: F | null = null
  let bestAt = -Infinity
  for (const f of flights) {
    if (getEntryType(f) !== "flight") continue
    if (OOOI.every((k) => isClock(f[k]))) continue
    const at = sectorStartMs(f)
    if (at === null || at > nowMs + COMPLETE_EARLY_MS || at < nowMs - COMPLETE_WINDOW_MS) continue
    if (at > bestAt) {
      best = f
      bestAt = at
    }
  }
  return best
}
