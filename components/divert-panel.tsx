"use client"

/**
 * DIVERT — where the flight landed, and the leg that takes it on (the owner,
 * Dec 2026: "build it in a way that you'd like the app to be used"). It opens
 * in the detail panel, as a flight does, from the Flight Deck's flight card
 * while a leg is airborne and from the flight itself.
 *
 * It is used on the worst day of the month, so it asks for as little as it
 * can: one tap for the airport — the OFP's own alternates first, then the
 * aerodromes near the destination and along the way — and two times already
 * guessed. What the answer turns on, whether flying on still fits inside the
 * maximum FDP, is shown under them before anything is written.
 */

import { useCallback, useMemo, useState } from "react"
import { ChevronRight, Undo2 } from "lucide-react"
import { DetailFormPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { SettingsRow, ToggleRow } from "@/components/ui/settings-row"
import { SuggestionList } from "@/components/ui/suggestion-list"
import { TimeRow } from "@/components/ui/time-row"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { PanelLoading, PanelMessage } from "@/components/ui/page-loading"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useAirportDatabase, useAirportByIcao, useFlights, useScheduleEntries } from "@/hooks/data"
import { useDeckFlights } from "@/hooks/data/use-flights"
import { useAirportsByIcao } from "@/hooks/data/use-airports-by-icao"
import { useBriefing } from "@/hooks/data/use-briefings"
import { useAlternates } from "@/hooks/use-alternates"
import { useCheckTimes } from "@/hooks/use-check-times"
import { searchAirports } from "@/lib/db"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { flightBriefingId } from "@/lib/briefing/ids"
import { cn } from "@/lib/utils"
import { formatDay } from "@/lib/utils/date"
import { greatCircleNm } from "@/lib/utils/geo"
import { hasCoordinates } from "@/lib/utils/flight-calculations"
import { formatDutyClock } from "@/lib/utils/dashboard/duty-status"
import { diversionDuty } from "@/lib/utils/dashboard/diversion-duty"
import { recordDiversion, undoDiversion } from "@/lib/utils/divert-flight"
import { canDivert, clockAfter, divertedInMs, onwardGuess, onwardLeg } from "@/lib/utils/diversion"
import { formatZulu } from "@/lib/utils/tz-format"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"
import type { FlightLog } from "@/types/entities/flight.types"

/** More of them is a list to read, not a choice to make. */
const MAX_OFFERED = 6
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16)
const NO_ICAOS: string[] = []

/** A diversion recorded this recently is still being dealt with. */
const RECENT_MS = 60 * 60_000
const DAY_MS = 86_400_000

/** A leg leaving within the day after `afterMs`: the one flown on, already logged. */
function legWithin(f: FlightLog, afterMs: number): boolean {
  const out = f.outTime || f.scheduledOut
  const at = out ? flightInstantMs(f.date, out) : null
  return at !== null && at >= afterMs - 30 * 60_000 && at <= afterMs + DAY_MS
}

interface Offer {
  icao: string
  /** Why it is offered: the OFP names it, it is where the flight came from. */
  why: string
}

export function DivertPanel({ flightId, onDone, onOpenFlight }: { flightId: string; onDone: () => void; onOpenFlight: (id: string) => void }) {
  const { flights, isLoading } = useFlights()
  const flight = useMemo(() => flights.find((f) => f.id === flightId) ?? null, [flights, flightId])
  if (!flight && isLoading) return <PanelLoading />
  if (!flight || !canDivert(flight)) {
    return (
      <PanelMessage
        title={flight ? "This flight is closed" : "Flight not found"}
        description={flight ? "Unlock it, or open it for editing, to record a diversion." : "It may have been deleted, or not synced to this device yet."}
      />
    )
  }
  return <DivertForm key={flight.id} flight={flight} onDone={onDone} onOpenFlight={onOpenFlight} />
}

function DivertForm({ flight, onDone, onOpenFlight }: { flight: FlightLog; onDone: () => void; onOpenFlight: (id: string) => void }) {
  const { preferences } = usePreferences()
  const diverted = flight.diversion ?? null
  const plannedIcao = diverted?.icao || flight.arrivalIcao
  const name = flight.flightNumber || "Flight"

  const [picked, setPicked] = useState<string | null>(null)
  const landing = picked ?? (diverted ? flight.arrivalIcao : null)
  const [query, setQuery] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /* ── Where it could have landed ──────────────────────────────────────── */
  const planned = useAirportByIcao(plannedIcao)
  const from = useAirportByIcao(flight.departureIcao)
  const { briefing } = useBriefing(flight.flightNumber && flight.departureIcao ? flightBriefingId(flight) : null)
  const path = useMemo(() => {
    const at = (a: typeof planned) => (a && hasCoordinates(a) ? { icao: a.icao, lat: a.latitude, lon: a.longitude } : null)
    const ends = [at(from), at(planned)]
    return ends[0] && ends[1] ? [ends[0], ends[1]] : []
  }, [from, planned])
  const { alternates } = useAlternates(path, path.slice(1), path.length === 2)
  const offers = useMemo(() => {
    const out: Offer[] = []
    const add = (icao: string | undefined, why: string) => {
      const code = (icao || "").toUpperCase()
      if (!code || code === plannedIcao || out.some((o) => o.icao === code)) return
      out.push({ icao: code, why })
    }
    // One picked by name or already recorded leads, or it would not be on the list at all.
    const chosen = landing
    for (const a of briefing?.data?.alternates ?? []) add(a.icao, "OFP alternate")
    for (const a of alternates) if (a.kind === "near") add(a.icao, `Near ${plannedIcao}`)
    for (const a of alternates) if (a.kind !== "near") add(a.icao, "On the way")
    const list = out.slice(0, MAX_OFFERED - 1)
    if (flight.departureIcao && !list.some((o) => o.icao === flight.departureIcao)) list.push({ icao: flight.departureIcao, why: "Back to departure" })
    return chosen && !list.some((o) => o.icao === chosen) ? [{ icao: chosen, why: "" }, ...list] : list
  }, [briefing, alternates, plannedIcao, flight.departureIcao, landing])
  const icaos = useMemo(() => (offers.length ? offers.map((o) => o.icao) : NO_ICAOS), [offers])
  const airports = useAirportsByIcao(icaos)

  /* ── The leg on ──────────────────────────────────────────────────────── */
  const { flights } = useDeckFlights()
  const { scheduleEntries } = useScheduleEntries()
  const timesOn = useCheckTimes()
  // The minute it was opened: a guess that moved while it was being read would be another guess.
  const [now] = useState(() => Date.now())
  const onward = diverted?.onwardId ? (flights ?? []).find((f) => f.id === diverted.onwardId) : undefined
  const [flyOnSet, setFlyOn] = useState<boolean | null>(null)
  const [number, setNumber] = useState(flight.flightNumber || "")
  const [out, setOut] = useState<string | null>(null)
  const [inn, setInn] = useState<string | null>(null)

  const land = landing ? airports.get(landing) : undefined
  const distance = land && planned && hasCoordinates(land) && hasCoordinates(planned)
    ? greatCircleNm({ lat: land.latitude, lon: land.longitude }, { lat: planned.latitude, lon: planned.longitude })
    : null
  // A time the pilot sets is theirs, and an IN not set follows the OUT.
  const guess = useMemo(() => onwardGuess(flight, distance, now), [flight, distance, now])
  const landedMs = divertedInMs(flight) ?? now
  const outMs = out ? clockAfter(out, landedMs) : guess.outMs
  const inMs = inn ? clockAfter(inn, outMs) : outMs + (guess.inMs - guess.outMs)
  // Offered on: the crew usually fly on. Not where a leg out of there is in the
  // logbook already, nor on an old diversion opened only to be read.
  const flownOn = !!landing && (flights ?? []).some((f) => f.id !== flight.id && f.departureIcao === landing && legWithin(f, landedMs))
  const flyOn = flyOnSet ?? (!flownOn && (!diverted || now - diverted.at < RECENT_MS))
  const addsLeg = flyOn && !onward && landing !== null && landing !== plannedIcao

  const duty = useMemo(() => {
    if (!landing || !flights) return null
    const planTo = { icao: plannedIcao, iata: "", timezone: 0, at: 0 }
    const as = { ...flight, arrivalIcao: landing, diversion: planTo }
    const all = flights.map((f) => (f.id === flight.id ? { ...f, arrivalIcao: landing } : f))
    if (addsLeg) all.push({ ...onwardLeg(as, { flightNumber: number, outMs, inMs }), id: "divert-onward", createdAt: 0, updatedAt: 0, syncStatus: "pending" } as FlightLog)
    return diversionDuty(all, scheduleEntries, flight.id, now, timesOn)
  }, [landing, flights, flight, plannedIcao, addsLeg, number, outMs, inMs, scheduleEntries, now, timesOn])
  const left = duty ? duty.maxMin - duty.fdpMin : 0

  /* ── Writing it ──────────────────────────────────────────────────────── */
  const changed = landing !== null && (!diverted || landing !== flight.arrivalIcao || (addsLeg && diverted !== null))
  const blocked = !landing ? "Choose where it landed" : null
  const save = useCallback(async () => {
    if (!landing || saving) return
    setSaving(true)
    setError(null)
    try {
      const done = await recordDiversion({
        flightId: flight.id,
        icao: landing,
        onward: addsLeg ? { flightNumber: number, outMs, inMs } : null,
        start: { pilotFlying: preferences.logging.newFlightPilotFlying },
      })
      if (!done) throw new Error("The flight can no longer be changed")
      showUndoToast(`${name} diverted to ${landing}${addsLeg ? " · leg added" : ""}`, done.undo)
      onDone()
    } catch (err) {
      console.error("[Divert] failed:", err)
      setError("Couldn't record the diversion. Try again.")
      setSaving(false)
    }
  }, [landing, saving, flight.id, addsLeg, number, outMs, inMs, preferences.logging.newFlightPilotFlying, name, onDone])

  const notDiverted = async () => {
    const done = await undoDiversion(flight.id)
    if (!done) return
    showToast(done.onwardId ? `${name} to ${plannedIcao} again. The leg on is still in the logbook.` : `${name} to ${plannedIcao} again`)
    onDone()
  }

  return (
    <DetailFormPanel
      title={diverted ? `${name} Diverted` : `Divert ${name}`}
      description={`${flight.departureIcao || "—"}–${plannedIcao} · ${formatDay(flight.date)}`}
      dirty={!diverted || changed}
      canSave={!blocked}
      saving={saving}
      status={blocked}
      error={error}
      saveLabel={diverted ? "Save" : "Divert"}
      onSave={() => void save()}
      onCancel={onDone}
    >
      <FormSection title="Landed At">
        <div role="radiogroup" aria-label="Landed at">
          {offers.map((o) => {
            const on = o.icao === landing
            const a = airports.get(o.icao)
            return (
              <button
                key={o.icao}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => {
                  setPicked(o.icao)
                  setQuery("")
                }}
                className={cn(
                  "row-divider flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-secondary/50",
                  on && "bg-primary/10",
                )}
              >
                <span className={cn("w-14 shrink-0 text-[15px] font-semibold", on ? "text-primary" : "text-foreground")}>{o.icao}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-foreground">{a?.name || a?.city || ""}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{o.why}</span>
              </button>
            )
          })}
        </div>
        <SettingsRow label="Another Airport" value={query} onChange={setQuery} placeholder="Code or name" />
        {query.trim().length >= 2 && (
          <AirportMatches
            query={query}
            onPick={(icao) => {
              setPicked(icao)
              setQuery("")
            }}
          />
        )}
      </FormSection>

      {onward ? (
        <FormSection title="Onward Leg">
          <button
            type="button"
            onClick={() => onOpenFlight(onward.id)}
            className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors active:bg-secondary/50"
          >
            <span className="min-w-0 flex-1 truncate text-foreground">{onward.flightNumber || "Flight"}</span>
            <span className="text-muted-foreground">
              {onward.departureIcao || "—"}–{onward.arrivalIcao || "—"}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </FormSection>
      ) : (
        <FormSection title="Onward Leg (UTC)">
          <ToggleRow
            label={`Fly On to ${plannedIcao}`}
            description={flyOn ? "Adds the leg, so the duty and FDP keep counting." : "The duty ends where it landed."}
            checked={flyOn}
            onCheckedChange={setFlyOn}
          />
          {flyOn && (
            <>
              <SettingsRow label="Flight #" value={number} onChange={setNumber} uppercase maxLength={8} placeholder="Optional" />
              <TimeRow label="Expected Out" value={hhmm(outMs)} onChange={setOut} description={out ? undefined : "A first guess: an hour on the ground."} />
              <TimeRow label="Expected In" value={hhmm(inMs)} onChange={setInn} description={inn ? undefined : "From the distance."} />
            </>
          )}
        </FormSection>
      )}

      {duty && (
        <FormSection title={addsLeg || onward ? "Duty With This Leg" : "Duty"}>
          <DutyRow label="Sectors" value={String(duty.sectors)} />
          <DutyRow
            label="FDP"
            value={`${formatDutyClock(duty.fdpMin)} of ${formatDutyClock(duty.maxMin)}`}
            sub={left < 0 ? `${formatDutyClock(-left)} past the maximum` : `${formatDutyClock(left)} to spare`}
            tone={left < 0 ? "fail" : left < 60 ? "caution" : undefined}
          />
          {/* Zulu, like the expected times above it that it is read against. */}
          <DutyRow label="Latest In" value={formatZulu(duty.latestMs, preferences.display)} />
        </FormSection>
      )}

      {diverted && (
        <ActionStack>
          <ActionRow label="Not Diverted" icon={<Undo2 aria-hidden />} onClick={() => void notDiverted()} />
        </ActionStack>
      )}
    </DetailFormPanel>
  )
}

export function DutyRow({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "fail" | "caution" }) {
  const ink = tone === "fail" ? "text-destructive" : tone === "caution" ? "text-status-warning" : "text-foreground"
  return (
    <div className="row-divider flex items-center justify-between gap-3 px-4 py-3">
      <span className="text-foreground">{label}</span>
      <span className="text-right">
        <span className={cn("block font-semibold tabular-nums", ink)}>{value}</span>
        {sub && <span className={cn("block text-xs tabular-nums", tone ? ink : "text-muted-foreground")}>{sub}</span>}
      </span>
    </div>
  )
}

/** The airports a code or a name could be, off the device's own list — read only once the pilot types. */
function AirportMatches({ query, onPick }: { query: string; onPick: (icao: string) => void }) {
  const { airports, isLoading } = useAirportDatabase()
  const matches = useMemo(() => searchAirports(airports, query, 6), [airports, query])
  if (isLoading && airports.length === 0) return <p className="px-4 pb-3 text-sm text-muted-foreground">Searching…</p>
  if (matches.length === 0) return <p className="px-4 pb-3 text-sm text-muted-foreground">No airport matches</p>
  return (
    <div className="px-3 pb-3">
      <SuggestionList
        label="Matching airports"
        items={matches.map((a) => ({ key: a.icao, title: a.icao, meta: a.iata ? [a.iata] : undefined, subtitle: [a.name, a.city].filter(Boolean).join(" · ") }))}
        onSelect={onPick}
      />
    </div>
  )
}
