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
import { AlertTriangle, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DateRow } from "@/components/ui/date-row"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { SegmentedTabs, type SegmentedTab } from "@/components/ui/segmented-tabs"
import { ReadOnlyRow, SelectRow } from "@/components/ui/settings-row"
import { TimeRow } from "@/components/ui/time-row"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useCheckTimes } from "@/hooks/use-check-times"
import { cn } from "@/lib/utils"
import { formatDayAt } from "@/lib/utils/date"
import { restMinimumText } from "@/lib/utils/dashboard/duty-status"
import {
  checkLegality,
  dutyName,
  estimatedFlightMinutes,
  type AskedDuty,
  type AskedKind,
  type AskedResult,
  type LegalityProblem,
  type LegalityResult,
} from "@/lib/utils/roster/legality-check"
import { MAX_CONSECUTIVE_WORK_DAYS } from "@/lib/utils/roster/days-off"
import type { DutyBlock } from "@/lib/utils/roster/duty-timeline"
import { formatInstant } from "@/lib/utils/tz-format"
import { formatMinutesDisplay, hhmmToMinutes } from "@/lib/utils/time"
import type { Currency, DutyPeriod } from "@/types/entities/roster.types"
import type { FlightLog } from "@/types/entities/flight.types"

const MIN = 60_000
const DAY = 86_400_000
const SGT_MS = 8 * 60 * MIN
const SGT_ZONE = "Asia/Singapore"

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

const offsetOf = (frame: Frame) => (frame === "sgt" ? SGT_MS : 0)
const ymdOf = (ms: number, frame: Frame) => new Date(ms + offsetOf(frame)).toISOString().slice(0, 10)
const clockOf = (ms: number, frame: Frame) => new Date(ms + offsetOf(frame)).toISOString().slice(11, 16)
const instantOf = (ymd: string, hhmm: string, frame: Frame) => Date.parse(`${ymd}T00:00:00Z`) + hhmmToMinutes(hhmm) * MIN - offsetOf(frame)
/** The first time after `after` the clock reads as it does at `ms`. */
const nextAfter = (after: number, ms: number) => {
  const gap = (((ms - after) % DAY) + DAY) % DAY
  return after + (gap === 0 ? DAY : gap)
}

function savedFrame(zulu: boolean): Frame {
  try {
    const kept = localStorage.getItem(FRAME_KEY)
    if (kept === "sgt" || kept === "utc") return kept
  } catch {}
  return zulu ? "utc" : "sgt"
}

export function LegalityCheckPanel({
  dutyPeriods,
  flightsById,
  currencies,
  initial,
  onDraft,
  onResult,
}: {
  dutyPeriods: DutyPeriod[]
  flightsById: ReadonlyMap<string, FlightLog>
  currencies: readonly Currency[]
  initial: LegalityDraft | null
  onDraft: (draft: LegalityDraft) => void
  onResult: (result: LegalityResult | null) => void
}) {
  const { display } = usePreferences().preferences
  const timesOn = useCheckTimes()
  const [openedAt] = useState(() => Date.now())
  const [frame, setFrame] = useState<Frame>(() => savedFrame(display.useZuluTime))
  const [entries, setEntries] = useState<Entry[]>(() => initial?.entries ?? [newEntry(openedAt)])
  // Asked for once, then kept up with every change: "and if I report at seven?"
  const [checked, setChecked] = useState(initial?.checked ?? false)

  useEffect(() => {
    onDraft({ entries, checked })
  }, [entries, checked, onDraft])

  const chooseFrame = (next: Frame) => {
    setFrame(next)
    try {
      localStorage.setItem(FRAME_KEY, next)
    } catch {}
  }

  const clockIn = (ms: number, f: Frame) => formatInstant(ms, { ...display, useZuluTime: f === "utc", timeFormat: f === "utc" ? "24h" : display.timeFormat }, SGT_ZONE)
  const clock = (ms: number) => clockIn(ms, frame)
  const dayIn = (ms: number, f: Frame) => formatDayAt(ms, f === "utc" ? "UTC" : SGT_ZONE, { year: false })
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
    () => (checked ? checkLegality({ duties: dutyPeriods, asked, flightsById, currencies, timesOn }) : null),
    [checked, dutyPeriods, asked, flightsById, currencies, timesOn],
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

  const dutyLabel = (b: DutyBlock) => `${formatDayAt(b.startMs, frame === "utc" ? "UTC" : SGT_ZONE, { weekday: false, year: false })} · ${dutyName(b)}`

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
                    className="relative -my-1 text-muted-foreground transition-colors after:absolute after:-inset-3 after:content-[''] hover:text-destructive"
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
          <Answer
            result={result}
            clock={clock}
            day={(ms) => dayIn(ms, frame)}
            sameDay={(a, b) => ymdOf(a, frame) === ymdOf(b, frame)}
            span={span}
          />
        )}
      </div>
    </ReadingPanel>
  )
}

const hmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`

interface Words {
  clock: (ms: number) => string
  day: (ms: number) => string
  sameDay: (a: number, b: number) => boolean
  span: (minutes: number) => string
}

function Answer({ result, ...words }: Words & { result: LegalityResult }) {
  const cautions = result.problems.filter((p) => p.severity === "caution").length
  return (
    <div
      className="scroll-mt-[calc(var(--chrome-top)+1rem)] space-y-4"
      // The answer is under the form on a phone; it comes up as it is asked for.
      ref={bringIntoView}
    >
      <div className="space-y-1">
        <div
          role="status"
          className={cn(
            "rounded-xl py-3 text-center text-sm font-semibold",
            !result.legal ? "bg-status-error/10 text-status-error" : cautions > 0 ? "bg-status-warning/10 text-status-warning" : "bg-status-valid/10 text-status-valid",
          )}
        >
          {result.legal ? "Legal" : "Not Legal"}
        </div>
        {result.problems.map((p) => (
          <ProblemRow key={p.key} problem={p} {...words} />
        ))}
      </div>

      {result.duties.map((d, i) => (
        <DutyFigures key={d.id} title={result.duties.length > 1 ? `Duty ${i + 1}` : "This Duty"} duty={d} {...words} />
      ))}

      {result.tightest && (
        <FormSection title="Closest Limit">
          <ReadOnlyRow label={result.tightest.label} value={`${words.span(result.tightest.used)}/${words.span(result.tightest.limit)} · ${words.day(result.tightest.atMs)}`} over={result.tightest.used > result.tightest.limit} />
        </FormSection>
      )}
    </div>
  )
}

/** Once, as the answer appears — a later change is read where the pilot is. */
function bringIntoView(el: HTMLDivElement | null) {
  if (!el) return
  requestAnimationFrame(() => el.scrollIntoView({ block: "nearest", behavior: "smooth" }))
}

/** The FDP page's finding row: what, how much, where it is written. */
function ProblemRow({ problem: p, clock, day, span }: Words & { problem: LegalityProblem }) {
  return (
    <div
      className={cn(
        "flex min-h-9 items-center justify-between gap-3 rounded-md px-3 py-1.5 text-xs",
        p.severity === "violation" ? "bg-status-error/10 text-status-error" : "bg-status-warning/10 text-status-warning",
      )}
    >
      <span className="flex min-w-0 items-start gap-1.5 font-semibold">
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="tabular-nums">
          {day(p.atMs)} · {p.text}
          {p.legalFromMs !== undefined && <span className="block font-medium">Enough from {clock(p.legalFromMs)}, {day(p.legalFromMs)}</span>}
        </span>
      </span>
      <span className="shrink-0 text-right tabular-nums">
        {p.used !== undefined && p.limit !== undefined && <span className="block">{span(p.used)}/{span(p.limit)}</span>}
        {p.source && <span className="block opacity-80">{p.source}</span>}
      </span>
    </div>
  )
}

/** What a pilot reads back to crewing. */
function DutyFigures({ title, duty: { block, rest, next, daysOn }, clock, day, sameDay, span }: Words & { title: string; duty: AskedResult }) {
  const restText = (r: NonNullable<AskedResult["rest"]>) =>
    `${span(Math.max(0, r.minutes))} · Min ${r.requiredMinutes !== null ? restMinimumText({ requiredMinutes: r.requiredMinutes, minimumMinutes: r.minimumMinutes, withNight: r.withNight ?? false }, span) : "—"}`
  return (
    <FormSection title={title}>
      {block.maxFdpMinutes > 0 && (
        <>
          <ReadOnlyRow label="FDP" value={`${span(block.fdpMinutes)}/${span(block.maxFdpMinutes)}`} over={block.fdpMinutes > block.maxFdpMinutes} />
          {block.fdpLimitMs !== null && <ReadOnlyRow label="Latest In" value={`${clock(block.fdpLimitMs)}${sameDay(block.fdpLimitMs, block.startMs) ? "" : ` · ${day(block.fdpLimitMs)}`}`} />}
        </>
      )}
      {rest && <ReadOnlyRow label="Rest Before" value={restText(rest)} over={rest.compliant === false} />}
      {next?.restBefore && <ReadOnlyRow label={`Rest to ${dutyName(next)}`} value={restText(next.restBefore)} over={next.restBefore.compliant === false} />}
      <ReadOnlyRow label="Days On in a Row" value={`${daysOn} · Max ${MAX_CONSECUTIVE_WORK_DAYS}`} over={daysOn > MAX_CONSECUTIVE_WORK_DAYS} />
    </FormSection>
  )
}
