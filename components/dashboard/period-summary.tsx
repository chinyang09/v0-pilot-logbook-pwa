"use client"

import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import { useDashboardPeriod } from "@/hooks/use-dashboard-period"
import { usePreferences } from "@/components/providers/preferences-provider"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { cn } from "@/lib/utils"

interface PeriodSummaryProps {
  /** Block time — chocks-off to chocks-on, what an airline logbook records. */
  blockMinutes: number
  simMinutes: number
  flightCount: number
  landings: number
  dayMinutes: number
  nightMinutes: number
  className?: string
}

/**
 * What the selected period came to — as a hero figure, not a ring.
 *
 * The ring this replaces was metered against a hardcoded 100-hour maximum, so
 * its fill meant nothing: 48 hours in a week and 48 hours in a year drew the
 * same arc. A ratio needs a real denominator to be worth drawing. Block hours
 * for a period have no limit, so the honest form is the number itself — one
 * hero figure, the single largest thing on the page.
 *
 * Day and night DO have a denominator (they partition the block time), so they
 * are the one thing here that is drawn: a part-to-whole bar, direct-labelled.
 */
export function PeriodSummary({
  blockMinutes,
  simMinutes,
  flightCount,
  landings,
  dayMinutes,
  nightMinutes,
  className,
}: PeriodSummaryProps) {
  const { resolved } = useDashboardPeriod()
  const { timeFormat } = usePreferences().preferences.display

  const split = dayMinutes + nightMinutes
  const dayPct = split > 0 ? (dayMinutes / split) * 100 : 0

  return (
    <section
      className={cn(
        "@container rounded-xl border border-border bg-card p-4",
        className,
      )}
      aria-label="Period totals"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {resolved.rangeLabel}
        </p>
        <div className="flex shrink-0 items-center gap-4">
          <PageLink href="/experience" label="Career" />
          <PageLink href="/logbook" label="Logbook" />
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        {/* The hero figure. Proportional digits deliberately — `tabular-nums`
            gives every digit the width of a zero, which reads loose at display
            size. Tabular is for columns that must line up, and this is not in
            one. */}
        <div className="flex items-baseline gap-1.5">
          <span className="text-[2.75rem] font-semibold leading-[0.9] @[24rem]:text-[3.25rem] tracking-tight text-foreground">
            {formatMinutesDisplay(blockMinutes, timeFormat)}
          </span>
          <span className="text-sm font-medium text-muted-foreground">block</span>
        </div>

        <div className="ml-auto flex items-end gap-4">
          <Stat label="Sectors" value={String(flightCount)} />
          {landings > 0 && <Stat label="Landings" value={String(landings)} />}
          {/* Only a period that HAD a session says so. "Sim 0:00" beside
              every month of line flying was a figure that told nothing. */}
          {simMinutes > 0 && <Stat label="Sim" value={formatMinutesDisplay(simMinutes, timeFormat)} />}
        </div>
      </div>

      {/* Day / night — a part-to-whole of the block time above it, so it says
          something the hero figure cannot. The 2px surface gap between the two
          fills is what separates them; there is no stroke around either. */}
      {split > 0 && (
        <div className="mt-3">
          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-chart-4" style={{ width: `${dayPct}%` }} />
            <div className="w-[2px] shrink-0" />
            <div className="h-full flex-1 rounded-full bg-chart-3" />
          </div>
          <div className="mt-1.5 flex items-center gap-3 text-[11px]">
            <Key className="bg-chart-4" label="Day" value={formatMinutesDisplay(dayMinutes, timeFormat)} />
            <Key className="bg-chart-3" label="Night" value={formatMinutesDisplay(nightMinutes, timeFormat)} />
          </div>
        </div>
      )}
    </section>
  )
}

/** To the page this block is a part of: the career it adds to, the flights it came from. */
function PageLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="relative inline-flex shrink-0 items-center gap-0.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground after:absolute after:-inset-x-2 after:-inset-y-3 after:content-['']"
    >
      {label}
      <ArrowUpRight className="h-3 w-3" aria-hidden />
    </Link>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-right">
      <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold leading-tight text-foreground">
        {value}
      </p>
    </div>
  )
}

/**
 * The legend for the day/night bar. Two series always get one — identity is
 * never colour alone — and the swatch beside the text is what carries the hue,
 * so the label itself stays on a text token.
 */
export function Key({
  className,
  label,
  value,
}: {
  className: string
  label: string
  value: string
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("h-2 w-2 rounded-full", className)} aria-hidden="true" />
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold tabular-nums text-foreground">{value}</span>
    </span>
  )
}
