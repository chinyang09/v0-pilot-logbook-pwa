"use client"

/**
 * The pieces every briefing section is drawn from (`briefing-view.tsx`, the
 * four answers in `answers.tsx`): folds, figures, a NOTAM's words with its
 * keywords marked, and the flight's live weather.
 */

import * as React from "react"
import { ChevronDown } from "lucide-react"
import { Disclosure } from "@/components/ui/disclosure"
import { cn } from "@/lib/utils"
import { formatDay } from "@/lib/utils/date"
import { highlightSpans, splitItem, type TextBlock } from "@/lib/briefing/notam-text"
import { flightClock } from "@/lib/briefing/significant"
import { stationsOf, type Briefing, type Notam } from "@/lib/briefing/types"
import { useAirportWeather } from "@/hooks/use-airport-weather"
import { briefStations, stationWindows, WINDOW_MS, type StationWindow } from "@/lib/weather/brief"

export const kg = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n.toLocaleString("en-GB"))

/** A disclosure that needs no measuring (`Disclosure`: its height at once, its content fading in). */
export function Fold({ open, children }: { open: boolean; children: React.ReactNode }) {
  return <Disclosure open={open}>{children}</Disclosure>
}

export function FoldButton({ open, onClick, children, className }: { open: boolean; onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      className={cn("flex min-h-11 w-full items-center justify-between gap-2 px-4 text-left text-[13px] text-muted-foreground", className)}
    >
      <span className="min-w-0 truncate">{children}</span>
      <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform duration-200", open && "rotate-180")} aria-hidden />
    </button>
  )
}

/** Label over value, a hairline row of them. */
export function Fig({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0 px-4 py-2">
      <p className="truncate text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</p>
      <p className="truncate text-[15px] font-semibold leading-tight tabular-nums text-foreground">{value}</p>
      {sub ? <p className="truncate text-[11px] leading-tight tabular-nums text-muted-foreground">{sub}</p> : null}
    </div>
  )
}

export function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="row-divider flex min-h-11 items-baseline justify-between gap-3 px-4 py-2.5">
      <span className="shrink-0 text-[14px] text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right text-[14px] tabular-nums text-foreground">{children}</span>
    </div>
  )
}

const stamp = (ms: number) => {
  const d = new Date(ms)
  return { day: formatDay(d.toISOString().slice(0, 10), { weekday: false }), time: `${String(d.getUTCHours()).padStart(2, "0")}${String(d.getUTCMinutes()).padStart(2, "0")}` }
}

/**
 * When a NOTAM applies, from and to (the owner, Dec 2026: "I need start time"):
 * "23 Dec 26 1730–2130Z" inside a day, "22 Nov 26 1600 – 27 Nov 26 1559Z"
 * across days, "20 Mar 25 0000 – UFN".
 */
export function validity(n: Pick<Notam, "fromMs" | "toMs" | "toText">): string {
  const from = n.fromMs === null ? null : stamp(n.fromMs)
  const to = n.toMs === null ? null : stamp(n.toMs)
  if (!to) return [from ? `${from.day} ${from.time}Z` : "", n.toText === "UFN" ? "UFN" : "PERM"].filter(Boolean).join(" – ")
  if (!from) return `to ${to.day} ${to.time}Z`
  return from.day === to.day ? `${from.day} ${from.time}–${to.time}Z` : `${from.day} ${from.time} – ${to.day} ${to.time}Z`
}

/** A line with its facilities in bold and what closes them in the caution colour. */
export function Marked({ text }: { text: string }) {
  return (
    <>
      {highlightSpans(text).map((s, i) =>
        s.tone === "status" ? (
          <strong key={i} className="font-semibold text-status-warning">
            {s.text}
          </strong>
        ) : s.tone === "facility" ? (
          <strong key={i} className="font-semibold text-foreground">
            {s.text}
          </strong>
        ) : (
          <React.Fragment key={i}>{s.text}</React.Fragment>
        ),
      )}
    </>
  )
}

/** Reflowed blocks: paragraphs, items hung on their marker, headings, rules. */
export function Blocks({ blocks }: { blocks: TextBlock[] }) {
  return (
    <div data-selectable className="space-y-1.5 text-[13px] leading-snug text-foreground/85">
      {blocks.map((bl, i) =>
        bl.kind === "rule" ? (
          <hr key={i} className="border-border/70" />
        ) : bl.kind === "heading" ? (
          <p key={i} className="pt-1 text-[12px] font-semibold text-foreground">
            <Marked text={bl.text} />
          </p>
        ) : bl.kind === "item" ? (
          <ItemLine key={i} text={bl.text} />
        ) : (
          <p key={i}>
            <Marked text={bl.text} />
          </p>
        ),
      )}
    </div>
  )
}

/** "- TEXT", "A) TEXT", "2.1 TEXT": the marker in a gutter so the lines under it align. */
function ItemLine({ text }: { text: string }) {
  const m = splitItem(text)
  if (!m) return <p><Marked text={text} /></p>
  const marker = m.marker === "-" || m.marker === "*" ? "•" : m.marker
  return (
    <p className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
      <span className="min-w-3 tabular-nums text-muted-foreground">{marker}</span>
      <span>
        <Marked text={m.text} />
      </span>
    </p>
  )
}

/**
 * Live METAR and TAF for every airport the briefing names — departure,
 * destination, alternates, en route — read over the flight's times there
 * (± an hour; an alternate at the arrival plus its diversion). The PDF's own
 * reports are not kept: these are newer (the owner, Nov 2026).
 */
export function useBriefingWeather(b: Briefing) {
  const stations = React.useMemo(() => stationsOf(b), [b])
  const ids = React.useMemo(() => {
    const out = [b.flight.dep, b.flight.arr, ...b.alternates.map((a) => a.icao), ...stations.map((s) => s.icao)]
    return [...new Set(out.filter(Boolean))].slice(0, 24)
  }, [b, stations])
  const wx = useAirportWeather(ids, true)
  const windows = React.useMemo(() => {
    const { depMs, arrMs } = flightClock(b) ?? { depMs: null, arrMs: null }
    const out: StationWindow[] = stationWindows([
      { label: b.flight.number, departureIcao: b.flight.dep, arrivalIcao: b.flight.arr, departMs: depMs, arriveMs: arrMs },
    ])
    if (arrMs !== null)
      for (const a of b.alternates) {
        const div = a.time?.match(/^(\d+):(\d{2})$/)
        const atMs = arrMs + (div ? (Number(div[1]) * 60 + Number(div[2])) * 60_000 : 0)
        out.push({ station: a.icao, role: "arr", label: "ALTN", atMs, fromMs: atMs - WINDOW_MS, toMs: atMs + WINDOW_MS })
      }
    return out
  }, [b])
  const briefs = React.useMemo(() => briefStations(ids, windows, wx.weather), [ids, windows, wx.weather])
  return { ids, briefs, ...wx }
}

