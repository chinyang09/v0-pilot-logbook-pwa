"use client"

/**
 * The Experience page's blocks, top to bottom in the order a form asks: the
 * total, how recent it is, what it was flown as and in, takeoffs and landings,
 * the types — then the two things the pilot has to DO something about: PIC
 * under supervision nobody has signed for, and the hours from before this
 * logbook.
 *
 * Written the way the app already writes these: the hero figure is the
 * Summary's, the rows are a grouped list's. Every category is named by the
 * pilot's logbook rules (`TIME_CATEGORIES`), and one that holds nothing is
 * not shown.
 */

import { useRouter } from "next/navigation"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { FormSection } from "@/components/ui/form-section"
import { usePreferences } from "@/components/providers/preferences-provider"
import { formatDay } from "@/lib/utils/date"
import { landingsOf, type BroughtForward, type Experience } from "@/lib/utils/experience"
import { TIME_CATEGORIES, categoryLabel, timeCategory } from "@/lib/utils/logbook-rules"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { FigureRow, FigureSection, PlainRow } from "./figures"

export const typeKey = (type: string) => `type:${type}`
export const yearKey = (year: string) => `year:${year}`
export const beforeKey = (id: string) => `before:${id}`
export const UNSIGNED_KEY = "unsigned"

export function ExperienceSummary({
  experience,
  before,
  today,
  selectedId,
  onSelect,
  onAddBefore,
}: {
  experience: Experience
  before: readonly BroughtForward[]
  /** UTC day the figures run to. */
  today: string
  /** Lit only where the panel beside the list shows it. */
  selectedId: string | null
  onSelect: (key: string) => void
  onAddBefore: () => void
}) {
  const router = useRouter()
  const { preferences } = usePreferences()
  const { authority } = preferences.logging
  const hours = (min: number) => formatMinutesDisplay(min, preferences.display.timeFormat)
  const { total, year, logged, supervised } = experience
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
    <div className="flex flex-col gap-4">
      <section className="@container rounded-xl border border-border bg-card p-4" aria-label="Total time">
        <p className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">To {formatDay(today, { weekday: false })}</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[2.75rem] font-semibold leading-[0.9] @[24rem]:text-[3.25rem] tracking-tight text-foreground">{hours(total.hours.block)}</span>
            <span className="text-sm font-medium text-muted-foreground">total</span>
          </div>
          <div className="ml-auto flex items-end gap-4">
            <Stat label="Sectors" value={String(total.counts.sectors)} />
            <Stat label="Landings" value={String(landingsOf(total.counts))} />
          </div>
        </div>
        {broughtMin > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            {hours(logged.hours.block)} in this logbook, {hours(broughtMin)} before it
          </p>
        )}
        {/* How recent it is: the four windows a form asks about. */}
        <div className="mt-3 grid grid-cols-4 gap-2 border-t border-border/60 pt-3">
          {experience.recent.map((w) => (
            <div key={w.label} className="min-w-0">
              <p className="truncate text-[11px] font-medium text-muted-foreground">{w.label}</p>
              <p className="text-[15px] font-semibold leading-tight tabular-nums text-foreground">{hours(w.block)}</p>
            </div>
          ))}
        </div>
      </section>

      {functions.length > 0 && (
        <FigureSection title="Flown As">
          {functions.map((c) => (
            <FigureRow key={c.field} label={categoryLabel(c, authority).label} year={hours(year.hours[c.field])} total={hours(total.hours[c.field])} />
          ))}
          {p1WithCertified > 0 && <FigureRow label="P1 + Signed PIC U/S" total={hours(p1WithCertified)} />}
        </FigureSection>
      )}

      {(conditions.length > 0 || total.hours.sim > 0) && (
        <FigureSection title="Conditions">
          {conditions.map((c) => (
            <FigureRow key={c.field} label={categoryLabel(c, authority).label} year={hours(year.hours[c.field])} total={hours(total.hours[c.field])} />
          ))}
          {total.hours.sim > 0 && <FigureRow label="Simulator" year={hours(year.hours.sim)} total={hours(total.hours.sim)} />}
        </FigureSection>
      )}

      {counts.length > 0 && (
        <FigureSection title="Takeoffs & Landings">
          {counts.map(([label, key, sub]) => (
            <FigureRow key={key} label={label} sub={sub || undefined} year={String(year.counts[key])} total={String(total.counts[key])} />
          ))}
        </FigureSection>
      )}

      {/* What the pilot has been logging leg by leg and never saw again: a
          simulator check asks what was flown and when. Each opens its flights. */}
      {experience.approaches.length > 0 && (
        <FigureSection title="Approaches" opens>
          {experience.approaches.map((a) => (
            <FigureRow
              key={a.type}
              label={a.type}
              sub={`Last ${formatDay(a.last, { weekday: false })}`}
              year={String(a.year)}
              total={String(a.total)}
              onOpen={() => router.push(`/logbook?q=${encodeURIComponent(a.type)}`)}
            />
          ))}
        </FigureSection>
      )}

      {experience.types.length > 0 && (
        <FigureSection title="Types" opens>
          {experience.types.map((t) => (
            <FigureRow
              key={t.type}
              label={t.type}
              sub={t.last ? `Last ${formatDay(t.last, { weekday: false })}` : undefined}
              year={hours(t.recentBlock)}
              total={hours(t.hours.block)}
              onOpen={() => onSelect(typeKey(t.type))}
              selected={selectedId === typeKey(t.type)}
            />
          ))}
        </FigureSection>
      )}

      {/* The calendar's own totals: what a form asks year by year, and a month
          to hold against the company's. */}
      {experience.years.length > 0 && (
        <FigureSection title={broughtMin > 0 ? "Years in This Logbook" : "Years"} columns={["Sectors", "Block"]} opens>
          {experience.years.map((y) => (
            <FigureRow
              key={y.span}
              label={y.span}
              year={String(y.sectors)}
              total={hours(y.block)}
              onOpen={() => onSelect(yearKey(y.span))}
              selected={selectedId === yearKey(y.span)}
            />
          ))}
        </FigureSection>
      )}

      {supervised.certified + supervised.unsigned > 0 && (
        <FormSection title={picusName}>
          <PlainRow label="Signed by the Captain" value={hours(supervised.certified)} />
          {supervised.unsigned > 0 && (
            <PlainRow
              label="Not Signed Yet"
              sub={`${supervised.groups.reduce((n, g) => n + g.flights.length, 0)} sectors`}
              value={hours(supervised.unsigned)}
              onOpen={() => onSelect(UNSIGNED_KEY)}
              selected={selectedId === UNSIGNED_KEY}
            />
          )}
        </FormSection>
      )}

      <FormSection title="Before This Logbook">
        {before.length === 0 && (
          <p className="row-divider px-4 py-3 text-sm text-muted-foreground">Hours flown before your first entry here. Add them and the totals above are your career&apos;s.</p>
        )}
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
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-right">
      <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold leading-tight text-foreground">{value}</p>
    </div>
  )
}
