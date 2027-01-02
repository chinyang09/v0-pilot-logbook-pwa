"use client"

import { useState } from "react"
import { usePushState, usePushStopped } from "@/hooks/use-push-state"
import { turnOnPush } from "@/lib/alerts/client"
import { alertLineMs } from "@/lib/alerts/inbound-alert"
import { standingOf } from "@/lib/lookup/aircraft-whereabouts"
import { usePreferences } from "@/components/providers/preferences-provider"
import { dutySectorsOf } from "@/lib/utils/dashboard/duty-flights"
import { isOperatedFlight } from "@/lib/utils/entry-type"
import { scheduledOutMs } from "@/lib/utils/flight-day"
import { showToast } from "@/lib/utils/undo-toast"
import { LegQuestion } from "./leg-question"
import type { FlightBrief } from "./model"

/** The aircraft is asked after from here on: a duty next week has none to watch. */
const AHEAD_MS = 24 * 3600_000

/** The line a leg's aircraft has to be down by (`lib/alerts/inbound-alert.ts`), while it still can be told; null otherwise. */
export function alertLineOf(brief: FlightBrief, i: number, reportMs: number | null, leadMin: number): number | null {
  const { legs, lookups, estimate } = brief.duty
  const f = legs[i]
  const stdMs = f ? scheduledOutMs(f) : null
  // The server watches the first sector flown, until it has gone.
  if (!leadMin || !f || reportMs === null || stdMs === null || !f.flightNumber || !isOperatedFlight(f) || f.outTime || estimate?.legs[i]?.gone) return null
  if (dutySectorsOf(legs, f)[0]?.id !== f.id) return null
  const m = lookups?.inboundFlightId === f.id && lookups.inbound?.status === "done" ? lookups.inbound.whereabouts.inbound : null
  const dep = { icao: f.departureIcao, iata: f.departureIata }
  const inbound = m ? { movement: m, standing: standingOf(m, { dep, depGate: "", offMs: stdMs, nowMs: brief.now }) } : null
  if (inbound && m?.status === "landed" && inbound.standing !== "away") return null
  const line = alertLineMs({ reportMs, leadMin, dep, inbound })
  return brief.now < line && line - brief.now < AHEAD_MS ? line : null
}

/**
 * Whether the pilot will be told if the aircraft is not down in time. It could
 * be turned on in Settings alone, and nothing on the duty it is for said that
 * it was off (the owner's two devices, the evening it was made). Nothing where
 * the device cannot have it, or has been told no.
 */
export function AlertLeg({ brief, i, reportMs }: { brief: FlightBrief; i: number; reportMs: number | null }) {
  const lead = usePreferences().preferences.dutyTimeDefaults.aircraftAlertMin
  const [state, read] = usePushState()
  const [busy, setBusy] = useState(false)
  const line = alertLineOf(brief, i, reportMs, lead)
  const stopped = usePushStopped(state === "on" && line !== null)
  if (line === null || (state !== "on" && state !== "off")) return null
  if (stopped) return <p className="mt-2 text-[13px] text-status-warning">Alerts aren’t running. Check the aircraft yourself</p>
  if (state === "on") return <p className="mt-2 text-[13px] text-muted-foreground" suppressHydrationWarning>Alert if not landed by {brief.clock(line)}</p>
  const turnOn = async () => {
    setBusy(true)
    const problem = await turnOnPush()
    if (problem) showToast(problem)
    await read()
    setBusy(false)
  }
  return (
    <LegQuestion
      ask={`Not landed by ${brief.clock(line)}?`}
      action={busy ? "Turning On…" : "Alert Me"}
      label={`Notify me if the aircraft for ${brief.duty.legs[i].flightNumber} has not landed by ${brief.clock(line)}`}
      onClick={() => void (busy || turnOn())}
    />
  )
}
