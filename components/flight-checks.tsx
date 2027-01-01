"use client"

/**
 * What looks like a slip in this flight (`flight-check.ts`), at the top of its
 * form: what it is measured against, the correction where the logbook names
 * one, and "It's Right". Above the sealed rows, so a signed flight's can be
 * answered too. Reads the STORED flight, so it is its own component and the
 * form does not re-render for it.
 */

import * as React from "react"
import { Button } from "@/components/ui/button"
import { RunwayChoice } from "@/components/runway-choice"
import { expectedInMs } from "@/lib/utils/flight-day"
import { FormSection } from "@/components/ui/form-section"
import { useAirportCode } from "@/hooks/use-airport-code"
import { useFlights } from "@/hooks/data/use-flights"
import { useFlightChecks } from "@/hooks/data/use-flight-checks"
import type { AirportCodes } from "@/lib/airports/airport-codes"
import type { FlightCheck } from "@/lib/utils/flight-check"
import { addMissingApproach, nameRunway, settleCheck, takeFix } from "@/lib/utils/settle-check"
import type { FlightLog } from "@/types/entities/flight.types"

/** A check's words in the pilot's own airport codes. */
export const checkText = (c: FlightCheck, codes: AirportCodes) => codes.text(c.text, c.text.match(/\b[A-Z]{4}\b/g) ?? [])

export function FlightCheckBar({ flightId }: { flightId: string | undefined }) {
  const all = useFlightChecks()
  const { flights } = useFlights()
  const codes = useAirportCode()
  const [busy, setBusy] = React.useState(false)
  const checks = React.useMemo(() => all.filter((c) => c.flightId === flightId), [all, flightId])
  const flight = flightId && checks.length ? flights.find((f) => f.id === flightId) : undefined
  if (!flight) return null
  const run = (act: (f: FlightLog) => Promise<void>) => {
    setBusy(true)
    void act(flight).finally(() => setBusy(false))
  }
  return (
    <FormSection title="Check">
      {checks.map((c) => {
        const text = checkText(c, codes)
        return (
          <React.Fragment key={c.id}>
          <div className="row-divider flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5" role="status">
            <span className="min-w-[60%] flex-1 text-sm text-status-warning">{text}</span>
            <span className="ml-auto flex shrink-0 gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => run((f) => settleCheck(f, c, text))}>
                It&apos;s Right
              </Button>
              {c.fix && !flight.isLocked && (
                <Button size="sm" disabled={busy} onClick={() => run((f) => takeFix(f, c))}>
                  {codes.text(c.fix.label, [flight.arrivalIcao])}
                </Button>
              )}
            </span>
          </div>
          {/* Put right where it is said: the approaches are two screens down. */}
          {c.kind === "approach" && !flight.approaches?.length && !flight.isLocked && (
            <RunwayChoice icao={flight.arrivalIcao} label="ILS" atMs={expectedInMs(flight)} onPick={(runway) => run((f) => addMissingApproach(f, runway))} />
          )}
          {c.sides && !flight.isLocked && (
            <RunwayChoice icao={flight.arrivalIcao} label="Runway" number={c.sides.number} atMs={expectedInMs(flight)} onPick={(runway) => run((f) => nameRunway(f, c.sides!.approachId, runway))} />
          )}
          </React.Fragment>
        )
      })}
    </FormSection>
  )
}
