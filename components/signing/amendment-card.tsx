"use client"

/**
 * A flight signed with changes: each figure as it is and as the signer has it,
 * and the pilot's to accept or not. Nothing of it is in the logbook until they
 * do (`lib/signing/accept.ts`).
 */

import { useFlightDay } from "@/hooks/use-flight-day"
import { shownClock } from "@/lib/utils/shown-time"
import { useState } from "react"
import { ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { usePreferences } from "@/components/providers/preferences-provider"
import { refreshSignRequests, type Amended } from "@/hooks/data/use-sign-requests"
import { refreshAllData } from "@/hooks/data/use-db"
import { useAirportCode } from "@/hooks/use-airport-code"
import { acceptAmendment } from "@/lib/signing/accept"
import { changeLines, movedSince } from "@/lib/signing/amend"
import { settleFlight } from "@/lib/signing/client"
import { cn } from "@/lib/utils"
import { appConfirm } from "@/lib/utils/app-alert"
import { formatDay } from "@/lib/utils/date"
import { flightFieldLabel } from "@/lib/utils/field-labels"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"
import { SELECTED_ROW } from "@/lib/utils/selected-row"

/** `onOpen` heads it with the flight, where it is not already on that flight's own form. */
export function AmendmentCard({ a, onOpen, selected }: { a: Amended; onOpen?: () => void; selected?: boolean }) {
  const { display } = usePreferences().preferences
  const dayOf = useFlightDay()
  const codes = useAirportCode()
  const [busy, setBusy] = useState(false)
  const f = a.flight
  const name = f.flightNumber || formatDay(dayOf(f), { weekday: false })
  const moved = movedSince(f, a.base, a.changes)
  const lines = changeLines(a.entry, a.changes, a.roles, (t) => shownClock(a.entry.date, t, display, a.entry.out))
  const stuck = f.isLocked ? "Locked. Unlock it to accept." : moved.length ? `You changed ${moved.map((m) => flightFieldLabel(m.field)).join(", ")} after they signed. Send it again.` : null

  const accept = async () => {
    setBusy(true)
    try {
      const undo = await acceptAmendment(f.id, a)
      await refreshAllData()
      if (undo) showUndoToast(`${name} changed and signed`, () => undo().then(refreshAllData))
      else showToast(`${name} has changed since. Send it again.`)
    } catch (err) {
      console.error("[Signing] accepting failed:", err)
      showToast("Couldn't save that. Try again.")
    } finally {
      setBusy(false)
    }
  }
  const decline = async () => {
    const sure = await appConfirm({
      title: "Decline These Changes?",
      message: `${name} stays as you logged it, unsigned. ${a.by} can sign it again on the same link.`,
      confirmLabel: "Decline",
      destructive: true,
    })
    if (!sure) return
    setBusy(true)
    try {
      await settleFlight(a.requestId, f.id)
      await refreshSignRequests()
      showToast(`${name} not signed`)
    } catch {
      showToast("Couldn't save that. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={cn("row-divider", selected && SELECTED_ROW)}>
      {onOpen && (
        <button type="button" onClick={onOpen} aria-current={selected || undefined} className="flex w-full items-center gap-3 px-4 pb-1 pt-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
          <span className="min-w-0 flex-1 truncate text-[15px] font-medium leading-snug">
            {[f.flightNumber, `${codes.short(f.departureIcao, f.departureIata)}–${codes.short(f.arrivalIcao, f.arrivalIata)}`].filter(Boolean).join(" · ")}
          </span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatDay(dayOf(f), { weekday: false })}</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />
        </button>
      )}
      <div className={cn("px-4 pb-3", !onOpen && "pt-3")}>
        <p className="text-xs text-status-warning">{a.by} signed it with {lines.length === 1 ? "a change" : "changes"}</p>
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[15px] leading-snug">
          {lines.map((l) => (
            <div key={l.label} className="contents">
              <dt className="text-muted-foreground">{l.label}</dt>
              <dd className="text-right tabular-nums">
                <span className="text-muted-foreground line-through decoration-muted-foreground/50"><span className="sr-only">was </span>{l.was}</span>
                <span className="ml-2.5 font-semibold"><span className="sr-only">now </span>{l.now}</span>
              </dd>
            </div>
          ))}
        </dl>
        {stuck && <p className="mt-2 text-[13px] text-status-warning">{stuck}</p>}
        <div className="mt-3 flex gap-2">
          <Button variant="outline" className="h-10 flex-1" disabled={busy} onClick={() => void decline()}>Decline</Button>
          <Button className="h-10 flex-1" disabled={busy || !!stuck} onClick={() => void accept()}>Accept</Button>
        </div>
      </div>
    </div>
  )
}
