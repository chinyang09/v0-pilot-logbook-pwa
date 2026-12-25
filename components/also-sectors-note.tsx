"use client"

/**
 * Under the flight form's Aircraft, PIC and SIC rows, once another has been
 * picked: the duty's other sectors that still hold the one it replaced
 * (`sector-picks.ts`), and one tap to change them too. The line the Aircraft
 * row has for an OFP that names another aeroplane.
 */

import { useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { Button } from "@/components/ui/button"
import { refreshAllData } from "@/hooks/data/use-db"
import { updateFlight, userDb } from "@/lib/db"
import { recalculateStoredFlight } from "@/lib/utils/recalculate-stored-flight"
import { forgetPick, heldText, heldValue, pickPatch, recallPick, replacedPick, sectorsStillOn, type PickKind } from "@/lib/utils/sector-picks"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"
import type { FlightLog } from "@/types/entities/flight.types"

const NONE: Record<PickKind, string> = { aircraft: "no aircraft yet", pic: "no PIC yet", sic: "no SIC yet" }

const dayFrom = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

async function sectorsNow(flightId: string, kind: PickKind, was: string) {
  const self = await userDb.flights.get(flightId)
  if (!self?.date) return null
  const near = await userDb.flights.where("date").between(dayFrom(self.date, -1), dayFrom(self.date, 1), true, true).toArray()
  const flight = near.find((f) => f.id === flightId)
  if (!flight) return null
  const others = sectorsStillOn(near, flight, kind, was)
  return others.length ? { flight, others } : null
}

export function AlsoSectorsNote({ flightId, kind }: { flightId: string | undefined; kind: PickKind }) {
  const was = replacedPick(flightId, kind)
  return flightId && was !== null ? <Offer flightId={flightId} kind={kind} was={was} /> : null
}

function Offer({ flightId, kind, was }: { flightId: string; kind: PickKind; was: string }) {
  const [busy, setBusy] = useState(false)
  const found = useLiveQuery(() => sectorsNow(flightId, kind, was), [flightId, kind, was], null)
  if (!found) return null
  const { others } = found
  const numbers = others.map((f) => f.flightNumber).join(", ")
  const old = heldText(others[0], kind)

  const change = async () => {
    setBusy(true)
    try {
      // Read again at the tap: a sync may have changed or signed one since.
      const now = await sectorsNow(flightId, kind, was)
      if (!now) return
      const patch = pickPatch(now.flight, kind)
      const put = async (id: string, p: Partial<FlightLog>) => {
        await updateFlight(id, p)
        await recalculateStoredFlight(id)
      }
      for (const f of now.others) await put(f.id, patch)
      forgetPick(flightId, kind)
      await refreshAllData()
      const names = now.others.map((f) => f.flightNumber).join(", ")
      showUndoToast(`${names} · ${heldText(now.flight, kind)}`, async () => {
        for (const f of now.others) {
          const held = await userDb.flights.get(f.id)
          // Only what this tap wrote: one changed since stays.
          if (held && heldValue(held, kind) === heldValue(now.flight, kind)) await put(f.id, pickPatch(f, kind))
        }
        recallPick(flightId, kind, was)
        await refreshAllData()
      })
    } catch (err) {
      console.error("[App] Changing the other sectors failed:", err)
      showToast("Couldn't change the other sectors")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5 row-divider" role="status">
      <span className="min-w-0 text-sm text-muted-foreground">
        <span className="font-semibold text-foreground">{numbers}</span>{" "}
        {others.length > 1 ? "have" : "has"} {old || NONE[kind]}
      </span>
      <Button size="sm" variant="outline" className="shrink-0" disabled={busy} onClick={() => void change()}>
        Change Too
      </Button>
    </div>
  )
}
