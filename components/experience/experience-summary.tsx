"use client"

/**
 * The SUMMARY's blocks: what the period came to, what waits for a captain's
 * signature, the period's flights, then every figure twice, in the period and
 * in all (31 Dec 2026, the owner: "Summary and experience seem to be an
 * overlap" — they were two pages with the same sections, one with a total).
 * Then the years, and the hours from before this logbook.
 *
 * Every category is named by the pilot's logbook rules (`TIME_CATEGORIES`),
 * and one that holds nothing is not shown. The rows are those of the TOTAL, so
 * the page keeps its shape from one period to the next.
 */

import { useMemo } from "react"
import { useRouter } from "next/navigation"
import { Plus, Share } from "lucide-react"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { Button } from "@/components/ui/button"
import { FormSection } from "@/components/ui/form-section"
import { PeriodFlights } from "@/components/dashboard/period-flights"
import { PeriodSummary } from "@/components/dashboard/period-summary"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useDashboardPeriod } from "@/hooks/use-dashboard-period"
import type { FlightLog } from "@/types/entities/flight.types"
import type { EngineClass } from "@/lib/utils/dashboard-aggregate"
import { isOperatedFlight } from "@/lib/utils/entry-type"
import { isFlownFlight } from "@/lib/utils/flight-calculations"
import { plural } from "@/lib/utils/string"
import { formatDay } from "@/lib/utils/date"
import type { BroughtForward, Experience } from "@/lib/utils/experience"
import { TIME_CATEGORIES, categoryLabel, timeCategory } from "@/lib/utils/logbook-rules"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { FigureRow, FigureSection, PlainRow } from "./figures"

export const typeKey = (type: string) => `type:${type}`
export const yearKey = (year: string) => `year:${year}`
export const beforeKey = (id: string) => `before:${id}`
export const UNSIGNED_KEY = "unsigned"

const ENGINE: Record<EngineClass, string> = { se: "Single-Engine", me: "Multi-Engine", jet: "Jet" }

export function ExperienceSummary({
  experience,
  flights,
  before,
  selectedId,
  onSelect,
  onAddBefore,
  onShare,
}: {
  experience: Experience
  /** The whole logbook, newest first. */
  flights: readonly FlightLog[]
  before: readonly BroughtForward[]
  /** Lit only where the panel beside the list shows it. */
  selectedId: string | null
  onSelect: (key: string) => void
  onAddBefore: () => void
  onShare: () => void
}) {
  const router = useRouter()
  const { resolved } = useDashboardPeriod()
  const { preferences } = usePreferences()
  const { authority } = preferences.logging
  const hours = (min: number) => formatMinutesDisplay(min, preferences.display.timeFormat)
  const { total, period, supervised } = experience
  // All time beside itself says nothing: its other column is the last year.
  const all = !resolved.columnLabel
  const columns = [all ? "12 Months" : resolved.columnLabel, "Total"] as const
  const { fromIso, toIso } = resolved
  const flown = useMemo(
    () => (all ? [] : flights.filter((f) => f.date >= fromIso && f.date <= toIso && isOperatedFlight(f) && isFlownFlight(f))),
    [all, flights, fromIso, toIso],
  )
  const broughtMin = experience.before.hours.block

  const functions = TIME_CATEGORIES.filter((c) => c.kind === "function" && total.hours[c.field] > 0)
  const conditions = TIME_CATEGORIES.filter((c) => c.kind === "condition" && total.hours[c.field] > 0)
  const counts = (
    [
      ["Day Takeoffs", "dayTakeoffs", ""],
      ["Night Takeoffs", "nightTakeoffs", ""],
      ["Day Landings", "dayLandings", ""],
      ["Night Landings", "nightLandings", ""],
      ["Autolands", "autolands", experience.lastAutoland ? `Last ${formatDay(experience.lastAutoland, { weekday: false })}` : ""],
    ] as const
  ).filter(([, key]) => total.counts[key] > 0)
  const picus = timeCategory("picusTime")
  const picusName = categoryLabel(picus, authority).label
  // CAAS enters certified PIC U/S in the P1 column (Appendix B, Case B): the
  // figure its form asks for is the two together.
  const p1WithCertified = authority === "CAAS" && supervised.certified > 0 ? total.hours.picTime + supervised.certified : 0

  return (
    <div className="flex flex-col gap-6">
      <PeriodSummary experience={experience} />

      {supervised.unsigned > 0 && (
        <FormSection>
          <PlainRow
            label={`${picusName} Not Signed Yet`}
            sub={plural(supervised.groups.reduce((n, g) => n + g.flights.length, 0), "sector")}
            value={hours(supervised.unsigned)}
            onOpen={() => onSelect(UNSIGNED_KEY)}
            selected={selectedId === UNSIGNED_KEY}
          />
        </FormSection>
      )}

      {!all && <PeriodFlights flights={flown} />}

      {functions.length > 0 && (
        <FigureSection title="Flown As" columns={columns}>
          {functions.map((c) => (
            <FigureRow
              key={c.field}
              label={categoryLabel(c, authority).label}
              sub={c === picus && supervised.certified > 0 ? `${hours(supervised.certified)} signed` : undefined}
              period={hours(period.hours[c.field])}
              total={hours(total.hours[c.field])}
            />
          ))}
          {p1WithCertified > 0 && <FigureRow label="P1 + Signed PIC U/S" total={hours(p1WithCertified)} />}
        </FigureSection>
      )}

      {(conditions.length > 0 || total.hours.sim > 0) && (
        <FigureSection title="Conditions" columns={columns}>
          {conditions.map((c) => (
            <FigureRow key={c.field} label={categoryLabel(c, authority).label} period={hours(period.hours[c.field])} total={hours(total.hours[c.field])} />
          ))}
          {total.hours.sim > 0 && <FigureRow label="Simulator" period={hours(period.hours.sim)} total={hours(total.hours.sim)} />}
        </FigureSection>
      )}

      {counts.length > 0 && (
        <FigureSection title="Takeoffs & Landings" columns={columns}>
          {counts.map(([label, key, sub]) => (
            <FigureRow key={key} label={label} sub={sub || undefined} period={String(period.counts[key])} total={String(total.counts[key])} />
          ))}
        </FigureSection>
      )}

      {/* What the pilot has been logging leg by leg and never saw again: a
          simulator check asks what was flown and when. Each opens its flights. */}
      {experience.approaches.length > 0 && (
        <FigureSection title="Approaches" columns={columns} opens>
          {experience.approaches.map((a) => (
            <FigureRow
              key={a.type}
              label={a.type}
              sub={`Last ${formatDay(a.last, { weekday: false })}`}
              period={String(a.period)}
              total={String(a.total)}
              onOpen={() => router.push(`/logbook?q=${encodeURIComponent(a.type)}`)}
            />
          ))}
        </FigureSection>
      )}

      {experience.types.length > 0 && (
        <FigureSection title="Types" columns={columns} opens>
          {experience.types.map((t) => (
            <FigureRow
              key={t.type}
              label={t.type}
              sub={t.last ? `Last ${formatDay(t.last, { weekday: false })}` : undefined}
              period={hours(t.periodBlock)}
              total={hours(t.hours.block)}
              onOpen={() => onSelect(typeKey(t.type))}
              selected={selectedId === typeKey(t.type)}
            />
          ))}
        </FigureSection>
      )}

      {/* A split only where there is one: an airline pilot flies one class. */}
      {experience.engines.length > 1 && (
        <FigureSection title="Engines" columns={columns}>
          {experience.engines.map((e) => (
            <FigureRow key={e.engine} label={ENGINE[e.engine]} period={hours(e.period)} total={hours(e.total)} />
          ))}
        </FigureSection>
      )}

      {/* The calendar's own totals: what a form asks year by year, and a month
          to hold against the company's. */}
      {experience.years.length > 0 && (
        <FigureSection title={broughtMin > 0 ? "Logbook Years" : "Years"} columns={["Sectors", "Block"]} opens>
          {experience.years.map((y) => (
            <FigureRow
              key={y.span}
              label={y.span}
              period={String(y.sectors)}
              total={hours(y.block)}
              onOpen={() => onSelect(yearKey(y.span))}
              selected={selectedId === yearKey(y.span)}
            />
          ))}
        </FigureSection>
      )}

      <FormSection title="Before This Logbook">
        {before.map((b) => (
          <PlainRow
            key={b.id}
            label={b.type || "All Types"}
            sub={b.until ? `Up to ${formatDay(b.until, { weekday: false })}` : undefined}
            value={hours(b.hours.block ?? 0)}
            onOpen={() => onSelect(beforeKey(b.id))}
            selected={selectedId === beforeKey(b.id)}
          />
        ))}
        <div className="flex items-center justify-center py-1.5">
          <Button variant="ghost" size="sm" className="h-9 px-3 text-xs text-primary" onClick={onAddBefore}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add Hours
          </Button>
        </div>
      </FormSection>

      {(total.hours.block > 0 || total.hours.sim > 0) && (
        <ActionStack>
          <ActionRow label="Share Experience" icon={<Share aria-hidden />} onClick={onShare} />
        </ActionStack>
      )}
    </div>
  )
}
