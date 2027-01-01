"use client"

/**
 * The Legality Check — crewing is on the phone: "can you report at five on
 * Saturday?" (`lib/utils/roster/legality-check.ts` does the reading).
 *
 * It asks for what is said on that call: the day, the report, how many
 * sectors, when you are back, and which duty it takes the place of. It used to
 * ask for a UTC date, a UTC report and a DEBRIEF, and answered "All Changes
 * Legal" or "Not Legal" — never the figures a pilot reads back: the FDP
 * against its maximum, the latest IN, the rest either side, how many days on.
 *
 * The clock is chosen once for the whole form (a report at 05:00 on Saturday
 * is Friday in UTC), and every time says what it is in the other one.
 */

import { useEffect, useMemo, useState } from "react"
import { CalendarPlus, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DateRow } from "@/components/ui/date-row"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { SegmentedTabs, type SegmentedTab } from "@/components/ui/segmented-tabs"
import { SelectRow } from "@/components/ui/settings-row"
import { TimeRow } from "@/components/ui/time-row"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { AddToRosterPanel } from "@/components/roster/add-to-roster-panel"
import { LegalityAnswer, type AnswerWords } from "@/components/roster/legality-answer"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useCheckTimes } from "@/hooks/use-check-times"
import { HOME_ZONE } from "@/lib/utils/home-clock"
import { formatDayAt } from "@/lib/utils/date"
import { dutyWindow } from "@/lib/utils/dashboard/duty-status"
import {
  checkLegality,
  estimatedFlightMinutes,
  type AskedDuty,
  type AskedKind,
  type LegalityResult,
} from "@/lib/utils/roster/legality-check"
import { dutyName, type DutyBlock } from "@/lib/utils/roster/duty-timeline"
import { formatInstant } from "@/lib/utils/tz-format"
import { formatMinutesDisplay, hhmmToMinutes } from "@/lib/utils/time"
import type { Currency, DutyPeriod } from "@/types/entities/roster.types"
import type { FlightLog } from "@/types/entities/flight.types"

const MIN = 60_000
const DAY = 86_400_000
const SGT_MS = 8 * 60 * MIN

type Frame = "sgt" | "utc"
const FRAMES: SegmentedTab<Frame>[] = [
  { value: "sgt", label: "SGT" },
  { value: "utc", label: "UTC" },
]
const FRAME_KEY = "ooo:legality-clock"

const KINDS: Array<{ value: AskedKind; label: string }> = [
  { value: "flight", label: "Flight" },
  { value: "standby", label: "Standby" },
  { value: "ground", label: "Ground" },
]
const SECTORS = Array.from({ length: 8 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))
const NONE = "none"

/** One duty being asked about. Its times are INSTANTS; the clock only shows them. */
interface Entry {
  id: string
  kind: AskedKind
  reportMs: number
  endMs: number
  sectors: number
  /** Null until the pilot says: worked out from the times. */
  flightMinutes: number | null
  insteadOf: string
  /** The pilot has chosen the day, so taking a duty's place does not move it. */
  dated: boolean
}

/** What the form held, for a pilot who goes to look at the chart and comes back. */
export interface LegalityDraft {
  entries: Entry[]
  checked: boolean
}

let nextId = 1

function newEntry(from: number): Entry {
  // 06:00 to 14:00 SGT the day after.
  const day = Math.floor((from + SGT_MS) / DAY) + 1
  const reportMs = day * DAY - SGT_MS + 6 * 60 * MIN
  return { id: `c${nextId++}`, kind: "flight", reportMs, endMs: reportMs + 8 * 60 * MIN, sectors: 2, flightMinutes: null, insteadOf: "", dated: false }
}

/** On standby with the phone ringing it is today they ask about: a report two hours on, to the half hour. */
function firstEntry(now: number, duties: readonly DutyPeriod[]): Entry {
  const onStandby = duties.some((dp) => {
    const w = dp.dutyKind === "standby" ? dutyWindow(dp) : null
    return !!w && w.startMs <= now && now < w.endMs
  })
  if (!onStandby) return newEntry(now)
  const reportMs = Math.ceil((now + 120 * MIN) / (30 * MIN)) * 30 * MIN
  return { ...newEntry(now), reportMs, endMs: reportMs + 8 * 60 * MIN, dated: true }
}

const offsetOf = (frame: Frame) => (frame === "sgt" ? SGT_MS : 0)
const ymdOf = (ms: number, frame: Frame) => new Date(ms + offsetOf(frame)).toISOString().slice(0, 10)
const clockOf = (ms: number, frame: Frame) => new Date(ms + offsetOf(frame)).toISOString().slice(11, 16)
const instantOf = (ymd: string, hhmm: string, frame: Frame) => Date.parse(`${ymd}T00:00:00Z`) + hhmmToMinutes(hhmm) * MIN - offsetOf(frame)
/** The first time after `after` the clock reads as it does at `ms`. */
const nextAfter = (after: number, ms: number) => {
  const gap = (((ms - after) % DAY) + DAY) % DAY
  return after + (gap === 0 ? DAY : gap)
}

function savedFrame(): Frame | null {
  try {
    const kept = localStorage.getItem(FRAME_KEY)
    return kept === "sgt" || kept === "utc" ? kept : null
  } catch {
    return null
  }
}

export function LegalityCheckPanel({
  dutyPeriods,
  held,
  flightsById,
  currencies,
  initial,
  onDraft,
  onResult,
  onAdded,
}: {
  dutyPeriods: DutyPeriod[]
  /** Home dates held by a standby with no hours. */
  held?: ReadonlySet<string>
  flightsById: ReadonlyMap<string, FlightLog>
  currencies: readonly Currency[]
  initial: LegalityDraft | null
  onDraft: (draft: LegalityDraft) => void
  onResult: (result: LegalityResult | null) => void
  /** The duty is on the roster: the question is closed. */
  onAdded: () => void
}) {
  const { display } = usePreferences().preferences
  const timesOn = useCheckTimes()
  const [openedAt] = useState(() => Date.now())
  // Chosen here before, else the display's own — read as it stands, not once
  // at mount: opened from a cold start the settings had not loaded yet, and
  // the form asked in UTC of a pilot who reads local time.
  const [chosen, setChosen] = useState<Frame | null>(savedFrame)
  const frame: Frame = chosen ?? (display.useZuluTime ? "utc" : "sgt")
  const [entries, setEntries] = useState<Entry[]>(() => initial?.entries ?? [firstEntry(openedAt, dutyPeriods)])
  // Asked for once, then kept up with every change: "and if I report at seven?"
  const [checked, setChecked] = useState(initial?.checked ?? false)
  /** Said yes: the same duty on its way to the roster. */
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    onDraft({ entries, checked })
  }, [entries, checked, onDraft])

  const chooseFrame = (next: Frame) => {
    setChosen(next)
    try {
      localStorage.setItem(FRAME_KEY, next)
    } catch {}
  }

  const clockIn = (ms: number, f: Frame) => formatInstant(ms, { ...display, useZuluTime: f === "utc", timeFormat: f === "utc" ? "24h" : display.timeFormat }, HOME_ZONE)
  const clock = (ms: number) => clockIn(ms, frame)
  const dayIn = (ms: number, f: Frame) => formatDayAt(ms, f === "utc" ? "UTC" : HOME_ZONE, { year: false })
  const span = (minutes: number) => formatMinutesDisplay(Math.round(minutes), display.timeFormat)
  const other: Frame = frame === "sgt" ? "utc" : "sgt"
  /** The time in the other clock, with its day where that is another day. */
  const alsoAt = (ms: number) =>
    `${clockIn(ms, other)}${other === "sgt" ? " SGT" : ""}${ymdOf(ms, other) === ymdOf(ms, frame) ? "" : ` · ${dayIn(ms, other)}`}`

  const asked = useMemo<AskedDuty[]>(
    () =>
      entries.map((e) => ({
        id: e.id,
        kind: e.kind,
        reportMs: e.reportMs,
        endMs: e.endMs,
        sectors: e.sectors,
        flightMinutes: e.kind === "flight" ? (e.flightMinutes ?? estimatedFlightMinutes(e, timesOn)) : 0,
        insteadOf: e.insteadOf || undefined,
      })),
    [entries, timesOn],
  )
  const roster = useMemo(
    () => checkLegality({ duties: dutyPeriods, asked: [], flightsById }).blocks.filter((b) => b.startMs > openedAt),
    [dutyPeriods, flightsById, openedAt],
  )
  const result = useMemo(
    () => (checked ? checkLegality({ duties: dutyPeriods, asked, flightsById, currencies, timesOn, held }) : null),
    [checked, dutyPeriods, asked, flightsById, currencies, timesOn, held],
  )
  useEffect(() => {
    if (result) onResult(result)
  }, [result, onResult])

  const change = (id: string, patch: Partial<Entry>) => setEntries((all) => all.map((e) => (e.id === id ? { ...e, ...patch } : e)))
  const moveReport = (e: Entry, reportMs: number) => {
    // A new day keeps both clocks; a new report keeps the end's.
    change(e.id, { reportMs, endMs: nextAfter(reportMs, e.endMs) })
  }
  const takePlace = (e: Entry, id: string) => {
    const duty = roster.find((b) => b.id === id)
    if (!duty) return change(e.id, { insteadOf: "" })
    if (e.dated) return change(e.id, { insteadOf: id })
    const reportMs = instantOf(ymdOf(duty.startMs, frame), clockOf(e.reportMs, frame), frame)
    change(e.id, { insteadOf: id, reportMs, endMs: nextAfter(reportMs, e.endMs) })
  }
  const reset = () => {
    setEntries([newEntry(openedAt)])
    setChecked(false)
    onResult(null)
  }

  const dutyLabel = (b: DutyBlock) => `${formatDayAt(b.startMs, frame === "utc" ? "UTC" : HOME_ZONE, { weekday: false, year: false })} · ${dutyName(b)}`

  const words: AnswerWords = {
    clock,
    day: (ms) => dayIn(ms, frame),
    sameDay: (a, b) => ymdOf(a, frame) === ymdOf(b, frame),
    span,
  }

  if (adding) {
    return (
      <AddToRosterPanel
        asked={asked}
        dutyPeriods={dutyPeriods}
        held={held}
        flightsById={flightsById}
        currencies={currencies}
        timesOn={timesOn}
        zone={frame === "sgt" ? "SGT" : "UTC"}
        offsetMs={offsetOf(frame)}
        words={words}
        onCancel={() => setAdding(false)}
        onAdded={() => {
          // With the form gone in the same step: it is keyed on the duties `reset` replaces.
          setAdding(false)
          reset()
          onAdded()
        }}
      />
    )
  }

  return (
    <ReadingPanel title="Legality Check">
      <div className="space-y-4">
        <SegmentedTabs tabs={FRAMES} value={frame} onChange={chooseFrame} />

        {entries.map((e, i) => {
          const taken = new Set(entries.filter((x) => x.id !== e.id).map((x) => x.insteadOf))
          const swaps = roster.filter((b) => !taken.has(b.id))
          return (
            <FormSection
              key={e.id}
              title={entries.length > 1 ? `Duty ${i + 1}` : "Duty"}
              action={
                entries.length > 1 ? (
                  <button
                    type="button"
                    aria-label={`Remove duty ${i + 1}`}
                    onClick={() => setEntries((all) => all.filter((x) => x.id !== e.id))}
                    className="relative -my-1 press-fade text-muted-foreground transition-colors after:absolute after:-inset-3 after:content-[''] hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : undefined
              }
            >
              <SelectRow label="Type" value={e.kind} options={KINDS} onValueChange={(kind) => change(e.id, { kind })} />
              <DateRow
                label="Date"
                value={ymdOf(e.reportMs, frame)}
                onChange={(ymd) => {
                  if (!ymd) return
                  const reportMs = instantOf(ymd, clockOf(e.reportMs, frame), frame)
                  change(e.id, { reportMs, endMs: nextAfter(reportMs, e.endMs), dated: true })
                }}
              />
              <TimeRow
                label={e.kind === "flight" ? "Report" : "From"}
                description={alsoAt(e.reportMs)}
                value={clockOf(e.reportMs, frame)}
                shown={clock(e.reportMs)}
                zone={frame === "sgt" ? "SGT" : "UTC"}
                onChange={(t) => t && moveReport(e, instantOf(ymdOf(e.reportMs, frame), t, frame))}
              />
              <TimeRow
                label={e.kind === "flight" ? "Last In" : "Until"}
                description={alsoAt(e.endMs)}
                value={clockOf(e.endMs, frame)}
                shown={clock(e.endMs)}
                zone={frame === "sgt" ? "SGT" : "UTC"}
                onChange={(t) => t && change(e.id, { endMs: nextAfter(e.reportMs, instantOf(ymdOf(e.reportMs, frame), t, frame)) })}
              />
              {e.kind === "flight" && (
                <>
                  <SelectRow label="Sectors" value={String(e.sectors)} options={SECTORS} onValueChange={(v) => change(e.id, { sectors: Number(v) })} />
                  <TimeRow
                    label="Flight Time"
                    description={e.flightMinutes === null ? "Estimated" : undefined}
                    duration
                    value={hmm(asked[i].flightMinutes)}
                    shown={span(asked[i].flightMinutes)}
                    onChange={(t) => change(e.id, { flightMinutes: t ? hhmmToMinutes(t) : null })}
                  />
                </>
              )}
              {roster.length > 0 && (
                <SelectRow
                  label="In Place Of"
                  value={e.insteadOf || NONE}
                  options={[{ value: NONE, label: "Nothing" }, ...swaps.map((b) => ({ value: b.id, label: dutyLabel(b) }))]}
                  onValueChange={(id) => takePlace(e, id === NONE ? "" : id)}
                />
              )}
            </FormSection>
          )
        })}

        <div className="flex gap-2">
          <Button
            onClick={() =>
              setEntries((all) => {
                const last = all[all.length - 1]
                return [...all, { ...newEntry(openedAt), kind: last.kind, reportMs: last.reportMs + DAY, endMs: last.endMs + DAY, sectors: last.sectors, dated: true }]
              })
            }
            variant="outline"
            className="h-11 flex-1"
          >
            <Plus className="h-4 w-4" /> Another Duty
          </Button>
          {checked ? (
            <Button onClick={reset} variant="outline" className="h-11 flex-1">
              Reset
            </Button>
          ) : (
            <Button onClick={() => setChecked(true)} className="h-11 flex-1">
              Check Legality
            </Button>
          )}
        </div>

        {result && (
          <>
            <LegalityAnswer result={result} scrollTo {...words} />
            {/* Said yes on the phone: it goes on as checked, not typed again. */}
            <ActionStack>
              <ActionRow label="Add to Roster" icon={<CalendarPlus aria-hidden />} primary={result.legal} onClick={() => setAdding(true)} />
            </ActionStack>
          </>
        )}
      </div>
    </ReadingPanel>
  )
}

const hmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
