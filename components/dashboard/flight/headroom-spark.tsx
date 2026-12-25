"use client"

/**
 * ALL FOUR rolling limits as ONE chart (the owner, Dec 2026: "instead of
 * jumping from one chart to another, we track them in one new chart … 1
 * chart tells the full story, with indication of which one is the limiting
 * one").
 *
 * | | |
 * |---|---|
 * | the line | at each instant the HOURS LEFT in the window with the fewest left (`headroomAt`) — in hours, not a share (the owner: 10% of 1000h is not 10% of 90h) — climbing to the limit line as it runs out; solid to now, dashed faint where the roster takes it, a soft wash under it. Its foot is the smallest limit (90h), the most it can read |
 * | the limit line | a dashed rule near the top: no hours left in whichever limit binds |
 * | the band | under the chart, the stretches each limit is the binding one, named where there is room ("Duty 14d"); the stretch the pointer is in lit |
 * | the dot | the pointer's instant, on the line |
 * | the card | its dates under it, and a SCRUB: a finger drops a needle to the line and a readout pinned above says when, which limit binds and how much is left (`readout`) |
 *
 * Dark cockpit: the line is ink while there is room, amber once the binding
 * limit is 80% used, red at it. The line is drawn in a stretched viewBox with a
 * non-scaling stroke; the dots are HTML circles laid over it.
 */

import * as React from "react"
import { cn } from "@/lib/utils"
import {
  HEADROOM_STEP_MS,
  LIMIT_CAUTION_SHARE,
  bindingRuns,
  headroomAt,
  headroomCeiling,
  headroomSeries,
  type HeadroomPoint,
} from "@/lib/utils/dashboard/deck-timeline"
import { LIMIT_WINDOWS, type LimitId } from "@/lib/utils/dashboard/limit-detail"
import { haptic } from "@/lib/utils/haptics"
import type { RollingIndex } from "@/lib/utils/roster/rolling-at"

/** The limit line's place from the top — near it, so the chart has the height. */
const LIMIT_AT = 0.06
const FOOT = 0.03

/** A stretch's name as its width (px) allows: "Flt 28d", "F28", or nothing — never one cut short. 9px semibold ≈ 5.4px a character. */
export function bandLabel(name: string, px: number): string {
  const fits = (t: string) => t.length * 5.4 + 6 <= px
  if (fits(name)) return name
  const short = name.replace(/^(\w)\w*\s/, "$1")
  return fits(short) ? short : ""
}

const SHORT: Record<LimitId, string> = Object.fromEntries(LIMIT_WINDOWS.map((w) => [w.id, w.short])) as Record<LimitId, string>

export type HeadroomState = "ok" | "caution" | "fail"
export const stateOfShare = (share: number): HeadroomState => (share >= 1 ? "fail" : share >= LIMIT_CAUTION_SHARE ? "caution" : "ok")

const TONE: Record<HeadroomState, string> = {
  ok: "text-foreground",
  caution: "text-status-warning",
  fail: "text-destructive",
}

export function HeadroomSpark({
  index,
  atMs,
  nowMs,
  height,
  className,
  morph,
  band = true,
  ticks,
  tickLabel,
  readout,
  below,
  wide = false,
}: {
  /** In a card with the room (`@container/card`): the chart taller, and what reads at the same instant beside it, not under it. */
  wide?: boolean
  index: RollingIndex
  /** The instant read — the timeline's pointer, else now. */
  atMs: number
  nowMs: number
  /** The chart's height in px; without it the chart fills its box. */
  height?: number
  className?: string
  /** The shared-morph key, so the tile's chart flies into the card's. */
  morph?: string
  /** The band naming the binding limit under the chart. */
  band?: boolean
  ticks?: (fromMs: number, toMs: number) => number[]
  tickLabel?: (t: number) => string
  /** The card's scrub readout — `t` null is the instant read (the pointer). */
  readout?: (t: number | null, p: HeadroomPoint) => React.ReactNode
  /** What follows the chart and reads at the same instant (the card's four limits) — `t` null is the pointer. */
  below?: (t: number | null) => React.ReactNode
}) {
  const id = React.useId().replace(/:/g, "")
  // Rebuilt a step at a time, not every minute of a scroll (the grid is fixed to the clock).
  const bucket = Math.floor(atMs / HEADROOM_STEP_MS)
  const series = React.useMemo(() => headroomSeries(index, bucket * HEADROOM_STEP_MS), [index, bucket])
  const here = React.useMemo(() => headroomAt(index, atMs), [index, atMs])
  const [scrub, setScrub] = React.useState<number | null>(null)
  // The band's width in px: a stretch is named only where its name FITS
  // (read in a ResizeObserver) — by share alone, a 2 × 3 cut "Flt 28d" to "lt 28".
  const [bandPx, setBandPx] = React.useState(0)
  const bandRo = React.useRef<ResizeObserver | null>(null)
  const bandRef = React.useCallback((el: HTMLSpanElement | null) => {
    bandRo.current?.disconnect()
    bandRo.current = null
    if (!el) return
    const ro = new ResizeObserver(([e]) => setBandPx(Math.round(e.contentRect.width)))
    ro.observe(el)
    bandRo.current = ro
  }, [])
  const boxRef = React.useRef<HTMLSpanElement>(null)
  const dragRef = React.useRef<{ id: number; day: number } | null>(null)
  const { fromMs, toMs } = series
  // The line is the clock-fixed grid alone, so it is the SAME line for a
  // whole step of a scroll: the instant read moves only the dot, which sits
  // ON the line (`onLine`). Inserting the instant into the line rewrote the
  // path — and repainted the chart — on every minute a scroll crossed (most
  // of a scrolled frame at 4× with the limits card open, Dec 2026).
  const points = series.points
  const runs = React.useMemo(() => bindingRuns(series.points), [series])
  const span = toMs - fromMs || 1
  const x = (t: number) => ((t - fromMs) / span) * 100
  // Hours left, the limit (none left) at the top and the smallest limit at the foot.
  const ceiling = headroomCeiling()
  const y = (left: number) => Math.max(0, 100 * (LIMIT_AT + (Math.min(ceiling, left) / ceiling) * (1 - LIMIT_AT - FOOT)))
  // The line's height at `t` — the dot rides it between grid points.
  const onLine = (t: number, fallback: number) => {
    const i = points.findIndex((p) => p.t >= t)
    if (i <= 0) return i === 0 ? points[0].left : fallback
    const a = points[i - 1]
    const b = points[i]
    return b.t === a.t ? b.left : a.left + ((b.left - a.left) * (t - a.t)) / (b.t - a.t)
  }
  const path = (pts: HeadroomPoint[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(2)} ${y(p.left).toFixed(2)}`).join(" ")
  const split = Math.max(fromMs, Math.min(toMs, nowMs))
  const limitY = y(0)
  const state = stateOfShare(here.share)
  const tickTimes = ticks?.(fromMs, toMs) ?? []
  const timeAt = (clientX: number) => {
    const r = boxRef.current?.getBoundingClientRect()
    if (!r || r.width <= 0) return null
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width))
    return Math.round((fromMs + f * span) / 900_000) * 900_000
  }
  const scrubPoint = scrub !== null ? headroomAt(index, scrub) : here
  const onScrub = readout
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          const t = timeAt(e.clientX)
          if (t === null) return
          dragRef.current = { id: e.pointerId, day: Math.floor(t / 86_400_000) }
          e.currentTarget.setPointerCapture?.(e.pointerId)
          setScrub(t)
        },
        onPointerMove: (e: React.PointerEvent) => {
          const d = dragRef.current
          if (!d || d.id !== e.pointerId) return
          const t = timeAt(e.clientX)
          if (t === null) return
          const day = Math.floor(t / 86_400_000)
          if (day !== d.day) {
            d.day = day
            haptic("tick")
          }
          setScrub(t)
        },
        onPointerUp: () => {
          dragRef.current = null
        },
        onPointerCancel: () => {
          dragRef.current = null
        },
      }
    : undefined
  const at = scrub ?? atMs
  const tickKey = tickTimes.join(",")
  // The static half, built once per grid step (and per change of state): a
  // scroll re-renders the readout and the dot, not the paths.
  const chart = React.useMemo(() => {
    const past = points.filter((p) => p.t <= split)
    const future = points.filter((p) => p.t >= split)
    if (past.length && future.length && past[past.length - 1].t !== future[0].t) future.unshift(past[past.length - 1])
    const area = past.length > 1 ? `${path(past)} L${x(past[past.length - 1].t).toFixed(2)} 100 L${x(past[0].t).toFixed(2)} 100 Z` : ""
    return (
      <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs>
          <linearGradient id={`hr-${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity={state === "ok" ? 0.2 : 0.28} />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
          {/* Above the limit line: what is OVER the limit. */}
          <clipPath id={`hr-over-${id}`}>
            <rect x="-1" y="-10" width="102" height={limitY + 10} />
          </clipPath>
        </defs>
        {tickTimes.map((t) => (
          <line key={t} x1={x(t)} x2={x(t)} y1="0" y2="100" className="stroke-foreground/10" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {/* Where the binding limit changes, a faint rule: the line goes on, another window now leads. */}
        {runs.slice(1).map((r) => (
          <line key={r.fromMs} x1={x(r.fromMs)} x2={x(r.fromMs)} y1={limitY} y2="100" className="stroke-foreground/15" strokeWidth="1" strokeDasharray="1 2" vectorEffect="non-scaling-stroke" />
        ))}
        <line
          x1="0"
          x2="100"
          y1={limitY}
          y2={limitY}
          className={state === "ok" ? "stroke-muted-foreground/55" : "stroke-current opacity-70"}
          strokeWidth="1"
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
        {area && <path d={area} fill={`url(#hr-${id})`} />}
        {past.length > 1 && (
          <path d={path(past)} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        )}
        {future.length > 1 && (
          <path d={path(future)} fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="2 2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        )}
        {/* The stretch past the limit RED, whatever the state at the pointer
            (dark cockpit: an exceedance is red) — the roster's breach ahead
            drew in the amber of now (Dec 2026 audit). */}
        {points.some((p) => p.left < 0) && (
          <g clipPath={`url(#hr-over-${id})`} className="text-destructive">
            {past.length > 1 && <path d={path(past)} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
            {future.length > 1 && <path d={path(future)} fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
          </g>
        )}
      </svg>
    )
    // The paths follow from these; `x`, `y`, `path` and the ticks are rebuilt each render from the same inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, split, state, tickKey, runs, limitY, id])
  if (points.length < 2) return null
  return (
    <span className={cn("flex w-full flex-col", height == null && "min-h-0 flex-1", wide && "@[44rem]/card:grid @[44rem]/card:grid-cols-[3fr_2fr] @[44rem]/card:gap-x-10", TONE[state], className)} aria-hidden={readout ? undefined : true}>
      <span className={cn("flex min-w-0 flex-col", height == null && "min-h-0 flex-1")}>
      {readout && (
        <span className="mb-1.5 block text-foreground" onClick={() => setScrub(null)}>
          {readout(scrub, scrubPoint)}
        </span>
      )}
      <span
        ref={boxRef}
        className={cn("relative block w-full", height == null && "min-h-0 flex-1", readout && "cursor-crosshair touch-pan-y select-none", wide && "@[44rem]/card:h-[clamp(10rem,38vh,19rem)]!")}
        style={height != null ? { height } : undefined}
        data-morph={morph}
        data-morph-stretch={morph ? "" : undefined}
        {...onScrub}
      >
        {chart}
        <span
          className={cn("absolute size-[6px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2 ring-card", scrub !== null && "opacity-40")}
          style={{ left: `${x(atMs)}%`, top: `${y(onLine(atMs, here.left))}%` }}
        />
        {scrub !== null && (
          <>
            <span className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-foreground/45" style={{ left: `${x(scrub)}%` }} />
            <span
              className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2 ring-card"
              style={{ left: `${x(scrub)}%`, top: `${y(onLine(scrub, scrubPoint.left))}%` }}
            />
          </>
        )}
      </span>
      {/* Which limit binds, stretch by stretch — the one at the pointer lit. */}
      {band && (
        <span ref={bandRef} className="relative mt-1 block h-3.5 w-full overflow-hidden rounded-[4px]">
          {runs.map((r, i) => {
            const l = x(r.fromMs)
            const w = x(r.toMs) - l
            const lit = at >= r.fromMs && at < r.toMs
            return (
              <span
                // By place, not by start: the window moves a grid step at a
                // time as the timeline scrolls, and keyed by its start the
                // first stretch was a new element at every step (Dec 2026 audit).
                key={i}
                className={cn(
                  "absolute inset-y-0 flex items-center justify-center overflow-hidden whitespace-nowrap text-[9px] font-semibold leading-none",
                  lit ? "bg-foreground/[0.16] text-foreground" : i % 2 ? "bg-foreground/[0.05] text-muted-foreground" : "bg-foreground/[0.09] text-muted-foreground",
                  i > 0 && "border-l border-card",
                )}
                style={{ left: `${l}%`, width: `${w}%` }}
              >
                {bandLabel(SHORT[r.binding], (w / 100) * bandPx)}
              </span>
            )
          })}
        </span>
      )}
      {tickLabel && tickTimes.length > 0 && (
        <span className="relative mt-1 block h-3.5 w-full text-[10px] text-muted-foreground tabular-nums">
          {tickTimes.map((t) => {
            const left = x(t)
            if (left < 4 || left > 96) return null
            return (
              <span key={t} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${left}%` }}>
                {tickLabel(t)}
              </span>
            )
          })}
        </span>
      )}
      </span>
      {below && <span className="block min-w-0 text-foreground">{below(scrub)}</span>}
    </span>
  )
}
