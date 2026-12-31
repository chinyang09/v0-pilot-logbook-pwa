"use client"

import { useAirportCode } from "@/hooks/use-airport-code"
import { usePreferences } from "@/components/providers/preferences-provider"
import type { FlightLog } from "@/types/entities/flight.types"
import { cn } from "@/lib/utils"
import { formatDay } from "@/lib/utils/date"
import { flightFieldLabel } from "@/lib/utils/field-labels"
import { categoryLabel, roleLabel, timeCategory } from "@/lib/utils/logbook-rules"
import { changedSinceSigned, type SignedChange } from "@/lib/utils/signed-figures"
import { shownClock } from "@/lib/utils/shown-time"
import { formatHHMMDisplay } from "@/lib/utils/time"

/** What is no longer what was signed, under the signature it no longer matches. */
export function SignedSince({ flight }: { flight: Partial<FlightLog> }) {
  const { preferences } = usePreferences()
  const { code } = useAirportCode()
  const changes = changedSinceSigned(flight)
  if (changes.length === 0) return null
  const { display, logging } = preferences
  const authority = logging.authority
  const say = (field: SignedChange["field"], v: SignedChange["now"]): string => {
    if (v === null || v === "") return "none"
    if (field === "date") return formatDay(String(v))
    if (field === "departureIcao" || field === "arrivalIcao") return code(String(v))
    if (field === "outTime" || field === "inTime") return shownClock(flight.date ?? "", String(v), display)
    if (field === "picusTime") return formatHHMMDisplay(String(v), display.timeFormat)
    if (field === "pilotRole") return roleLabel(String(v) as FlightLog["pilotRole"], authority)
    if (field === "pilotFlying") return v ? "PF" : "PM"
    return String(v)
  }
  const name = (field: SignedChange["field"]) =>
    field === "picusTime" ? categoryLabel(timeCategory("picusTime"), authority).label
    : field === "pilotFlying" ? ""
    : field === "departureIcao" ? "From"
    : field === "arrivalIcao" ? "To"
    : flightFieldLabel(field)
  return (
    <span className={cn("block text-xs tabular-nums", changes.some((c) => c.matters) ? "text-status-warning" : "text-muted-foreground")}>
      Changed since:{" "}
      {changes.map((c, i) => (
        <span key={c.field} className="whitespace-nowrap">
          {name(c.field)} {say(c.field, c.was)} → {say(c.field, c.now)}
          {i < changes.length - 1 ? ", " : ""}
        </span>
      ))}
    </span>
  )
}
