"use client"

/**
 * Under the flight form's To row: where a DIVERTED flight was going — or, when
 * the arrival of a flight under way has just been changed, whether that was a
 * diversion (`replaced-arrival.ts`). The same line the Aircraft row has when
 * the OFP names another aeroplane.
 */

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { canDivert } from "@/lib/utils/diversion"
import { markDiverted } from "@/lib/utils/divert-flight"
import { scheduledOutMs } from "@/lib/utils/flight-day"
import { forgetReplacedArrival, replacedArrivalOf } from "@/lib/utils/replaced-arrival"
import type { FlightLog } from "@/types/entities/flight.types"
import { useAirportCode } from "@/hooks/use-airport-code"

export function DivertNote({ flight, onDivert }: { flight: FlightLog; onDivert?: (id: string) => void }) {
  const [busy, setBusy] = useState(false)
  const { code } = useAirportCode()
  const [openedAt] = useState(() => Date.now())
  if (flight.diversion) {
    return (
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 row-divider">
        <span className="min-w-0 text-sm text-muted-foreground">
          Diverted · was going to <span className="whitespace-nowrap font-semibold text-foreground">{code(flight.diversion.icao, flight.diversion.iata)}</span>
        </span>
        {onDivert && (
          <Button size="sm" variant="outline" className="shrink-0" onClick={() => onDivert(flight.id)}>
            Details
          </Button>
        )}
      </div>
    )
  }
  const was = replacedArrivalOf(flight.id)
  // Under way or done: a change to a sector still ahead is a new plan, not a diversion.
  const out = scheduledOutMs(flight)
  const begun = !!flight.outTime || (out !== null && out < openedAt)
  if (!was || !begun || was.icao === flight.arrivalIcao || !canDivert(flight)) return null
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5 row-divider" role="status">
      <span className="min-w-0 text-sm text-muted-foreground">
        Was <span className="whitespace-nowrap font-semibold text-foreground">{code(was.icao)}</span>. Did it divert?
      </span>
      <Button
        size="sm"
        variant="outline"
        className="shrink-0"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          try {
            await markDiverted(flight.id, was)
            forgetReplacedArrival(flight.id)
            onDivert?.(flight.id)
          } finally {
            setBusy(false)
          }
        }}
      >
        Diverted
      </Button>
    </div>
  )
}
