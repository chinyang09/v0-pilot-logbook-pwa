"use client"

import { useDashboardPeriod, type DashboardPreset } from "@/hooks/use-dashboard-period"
import { usePreferences } from "@/components/providers/preferences-provider"
import { landingsOf, type Experience } from "@/lib/utils/experience"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { cn } from "@/lib/utils"

/**
 * What the period came to, as the page's one large figure — and, under it, the
 * windows a form or a limit asks about with what each holds. Those ARE the
 * period control: a tap makes the whole page that window, Total the career.
 *
 * Day and night partition the block time, so they are the one thing drawn.
 */
export function PeriodSummary({ experience }: { experience: Experience }) {
  const { period, resolved, setPeriod } = useDashboardPeriod()
  const { timeFormat } = usePreferences().preferences.display
  const hours = (min: number) => formatMinutesDisplay(min, timeFormat)

  const all = period.kind === "preset" && period.preset === "all"
  const sum = all ? experience.total : experience.period
  const block = sum.hours.block
  const landings = landingsOf(sum.counts)
  // Day IS the block less the night: an entry's stored figure may never have been written.
  const night = Math.min(block, sum.hours.nightTime)
  const day = block - night
  const before = experience.before.hours.block

  const windows: { preset: DashboardPreset; label: string; block: number }[] = [
    ...experience.recent.map((w) => ({ preset: w.window as DashboardPreset, label: w.window as string, block: w.block })),
    { preset: "all", label: "Total", block: experience.total.hours.block },
  ]

  return (
    <section className="@container tile-group p-4" aria-label="Period totals">
      <p className="truncate text-[13px] font-medium text-muted-foreground">{resolved.rangeLabel}</p>

      <div className="mt-2 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        {/* Proportional digits deliberately: `tabular-nums` reads loose at display size. */}
        <div className="flex items-baseline gap-1.5">
          <span className="text-[2.75rem] font-semibold leading-[0.9] @[24rem]:text-[3.25rem] tracking-tight text-foreground">{hours(block)}</span>
          <span className="text-sm font-medium text-muted-foreground">{all ? "total" : "block"}</span>
        </div>
        <div className="ml-auto flex items-end gap-4">
          <Stat label="Sectors" value={String(sum.counts.sectors)} />
          {landings > 0 && <Stat label="Landings" value={String(landings)} />}
          {/* Only a period that HAD a session says so. */}
          {sum.hours.sim > 0 && <Stat label="Sim" value={hours(sum.hours.sim)} />}
        </div>
      </div>

      {all && before > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {hours(experience.logged.hours.block)} in this logbook, {hours(before)} before it
        </p>
      )}

      {block > 0 && (
        <div className="mt-3">
          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-chart-4" style={{ width: `${(day / block) * 100}%` }} />
            <div className="w-[2px] shrink-0" />
            <div className="h-full flex-1 rounded-full bg-chart-3" />
          </div>
          <div className="mt-1.5 flex items-center gap-3 text-[11px]">
            <Key className="bg-chart-4" label="Day" value={hours(day)} />
            <Key className="bg-chart-3" label="Night" value={hours(night)} />
          </div>
        </div>
      )}

      <div className="-mx-2 -mb-2 mt-3 flex border-t border-border/60 pt-2" role="group" aria-label="Period">
        {windows.map((w) => {
          const chosen = period.kind === "preset" && period.preset === w.preset
          return (
            <button
              key={w.preset}
              type="button"
              aria-pressed={chosen}
              onClick={() => setPeriod({ kind: "preset", preset: w.preset })}
              className={cn(
                "min-h-11 min-w-0 flex-1 rounded-xl py-1 text-center transition-colors duration-[140ms] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                chosen ? "bg-[var(--on-surface-active)]" : "active:bg-secondary/50",
              )}
            >
              <span className={cn("block text-[11px] font-medium", chosen ? "text-[var(--on-surface-active-fg)]" : "text-muted-foreground")}>{w.label}</span>
              <span className={cn("block text-[12px] font-semibold leading-tight tracking-tight @[20rem]:text-[13px] @[24rem]:text-[14px]", chosen ? "text-[var(--on-surface-active-fg)]" : "text-foreground")}>{hours(w.block)}</span>
            </button>
          )
        })}
      </div>
    </section>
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

/** The bar's legend: the swatch carries the hue, the words stay on a text token. */
function Key({ className, label, value }: { className: string; label: string; value: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("h-2 w-2 rounded-full", className)} aria-hidden="true" />
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold tabular-nums text-foreground">{value}</span>
    </span>
  )
}
