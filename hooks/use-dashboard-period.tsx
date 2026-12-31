"use client"

import { wall } from "@/lib/utils/home-clock"
import { formatDay } from "@/lib/utils/date"
import { resolveSpan, spanShort, type CalendarSpan } from "@/lib/utils/calendar-period"
import * as React from "react"
import { useDayKey } from "@/hooks/use-day-key"

export type DashboardPreset = "7d" | "28d" | "1y" | "all"

export type DashboardPeriod =
  | { kind: "preset"; preset: DashboardPreset }
  /** A calendar month or year, by name: December stays December once January begins. */
  | { kind: "calendar"; span: CalendarSpan }
  | { kind: "custom"; from: string; to: string }

export interface ResolvedPeriod {
  period: DashboardPeriod
  fromIso: string
  toIso: string
  /** Human-friendly range text, e.g. "Apr 15 – Apr 21" or "All time". */
  rangeLabel: string
  /** Short tab label, e.g. "7d", "All", "Custom". */
  shortLabel: string
}

interface DashboardPeriodContextValue {
  period: DashboardPeriod
  resolved: ResolvedPeriod
  setPeriod: (period: DashboardPeriod) => void
  /** Whether the action-bar filter pills are expanded. */
  showFilter: boolean
  setShowFilter: (open: boolean) => void
  /** Whether the action-bar calendar popover is open. */
  showCalendar: boolean
  setShowCalendar: (open: boolean) => void
  /** Visible month in the calendar picker (lifted so the action bar can
   *  render the "MMM YY" label beside the calendar icon). */
  selectedMonth: { year: number; month: number }
  setSelectedMonth: (m: { year: number; month: number }) => void
  /** Calendar view — day grid (default) or month/year picker, toggled by
   *  tapping the "MMM YY" label in the action bar. */
  monthYearView: boolean
  setMonthYearView: (open: boolean) => void
}

const DashboardPeriodContext = React.createContext<DashboardPeriodContextValue | null>(null)

const PRESET_CONFIG: Record<DashboardPreset, { short: string; days: number | "all" }> = {
  "7d": { short: "7d", days: 7 },
  "28d": { short: "28d", days: 28 },
  "1y": { short: "1y", days: 365 },
  "all": { short: "All", days: "all" },
}

/** Far-back fromIso used for the "all" preset. Earlier than any plausible
 *  logbook entry; the aggregator filters on string comparison so any prefix
 *  before real flight dates is fine. */
const ALL_TIME_FROM_ISO = "1970-01-01"

/**
 * Today, in UTC: what a flight is dated in, and so what a period runs to and
 * is counted back from. Counted from the phone's own date, "28 days" in
 * Singapore was a day short of flying every morning until 0800.
 */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

const isoDaysAgo = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)

/** "16 Oct – 6 Nov", with the years once they differ. */
function formatRangeLabel(fromIso: string, toIso: string): string {
  const year = fromIso.slice(0, 4) !== toIso.slice(0, 4)
  return `${formatDay(fromIso, { weekday: false, year })} – ${formatDay(toIso, { weekday: false, year })}`
}

export function resolvePeriod(period: DashboardPeriod): ResolvedPeriod {
  if (period.kind === "preset") {
    const cfg = PRESET_CONFIG[period.preset]
    const toIso = todayIso()
    if (cfg.days === "all") {
      return {
        period,
        fromIso: ALL_TIME_FROM_ISO,
        toIso,
        rangeLabel: "All time",
        shortLabel: cfg.short,
      }
    }
    const fromIso = isoDaysAgo(cfg.days - 1)
    return {
      period,
      fromIso,
      toIso,
      rangeLabel: formatRangeLabel(fromIso, toIso),
      shortLabel: cfg.short,
    }
  }
  if (period.kind === "calendar") {
    const { fromIso, toIso, label } = resolveSpan(period.span, todayIso())
    return { period, fromIso, toIso, rangeLabel: label, shortLabel: spanShort(period.span) }
  }
  return {
    period,
    fromIso: period.from,
    toIso: period.to,
    rangeLabel: formatRangeLabel(period.from, period.to),
    shortLabel: "Custom",
  }
}

function thisMonth(): { year: number; month: number } {
  const d = wall(Date.now(), false)
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() }
}

export function DashboardPeriodProvider({
  children,
  defaultPeriod,
}: {
  children: React.ReactNode
  defaultPeriod?: DashboardPeriod
}) {
  const [period, setPeriod] = React.useState<DashboardPeriod>(
    defaultPeriod ?? { kind: "preset", preset: "28d" },
  )
  const [showFilter, setShowFilterRaw] = React.useState(false)
  const [showCalendar, setShowCalendarRaw] = React.useState(false)
  const [selectedMonth, setSelectedMonth] = React.useState(thisMonth)
  const [monthYearView, setMonthYearView] = React.useState(false)

  // Mutual exclusion: opening one panel closes the other so the action bar
  // never shows both filter pills and the "MMM YY" label at once.
  const setShowFilter = React.useCallback((open: boolean) => {
    setShowFilterRaw(open)
    if (open) setShowCalendarRaw(false)
  }, [])
  const setShowCalendar = React.useCallback((open: boolean) => {
    setShowCalendarRaw(open)
    if (open) setShowFilterRaw(false)
    if (!open) setMonthYearView(false)
  }, [])

  // A preset is relative to TODAY: re-resolve when the date turns, or the
  // window stops rolling on a dashboard left open overnight.
  const dayKey = useDayKey()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- dayKey is the "now" input
  const resolved = React.useMemo(() => resolvePeriod(period), [period, dayKey])

  const value = React.useMemo<DashboardPeriodContextValue>(
    () => ({
      period,
      resolved,
      setPeriod,
      showFilter,
      setShowFilter,
      showCalendar,
      setShowCalendar,
      selectedMonth,
      setSelectedMonth,
      monthYearView,
      setMonthYearView,
    }),
    [period, resolved, showFilter, setShowFilter, showCalendar, setShowCalendar, selectedMonth, monthYearView],
  )

  return (
    <DashboardPeriodContext.Provider value={value}>
      {children}
    </DashboardPeriodContext.Provider>
  )
}

export function useDashboardPeriod(): DashboardPeriodContextValue {
  const ctx = React.useContext(DashboardPeriodContext)
  if (!ctx) {
    throw new Error("useDashboardPeriod must be used within DashboardPeriodProvider")
  }
  return ctx
}

export const PERIOD_PRESETS: ReadonlyArray<{ value: DashboardPreset; label: string }> = [
  { value: "7d", label: "7d" },
  { value: "28d", label: "28d" },
  { value: "1y", label: "1y" },
  { value: "all", label: "All" },
]
