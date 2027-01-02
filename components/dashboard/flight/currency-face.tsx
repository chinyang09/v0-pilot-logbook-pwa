"use client"

/** The Currency tile: the dot calendar and the closest documents. */

import { type Requirement, RECENCY_CAUTION_DAYS } from "@/lib/utils/dashboard/legality"
import { cn } from "@/lib/utils"
import { REQ_TONE } from "./instruments"
import { WidgetLabel } from "./widget"
import type { FlightBrief } from "./model"
import { type TileSize, FACE_WIDE_COLS } from "@/lib/utils/dashboard/bento"
import { TileRows } from "./tile-rows"
import {
  addDays,
  type LookAhead,
  DOT_ROW_PX,
  currencyFacePlan,
  weeksFor,
  lookAheadFor,
} from "@/lib/utils/dashboard/currency-dots"
import { daysLeftAt } from "@/lib/utils/dashboard/currency-summary"
import { CurrencyDots } from "./currency-dots"
import * as React from "react"
import { shortDay } from "./leg-facts"

/**
 * What is flagged past the rows a tile names, as a word in the colour of the
 * worst of it: "+2" — no icon (the owner, Nov 2026: "no need for alert icon …
 * just highlight area of concern with color change"). Nothing when nothing is.
 */
function MoreFlagged({ rows }: { rows: Array<{ state: Requirement["state"] }> }) {
  const flagged = rows.filter((r) => r.state !== "ok")
  if (flagged.length === 0) return null
  const fail = flagged.some((r) => r.state === "fail")
  return (
    <span
      className={cn("shrink-0 text-[11px] font-semibold tabular-nums", fail ? "text-destructive" : "text-status-warning")}
      aria-label={`${flagged.length} more flagged`}
    >
      +{flagged.length}
    </span>
  )
}

/** One line of the currency tile: a logbook requirement (recency, sectors not logged) or a document. */
export interface CurrencyRow {
  key: string
  name: string
  /** Shorter, for a figure too narrow for the name: a document's code. */
  short?: string
  state: Requirement["state"]
  figure: string
  /** The last valid day — the dot it lights — or null for what has no expiry (sectors not logged). */
  ymd: string | null
}

/** A 10px name's width per character, about — whether it fits its figure's column. */
const NAME_CHAR_PX = 5.4

const SEVERITY: Record<Requirement["state"], number> = { fail: 0, unknown: 1, caution: 1, ok: 2 }

/**
 * Everything the currency tile summarises, most pressing first: the logbook's
 * own requirements (90-day recency, sectors not logged, a read that failed)
 * and every document on the Currencies page, by the NAME that page gives it.
 * Within a state, the order is the page's — soonest first.
 */
export function currencyRows(brief: FlightBrief): CurrencyRow[] {
  // 90-day recency is the one that usually binds (the rest are a year long
  // and renewed on the ground), so it leads — and it is judged against the
  // DUTY, not today: recency that lapses before the report does not cover it.
  const lapseMs = brief.recencyLapseIso ? Date.parse(`${brief.recencyLapseIso}T00:00:00Z`) : NaN
  // Forecast to a later duty: the days recency has left ON that day. Flights
  // rostered before it are not counted — they are not flown yet.
  const forecast = brief.currencyAsOfMs !== brief.now
  const lastDay = brief.recencyLapseIso ? addDays(brief.recencyLapseIso, -1) : null
  const daysAt = forecast && lastDay ? daysLeftAt(lastDay, brief.currencyAsOfMs) : null
  const logbook = brief.status.legality.requirements
    .filter((r) => r.group === "currency" && !r.id.startsWith("doc-"))
    .map((r) => {
      const beforeDuty =
        r.id === "recency" && r.state !== "fail" && brief.duty.atMs !== null && Number.isFinite(lapseMs) && lapseMs <= brief.duty.atMs
      const ahead = r.id === "recency" && r.state !== "fail" ? daysAt : null
      // Lapsed by that day is red, as a lapse today is; inside its last
      // fortnight, or lapsing before the duty, amber.
      const state: Requirement["state"] =
        ahead !== null && ahead < 0
          ? "fail"
          : beforeDuty || (ahead !== null && ahead <= RECENCY_CAUTION_DAYS)
            ? "caution"
            : ahead !== null
              ? "ok"
              : r.state
      const value = ahead === null ? r.value : ahead < 0 ? "Lapsed" : `${ahead}d`
      return {
        key: r.id,
        name: r.id === "recency" ? "Recency 90d" : r.label,
        state,
        figure: beforeDuty ? `${value} · before duty` : value,
        // Recency's last current day; lapsed (or never current), it is today's.
        ymd: r.id === "recency" ? (brief.recencyLapseIso && r.state !== "fail" ? addDays(brief.recencyLapseIso, -1) : "0000-01-01") : null,
      }
    })
  const docs = [...brief.currency.attention, ...brief.currency.current].map((l) => ({
    key: `doc-${l.id}`,
    name: l.name,
    short: l.code && l.code.length < l.name.length ? l.code : undefined,
    state: l.state,
    figure: l.lapsesBeforeDuty ? `${l.figure} · before duty` : l.lapsesInDuty ? `${l.figure} · in duty` : l.figure,
    ymd: l.expiryDate || null,
  }))
  // Recency first whatever its state; then the documents, most pressing first.
  const [recency, others] = [logbook.filter((r) => r.key === "recency"), logbook.filter((r) => r.key !== "recency")]
  return [...recency, ...[...others, ...docs].sort((a, b) => SEVERITY[a.state] - SEVERITY[b.state])]
}

/**
 * The currencies in the order they run out: what has already GONE first, then
 * what is wrong now with no date (sectors not logged), then by expiry, the
 * more pressing first on a tie. The first is the CLOSEST, the dot ringed. A
 * tile with room for one used to lead with "Not Logged" in amber under a red
 * edge, the expired document that made it red behind the "+3" (Dec 2026).
 */
export function currenciesBySoonest(rows: CurrencyRow[]): CurrencyRow[] {
  const at = (r: CurrencyRow) => (r.state === "fail" ? `0${r.ymd ?? ""}` : r.ymd === null ? (r.state === "ok" ? "9999" : "1") : r.ymd)
  return [...rows].sort((a, b) => at(a).localeCompare(at(b)) || SEVERITY[a.state] - SEVERITY[b.state])
}

/** "90d", "6m", "1y" — how far the dots look, said beside the tile's label. */
const AHEAD_SHORT: Record<LookAhead, string> = { "90d": "90d", "6m": "6m", "1y": "1y" }

/** A box's size, from a ResizeObserver (after layout, never in a commit) — layout px, which a card's scaling morph does not move. */
export function useBox<T extends HTMLElement>() {
  // Held as state: a tile that first says "Nothing rostered" gets its box later, and was never measured.
  const [el, ref] = React.useState<T | null>(null)
  const [box, setBox] = React.useState<{ w: number; h: number } | null>(null)
  React.useEffect(() => {
    if (!el) return
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth
      const h = el.clientHeight
      setBox((p) => (p && p.w === w && p.h === h ? p : { w, h }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return [ref, box] as const
}

/** One currency on a line: its name, and its figure in its state's colour (no icon). */
/** The name's px per character in the 12px line (Inter, measured on the currency names). */
const LINE_CHAR_PX = 6.6

function CurrencyLine({ r, wrap = false, room }: { r: CurrencyRow; wrap?: boolean; room?: number }) {
  const figure = r.figure.split(" · ")[0]
  // Too long for the room left beside its figure ("Dangerous G…"), its code — as the figures variant does (Dec 2026 audit).
  const cut = !!r.short && room !== undefined && r.name.length * LINE_CHAR_PX > room - figure.length * 7.5 - 4
  return (
    <div className={cn("flex min-w-0 items-center gap-1 text-xs leading-tight", wrap && "flex-wrap")} style={{ height: DOT_ROW_PX }}>
      <span className="min-w-0 flex-1 truncate text-foreground" data-morph={`cur-name-${r.key}`}>
        {cut ? r.short : r.name}
      </span>
      <span className={cn("shrink-0 font-semibold tabular-nums", r.state === "ok" ? "text-foreground" : REQ_TONE[r.state].icon)} data-morph={`cur-fig-${r.key}`}>
        {figure}
      </span>
    </div>
  )
}

/**
 * The currencies on a DOT CALENDAR (the owner, Nov 2026): a dot a day, each
 * expiry a dot lit in its state's colour and the closest ringed, and the
 * closest currencies by name. The tile MEASURES its room and lays itself out
 * from it (`currencyFacePlan`; the owner, Dec 2026: "rework on widget from
 * 2x2 to bigger") — six months of dots wherever they fit, 90 days where they
 * do not, the names under them or beside them, and only where not even one
 * name fits with the dots, the closest as figures. The tally counts what is
 * flagged past the names shown. On the wide grid (`fill`) the dots and the
 * list share the page's height (`TileRows`).
 */
export function CurrencyFace({ brief, size, fill = false }: { brief: FlightBrief; size: TileSize; fill?: boolean }) {
  const all = currenciesBySoonest(currencyRows(brief))
  const [bodyRef, box] = useBox<HTMLDivElement>()
  const marks = all.filter((r) => r.ymd !== null).map((r) => ({ key: r.key, name: r.name, state: r.state, ymd: r.ymd! }))
  const forecast = brief.currencyAsOfMs !== brief.now
  // The WIDE grid's own layout; a phone's tall tile keeps the measured one —
  // its lines in the same type as every other size (a 6 × 4 read as another
  // tile in divided rows, Dec 2026 audit).
  if (fill && size.cols >= FACE_WIDE_COLS) return <CurrencyFill brief={brief} size={size} all={all} marks={marks} />
  const plan = box ? currencyFacePlan(box.w, box.h, all.length) : null
  const shown = plan ? (plan.mode === "dots" ? plan.rows : plan.n) : all.length
  const narrow = !box || box.w < 140
  return (
    <>
      <WidgetLabel title right={<MoreFlagged rows={all.slice(shown)} />}>
        Currency
        {/* A later duty: the day it is judged on; else how far the dots look. */}
        {!narrow && plan && (forecast || plan.mode === "dots") && (
          <span className="font-medium normal-case tracking-normal" suppressHydrationWarning>
            {" · "}
            {forecast ? `at ${shortDay(brief.currencyDay)}` : plan.mode === "dots" ? AHEAD_SHORT[plan.ahead] : ""}
          </span>
        )}
      </WidgetLabel>
      <div ref={bodyRef} className="relative min-h-0 flex-1">
        {all.length === 0 ? (
          <p className="text-xs leading-snug text-muted-foreground">None tracked</p>
        ) : !plan ? null : plan.mode === "figures" ? (
          // No room for the dots and a name: the closest as figures over
          // their names, the figure in its state's colour.
          <div className="absolute inset-0 flex items-end gap-2">
            {all.slice(0, plan.n).map((r) => (
              <div key={r.key} className="min-w-0 flex-1">
                <span
                  className={cn("block truncate text-[20px] font-semibold leading-tight tabular-nums", r.state === "ok" ? "text-foreground" : REQ_TONE[r.state].icon)}
                  data-morph={`cur-fig-${r.key}`}
                >
                  {r.figure.split(" · ")[0]}
                </span>
                {/* One line, so the figures side by side share a baseline ("Dangerous Goods" on two lifted its "Expired"). */}
                <span className="block truncate text-[11px] leading-tight text-muted-foreground" data-morph={`cur-name-${r.key}`}>
                  {/* Too narrow for the name ("Dangerous Go…"), its code (Dec 2026 audit). */}
                  {r.short && box && r.name.length * NAME_CHAR_PX > (box.w - 8 * (plan.n - 1)) / plan.n ? r.short : r.name}
                </span>
              </div>
            ))}
          </div>
        ) : (
          // The dots and the list are centred in the room, under or beside: at the foot, a tall tile's dots sat under an empty band.
          <div className={cn("absolute inset-0 flex", plan.list === "below" ? "flex-col justify-center gap-1" : "items-center gap-3")}>
            <div data-morph="cur-dots" className="shrink-0">
              <CurrencyDots today={brief.currencyDay} ahead={plan.ahead} marks={marks} closest={marks[0]?.key ?? null} pitch={plan.pitch} />
            </div>
            <div className={cn("min-w-0", plan.list === "beside" && "flex flex-1 flex-col justify-center self-stretch")}>
              {all.slice(0, plan.rows).map((r) => (
                <CurrencyLine key={r.key} r={r} room={plan.list === "below" ? box!.w : box!.w - 12 - weeksFor(plan.ahead) * plan.pitch} />
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  )
}

/** The wide grid's currency tile: six months of dots and the list, beside them when wide, under them when not, as long as the tile holds. */
function CurrencyFill({ brief, size, all, marks }: { brief: FlightBrief; size: TileSize; all: CurrencyRow[]; marks: Array<{ key: string; name: string; state: Requirement["state"]; ymd: string }> }) {
  const ahead = lookAheadFor(size.cols)
  const third = size.cols < 1.5
  const wide = size.cols >= FACE_WIDE_COLS
  return (
    <>
      <WidgetLabel title>
        Currency
        {!third && (
          <span className="font-medium normal-case tracking-normal" suppressHydrationWarning>
            {" · "}
            {brief.currencyAsOfMs !== brief.now ? `at ${shortDay(brief.currencyDay)}` : AHEAD_SHORT[ahead]}
          </span>
        )}
      </WidgetLabel>
      {all.length === 0 ? (
        <p className="text-xs leading-snug text-muted-foreground">None tracked</p>
      ) : (
        <div className={cn("flex min-h-0 min-w-0 flex-1", wide ? "gap-4" : "flex-col")}>
          <div data-morph="cur-dots" className={cn("min-w-0", wide && "flex-[3]")}>
            <CurrencyDots today={brief.currencyDay} ahead={ahead} marks={marks} closest={marks[0]?.key ?? null} />
          </div>
          <div className={cn("flex min-h-0 min-w-0 flex-col", wide ? "-mt-2 flex-[2]" : "flex-1")}>
            <TileRows
              names
              stacked={third}
              rows={all.map((r) => ({
                key: r.key,
                label: r.name,
                value: r.figure.split(" · ")[0],
                tone: r.state === "fail" ? "fail" : r.state === "ok" ? undefined : "caution",
                labelMorph: `cur-name-${r.key}`,
                valueMorph: `cur-fig-${r.key}`,
              }))}
            />
          </div>
        </div>
      )}
    </>
  )
}
