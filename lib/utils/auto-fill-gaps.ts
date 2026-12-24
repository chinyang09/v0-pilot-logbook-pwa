/**
 * Flights an Auto-fill rule would fill but that hold nothing (24 Dec 2026).
 *
 * A switch only works on flights saved while it is on, and says nothing about
 * the rest: the owner's IFR column was filled on 312 flights and blank on the
 * 51 since, because the switch fell back to its default when settings moved to
 * the account. A total short by 120 hours looked like any other total. So the
 * gap is counted and SHOWN; filling it is the pilot's tap, never the app's.
 *
 * Only the rules that need nothing but the flight itself (the block, on every
 * flight they apply to). A signed or locked flight is counted apart and never
 * filled, and a figure the pilot pinned at zero is an answer, not a gap. Pure.
 */

import type { AutoFillPreferences } from "@/types/db/stores.types"
import type { FlightLog } from "@/types/entities/flight.types"
import { isOperatedFlight } from "@/lib/utils/entry-type"
import { categoryState, isFlownFlight, recalculateFlightFields } from "@/lib/utils/flight-calculations"
import { hhmmToMinutes } from "@/lib/utils/time"

const GAP_FIELDS = { multiPilot: "multiPilotTime", xc: "crossCountryTime", ifr: "ifrTime" } as const
export type GapKey = keyof typeof GAP_FIELDS

export interface AutoFillGap {
  key: GapKey
  field: (typeof GAP_FIELDS)[GapKey]
  /** What each blank flight would take. */
  fills: { id: string; value: string }[]
  /** Blank, but signed or locked: the pilot's to change on the flight. */
  sealed: number
  /** Flights that already hold a figure. */
  filled: number
}

const empty = (v: string | undefined) => !v || hhmmToMinutes(v) === 0

/** Each such category that is on, or already kept on some flights, and blank on others. */
export function autoFillGaps(flights: readonly FlightLog[], prefs: AutoFillPreferences): AutoFillGap[] {
  const flown = flights.filter((f) => !f.deletedAt && isOperatedFlight(f) && isFlownFlight(f))
  return (Object.keys(GAP_FIELDS) as GapKey[]).flatMap((key) => {
    const field = GAP_FIELDS[key]
    const gap: AutoFillGap = { key, field, fills: [], sealed: 0, filled: 0 }
    for (const f of flown) {
      if (!empty(f[field])) {
        gap.filled++
        continue
      }
      if (categoryState(f, field) !== "auto") continue
      const value = recalculateFlightFields(f, null, null, { ...prefs, [key]: true })[field]
      if (empty(value)) continue
      if (f.signature || f.isLocked) gap.sealed++
      else gap.fills.push({ id: f.id, value: value! })
    }
    return gap.fills.length > 0 && (prefs[key] || gap.filled > 0) ? [gap] : []
  })
}
