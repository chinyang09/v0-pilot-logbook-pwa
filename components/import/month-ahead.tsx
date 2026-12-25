"use client"

/**
 * The months the roster holds ahead, as a pilot reads a new one
 * (`lib/utils/roster/month-ahead.ts`), and anything wrong with them — the same
 * findings the FDP page lists, where a tap goes.
 */

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { AlertTriangle, ChevronRight } from "lucide-react"
import { FormSection } from "@/components/ui/form-section"
import { ReadOnlyRow } from "@/components/ui/settings-row"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useCurrencies, usePersonnel, useScheduleEntries } from "@/hooks/data"
import { useAirportsByIcao } from "@/hooks/data/use-airports-by-icao"
import { useDeckFlights } from "@/hooks/data/use-flights"
import { useFDPData } from "@/hooks/data/use-fdp-data"
import { placeName } from "@/lib/airports/place-name"
import { ensureAirportDatabase } from "@/lib/db"
import { cn } from "@/lib/utils"
import { MONTHS } from "@/lib/utils/calendar-period"
import { formatDay, formatDayAt } from "@/lib/utils/date"
import { currencyLapses, type CurrencyLapse } from "@/lib/utils/roster/currency-lapses"
import { buildDutyTimeline } from "@/lib/utils/roster/duty-timeline"
import { homeMonthOf, monthsAhead, type MonthAhead as Month } from "@/lib/utils/roster/month-ahead"
import { rosterFindings, type RosterFinding } from "@/lib/utils/roster/roster-findings"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { formatInstant } from "@/lib/utils/tz-format"

const HOME_ZONE = "Asia/Singapore"
const short = { weekday: false, year: false } as const
/** A name, a place or a date wraps whole. */
const whole = (text: string) => text.replace(/ /g, "\u00a0")
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function MonthAhead() {
  const { display } = usePreferences().preferences
  const { flights, isLoading } = useDeckFlights()
  const { scheduleEntries } = useScheduleEntries()
  const { personnel } = usePersonnel()
  const { currencies } = useCurrencies()
  const { allDutyPeriods, heldDates, forecast, failed } = useFDPData()
  const [now] = useState(() => Date.now())

  const blocks = useMemo(() => buildDutyTimeline(allDutyPeriods, new Map(flights.map((f) => [f.id, f]))), [allDutyPeriods, flights])
  const months = useMemo(
    () => (isLoading ? [] : monthsAhead({ flights, entries: scheduleEntries, blocks, personnel, nowMs: now }).slice(0, 3)),
    [isLoading, flights, scheduleEntries, blocks, personnel, now],
  )
  const findings = useMemo(
    () =>
      rosterFindings({ blocks, held: heldDates, exceedances: forecast.exceedances, currencies, nowMs: now, duration: (m) => formatMinutesDisplay(m, display?.timeFormat) }).filter(
        (f) => f.atMs >= now,
      ),
    [blocks, heldDates, forecast, currencies, now, display?.timeFormat],
  )
  const places = useMemo(() => [...new Set(months.flatMap((m) => [...m.newPlaces, ...m.layovers.map((l) => l.at)]))], [months])
  const airports = useAirportsByIcao(places)
  useEffect(() => {
    if (places.length > 0) void ensureAirportDatabase().catch(() => {})
  }, [places.length])
  const placeOf = (code: string) => {
    const a = airports.get(code)
    return placeName(code, a?.city, a?.name)
  }

  return months.map((m) => (
    <MonthSection
      key={m.month}
      month={m}
      findings={findings.filter((f) => homeMonthOf(f.atMs) === m.month)}
      // One already among the findings is said there.
      lapses={currencyLapses(currencies).filter((l) => l.expiryDate.slice(0, 7) === m.month && l.lapseMs > now && !findings.some((f) => f.key === `cur-${l.id}`))}
      failed={failed}
      placeOf={placeOf}
    />
  ))
}

/** The first few names; a first month at a company was fourteen lines of them. */
const someOf = (names: string[]) => (names.length > 5 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : names.join(", "))

function MonthSection({ month: m, findings, lapses, failed, placeOf }: { month: Month; findings: RosterFinding[]; lapses: CurrencyLapse[]; failed: boolean; placeOf: (code: string) => string }) {
  const { display } = usePreferences().preferences
  const duration = (min: number) => formatMinutesDisplay(Math.round(min), display?.timeFormat)
  const name = MONTHS[Number(m.month.slice(5)) - 1]
  const day = (ymd: string) => whole(formatDay(ymd, short))
  const t = m.tightest
  return (
    <FormSection title={m.rest ? `Rest of ${name}` : `${name} Roster`}>
      <ReadOnlyRow label="Flying" value={m.sectors > 0 ? `${plural(m.sectors, "sector")} · ${duration(m.blockMinutes)} block` : "None"} />
      <ReadOnlyRow label="Days Off" value={[String(m.daysOff), m.leave > 0 && `${m.leave} leave`, m.standbys > 0 && plural(m.standbys, "standby", "standbys"), m.backups > 0 && `${m.backups} backup`, m.available > 0 && `${m.available} available`].filter(Boolean).join(" · ")} />
      {m.layovers.length > 0 && <ReadOnlyRow label={m.layovers.length === 1 ? "Layover" : "Layovers"} value={m.layovers.map((l) => whole(`${placeOf(l.at)} ${formatDay(l.day, short)}`)).join(", ")} />}
      {m.early && (
        <ReadOnlyRow
          label={m.early.count === 1 ? "Early Report" : "Early Reports"}
          value={`${m.early.count === 1 ? "" : `${m.early.count} · earliest `}${formatInstant(m.early.earliestMs, { ...display, useZuluTime: false }, HOME_ZONE)}, ${whole(formatDayAt(m.early.earliestMs, HOME_ZONE, short))}`}
        />
      )}
      {m.overnight.length > 0 && <ReadOnlyRow label="Overnight" value={m.overnight.map(day).join(", ")} />}
      {m.newPlaces.length > 0 && <ReadOnlyRow label="First Time To" value={m.newPlaces.map((c) => whole(placeOf(c))).join(", ")} />}
      {m.newCrew.length > 0 && <ReadOnlyRow label="First Time With" value={someOf(m.newCrew.map(whole))} />}
      {t && <ReadOnlyRow label="Closest Limit" value={`${t.limit.label} ${duration(t.limit.usedMinutes)}/${duration(t.limit.limitMinutes)} · ${whole(formatDayAt(t.atMs, HOME_ZONE, short))}`} over={t.limit.state === "fail"} />}
      {lapses.map((l) => (
        <ReadOnlyRow key={l.id} label="Last Valid Day" value={`${l.name} · ${day(l.expiryDate)}`} />
      ))}
      {failed ? (
        <ReadOnlyRow label="Legality" value="Unavailable, check manually" />
      ) : findings.length === 0 ? (
        <ReadOnlyRow label="Legality" value="Nothing found" />
      ) : (
        findings.map((f) => (
          <Link key={f.key} href="/fdp" scroll={false} className="row-divider flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-secondary/50 active:bg-secondary/50">
            <AlertTriangle className={cn("h-4 w-4 shrink-0", f.severity === "violation" ? "text-status-error" : "text-status-warning")} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className={cn("block font-medium tabular-nums", f.severity === "violation" ? "text-status-error" : "text-status-warning")}>
                {formatDayAt(f.atMs, HOME_ZONE, short)} · {f.text}
              </span>
              {f.source && <span className="block text-xs text-muted-foreground">{f.source}</span>}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        ))
      )}
    </FormSection>
  )
}
