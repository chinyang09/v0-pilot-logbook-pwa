"use client"

/**
 * What a flight's selection opens in the detail panel: its form, or — for
 * `divert:<id>` — where it diverted to (`divert-key.ts`). One component, so
 * every page a flight opens on takes a diversion the same way.
 */

import { DivertPanel } from "@/components/divert-panel"
import { FlightForm } from "@/components/flight-form"
import { divertKey, parseDivertKey } from "@/lib/utils/divert-key"
import type { FlightLog } from "@/types/entities/flight.types"

export function FlightDetail({
  selection,
  isDesktop,
  onSelect,
  onFlightAdded,
  onClose,
}: {
  selection: string
  isDesktop: boolean
  /** Another selection in the same panel: the flight from its Divert form, and back. */
  onSelect: (selection: string) => void
  onFlightAdded: (flight: FlightLog) => void
  onClose: () => void
}) {
  const divert = parseDivertKey(selection)
  if (divert) {
    return (
      <DivertPanel
        key={selection}
        flightId={divert.flightId}
        onDone={() => (divert.fromForm ? onSelect(divert.flightId) : onClose())}
        onOpenFlight={onSelect}
      />
    )
  }
  return (
    <FlightForm
      flightId={selection}
      isDesktop={isDesktop}
      onFlightAdded={onFlightAdded}
      onClose={onClose}
      onDivert={(id) => onSelect(divertKey(id, true))}
    />
  )
}
