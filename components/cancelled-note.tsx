"use client"

/**
 * In the flight form, under the times of a sector whose report has passed and
 * that has not gone: the way to say it never did, and keep the duty
 * (`CancelledPanel`). The line a diverted flight has under its To row.
 */

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { useCheckTimes } from "@/hooks/use-check-times"
import { canCancel, reportedFor } from "@/lib/utils/cancelled-duty"
import type { FlightLog } from "@/types/entities/flight.types"

export function CancelledNote({ flight, onCancelled }: { flight: FlightLog; onCancelled: (id: string) => void }) {
  const timesOn = useCheckTimes()
  const [openedAt] = useState(() => Date.now())
  if (!canCancel(flight) || !reportedFor(flight, openedAt, timesOn)) return null
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5">
      <span className="min-w-0 text-sm text-muted-foreground">Reported, but it didn&rsquo;t go?</span>
      <Button size="sm" variant="outline" className="shrink-0" onClick={() => onCancelled(flight.id)}>
        Cancelled
      </Button>
    </div>
  )
}
