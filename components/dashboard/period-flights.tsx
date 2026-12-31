"use client"

import { useFlightDay } from "@/hooks/use-flight-day"
import Link from "next/link"
import { ChevronRight, ArrowUpRight } from "lucide-react"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"

import { usePreferences } from "@/components/providers/preferences-provider"
import type { FlightLog } from "@/types/entities/flight.types"
import { formatMinutesDisplay, hhmmToMinutes } from "@/lib/utils/time"
import type { DisplayPreferences } from "@/types/db/stores.types"
import { getAirportDisplayCode } from "@/lib/utils/airport-display"
import { formatYMDShort } from "@/lib/utils/date"
import { cn } from "@/lib/utils"
import { FormSection } from "@/components/ui/form-section"

/**
 * The flights that make up the period's numbers.
 *
 * A row opens the FLIGHT in the detail panel — beside the dashboard on a
 * tablet, the overlay on a phone — the way a flight opens anywhere else (the
 * owner's main / detail rule). The period stays where it was underneath, which
 * is what the old in-place unfold was protecting; the panel shows the whole
 * record rather than the eight fields the unfold had room for.
 */

/**
 * Rows rendered before the list defers to the logbook.
 *
 * A year or an all-time period holds hundreds of flights, and mounting them all
 * costs real time on every dashboard visit for rows nobody scrolls to here.
 * The list SCROLLS inside its own box rather than growing the page, so a long
 * period cannot push the breakdown below it out of reach — and so the block
 * keeps a predictable size whatever period is selected.
 */
const MAX_ROWS = 60

/** The list's own scroll box. About eight rows — enough to read a working week
 *  without the block taking over the page. */
const LIST_MAX_HEIGHT = 366

export function PeriodFlights({
  flights,
  className,
}: {
  flights: FlightLog[]
  className?: string
}) {
  const { preferences } = usePreferences()
  const dayOf = useFlightDay()
  const { selectedId, setSelectedId } = useDetailPanel()
  const isDesktop = useIsDesktop()

  const shown = flights.slice(0, MAX_ROWS)
  // "16 Apr", and room for "16 Apr 25" where one is not this year's.
  const days = shown.map((f) => formatYMDShort(dayOf(f)))
  const dayWidth = days.some((d) => d.length > 6) ? "w-16" : "w-12"

  return (
    <FormSection
      title="Flights"
      className={cn("@container", className)}
      action={<span className="text-[13px] tabular-nums text-muted-foreground">{flights.length}</span>}
    >
      {flights.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-muted-foreground">
          No flights in this period
        </p>
      ) : (
        <ul
          className="overflow-y-auto overscroll-contain scrollbar-hide"
          style={{ maxHeight: LIST_MAX_HEIGHT }}
        >
          {shown.map((f, i) => (
            <FlightRow
              key={f.id}
              flight={f}
              day={days[i]}
              dayWidth={dayWidth}
              // Lit only where the panel BESIDE the list shows it.
              selected={isDesktop && selectedId === f.id}
              onOpen={setSelectedId}
              airportPref={preferences.display.airportIdentifier}
              timeFormat={preferences.display.timeFormat}
            />
          ))}
        </ul>
      )}

      {flights.length > MAX_ROWS && (
        <Link
          href="/logbook"
          className="flex min-h-11 items-center justify-center gap-1 border-t-2 border-[var(--tile-gap)] text-[13px] text-primary transition-colors hover:bg-secondary/50"
        >
          All {flights.length} in logbook
          <ArrowUpRight className="h-3 w-3" />
        </Link>
      )}
    </FormSection>
  )
}

function FlightRow({
  flight,
  day,
  dayWidth,
  selected,
  onOpen,
  airportPref,
  timeFormat,
}: {
  flight: FlightLog
  day: string
  dayWidth: string
  selected: boolean
  onOpen: (id: string) => void
  airportPref: "icao" | "iata" | "both"
  timeFormat: DisplayPreferences["timeFormat"]
}) {
  const dep = getAirportDisplayCode(flight.departureIcao, flight.departureIata, airportPref)
  const arr = getAirportDisplayCode(flight.arrivalIcao, flight.arrivalIata, airportPref)

  return (
    <li className="row-divider">
      <button
        type="button"
        onClick={() => onOpen(flight.id)}
        aria-current={selected || undefined}
        className={cn(
          "flex min-h-11 w-full items-center gap-2 px-4 py-1.5 text-left text-[13px] transition-colors hover:bg-secondary/50 active:bg-secondary/50",
          selected && "bg-primary/10",
        )}
      >
        <span className={cn(dayWidth, "shrink-0 whitespace-nowrap tabular-nums text-muted-foreground")}>{day}</span>
        <span className="w-13 shrink-0 truncate font-medium text-foreground">
          {flight.flightNumber || "—"}
        </span>
        {/* First column to go when the panel is narrow: at a 360px split it can
            only render as an empty truncation while its fixed siblings overflow
            the card. */}
        <span className="hidden min-w-0 flex-1 truncate tabular-nums text-foreground/80 @[15rem]:block">
          {dep || "—"}–{arr || "—"}
        </span>
        <span className="ml-auto shrink-0 tabular-nums text-foreground">
          {formatMinutesDisplay(hhmmToMinutes(flight.blockTime), timeFormat)}
        </span>
        <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
    </li>
  )
}
