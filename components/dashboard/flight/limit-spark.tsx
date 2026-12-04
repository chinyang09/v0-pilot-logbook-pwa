"use client"

/**
 * A rolling limit as a stock-widget SPARKLINE (the owner, Dec 2026: "a modern
 * sparkline with limit line", then, after a stock widget: "flip our widget …
 * I want it as a top limit").
 *
 * What it draws, on a scale from NOTHING USED at the foot to the limit near
 * the top:
 *
 * | | |
 * |---|---|
 * | the line | the hours USED through the limit's own window up to the pointer — solid where it has been, fainter and dashed where the roster takes it (past now) |
 * | under it | a soft wash of its colour, fading to nothing at the foot |
 * | the limit line | a dashed rule near the top: the limit the line climbs toward |
 * | the dot | the pointer's instant, on the line |
 * | the card's extras | faint lines at `ticks` with their dates under the chart, and the limit's figure at the line's end |
 *
 * Dark cockpit: the line is ink while there is room, amber near the limit,
 * red at it — the same state as the figure beside it. The line is drawn in a
 * stretched viewBox with a non-scaling stroke, so it is crisp at any size;
 * the dot is an HTML circle laid over it, which a stretched viewBox would
 * turn into an oval. Only the CHART flies between tile and card
 * (`data-morph`); the dates and the limit's figure sit beside it.
 */

import * as React from "react"
import { cn } from "@/lib/utils"
import { limitSpark, sparkStep, type LimitAt } from "@/lib/utils/dashboard/deck-timeline"
import type { RollingIndex } from "@/lib/utils/roster/rolling-at"

const TONE: Record<LimitAt["state"], string> = {
  ok: "text-foreground",
  caution: "text-status-warning",
  fail: "text-destructive",
}

/** Where the limit line sits, as a share of the chart's height from the top. */
const LIMIT_AT = 0.12
/** The foot's room, so the stroke is not clipped. */
const FOOT = 0.03

export function LimitSpark({
  index,
  limit,
  atMs,
  nowMs,
  height,
  className,
  morph,
  ticks,
  tickLabel,
  limitLabel,
}: {
  index: RollingIndex
  limit: LimitAt
  /** The instant read — the timeline's pointer, else now. */
  atMs: number
  nowMs: number
  /** The chart's height in px; without it the chart fills its box. */
  height?: number
  className?: string
  /** The shared-morph key (`data-morph`), so the tile's line flies into the card's. */
  morph?: string
  /** Instants to rule a faint line at (the card), labelled with `tickLabel` under the chart. */
  ticks?: (fromMs: number, toMs: number) => number[]
  tickLabel?: (t: number) => string
  /** The limit's figure at the line's right end ("90h"). */
  limitLabel?: string
}) {
  const id = React.useId().replace(/:/g, "")
  // The grid is fixed to the clock, so the line is rebuilt only when the
  // instant crosses a step (`limitSpark`), not on every minute of a scroll;
  // the instant itself is laid onto it with the figure beside it.
  const step = sparkStep(limit.id)
  const bucket = Math.floor(atMs / step)
  const spark = React.useMemo(() => limitSpark(index, limit.id, bucket * step), [index, limit.id, bucket, step])
  const { fromMs, toMs, limitMinutes } = spark
  const used = limit.usedMinutes
  const points = React.useMemo(() => {
    const out = spark.points.filter((p) => p.t !== atMs)
    const i = out.findIndex((p) => p.t > atMs)
    out.splice(i < 0 ? out.length : i, 0, { t: atMs, used })
    return out
  }, [spark, atMs, used])
  if (points.length < 2 || limitMinutes <= 0) return null
  const span = toMs - fromMs || 1
  const x = (t: number) => ((t - fromMs) / span) * 100
  // Nothing used at the foot, the limit at `LIMIT_AT` from the top; past the
  // limit the line rises above it, up to the top of the box.
  const scale = limitMinutes / (1 - LIMIT_AT - FOOT)
  const y = (m: number) => Math.max(0, 100 * (1 - FOOT - Math.max(0, m) / scale))
  const path = (pts: { t: number; used: number }[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(2)} ${y(p.used).toFixed(2)}`).join(" ")
  // Where it has been, and where the roster takes it.
  const split = Math.max(fromMs, Math.min(toMs, nowMs))
  const past = points.filter((p) => p.t <= split)
  const future = points.filter((p) => p.t >= split)
  if (past.length && future.length && past[past.length - 1].t !== future[0].t) future.unshift(past[past.length - 1])
  const area = past.length > 1 ? `${path(past)} L${x(past[past.length - 1].t).toFixed(2)} 100 L${x(past[0].t).toFixed(2)} 100 Z` : ""
  const limitY = y(limitMinutes)
  const tickTimes = ticks?.(fromMs, toMs) ?? []
  const chart = (
    <span className={cn("relative block w-full", height == null && "min-h-0 flex-1")} style={height != null ? { height } : undefined} data-morph={morph} data-morph-stretch={morph ? "" : undefined}>
      <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs>
          <linearGradient id={`spark-${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity={limit.state === "ok" ? 0.2 : 0.28} />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {tickTimes.map((t) => (
          <line key={t} x1={x(t)} x2={x(t)} y1="0" y2="100" className="stroke-foreground/10" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {/* The limit: what the line climbs toward. */}
        <line
          x1="0"
          x2="100"
          y1={limitY}
          y2={limitY}
          className={limit.state === "ok" ? "stroke-muted-foreground/55" : "stroke-current opacity-70"}
          strokeWidth="1"
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
        {area && <path d={area} fill={`url(#spark-${id})`} />}
        {past.length > 1 && (
          <path d={path(past)} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        )}
        {future.length > 1 && (
          <path
            d={path(future)}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="1.5"
            strokeDasharray="2 2.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {/* The pointer's instant, on the line. */}
      <span
        className="absolute size-[6px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2 ring-card"
        style={{ left: `${x(atMs)}%`, top: `${y(used)}%` }}
      />
    </span>
  )
  return (
    <span className={cn("flex w-full flex-col", height == null && "min-h-0 flex-1", TONE[limit.state], className)} aria-hidden>
      <span className={cn("relative flex w-full flex-col", height == null && "min-h-0 flex-1")}>
        {chart}
        {limitLabel && (
          <span
            className={cn(
              "pointer-events-none absolute right-0 -translate-y-full pb-0.5 text-[10px] font-medium tabular-nums",
              limit.state === "ok" ? "text-muted-foreground" : "text-current",
            )}
            style={{ top: `${limitY}%` }}
          >
            {limitLabel}
          </span>
        )}
      </span>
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
  )
}
