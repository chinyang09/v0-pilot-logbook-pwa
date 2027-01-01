"use client"

/**
 * The runway landed on, as buttons (24 Dec 2026: every approach in the owner's
 * logbook is an ILS with its runway typed on the keyboard — "02L", sixty-five
 * times). The arrival airport's own runways, as the device keeps them;
 * an airport it does not know has none, and the runway is typed. One that was
 * shut as the flight landed is struck through, and can still be chosen: what
 * was landed on is the pilot's to say.
 */

import { useMemo } from "react"
import { useRunways } from "@/hooks/use-runways"
import { useRunwaysShut } from "@/hooks/data/use-briefings"
import { shutEnd } from "@/lib/briefing/runways-shut"
import { runwayEnds } from "@/lib/runways/ends"
import { haptic } from "@/lib/utils/haptics"
import { cn } from "@/lib/utils"

export function RunwayChoice({ icao, label, number, atMs, onPick }: {
  icao: string
  /** When the flight is, or was, in. */
  atMs: number | null
  /** What a tap writes ("ILS"). */
  label: string
  /** Only the ends of this number: 20 → 20C 20L 20R. */
  number?: number
  onPick: (end: string) => void
}) {
  const known = useRunways([icao], !!icao)
  const ends = useMemo(() => runwayEnds(known[icao.toUpperCase()]).filter((e) => number === undefined || parseInt(e, 10) === number), [known, icao, number])
  const { shut, words } = useRunwaysShut(icao.toUpperCase() || null, atMs)
  if (ends.length === 0) return null
  return (
    <div role="group" aria-label={`${label === "Runway" ? label : `${label} runway`} at ${icao}`} className="row-divider flex items-center justify-between gap-3 px-4 py-2.5">
      <span className="shrink-0 text-foreground">{label}</span>
      <span className="flex min-w-0 flex-wrap justify-end gap-1.5">
        {ends.map((end) => {
          const closed = shutEnd(shut, end)
          return (
          <button
            key={end}
            type="button"
            onClick={() => {
              haptic("tick")
              onPick(end)
            }}
            aria-label={`${label === "Runway" ? label : `${label} runway`} ${end}${closed ? `, ${words(closed)}` : ""}`}
            className={cn("control-surface h-9 min-w-12 rounded-full px-3 text-sm font-medium tabular-nums", closed ? "text-muted-foreground line-through" : "text-foreground")}
          >
            {end}
          </button>
          )
        })}
      </span>
    </div>
  )
}
