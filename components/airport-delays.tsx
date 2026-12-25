/**
 * How late an airport is running, in a few figures: "Arr 14m · Dep 45m", the
 * average of the last hours' flights each way, amber from half an hour or
 * where one in ten is cancelled (dark cockpit: nothing lights below that).
 */

import type { Fr24AirportDelays, Fr24Delays } from "@/lib/fr24/types"
import { cn } from "@/lib/utils"

const LATE_MIN = 30

const isBad = (d: Fr24Delays) => d.averageMinutes >= LATE_MIN || d.cancelled >= d.flights / 10

/** Nothing where nothing has moved lately. */
export function hasDelays(delays: Fr24AirportDelays | null | undefined): delays is Fr24AirportDelays {
  return !!(delays?.arrivals || delays?.departures)
}

export function DelayFigures({ delays }: { delays: Fr24AirportDelays }) {
  const one = (label: string, spoken: string, d: Fr24Delays | null) =>
    d && (
      <span
        className="whitespace-nowrap"
        aria-label={`${spoken} ${d.averageMinutes} minutes late on average${d.cancelled ? `, ${d.cancelled} of ${d.flights} cancelled` : ""}`}
      >
        <span className="text-muted-foreground">{label} </span>
        <span className={cn("font-semibold", isBad(d) ? "text-status-warning" : "text-foreground")}>
          {d.averageMinutes}m{d.cancelled > 0 && ` · ${d.cancelled}/${d.flights} cnx`}
        </span>
      </span>
    )
  return (
    <>
      {one("Arr", "Arrivals", delays.arrivals)}
      {one("Dep", "Departures", delays.departures)}
    </>
  )
}
