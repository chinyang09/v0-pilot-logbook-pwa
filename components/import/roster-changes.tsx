"use client"

/**
 * What a schedule report changed about the roster held (`roster-diff.ts`):
 * a day on the left, what stood there struck through and what stands there now
 * on the right. Shown once an import is written, and kept on the Import page.
 */

import { usePreferences } from "@/components/providers/preferences-provider"
import { cn } from "@/lib/utils"
import { formatDay, formatDayAt } from "@/lib/utils/date"
import type { DocumentChange } from "@/lib/utils/roster/currency-import"
import type { FlightChange } from "@/lib/utils/roster/flight-changes"
import { flightFieldLabel } from "@/lib/utils/field-labels"
import type { RosterChange, RosterItem } from "@/lib/utils/roster/roster-diff"
import { formatInstant } from "@/lib/utils/tz-format"
import { useAirportCode } from "@/hooks/use-airport-code"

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
  const { text } = useAirportCode()
  const line = (item: RosterItem, was: boolean) => (
    <p key={`${was}${item.label}${item.startMs}`} className={cn(was && "text-muted-foreground line-through decoration-muted-foreground/60")}>
      {was && <span className="sr-only">Was </span>}
      <span className="whitespace-nowrap">{text(item.label)}</span>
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
              <span className="whitespace-nowrap">{text(to.label)}</span>{" "}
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

/** Each flight already held that the report changed: what it said struck through beside what it says now. */
export function FlightChangesList({
  flights,
  rowClassName = "border-t border-border/50 py-2 first:border-t-0",
}: {
  flights: FlightChange[]
  rowClassName?: string
}) {
  const { display } = usePreferences().preferences
  const say = (f: FlightChange, value: string, clock?: boolean) =>
    clock && value ? formatInstant(Date.parse(`${f.date}T${value.padStart(5, "0")}:00Z`), display) : value
  return (
    <ul className="text-sm">
      {flights.map((f) => (
        <li key={f.flightId} className={cn("flex items-start justify-between gap-4", rowClassName)}>
          <span className="shrink-0">
            <span className="block">{f.flightNumber}</span>
            <span className="block text-xs text-muted-foreground">{formatDay(f.date, { weekday: false, year: false })}</span>
          </span>
          <div className="min-w-0 space-y-1 text-right tabular-nums">
            {f.lines.map((l) => (
              <p key={l.field}>
                <span className="text-xs text-muted-foreground">{flightFieldLabel(l.field)}</span>{" "}
                {l.from && (
                  <>
                    <span className="sr-only">was </span>
                    <span className="text-muted-foreground line-through decoration-muted-foreground/60">{say(f, l.from, l.clock)}</span>{" "}
                  </>
                )}
                {l.to && <span>{say(f, l.to, l.clock)}</span>}
              </p>
            ))}
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Each document the report spoke to: its old expiry struck through beside the new one, or the pilot's own date kept. */
export function DocumentChangesList({
  documents,
  rowClassName = "border-t border-border/50 py-2 first:border-t-0",
}: {
  documents: DocumentChange[]
  rowClassName?: string
}) {
  const day = (ymd: string) => formatDay(ymd, { weekday: false })
  return (
    <ul className="text-sm">
      {documents.map((d) => (
        <li key={d.name} className={cn("flex items-start justify-between gap-4", rowClassName)}>
          <span className="min-w-0">{d.name}</span>
          <div className="shrink-0 text-right tabular-nums">
            <p>
              {d.from !== null && !d.kept && (
                <>
                  <span className="sr-only">was </span>
                  <span className="whitespace-nowrap text-muted-foreground line-through decoration-muted-foreground/60">{day(d.from)}</span>{" "}
                </>
              )}
              <span className="whitespace-nowrap">{day(d.to)}</span>
            </p>
            {d.kept && d.from !== null && <p className="text-xs text-muted-foreground">Yours kept · report has {day(d.from)}</p>}
            {d.from === null && <p className="text-xs text-muted-foreground">Added</p>}
          </div>
        </li>
      ))}
    </ul>
  )
}
