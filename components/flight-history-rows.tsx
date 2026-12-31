"use client"

import { useFlightDay } from "@/hooks/use-flight-day"
import * as React from "react"
import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { FormSection } from "@/components/ui/form-section"
import { ReadOnlyRow } from "@/components/ui/settings-row"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useFlights } from "@/hooks/data"
import { useAirportCode } from "@/hooks/use-airport-code"
import { useDayKey } from "@/hooks/use-day-key"
import { formatDay, utcDayOfKey } from "@/lib/utils/date"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { aircraftHistory, airportHistory } from "@/lib/utils/flight-history"
import type { FlightTogether } from "@/lib/utils/crew-history"

/** One flight of a history — its day over its number and route — opening it in the logbook. */
export function FlightLink({ label, flight }: { label: string; flight: FlightTogether }) {
  const { route } = useAirportCode()
  const dayOf = useFlightDay()
  return (
    <Link
      href={`/logbook?selected=${encodeURIComponent(flight.flightId)}`}
      className="row-divider relative flex items-center justify-between gap-3 px-4 py-4 hover:bg-secondary/50"
    >
      <span className="text-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-2 text-right">
        <span className="min-w-0">
          <span className="block truncate text-foreground">{formatDay(dayOf(flight))}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {[flight.flightNumber, route(flight.route)].filter(Boolean).join(" · ")}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </span>
    </Link>
  )
}

/** Every flight of a history, as the logbook's own search of it: its list, how many, and the hours they come to. */
export function AllFlightsLink({ search, label = "All Flights", value }: { search: string; label?: string; /** How many. */ value?: string }) {
  return (
    <Link
      href={`/logbook?q=${encodeURIComponent(search)}`}
      className="row-divider relative flex items-center justify-between gap-3 px-4 py-4 text-foreground hover:bg-secondary/50"
    >
      {label}
      <span className="flex items-center gap-2 tabular-nums text-muted-foreground">
        {value}
        <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
      </span>
    </Link>
  )
}

const times = (n: number, year: number) => (n > year ? `${n} · ${year} in 12 months` : String(n))

/** When the pilot last flew INTO an airport, how often, and when next (`airportHistory`). Nothing for one never flown to. */
export function AirportHistory({ icao }: { icao: string }) {
  const { flights } = useFlights()
  const today = utcDayOfKey(useDayKey())
  const h = React.useMemo(() => airportHistory(flights, icao, today), [flights, icao, today])
  if (!h.last && !h.next) return null
  return (
    <FormSection title="Flown Here">
      {h.last && <FlightLink label="Last Arrival" flight={h.last} />}
      {h.last && <ReadOnlyRow label="Arrivals" value={times(h.count, h.year)} />}
      {h.landings > 0 && <ReadOnlyRow label="Your Landings" value={String(h.landings)} />}
      {h.next && <FlightLink label="Next" flight={h.next} />}
      {h.count > 1 && <AllFlightsLink search={icao} />}
    </FormSection>
  )
}

/** When the pilot last flew an aeroplane, how often and for how long (`aircraftHistory`). */
export function AircraftHistory({ registration }: { registration: string }) {
  const { flights } = useFlights()
  const { display } = usePreferences().preferences
  const today = utcDayOfKey(useDayKey())
  const h = React.useMemo(() => aircraftHistory(flights, registration, today), [flights, registration, today])
  if (!h.last && !h.next) return null
  return (
    <FormSection title="Flown by You">
      {h.last && <FlightLink label="Last Flown" flight={h.last} />}
      {h.last && (h.count > 1 ? <AllFlightsLink search={registration} label="Flights" value={times(h.count, h.year)} /> : <ReadOnlyRow label="Flights" value="1" />)}
      {h.blockMinutes > 0 && <ReadOnlyRow label="Block" value={formatMinutesDisplay(h.blockMinutes, display.timeFormat)} />}
      {h.next && <FlightLink label="Next" flight={h.next} />}
    </FormSection>
  )
}
