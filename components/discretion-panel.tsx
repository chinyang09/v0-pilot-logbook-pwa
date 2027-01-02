"use client"

/**
 * THE COMMANDER'S DISCRETION, recorded for a duty: an FDP extended past its
 * maximum (para 13), or the rest before it reduced (para 3(2)). It opens in
 * the detail panel from where the figure stands past its limit — the Flight
 * Deck's duty card, the FDP page's duty or rest — and shows what the duty came
 * to against what the commander may use. What is asked is why; the rest is known.
 */

import { useFlightDay } from "@/hooks/use-flight-day"
import { useMemo, useState } from "react"
import { Share, Trash2 } from "lucide-react"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { DetailFormPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { ReadOnlyRow, SelectRow, SettingsRow } from "@/components/ui/settings-row"
import { PanelLoading, PanelMessage } from "@/components/ui/page-loading"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useFDPData } from "@/hooks/data/use-fdp-data"
import { useDeckFlights } from "@/hooks/data/use-flights"
import { refreshAllData } from "@/hooks/data/use-db"
import { useLiveLandings } from "@/hooks/use-live-landings"
import { updateFlight, userDb } from "@/lib/db"
import { formatDay } from "@/lib/utils/date"
import {
  DISCRETION_CAP,
  DISCRETION_REASONS,
  discretionHolder,
  discretionReport,
  inOrder,
  withDiscretion,
  type DiscretionKind,
} from "@/lib/utils/roster/discretion"
import { buildDutyTimeline, restInfoOf, withRunningDuties } from "@/lib/utils/roster/duty-timeline"
import { shareText } from "@/lib/utils/share-flight"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { formatInstant } from "@/lib/utils/tz-format"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"
import type { DiscretionNote } from "@/types/entities/flight.types"
import { useAirportCode } from "@/hooks/use-airport-code"

const MIN = 60_000

export function DiscretionPanel({ flightId, kind, onDone }: { flightId: string; kind: DiscretionKind; onDone: () => void }) {
  const { preferences } = usePreferences()
  const dayOf = useFlightDay()
  const { flights } = useDeckFlights()
  const { allDutyPeriods, isLoading } = useFDPData()
  const landings = useLiveLandings()
  const [now] = useState(() => Date.now())

  const duty = useMemo(() => {
    const dp = allDutyPeriods.find((d) => d.flightIds.includes(flightId))
    if (!dp) return null
    const byId = new Map(flights.map((f) => [f.id, f]))
    const legs = inOrder(dp.flightIds.flatMap((id) => byId.get(id) ?? []))
    const holder = discretionHolder(legs, kind)
    // As the timelines draw it: a duty still being flown runs on to now.
    const block = withRunningDuties(buildDutyTimeline(allDutyPeriods, byId), now, landings).find((b) => b.id === dp.id)
    const rest = dp.restBefore ? (block?.restBefore ? restInfoOf(dp.restBefore, block.restBefore) : dp.restBefore) : null
    return holder && block ? { legs, holder, block, rest } : null
  }, [allDutyPeriods, flights, flightId, kind, now, landings])

  const recorded = duty?.holder.discretion?.[kind] ?? null
  const [draft, setDraft] = useState<{ reason?: string; note?: string }>({})
  const [saving, setSaving] = useState(false)
  const codes = useAirportCode()
  const [error, setError] = useState<string | null>(null)
  if (!duty) return isLoading ? <PanelLoading /> : <PanelMessage title="Duty Not Found" description="It may have changed, or not synced to this device yet." />

  const reason = draft.reason ?? recorded?.reason ?? ""
  const note = draft.note ?? recorded?.note ?? ""
  const dirty = !recorded || reason !== recorded.reason || note !== (recorded.note ?? "")
  const span = (min: number) => formatMinutesDisplay(Math.max(0, Math.round(min)), preferences.display.timeFormat)
  const clock = (ms: number) => formatInstant(ms, preferences.display)
  const cap = DISCRETION_CAP[kind]
  const { block, legs, holder, rest } = duty

  const actualMin = kind === "fdp" ? block.fdpMinutes : (rest?.restMinutes ?? 0)
  const limitMin = kind === "fdp" ? block.maxFdpMinutes : (rest?.requiredRestMinutes ?? 0)
  const over = kind === "fdp" ? actualMin - limitMin : limitMin - actualMin
  const flying = kind === "fdp" && !!block.open
  const restStartMs = kind === "rest" ? block.startMs - actualMin * MIN : null
  const names = legs.map((f) => f.flightNumber).filter(Boolean).join(" / ")

  const write = async (next: DiscretionNote | null) => {
    setSaving(true)
    setError(null)
    try {
      const held = await userDb.flights.get(holder.id)
      if (!held) throw new Error("The flight is gone")
      const before = held.discretion ?? null
      await updateFlight(held.id, { discretion: withDiscretion(held, kind, next) })
      await refreshAllData()
      showUndoToast(next ? "Discretion recorded" : "Discretion removed", async () => {
        await updateFlight(held.id, { discretion: before })
        await refreshAllData()
      })
      onDone()
    } catch (err) {
      console.error("[Discretion] failed:", err)
      setError("Couldn't save it. Try again.")
      setSaving(false)
    }
  }
  const share = async () => {
    const text = discretionReport(
      kind,
      legs,
      { actualMin, limitMin, startMs: kind === "fdp" ? block.startMs : restStartMs, endMs: kind === "fdp" ? (flying ? null : block.fdpEndMs) : block.startMs },
      { reason, note },
      codes,
    )
    const how = await shareText(text)
    if (how === "copied") showToast("Report copied")
    else if (how === "failed") showToast("Couldn't share it")
  }

  return (
    <DetailFormPanel
      title="Commander’s Discretion"
      description={[names, formatDay(dayOf(legs[0] ?? holder))].filter(Boolean).join(" · ")}
      dirty={dirty}
      canSave={!!reason && !saving}
      saving={saving}
      status={reason ? null : "Choose the reason"}
      error={error}
      onSave={() => void write({ reason, ...(note.trim() ? { note: note.trim() } : {}), at: recorded?.at ?? Date.now() })}
      onCancel={onDone}
    >
      <FormSection title={kind === "fdp" ? "FDP" : "Rest Before the Duty"}>
        <ReadOnlyRow label={kind === "fdp" ? (flying ? "FDP So Far" : "FDP") : "Rest"} value={span(actualMin)} sub={`${kind === "fdp" ? "Maximum" : "Minimum"} ${span(limitMin)}`} />
        <ReadOnlyRow
          label={kind === "fdp" ? "Extended By" : "Reduced By"}
          value={over > 0 ? span(over) : "0:00"}
          sub={over > cap ? `More than the ${span(cap)} the commander may use` : `Of ${span(cap)} · para ${kind === "fdp" ? "13" : "3(2)"}`}
          tone={over > cap ? "over" : over > 0 ? "near" : null}
        />
        {/* While it is still being flown: how late it may now run. */}
        {flying && block.fdpLimitMs !== null && <ReadOnlyRow label="Latest IN" value={clock(block.fdpLimitMs + cap * MIN)} sub={`Without it ${clock(block.fdpLimitMs)}`} />}
      </FormSection>

      <FormSection title="Report">
        {holder.picName && <ReadOnlyRow label="Commander" value={holder.picName === "Self" ? "You" : holder.picName} />}
        <SelectRow label="Reason" value={reason} onValueChange={(r) => setDraft((d) => ({ ...d, reason: r }))} options={reasonOptions(reason)} />
        <SettingsRow label="Details" value={note} onChange={(v) => setDraft((d) => ({ ...d, note: v }))} placeholder="Optional" />
      </FormSection>

      {recorded && (
        <ActionStack>
          <ActionRow label="Share Report" icon={<Share aria-hidden />} onClick={() => void share()} disabled={dirty} />
          <ActionRow label="Remove" icon={<Trash2 aria-hidden />} destructive onClick={() => void write(null)} disabled={saving} />
        </ActionStack>
      )}
    </DetailFormPanel>
  )
}

/** The usual reasons, and the record's own where it is another. */
const reasonOptions = (current: string) =>
  [...DISCRETION_REASONS, ...(current && !(DISCRETION_REASONS as readonly string[]).includes(current) ? [current] : [])].map((r) => ({ value: r, label: r }))
