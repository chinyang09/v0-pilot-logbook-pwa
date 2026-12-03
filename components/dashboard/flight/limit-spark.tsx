"use client"

/**
 * A rolling limit as a SPARKLINE (the owner, Dec 2026: "instead of a bar for
 * limits … a modern sparkline with limit line. Tracking hours left. That'll be
 * more attention grabbing and classy").
 *
 * What it draws, on a scale from the full allowance at the top to NOTHING LEFT
 * at the foot:
 *
 * | | |
 * |---|---|
 * | the line | the hours LEFT through the limit's own window up to the pointer — solid where it has been, fainter and dashed where the roster takes it (past now) |
 * | under it | a soft wash of its colour, fading to nothing at the foot |
 * | the limit line | a dashed rule at the foot: no hours left — what the line must not reach |
 * | the dot | the pointer's instant, on the line |
 *
 * Dark cockpit: the line is ink while there is room, amber near the limit,
 * red at it — the same state as the figure beside it. The line is drawn in a
 * stretched viewBox with a non-scaling stroke, so it is crisp at any width;
 * the dot is an HTML circle laid over it, which a stretched viewBox would
 * turn into an oval.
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

/** The line's room inside the box, top and foot, so the stroke and the dot are not clipped. */
const PAD = 2

export function LimitSpark({
  index,
  limit,
  atMs,
  nowMs,
  height = 14,
  className,
  morph,
}: {
  index: RollingIndex
  limit: LimitAt
  /** The instant read — the timeline's pointer, else now. */
  atMs: number
  nowMs: number
  height?: number
  className?: string
  /** The shared-morph key (`data-morph`), so the tile's line flies into the card's. */
  morph?: string
}) {
  const id = React.useId().replace(/:/g, "")
  // The grid is fixed to the clock, so the line is rebuilt only when the
  // instant crosses a step (`limitSpark`), not on every minute of a scroll;
  // the instant itself is laid onto it with the figure beside it.
  const step = sparkStep(limit.id)
  const bucket = Math.floor(atMs / step)
  const spark = React.useMemo(() => limitSpark(index, limit.id, bucket * step), [index, limit.id, bucket, step])
  const { fromMs, toMs, limitMinutes } = spark
  const at = { t: atMs, left: limit.remainingMinutes }
  const points = React.useMemo(() => {
    const out = spark.points.filter((p) => p.t !== atMs)
    const i = out.findIndex((p) => p.t > atMs)
    out.splice(i < 0 ? out.length : i, 0, at)
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `at` is its two fields
  }, [spark, atMs, limit.remainingMinutes])
  if (points.length < 2 || limitMinutes <= 0) return null
  const W = 100
  const span = toMs - fromMs || 1
  const x = (t: number) => ((t - fromMs) / span) * W
  // Hours left from the full allowance (top) to none (the foot); past the
  // limit it sits on the limit line rather than below the box.
  const y = (left: number) => PAD + (1 - Math.min(1, Math.max(0, left / limitMinutes))) * (height - 2 * PAD)
  const path = (pts: { t: number; left: number }[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(2)} ${y(p.left).toFixed(2)}`).join(" ")
  // Where it has been, and where the roster takes it.
  const split = Math.max(fromMs, Math.min(toMs, nowMs))
  const past = points.filter((p) => p.t <= split)
  const future = points.filter((p) => p.t >= split)
  if (past.length && future.length && past[past.length - 1].t !== future[0].t) future.unshift(past[past.length - 1])
  const area = past.length > 1 ? `${path(past)} L${x(past[past.length - 1].t).toFixed(2)} ${height} L${x(past[0].t).toFixed(2)} ${height} Z` : ""
  const foot = height - PAD
  return (
    <span
      className={cn("relative block w-full", TONE[limit.state], className)}
      style={{ height }}
      data-morph={morph}
      data-morph-stretch={morph ? "" : undefined}
      aria-hidden
    >
      <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none">
        <defs>
          <linearGradient id={`spark-${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity={limit.state === "ok" ? 0.16 : 0.24} />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* The limit line: no hours left. */}
        <line
          x1="0"
          x2={W}
          y1={foot}
          y2={foot}
          className={limit.state === "ok" ? "stroke-muted-foreground/45" : "stroke-current opacity-60"}
          strokeWidth="1"
          strokeDasharray="2 2"
          vectorEffect="non-scaling-stroke"
        />
        {area && <path d={area} fill={`url(#spark-${id})`} />}
        {past.length > 1 && (
          <path d={path(past)} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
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
        className="absolute size-[5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2 ring-card"
        style={{ left: `${x(at.t)}%`, top: y(at.left) }}
      />
    </span>
  )
}
