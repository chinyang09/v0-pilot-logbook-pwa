"use client"

/**
 * What a schedule report changed about the roster held (`roster-diff.ts`):
 * a day on the left, what stood there struck through and what stands there now
 * on the right. Shown once an import is written, and kept on the Import page.
 */

import { usePreferences } from "@/components/providers/preferences-provider"
import { cn } from "@/lib/utils"
import { formatDay, formatDayAt } from "@/lib/utils/date"
import type { RosterChange, RosterItem } from "@/lib/utils/roster/roster-diff"
import { formatInstant } from "@/lib/utils/tz-format"

function useTimes(day: string) {
  const { display } = usePreferences().preferences
  const zone = (display?.useZuluTime ?? true) ? "UTC" : undefined
  const short = { weekday: false, year: false }
  /** The start on the pilot's clock, with its day where it is not the row's (an 0600 standby starts the evening before in UTC). */
  const start = ({ startMs }: RosterItem) => {
    if (startMs === null) return ""
    const own = formatDayAt(startMs, zone, short)
    return `${own === formatDay(day, short) ? "" : `${own} `}${formatInstant(startMs, display)}`
  }
  return { start, span: (i: RosterItem) => (i.endMs === null ? start(i) : `${start(i)}–${formatInstant(i.endMs, display)}`) }
}

function ChangedDay({ change, className }: { change: RosterChange; className: string }) {
  const { start, span } = useTimes(change.day)
  const line = (item: RosterItem, was: boolean) => (
    <p key={`${was}${item.label}${item.startMs}`} className={cn(was && "text-muted-foreground line-through decoration-muted-foreground/60")}>
      {was && <span className="sr-only">Was </span>}
      <span className="whitespace-nowrap">{item.label}</span>
      {item.startMs !== null && <span className={cn("whitespace-nowrap", !was && "text-muted-foreground")}> {start(item)}</span>}
    </p>
  )
  return (
    <li className={cn("flex items-start justify-between gap-4", className)}>
      <span className="shrink-0 whitespace-nowrap">{formatDay(change.day, { year: false })}</span>
      <div className="min-w-0 space-y-0.5 text-right tabular-nums">
        {change.gone.map((item) => line(item, true))}
        {change.added.map((item) => line(item, false))}
        {change.moved.map(({ from, to }) => {
          // The new start is the news; the whole window only where the start stayed.
          const times = from.startMs === to.startMs ? span : start
          return (
            <p key={`m${to.label}${to.startMs}`}>
              <span className="whitespace-nowrap">{to.label}</span>{" "}
              <span className="sr-only">was </span>
              <span className="whitespace-nowrap text-muted-foreground line-through decoration-muted-foreground/60">{times(from)}</span>{" "}
              <span className="sr-only">now </span>
              <span className="whitespace-nowrap">{times(to)}</span>
            </p>
          )
        })}
        {change.added.length === 0 && change.moved.length === 0 && <p className="text-muted-foreground">Taken off</p>}
      </div>
    </li>
  )
}

export function RosterChangesList({
  changes,
  rowClassName = "border-t border-border/50 py-2 first:border-t-0",
}: {
  changes: RosterChange[]
  rowClassName?: string
}) {
  return (
    <ul className="text-sm">
      {changes.map((c) => (
        <ChangedDay key={c.day} change={c} className={rowClassName} />
      ))}
    </ul>
  )
}
