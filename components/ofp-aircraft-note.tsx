"use client"

/**
 * Under the flight form's Aircraft row, until the flight is flown: its OFP
 * names another aeroplane than the logbook. Said, with Use beside it, never
 * written by itself (the owner, 23 Dec 26: "it is important to not silently
 * change info"). Its own component, so reading the briefing re-renders this
 * line and not the form.
 */

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { useBriefing } from "@/hooks/data/use-briefings"
import { briefingAircraftChange } from "@/lib/briefing/aircraft"
import { resolveOfpAircraft } from "@/lib/briefing/apply-aircraft"
import { flightBriefingId } from "@/lib/briefing/ids"
import type { FlightLog } from "@/types/entities/flight.types"

type NoteFlight = Pick<
  FlightLog,
  "flightNumber" | "date" | "departureIcao" | "scheduledOut" | "outTime" | "inTime" | "aircraftReg" | "aircraftType" | "isLocked" | "signature"
>

export function OfpAircraftNote({ flight, onUse }: { flight: NoteFlight; onUse: (reg: string, type: string) => void }) {
  const asked = !!flight.flightNumber && !!flight.departureIcao && !!flight.date && !flight.inTime
  const { briefing } = useBriefing(asked ? flightBriefingId(flight) : null)
  const [busy, setBusy] = useState(false)
  const change = briefing ? briefingAircraftChange(flight, briefing) : null
  if (!briefing || !change) return null
  const use = async () => {
    setBusy(true)
    try {
      const a = await resolveOfpAircraft(briefing)
      onUse(a.aircraftReg, a.aircraftType)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5 row-divider" role="status">
      <span className="min-w-0 text-sm text-status-warning">
        OFP {briefing.ofpVersion} is planned on <span className="whitespace-nowrap font-semibold">{change.to.aircraftReg}</span>
      </span>
      <Button size="sm" variant="outline" className="shrink-0" disabled={busy} onClick={() => void use()}>
        Use
      </Button>
    </div>
  )
}
