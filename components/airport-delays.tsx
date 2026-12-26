/**
 * How late an airport is running, in a few figures: "Arr 14m · Dep 45m", the
 * average of the last hours' flights each way, amber from half an hour or
 * where one in ten is cancelled (dark cockpit: nothing lights below that). Off
 * and on the stand, as a schedule is (`lateAtStand`), not to the take-off.
 */

import type { Fr24AirportDelays, Fr24Delays } from "@/lib/fr24/types"
import { lateAtStand } from "@/lib/lookup/live-times"
import { cn } from "@/lib/utils"

const LATE_MIN = 30

const isBad = (d: Fr24Delays, late: number) => late >= LATE_MIN || d.cancelled >= d.flights / 10

/** Nothing where nothing has moved lately. */
export function hasDelays(delays: Fr24AirportDelays | null | undefined): delays is Fr24AirportDelays {
  return !!(delays?.arrivals || delays?.departures)
}

export function DelayFigures({ delays }: { delays: Fr24AirportDelays }) {
  const one = (label: "Arr" | "Dep", spoken: string, d: Fr24Delays | null) => {
    if (!d) return null
    const late = lateAtStand(d.averageMinutes, label === "Dep" ? "dep" : "arr")
    return (
      <span
        className="whitespace-nowrap"
        aria-label={`${spoken} ${late} minutes late on average${d.cancelled ? `, ${d.cancelled} of ${d.flights} cancelled` : ""}`}
      >
        <span className="text-muted-foreground">{label} </span>
        <span className={cn("font-semibold", isBad(d, late) ? "text-status-warning" : "text-foreground")}>
          {late}m{d.cancelled > 0 && ` · ${d.cancelled}/${d.flights} cnx`}
        </span>
      </span>
    )
  }
  return (
    <>
      {one("Arr", "Arrivals", delays.arrivals)}
      {one("Dep", "Departures", delays.departures)}
    </>
  )
}
