"use client"

/**
 * CANCELLED AFTER THE REPORT — the crew reported and the flight did not go.
 * One question, when they were released; the rest is known. It opens in the
 * detail panel, as the Divert form does, from the Flight Deck's leg and from
 * the flight itself, and shows what the duty comes to before it is written.
 */

import { useFlightDay } from "@/hooks/use-flight-day"
import { useMemo, useState } from "react"
import { DetailFormPanel } from "@/components/ui/detail-form-panel"
import { DutyRow } from "@/components/divert-panel"
import { FormSection } from "@/components/ui/form-section"
import { ReadOnlyRow, ToggleRow } from "@/components/ui/settings-row"
import { TimeRow } from "@/components/ui/time-row"
import { PanelLoading, PanelMessage } from "@/components/ui/page-loading"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useFlights, useScheduleEntries } from "@/hooks/data"
import { useDeckFlights } from "@/hooks/data/use-flights"
import { useAirportCode } from "@/hooks/use-airport-code"
import { useCheckTimes } from "@/hooks/use-check-times"
import { cancelFlights } from "@/lib/utils/cancel-flight"
import { canCancel, cancelledDuty, cancelledEntry, clockNear, releasedNow } from "@/lib/utils/cancelled-duty"
import { formatDutyClock } from "@/lib/utils/dashboard/duty-status"
import { formatDay } from "@/lib/utils/date"
import { clockAfter } from "@/lib/utils/diversion"
import { fdpMinutesOf, isFlightDutyPeriod } from "@/lib/utils/roster/fdp-calculator"
import { runFDPPipeline } from "@/lib/utils/roster/fdp-pipeline"
import { HOME_CLOCK } from "@/lib/utils/home-clock"
import { formatInstant } from "@/lib/utils/tz-format"
import { showUndoToast } from "@/lib/utils/undo-toast"
import type { FlightLog } from "@/types/entities/flight.types"
import type { ScheduleEntry } from "@/types/entities/roster.types"

const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16)

export function CancelledPanel({ flightId, onSaved, onCancel }: { flightId: string; onSaved: () => void; onCancel: () => void }) {
  const { flights, isLoading } = useFlights()
  const flight = useMemo(() => flights.find((f) => f.id === flightId) ?? null, [flights, flightId])
  if (!flight && isLoading) return <PanelLoading />
  if (!flight || !canCancel(flight)) {
    return (
      <PanelMessage
        title={flight ? "This flight has gone" : "Flight not found"}
        description={flight ? "It has a time on it, or it is signed or locked." : "It may have been deleted, or not synced to this device yet."}
      />
    )
  }
  return <CancelledForm key={flight.id} flight={flight} onSaved={onSaved} onCancel={onCancel} />
}

function CancelledForm({ flight, onSaved, onCancel }: { flight: FlightLog; onSaved: () => void; onCancel: () => void }) {
  const { preferences } = usePreferences()
  const dayOf = useFlightDay()
  const { flights } = useDeckFlights()
  const { scheduleEntries } = useScheduleEntries()
  const timesOn = useCheckTimes()
  const name = flight.flightNumber || "Flight"
  // The minute it was opened, as the Divert form's.
  const [now] = useState(() => Date.now())

  const duty = useMemo(() => {
    const rows = flights ?? []
    const self = rows.find((f) => f.id === flight.id)
    return self ? cancelledDuty(rows, self, timesOn) : null
  }, [flights, flight.id, timesOn])
  const { code } = useAirportCode()
  // The later sectors of the duty do not go without this one, unless the pilot says they did.
  const [going, setGoing] = useState<ReadonlySet<string>>(() => new Set())
  const legs = useMemo(() => (duty?.legs ?? []).filter((f) => !going.has(f.id)), [duty, going])

  const [reported, setReported] = useState<string | null>(null)
  const [released, setReleased] = useState<string | null>(null)
  const startMs = duty ? (reported && !duty.after ? clockNear(reported, duty.startMs) : duty.startMs) : null
  const endMs = startMs === null ? null : released ? clockAfter(released, startMs + 60_000) : releasedNow(startMs, now)

  const entry = useMemo(
    () => (duty && startMs !== null && endMs !== null && legs.length > 0 ? cancelledEntry(legs, startMs, endMs, now) : null),
    [duty, legs, startMs, endMs, now],
  )
  // What it comes to, through the app's own pipeline over the roster as it would stand.
  const result = useMemo(() => {
    if (!entry || !flights) return null
    const gone = new Set(legs.map((f) => f.id))
    const row = { ...entry, id: "cancelled", createdAt: now, syncStatus: "pending" } as ScheduleEntry
    const { allDutyPeriods, restUntilLegal } = runFDPPipeline(flights.filter((f) => !gone.has(f.id)), [...scheduleEntries, row], new Map(), now, timesOn)
    const dp = allDutyPeriods.find((d) => d.scheduleEntryIds.includes("cancelled"))
    if (!dp) return null
    const last = restUntilLegal && restUntilLegal.lastDutyDate === dp.date && restUntilLegal.lastDebriefTime === dp.debriefTime ? Date.parse(restUntilLegal.legalAtUtc) : null
    return { minutes: dp.dutyMinutes, fdp: isFlightDutyPeriod(dp) && dp.maxFdpMinutes > 0 ? { min: fdpMinutesOf(dp), max: dp.maxFdpMinutes } : null, legalMs: last }
  }, [entry, legs, flights, scheduleEntries, now, timesOn])

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const blocked = !duty ? "Loading…" : endMs === null ? "Set when you were released" : null
  const save = async () => {
    if (!entry || saving) return
    setSaving(true)
    setError(null)
    try {
      const done = await cancelFlights(legs.map((f) => f.id), entry)
      if (!done) throw new Error("A sector can no longer be cancelled")
      showUndoToast(`${legs.length > 1 ? `${legs.length} sectors` : name} cancelled${result ? ` · duty ${formatDutyClock(result.minutes)} kept` : ""}`, done.undo)
      onSaved()
    } catch (err) {
      console.error("[Cancel] failed:", err)
      setError("Couldn't record it. Try again.")
      setSaving(false)
    }
  }

  return (
    <DetailFormPanel
      title={`${name} Cancelled`}
      description={`${code(flight.departureIcao, flight.departureIata) || "—"}–${code(flight.arrivalIcao, flight.arrivalIata) || "—"} · ${formatDay(dayOf(flight))}`}
      dirty
      canSave={!blocked && !!entry}
      saving={saving}
      status={blocked}
      error={error}
      onSave={() => void save()}
      onCancel={onCancel}
    >
      <FormSection title={`Duty (${preferences.display.useZuluTime ? "UTC" : HOME_CLOCK})`}>
        {duty?.after ? (
          <ReadOnlyRow label="On Duty Since" value={`${duty.after.flightNumber || "The last sector"} in ${formatInstant(duty.startMs, preferences.display)}`} />
        ) : (
          <TimeRow label="Reported" value={startMs === null ? "" : hhmm(startMs)} onChange={setReported} />
        )}
        <TimeRow label="Released" value={endMs === null ? "" : hhmm(endMs)} onChange={setReleased} required description={released || endMs === null ? undefined : "Now"} />
      </FormSection>

      {(duty?.legs.length ?? 0) > 1 && (
        <FormSection title="Also Cancelled">
          {duty!.legs
            .filter((f) => f.id !== flight.id)
            .map((f) => (
              <ToggleRow
                key={f.id}
                label={f.flightNumber || "Flight"}
                description={`${code(f.departureIcao, f.departureIata) || "—"}–${code(f.arrivalIcao, f.arrivalIata) || "—"}`}
                checked={!going.has(f.id)}
                onCheckedChange={(on) =>
                  setGoing((was) => {
                    const next = new Set(was)
                    if (on) next.delete(f.id)
                    else next.add(f.id)
                    return next
                  })
                }
              />
            ))}
        </FormSection>
      )}

      {result && (
        <FormSection title="What Counts">
          <DutyRow label="Duty" value={formatDutyClock(result.minutes)} />
          <DutyRow
            label="FDP"
            value={result.fdp ? `${formatDutyClock(result.fdp.min)} of ${formatDutyClock(result.fdp.max)}` : "None"}
            tone={result.fdp && result.fdp.min > result.fdp.max ? "fail" : undefined}
          />
          {result.legalMs !== null && <DutyRow label="Legal From" value={formatInstant(result.legalMs, preferences.display)} />}
          <DutyRow label="Logbook" value={legs.length > 1 ? "Flights to the Bin" : "Flight to the Bin"} />
        </FormSection>
      )}
    </DetailFormPanel>
  )
}
