/**
 * Which flight a photo of the times is FOR, when the photo comes from outside
 * the flight (the Flight Deck's Log button, the Capture Times shortcut, a
 * photo shared into the app).
 *
 * The pilot photographs the MCDU or the EFB at the end of the sector they just
 * flew. So it is the latest sector that has LANDED and still lacks one of
 * OUT / OFF / ON / IN; only when none has landed, the latest that has begun (a
 * little ahead is allowed: a photo taken on blocks before a delayed
 * schedule). Nothing older than a day and a half (an unlogged sector from last
 * week is the pilot's to open, not a guess). Only a FLIGHT: a simulator holds
 * no OOOI, and positioning is flown from the cabin, with no MCDU to
 * photograph. Null: no such sector — the caller adds a new flight, as New
 * Flight does.
 *
 * It took the latest to have BEGUN, and on a late turnaround that is the
 * RETURN: TR124 on blocks at 15:59, photographed at 16:25, past TR125's
 * scheduled 16:05 — the outbound's times went onto the return leg, which
 * moved to the next day (the owner, 22 and 23 Dec 2026). And the Flight Deck
 * hands over flights with the TRACKED times laid in (`provisional`): the
 * outbound read as complete there although the pilot had logged nothing, so
 * the times are read as LOGGED here.
 */

import { inFlownOrder } from "@/lib/utils/leg-order"
import type { FlightLog } from "@/types/entities/flight.types"
import { getEntryType } from "./entry-type"
import { scheduledInMs, scheduledOutMs } from "./flight-day"
import type { TrackedField } from "./tracked-times"

/** How far back a sector still counts as the one just flown. */
export const COMPLETE_WINDOW_MS = 36 * 3600_000
/** How far ahead of its time a sector may already be the one photographed. */
export const COMPLETE_EARLY_MS = 60 * 60_000
/** How long before it is due in a sector may already be down. */
export const LANDED_EARLY_MS = 30 * 60_000
/** The least time on the ground before the next sector leaves. */
const TURN_MS = 20 * 60_000
const DAY_MS = 86_400_000

const OOOI = ["outTime", "offTime", "onTime", "inTime"] as const

type Candidate = Pick<
  FlightLog,
  "id" | "date" | "outTime" | "offTime" | "onTime" | "inTime" | "scheduledOut" | "scheduledIn" | "entryType" | "isSimulator"
> &
  Partial<Pick<FlightLog, "trackedTimes" | "signature" | "isLocked">> & { provisional?: TrackedField[] }

const isClock = (t?: string | null): t is string => !!t && /^\d{1,2}:\d{2}$/.test(t)
const clockMs = (t: string) => {
  const [h, m] = t.split(":").map(Number)
  return (h * 60 + m) * 60_000
}

/** A time the PILOT logged — never one the Flight Deck laid in from tracking. */
const logged = (f: Candidate, k: (typeof OOOI)[number]): string | null => {
  const v = f[k]
  return isClock(v) && !f.provisional?.includes(k) ? v : null
}

/** When the sector began, or was to: its OUT on its date, its scheduled OUT, else its day's start. */
export function sectorStartMs(f: Candidate): number | null {
  const midnight = Date.parse(`${f.date}T00:00:00Z`)
  if (!Number.isFinite(midnight)) return null
  if (isClock(f.outTime)) return midnight + clockMs(f.outTime)
  return scheduledOutMs(f) ?? midnight
}

/** When it was on blocks as far as anything recorded says — logged, or held from tracking. Null: not known. */
function recordedInMs(f: Candidate, startMs: number): number | null {
  const at = logged(f, "inTime") ?? f.trackedTimes?.inTime ?? (isClock(f.inTime) ? f.inTime : null)
  if (!isClock(at)) return null
  let ms = Math.floor(startMs / DAY_MS) * DAY_MS + clockMs(at)
  // The first such clock after it began; one a little before a SCHEDULED start is an early sector.
  while (ms < startMs - 6 * 3600_000) ms += DAY_MS
  while (isClock(f.outTime) && ms < startMs) ms += DAY_MS
  return ms
}

export function flightToComplete<F extends Candidate>(flights: readonly F[], nowMs: number): F | null {
  const inTime = flights
    .filter((f) => getEntryType(f) !== "simulator")
    .map((f) => ({ f, start: sectorStartMs(f) }))
    .filter((s): s is { f: F; start: number } => s.start !== null && s.start <= nowMs + COMPLETE_EARLY_MS && s.start >= nowMs - COMPLETE_WINDOW_MS)
    .sort((a, b) => a.start - b.start)
  const sectors = inFlownOrder(inTime, (s) => s.f)

  let landed: F | null = null
  let begun: F | null = null
  // The latest any sector so far was, or is due, on blocks: the next
  // one left after it, whatever its schedule says.
  let lastIn = -Infinity
  for (const { f, start } of sectors) {
    const inAt = recordedInMs(f, start)
    const out = isClock(f.outTime) ? start : Math.max(start, lastIn + TURN_MS)
    const sOut = scheduledOutMs(f)
    const sIn = scheduledInMs(f)
    // Due in: its planned block after it left. Without a schedule, its start.
    const due = inAt ?? out + (sOut !== null && sIn !== null ? sIn - sOut : 0)
    // Not known in: as it is due, so nothing is taken to have left before it.
    lastIn = Math.max(lastIn, inAt ?? due)
    if (getEntryType(f) !== "flight" || f.signature || f.isLocked) continue
    if (OOOI.every((k) => logged(f, k))) continue
    // Not to leave for an hour, or not yet while one before it is flying.
    if (out > nowMs + (begun ? 0 : COMPLETE_EARLY_MS)) continue
    begun = f
    if (due <= nowMs + (inAt === null && sIn !== null ? LANDED_EARLY_MS : 0)) landed = f
  }
  return landed ?? begun
}
