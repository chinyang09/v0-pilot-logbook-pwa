"use client"

/** Under Flight #: the same flight is in the logbook already, or another was flown at that time (`clashing-flight.ts`). */

import { useLiveQuery } from "dexie-react-hooks"
import { Button } from "@/components/ui/button"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { userDb } from "@/lib/db"
import { clashingFlight } from "@/lib/utils/clashing-flight"
import type { FlightLog } from "@/types/entities/flight.types"
import { useAirportCode } from "@/hooks/use-airport-code"

const dayFrom = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

export function ClashNote({ flight }: { flight: FlightLog }) {
  const { setSelectedId } = useDetailPanel()
  const { date } = flight
  const { short } = useAirportCode()
  const near = useLiveQuery(
    () => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? userDb.flights.where("date").between(dayFrom(date, -1), dayFrom(date, 1), true, true).toArray() : []),
    [date],
  )
  const clash = near ? clashingFlight(flight, near) : null
  if (!clash) return null
  const name = clash.flight.flightNumber || [short(clash.flight.departureIcao, clash.flight.departureIata), short(clash.flight.arrivalIcao, clash.flight.arrivalIata)].filter(Boolean).join("–") || "another flight"
  return (
    <div className="row-divider flex items-center justify-between gap-3 px-4 py-2.5" role="status">
      <span className="min-w-0 text-sm text-status-warning">{clash.kind === "twice" ? `${name} is in the logbook twice that day` : `Same time as ${name}`}</span>
      <Button size="sm" variant="outline" className="shrink-0" onClick={() => setSelectedId(clash.flight.id)}>
        Open {clash.kind === "twice" ? "Other" : ""}
      </Button>
    </div>
  )
}
