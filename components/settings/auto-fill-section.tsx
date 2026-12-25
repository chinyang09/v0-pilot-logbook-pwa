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

/** WHEN a switch fills its category, only where the category's name does not say. The NAME is the logbook rules' (`logbook-rules.ts`). */
const AUTO_FILL_WHEN: Partial<Record<keyof AutoFillPreferences, string>> = {
  xc: "When the airports differ",
  ifr: "Every flight",
  actualInst: "Every flight",
  simInst: "Every flight",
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
    <ReadingPanel title="Auto-Fill Fields">
      {gaps.length > 0 && (
        <FormSection title="Blank in the Logbook">
          {gaps.map((gap) => (
            <ValueRow
              key={gap.key}
              label={nameOf(gap)}
              description={[`Blank on ${flightsText(gap.fills.length)}`, gap.sealed ? `${gap.sealed} more signed or locked` : ""].filter(Boolean).join(" · ")}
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
            description={AUTO_FILL_WHEN[category.autoFill]}
            checked={preferences.autoFill[category.autoFill]}
            onCheckedChange={(checked) => updateAutoFill({ [category.autoFill]: checked })}
          />
        ))}
      </FormSection>
    </ReadingPanel>
  )
}
