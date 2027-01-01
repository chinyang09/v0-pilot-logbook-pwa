"use client"

/** One field two devices changed: which is kept, and the other to take instead (`lib/sync/lost-values.ts`). */

import { useState } from "react"
import { mutate } from "swr"
import { ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { usePreferences } from "@/components/providers/preferences-provider"
import { refreshAllData } from "@/hooks/data/use-db"
import { settleLost, type LostValue } from "@/hooks/data/use-lost-values"
import { useAirportCode } from "@/hooks/use-airport-code"
import { useFlightDay } from "@/hooks/use-flight-day"
import { updateCurrency, updateFlight, updatePersonnel, updateScheduleEntry, userDb } from "@/lib/db"
import { cn } from "@/lib/utils"
import { formatDay } from "@/lib/utils/date"
import { flightFieldLabel } from "@/lib/utils/field-labels"
import { roleLabel } from "@/lib/utils/logbook-rules"
import { recalculateStoredFlight } from "@/lib/utils/recalculate-stored-flight"
import { SELECTED_ROW } from "@/lib/utils/selected-row"
import { shownClock } from "@/lib/utils/shown-time"
import { plural } from "@/lib/utils/string"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"
import type { FlightLog } from "@/types/entities/flight.types"

async function write(v: LostValue, fields: Record<string, unknown>) {
  if (v.collection === "flights") {
    await updateFlight(v.recordId, fields as Partial<FlightLog>)
    const f = await userDb.flights.get(v.recordId)
    if (f && !f.signature && !f.isLocked) await recalculateStoredFlight(v.recordId)
  } else if (v.collection === "scheduleEntries") await updateScheduleEntry(v.recordId, fields as never)
  else if (v.collection === "currencies") await updateCurrency(v.recordId, fields as never)
  else await updatePersonnel(v.recordId, fields as never)
  await refreshAllData()
}

export function LostValueCard({ v, onOpen, selected }: { v: LostValue; onOpen?: () => void; selected?: boolean }) {
  const { display, logging } = usePreferences().preferences
  const codes = useAirportCode()
  const dayOf = useFlightDay()
  const [busy, setBusy] = useState(false)
  const r = v.record as Record<string, string>
  const flight = v.collection === "flights" ? (v.record as unknown as FlightLog) : null

  const text = (value: unknown, on: Record<string, unknown>): string => {
    if (v.field === "signature") return value ? "Signed" : "Not signed"
    if (Array.isArray(value)) return v.field === "approaches" ? plural(value.length, "approach", "approaches") : value.map((c) => (c as { name?: string }).name).filter(Boolean).join(", ") || "None"
    if (typeof value === "boolean") return v.field === "pilotFlying" ? (value ? "PF" : "PM") : value ? "Yes" : "No"
    const s = String(value ?? "").trim()
    if (!s) return "Blank"
    if (/^\d{1,2}:\d{2}$/.test(s)) return shownClock(r.date, s, display, flight?.outTime || flight?.scheduledOut || null)
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return formatDay(s, { weekday: false })
    if (v.field === "pilotRole") return roleLabel(s as never, logging.authority)
    if (v.field === "departureIcao" || v.field === "arrivalIcao") return codes.short(s, String(on[v.field.replace("Icao", "Iata")] ?? ""))
    return s
  }
  const name = flight
    ? [flight.flightNumber, `${codes.short(flight.departureIcao, flight.departureIata)}–${codes.short(flight.arrivalIcao, flight.arrivalIata)}`].filter(Boolean).join(" · ")
    : v.collection === "scheduleEntries"
      ? r.dutyCode || "Duty"
      : v.collection === "currencies"
        ? r.description || r.code
        : r.name
  const day = flight ? dayOf(flight) : v.collection === "scheduleEntries" ? r.date : null
  const kept = text(v.kept, v.undo)
  const lost = text(v.lost, v.use)
  // A signature put back is the captain's own; anything else on a sealed flight waits for the pilot to open it.
  const sealed = flight && (flight.isLocked || (flight.signature && v.field !== "signature")) ? (flight.isLocked ? "Locked. Unlock it to change." : "Signed. Open it to change.") : null

  const settle = async (take: boolean) => {
    setBusy(true)
    try {
      if (take) {
        await write(v, v.use)
        // Written here whatever the server says of the list: the value has moved on, and that settles it.
        void settleLost(v.ids).catch(() => {})
        showUndoToast(`${flightFieldLabel(v.field)} now ${lost}`, async () => {
          await write(v, v.undo)
          void settleLost(v.ids, false).catch(() => {})
        })
      } else await settleLost(v.ids)
    } catch (err) {
      console.error("[Sync] settling a conflict failed:", err)
      showToast("Couldn't save that. Try again.")
    } finally {
      setBusy(false)
      void mutate((k) => typeof k === "string" && k.startsWith("idb:lost-values"))
    }
  }

  const head = (
    <>
      <span className="min-w-0 flex-1 truncate text-[15px] font-medium leading-snug">{name}</span>
      {day && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatDay(day, { weekday: false })}</span>}
    </>
  )
  return (
    <div className={cn("row-divider", selected && SELECTED_ROW)}>
      {onOpen ? (
        <button type="button" onClick={onOpen} aria-current={selected || undefined} className="flex w-full items-center gap-3 px-4 pb-1 pt-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
          {head}
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />
        </button>
      ) : (
        <div className="flex items-center gap-3 px-4 pb-1 pt-3">{head}</div>
      )}
      <div className="px-4 pb-3">
        <p className="text-xs text-status-warning">{flightFieldLabel(v.field)} changed on two devices</p>
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[15px] leading-snug">
          <dt className="text-muted-foreground">Kept</dt>
          <dd className="text-right font-semibold tabular-nums [overflow-wrap:anywhere]">{kept}</dd>
          <dt className="text-muted-foreground">The other</dt>
          <dd className="text-right tabular-nums [overflow-wrap:anywhere]">{lost}</dd>
        </dl>
        {sealed && <p className="mt-2 text-[13px] text-status-warning">{sealed}</p>}
        <div className="mt-3 flex gap-2">
          <Button variant="outline" className="h-10 flex-1" disabled={busy || !!sealed} onClick={() => void settle(true)}>Use the Other</Button>
          <Button className="h-10 flex-1" disabled={busy} onClick={() => void settle(false)}>Keep</Button>
        </div>
      </div>
    </div>
  )
}
