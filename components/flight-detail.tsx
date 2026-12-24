"use client"

/**
 * What a flight's selection opens in the detail panel: its form, or — for
 * `divert:<id>` — where it diverted to, or — for `cancel:<id>` — the duty it
 * leaves when it did not go, or the commander's discretion over its duty
 * (`divert-key.ts`). One component, so every page a
 * flight opens on takes them the same way.
 */

import { CancelledPanel } from "@/components/cancelled-panel"
import { DivertPanel } from "@/components/divert-panel"
import { FlightForm } from "@/components/flight-form"
import { DiscretionPanel } from "@/components/discretion-panel"
import { cancelKey, divertKey, parseCancelKey, parseDivertKey, parseExtendKey, parseShortenKey } from "@/lib/utils/divert-key"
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
  const cancelled = parseCancelKey(selection)
  if (cancelled) {
    return (
      <CancelledPanel
        key={selection}
        flightId={cancelled.flightId}
        onSaved={onClose}
        onCancel={() => (cancelled.fromForm ? onSelect(cancelled.flightId) : onClose())}
      />
    )
  }
  const extend = parseExtendKey(selection)
  const discretion = extend ?? parseShortenKey(selection)
  if (discretion) {
    return <DiscretionPanel key={selection} flightId={discretion.flightId} kind={extend ? "fdp" : "rest"} onDone={onClose} />
  }
  return (
    <FlightForm
      flightId={selection}
      isDesktop={isDesktop}
      onFlightAdded={onFlightAdded}
      onClose={onClose}
      onDivert={(id) => onSelect(divertKey(id, true))}
      onCancelled={(id) => onSelect(cancelKey(id, true))}
    />
  )
}
