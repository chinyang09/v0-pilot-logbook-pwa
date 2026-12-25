"use client"

/**
 * Under the flight form's Scheduled Out, once it has been moved by hand: the
 * report, the arrival and the duty's later sectors still on the old times
 * (`lib/utils/retime.ts`), and one tap to move them by as much. The same line
 * the Aircraft and crew rows have for the other sectors (`also-sectors-note.tsx`).
 */

import { useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { Button } from "@/components/ui/button"
import { refreshAllData } from "@/hooks/data/use-db"
import { isLiveFlight, updateFlight, userDb } from "@/lib/db"
import { byText, forgetTimes, offerNames, recallTimes, retimeOffer, timesBefore, type WasTimed } from "@/lib/utils/retime"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"

const dayFrom = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

async function offerNow(flightId: string, was: WasTimed) {
  const near = (await userDb.flights.where("date").between(dayFrom(was.date, -2), dayFrom(was.date, 2), true, true).toArray()).filter(isLiveFlight)
  const flight = near.find((f) => f.id === flightId)
  const offer = flight && retimeOffer(near, flight, was)
  if (!flight || !offer) return null
  was.later ??= Object.fromEntries(offer.later.map((l) => [l.flight.id, l.flight.scheduledOut]))
  return { flight, offer }
}

export function RetimeNote({ flightId }: { flightId: string | undefined }) {
  const was = timesBefore(flightId)
  return flightId && was ? <Offer flightId={flightId} was={was} /> : null
}

function Offer({ flightId, was }: { flightId: string; was: WasTimed }) {
  const [busy, setBusy] = useState(false)
  const found = useLiveQuery(() => offerNow(flightId, was), [flightId, was], null)
  if (!found) return null
  const { offer } = found
  const several = Object.keys(offer.own).length + offer.later.length > 1

  const move = async () => {
    setBusy(true)
    try {
      // Read again at the tap: a sync may have moved or signed one since.
      const now = await offerNow(flightId, was)
      if (!now) return
      const { own, later, by } = now.offer
      if (Object.keys(own).length) await updateFlight(flightId, own)
      for (const l of later) await updateFlight(l.flight.id, l.patch)
      forgetTimes(flightId)
      await refreshAllData()
      showUndoToast(`Other times moved ${byText(by)}`, async () => {
        const held = await userDb.flights.get(flightId)
        // Only what this tap wrote: one changed since stays.
        const back = {
          ...(own.reportTime && held?.reportTime === own.reportTime ? { reportTime: now.flight.reportTime } : {}),
          ...(own.scheduledIn && held?.scheduledIn === own.scheduledIn ? { scheduledIn: now.flight.scheduledIn } : {}),
        }
        if (Object.keys(back).length) await updateFlight(flightId, back)
        for (const l of later) {
          const f = await userDb.flights.get(l.flight.id)
          if (f && !f.outTime && f.scheduledOut === l.patch.scheduledOut) await updateFlight(f.id, { date: l.flight.date, scheduledOut: l.flight.scheduledOut, scheduledIn: l.flight.scheduledIn })
        }
        recallTimes(flightId, was)
        await refreshAllData()
      })
    } catch (err) {
      console.error("[App] Moving the duty's times failed:", err)
      showToast("Couldn't move the other times")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5 row-divider" role="status">
      <span className="min-w-0 text-sm text-muted-foreground">
        <span className="font-semibold text-foreground">{offerNames(offer)}</span> {several ? "are" : "is"} on the old times
      </span>
      <Button size="sm" variant="outline" className="shrink-0 tabular-nums" disabled={busy} onClick={() => void move()}>
        Move {byText(offer.by)}
      </Button>
    </div>
  )
}
