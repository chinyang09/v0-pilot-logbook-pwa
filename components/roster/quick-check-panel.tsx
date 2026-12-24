"use client"

import { formatDay } from "@/lib/utils/date"
import { useState, useCallback, useMemo } from "react"
import { Button } from "@/components/ui/button"
import { FormSection } from "@/components/ui/form-section"
import { DateRow } from "@/components/ui/date-row"
import { TimeRow } from "@/components/ui/time-row"
import { SettingsRow } from "@/components/ui/settings-row"
import { usePreferences } from "@/components/providers/preferences-provider"
import { formatMinutesDisplay } from "@/lib/utils/time"
import {
  Plus,
  Trash2,
  ArrowLeftRight,
  AlertTriangle,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { useCheckTimes } from "@/hooks/use-check-times"
import { simulateScenario } from "@/lib/utils/roster/fdp-calculator"
import type { ScenarioChange, ScenarioResult } from "@/lib/utils/roster/fdp-calculator"
import { DEFAULT_FTL_LIMITS } from "@/types/entities/roster.types"
import type { DutyPeriod, FTLLimits } from "@/types/entities/roster.types"
import { SegmentedTabs, type SegmentedTab } from "@/components/ui/segmented-tabs"
import { ReadingPanel } from "@/components/ui/detail-form-panel"


const MODE_TABS: SegmentedTab<"add" | "swap">[] = [
  { value: "add", label: "Add a Duty" },
  { value: "swap", label: "Swap / Remove" },
]

interface QuickCheckPanelProps {
  dutyPeriods: DutyPeriod[]
  limits?: FTLLimits
  onScenarioResult?: (result: ScenarioResult | null) => void
}

/** Tomorrow's UTC date — the Quick Check's fields are UTC. Stepping the LOCAL
 *  date and then reading the UTC one gave today, east of UTC before 08:00. */
function tomorrow(): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().split("T")[0]
}

/** "Fri, 27 Nov" — the app's day; the check looks days ahead, never a year. */
function formatDateShort(dateStr: string): string {
  return formatDay(dateStr, { year: false })
}

const VIOLATION_TYPE_LABELS: Record<string, string> = {
  rest: "Rest",
  fdp: "FDP",
  duty14: "Duty 14d",
  duty28: "Duty 28d",
  flight28: "Flight 28d",
  flight365: "Flight 12m",
}

let nextChangeId = 1

/** "6:00" → 360. Anything unreadable counts as no flight time. */
function minutesOf(hmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hmm.trim())
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0
}

interface ChangeEntry {
  id: string
  type: "add" | "remove"
  date: string
  reportTime: string
  debriefTime: string
  /** H:MM. */
  flightTime: string
  sectors: string
  targetDutyId: string
}

function newAddEntry(): ChangeEntry {
  return {
    id: `c${nextChangeId++}`,
    type: "add",
    date: tomorrow(),
    reportTime: "06:00",
    debriefTime: "14:00",
    flightTime: "06:00",
    sectors: "2",
    targetDutyId: "",
  }
}

export function QuickCheckPanel({
  dutyPeriods,
  limits = DEFAULT_FTL_LIMITS,
  onScenarioResult,
}: QuickCheckPanelProps) {
  const [changes, setChanges] = useState<ChangeEntry[]>([newAddEntry()])
  const [result, setResult] = useState<ScenarioResult | null>(null)
  const [mode, setMode] = useState<"add" | "swap">("add")

  const futureDPs = useMemo(
    () => dutyPeriods.filter((dp) => dp.isFuture).sort((a, b) => a.date.localeCompare(b.date)),
    [dutyPeriods]
  )

  const addChange = useCallback(() => {
    setChanges((prev) => [...prev, newAddEntry()])
    setResult(null)
  }, [])

  const removeChange = useCallback((id: string) => {
    setChanges((prev) => prev.filter((c) => c.id !== id))
    setResult(null)
  }, [])

  const updateChange = useCallback((id: string, updates: Partial<ChangeEntry>) => {
    setChanges((prev) => prev.map((c) => c.id === id ? { ...c, ...updates } : c))
    setResult(null)
  }, [])

  const addSwap = useCallback((dpId: string, dpDate: string) => {
    const removeEntry: ChangeEntry = {
      id: `c${nextChangeId++}`,
      type: "remove",
      date: dpDate,
      reportTime: "",
      debriefTime: "",
      flightTime: "",
      sectors: "",
      targetDutyId: dpId,
    }
    const addEntry = newAddEntry()
    setChanges((prev) => [...prev, removeEntry, addEntry])
    setResult(null)
  }, [])

  const toggleRemoveDuty = useCallback((dpId: string, dpDate: string) => {
    setChanges((prev) => {
      const existing = prev.find((c) => c.type === "remove" && c.targetDutyId === dpId)
      if (existing) {
        return prev.filter((c) => c.id !== existing.id)
      }
      return [...prev, {
        id: `c${nextChangeId++}`,
        type: "remove" as const,
        date: dpDate,
        reportTime: "",
        debriefTime: "",
        flightTime: "",
        sectors: "",
        targetDutyId: dpId,
      }]
    })
    setResult(null)
  }, [])

  const timesOn = useCheckTimes()
  const handleCheck = useCallback(() => {
    const scenarioChanges: ScenarioChange[] = changes.map((c) => ({
      id: c.id,
      type: c.type,
      date: c.date,
      reportTime: c.type === "add" ? c.reportTime : undefined,
      debriefTime: c.type === "add" ? c.debriefTime : undefined,
      flightMinutes: c.type === "add" ? minutesOf(c.flightTime) : undefined,
      sectorCount: c.type === "add" ? (parseInt(c.sectors) || 1) : undefined,
      targetDutyId: c.type === "remove" ? c.targetDutyId : undefined,
    }))

    const res = simulateScenario(dutyPeriods, scenarioChanges, limits, timesOn)
    setResult(res)
    onScenarioResult?.(res)
  }, [changes, dutyPeriods, limits, timesOn, onScenarioResult])

  const handleReset = useCallback(() => {
    setChanges([newAddEntry()])
    setResult(null)
    onScenarioResult?.(null)
    setMode("add")
  }, [onScenarioResult])

  const removedDutyIds = useMemo(
    () => new Set(changes.filter((c) => c.type === "remove").map((c) => c.targetDutyId)),
    [changes]
  )

  const addEntries = changes.filter((c) => c.type === "add")
  const { timeFormat } = usePreferences().preferences.display
  // Hours as every other page writes them — the check answered "96.5h / 90h"
  // to a question the page behind it puts as 96:30/90:00.
  const span = (minutes: number) => formatMinutesDisplay(Math.round(minutes), timeFormat)

  return (
    // The same shell as every other detail form — one title (which rides the
    // header once scrolled away), one scroller, the chrome spacers. It used
    // to draw its own title bar with a "View Chart" button, which on a phone
    // did what Back does and on a tablet pointed at the chart beside it.
    <ReadingPanel title="Legality Check">
      <div className="space-y-4">
        {/* Mode selector — the app's segmented control, not two filled
            rectangles. And named for what each mode DOES to the roster: it
            said "Add Flight" here and again on the button below, which adds
            one more hypothetical duty in either mode. */}
        <SegmentedTabs
          tabs={MODE_TABS}
          value={mode}
          onChange={setMode}
        />

        {/* Swap mode: the duties ahead, a tap striking one off the roster */}
        {mode === "swap" && futureDPs.length > 0 && (
          <FormSection title="Tap a Duty to Remove It">
            <div className="max-h-[220px] overflow-y-auto overscroll-contain scrollbar-hide">
              {futureDPs.map((dp) => {
                const isRemoved = removedDutyIds.has(dp.id)
                return (
                  <div key={dp.id} className="row-divider flex items-center pr-2">
                    <button
                      type="button"
                      aria-pressed={isRemoved}
                      onClick={() => toggleRemoveDuty(dp.id, dp.date)}
                      className={cn(
                        "flex min-h-12 min-w-0 flex-1 items-center justify-between gap-3 px-4 text-left text-sm tabular-nums transition-colors active:bg-muted/50",
                        isRemoved ? "text-status-error line-through" : "text-foreground"
                      )}
                    >
                      <span className="font-medium">{formatDateShort(dp.date)}</span>
                      <span className={isRemoved ? undefined : "text-muted-foreground"}>
                        {dp.reportTime}–{dp.debriefTime}Z{dp.flightMinutes > 0 && ` · ${span(dp.flightMinutes)}`}
                      </span>
                    </button>
                    {isRemoved && (
                      <button
                        type="button"
                        onClick={() => addSwap(dp.id, dp.date)}
                        className="control-surface control-surface-inset flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                        title="Add a duty in its place"
                        aria-label="Add a duty in its place"
                      >
                        <ArrowLeftRight className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </FormSection>
        )}

        {mode === "swap" && futureDPs.length === 0 && (
          <p className="px-1 py-2 text-center text-xs text-muted-foreground">No scheduled duties ahead to swap.</p>
        )}

        {/* The duties to try, each a section of the app's own rows — the only
            form left drawing boxed fields of its own (Dec 2026). */}
        {addEntries.map((entry, i) => (
          <FormSection
            key={entry.id}
            title={addEntries.length > 1 ? `Duty ${i + 1}` : "Duty"}
            action={
              addEntries.length > 1 ? (
                <button
                  type="button"
                  aria-label={`Remove duty ${i + 1}`}
                  onClick={() => removeChange(entry.id)}
                  className="relative -my-1 text-muted-foreground transition-colors after:absolute after:-inset-3 after:content-[''] hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              ) : undefined
            }
          >
            <DateRow label="Date (UTC)" value={entry.date} onChange={(date) => updateChange(entry.id, { date })} />
            <TimeRow label="Report (UTC)" value={entry.reportTime} onChange={(reportTime) => updateChange(entry.id, { reportTime })} />
            <TimeRow label="Debrief (UTC)" value={entry.debriefTime} onChange={(debriefTime) => updateChange(entry.id, { debriefTime })} />
            <TimeRow label="Flight Time" duration value={entry.flightTime} shown={span(minutesOf(entry.flightTime))} onChange={(flightTime) => updateChange(entry.id, { flightTime })} />
            <SettingsRow
              label="Sectors"
              inputMode="numeric"
              value={entry.sectors}
              onChange={(v) => updateChange(entry.id, { sectors: v.replace(/\D/g, "").slice(0, 2) })}
              swipeToClear={false}
            />
          </FormSection>
        ))}

        {/* Action buttons */}
        <div className="flex gap-2">
          <Button onClick={addChange} variant="outline" className="h-11 flex-1">
            <Plus className="h-4 w-4" /> Another Duty
          </Button>
          <Button onClick={handleCheck} className="h-11 flex-1">
            Check Legality
          </Button>
        </div>

        {/* Results */}
        {result && (
          <div className="space-y-2">
            {/* Overall verdict */}
            <div role="status" className={cn(
              "rounded-xl py-3 text-center text-sm font-semibold",
              result.overallLegal
                ? "bg-status-valid/10 text-status-valid"
                : "bg-status-error/10 text-status-error"
            )}>
              {result.overallLegal ? "All Changes Legal" : "Not Legal"}
            </div>

            {/* Violations list with type labels */}
            {result.violations.length > 0 && (
              <div className="space-y-1">
                {result.violations.map((v, idx) => (
                  // The FDP page's finding row, the same colours and weight.
                  <div key={idx} className="flex min-h-9 items-center justify-between gap-3 rounded-md bg-status-error/10 px-3 py-1.5 text-xs text-status-error">
                    <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      {formatDateShort(v.date)} · {VIOLATION_TYPE_LABELS[v.type] ?? v.type}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {span(v.projected * 60)}/{span(v.limit * 60)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Summary of changes */}
            <div className="px-1 text-xs text-muted-foreground">
              {/* The DUTIES, not the dates they fall on: two tried on one day
                  read "1 added". */}
              {[
                addEntries.length > 0 && `${addEntries.length} ${addEntries.length === 1 ? "duty" : "duties"} added`,
                removedDutyIds.size > 0 && `${removedDutyIds.size} removed`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>

            <Button variant="outline" onClick={handleReset} className="h-11 w-full">
              Reset
            </Button>
          </div>
        )}
      </div>
    </ReadingPanel>
  )
}
