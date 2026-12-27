"use client"

/**
 * The runway landed on, as buttons (24 Dec 2026: every approach in the owner's
 * logbook is an ILS with its runway typed on the keyboard — "02L", sixty-five
 * times). The arrival airport's own runways, as the device keeps them;
 * an airport it does not know has none, and the runway is typed.
 */

import { useMemo } from "react"
import { useRunways } from "@/hooks/use-runways"
import { runwayEnds } from "@/lib/runways/ends"
import { haptic } from "@/lib/utils/haptics"

export function RunwayChoice({ icao, label, number, onPick }: {
  icao: string
  /** What a tap writes ("ILS"). */
  label: string
  /** Only the ends of this number: 20 → 20C 20L 20R. */
  number?: number
  onPick: (end: string) => void
}) {
  const known = useRunways([icao], !!icao)
  const ends = useMemo(() => runwayEnds(known[icao.toUpperCase()]).filter((e) => number === undefined || parseInt(e, 10) === number), [known, icao, number])
  if (ends.length === 0) return null
  return (
    <div role="group" aria-label={`${label} runway at ${icao}`} className="row-divider flex items-center justify-between gap-3 px-4 py-2.5">
      <span className="shrink-0 text-foreground">{label}</span>
      <span className="flex min-w-0 flex-wrap justify-end gap-1.5">
        {ends.map((end) => (
          <button
            key={end}
            type="button"
            onClick={() => {
              haptic("tick")
              onPick(end)
            }}
            aria-label={`${label} runway ${end}`}
            className="control-surface h-9 min-w-12 rounded-full px-3 text-sm font-medium tabular-nums text-foreground"
          >
            {end}
          </button>
        ))}
      </span>
    </div>
  )
}
