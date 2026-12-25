"use client"

import { useMemo, useState } from "react"
import { usePreferences } from "@/components/providers/preferences-provider"
import { Button } from "@/components/ui/button"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { ToggleRow, ValueRow } from "@/components/ui/settings-row"
import { useFlights } from "@/hooks/data"
import { getFlightById, updateFlight } from "@/lib/db"
import { autoFillGaps, type AutoFillGap } from "@/lib/utils/auto-fill-gaps"
import { TIME_CATEGORIES, categoryLabel } from "@/lib/utils/logbook-rules"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"
import type { AutoFillPreferences } from "@/types/db/stores.types"

/** How each Auto-fill switch fills its category. The NAME is the logbook rules' (`logbook-rules.ts`). */
const AUTO_FILL_HOW: Record<keyof AutoFillPreferences, string> = {
  night: "Sun 6° below the horizon, along the route.",
  pic: "Block time, as PIC.",
  sic: "Block time, as co-pilot.",
  p1us: "Block time, as PIC under supervision.",
  dualRcvd: "Block time, under instruction.",
  dualGiven: "Block time, as instructor.",
  multiPilot: "Block time, on a two-pilot type or crew.",
  solo: "Block time, as PIC alone. Never on a two-pilot type.",
  xc: "Block time, when the airports differ.",
  ifr: "Block time, every flight.",
  actualInst: "Flight time, every flight.",
  simInst: "Flight time, every flight.",
}

const flightsText = (n: number) => `${n} flight${n === 1 ? "" : "s"}`

/**
 * The Auto-fill switches, and under them the hours they left blank: a switch
 * says nothing of the flights saved while it was off, so a category kept on
 * some flights and missing on others is counted here, with one tap to fill
 * them and an Undo (`auto-fill-gaps.ts`).
 */
export function AutoFillSection() {
  const { preferences, updateAutoFill } = usePreferences()
  const { flights, refresh } = useFlights()
  const [filling, setFilling] = useState<string | null>(null)
  const gaps = useMemo(() => autoFillGaps(flights, preferences.autoFill), [flights, preferences.autoFill])
  const nameOf = (gap: AutoFillGap) => {
    const c = TIME_CATEGORIES.find((x) => x.field === gap.field)
    return c ? categoryLabel(c, preferences.logging.authority).label : gap.field
  }

  const fill = async (gap: AutoFillGap) => {
    const { key, field, fills } = gap
    const wasOn = preferences.autoFill[key]
    setFilling(key)
    try {
      for (const { id, value } of fills) await updateFlight(id, { [field]: value })
      // On from here too, or the next flight opens the same gap.
      if (!wasOn) await updateAutoFill({ [key]: true })
      await refresh()
      showUndoToast(`${nameOf(gap)} filled on ${flightsText(fills.length)}`, async () => {
        // Only a figure still as it was filled: one changed since is the pilot's.
        for (const { id, value } of fills) if ((await getFlightById(id))?.[field] === value) await updateFlight(id, { [field]: "00:00" })
        if (!wasOn) await updateAutoFill({ [key]: false })
        await refresh()
      })
    } catch (error) {
      console.error("[App] Auto-fill of past flights failed:", error)
      await refresh()
      showToast("Not every flight was filled. Try again.")
    } finally {
      setFilling(null)
    }
  }

  return (
    <ReadingPanel title="Auto-Fill Fields" description="Times filled in for you. What you enter is never overwritten.">
      {gaps.length > 0 && (
        <FormSection title="Blank in the Logbook">
          {gaps.map((gap) => (
            <ValueRow
              key={gap.key}
              label={nameOf(gap)}
              description={`Blank on ${flightsText(gap.fills.length)}, held on ${gap.filled}.${gap.sealed ? ` ${gap.sealed} signed or locked, left alone.` : ""}`}
              action={
                <Button variant="outline" className="h-11 shrink-0 px-4" disabled={filling !== null} onClick={() => void fill(gap)}>
                  {filling === gap.key ? "Filling…" : "Fill"}
                </Button>
              }
            />
          ))}
        </FormSection>
      )}
      <FormSection>
        {TIME_CATEGORIES.map((category) => (
          <ToggleRow
            key={category.autoFill}
            label={categoryLabel(category, preferences.logging.authority).label}
            description={AUTO_FILL_HOW[category.autoFill]}
            checked={preferences.autoFill[category.autoFill]}
            onCheckedChange={(checked) => updateAutoFill({ [category.autoFill]: checked })}
          />
        ))}
      </FormSection>
    </ReadingPanel>
  )
}
