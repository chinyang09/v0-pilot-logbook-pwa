"use client"

/** The Limits tile: the four rolling limits as one chart, read at the timeline's pointer. */

import type { Requirement } from "@/lib/utils/dashboard/legality"
import { formatDutyClock } from "@/lib/utils/dashboard/duty-status"
import { formatDayAt } from "@/lib/utils/date"
import { type LimitAt, limitsAt, type LimitChange, tightestLimit, nextLimitChange } from "@/lib/utils/dashboard/deck-timeline"
import { useDeckPointerMinute } from "@/hooks/use-deck-pointer"
import { cn } from "@/lib/utils"
import { HeadroomSpark } from "./headroom-spark"
import type { FlightBrief } from "./model"
import type { TileSize } from "@/lib/utils/dashboard/bento"
import { TileRows } from "./tile-rows"
import * as React from "react"

const LIMIT_ORDER = ["duty-14", "duty-28", "flight-28", "flight-365"]

export function limitsOf(brief: FlightBrief): Requirement[] {
  const byId = new Map(brief.status.legality.requirements.filter((r) => r.group === "limits").map((r) => [r.id, r]))
  return LIMIT_ORDER.map((id) => byId.get(id)).filter((r): r is Requirement => !!r)
}

/**
 * The four rolling limits as bars with the hours LEFT (the owner, Nov 2026:
 * the limits tile tracks the four limits; the FDP is the duty tile's) — the
 * TIGHTEST FIRST (the least headroom for its size leads; the owner: "show
 * whichever window has the lowest remaining buffer"), the basis beside the
 * label ("to 23 Nov": logged duties to the last one off), and in plain words
 * where one is near or at its limit.
 */
/**
 * The four limits at the TIMELINE's pointer (the owner, Nov 2026: "limits also
 * change as we scroll the timeline"): continuous windows read at its instant
 * (`limitsAt`), now while it follows the clock — re-read each minute the
 * pointer moves through, and only this tile re-renders for it.
 */
export function useLimitsAtPointer(brief: FlightBrief): { rows: LimitAt[]; atMs: number | null } {
  // To the minute: a scroll crossing no minute re-renders nothing here.
  const pointer = useDeckPointerMinute()
  const minute = Math.floor((pointer ?? brief.now) / 60_000)
  const rows = React.useMemo(() => limitsAt(brief.rolling, minute * 60_000), [brief.rolling, minute])
  return { rows, atMs: pointer }
}

/** A span of a limit: "50:12" under 100 hours, "983h" past it (rounded down — headroom is never overstated). */
export const limitSpan = (min: number) => (Math.abs(min) >= 100 * 60 ? `${Math.trunc(min / 60)}h` : formatDutyClock(Math.max(0, Math.round(min))))

/** The hours USED, rounded up past 100 as what is left is rounded down: 515h used and 484h left of 1,000 read as an hour gone. */
export const usedSpan = (min: number) => (min >= 100 * 60 ? `${Math.ceil(min / 60)}h` : limitSpan(min))

/** "54:35 left", or "0:20 over" past the limit. */
export const leftText = (remaining: number) => (remaining < 0 ? `${limitSpan(-remaining)} over` : `${limitSpan(remaining)} left`)

const LIMIT_TONE: Record<LimitAt["state"], string> = { ok: "text-foreground", caution: "text-status-warning", fail: "text-destructive" }

/**
 * A limit's NEXT CHANGE as signed figures — "+" adds hours, "−" takes them
 * away (the owner, Dec 2026: "we go with + as adding to hours, - as hours
 * reducing"): "−5:10 +4:50" for a day that drops one duty and adds another.
 */
export function changeParts(c: LimitChange): { sign: "+" | "−"; minutes: number }[] {
  const out: { sign: "+" | "−"; minutes: number }[] = []
  if (c.removed > 0) out.push({ sign: "−", minutes: c.removed })
  if (c.added > 0) out.push({ sign: "+", minutes: c.added })
  return out
}

/**
 * "Today", else the day it happens ("6 Dec", "6 Dec 27" past this year) — UTC,
 * the window's own clock. "Today" only on TODAY: a change on the pointer's own
 * day, scrolled to 9 Dec, is "9 Dec" (Dec 2026 audit — it read "Today").
 */
export function changeDay(c: LimitChange, nowMs: number): string {
  if (c.today && Math.floor(c.dayMs / 86_400_000) === Math.floor(nowMs / 86_400_000)) return "Today"
  return formatDayAt(c.dayMs, "UTC", { weekday: false, year: new Date(c.dayMs).getUTCFullYear() !== new Date(nowMs).getUTCFullYear() })
}

export function ChangeFigures({ change, className }: { change: LimitChange; className?: string }) {
  return (
    <span className={cn("tabular-nums", className ?? "inline-flex gap-x-1.5")}>
      {changeParts(change).map((p) => (
        <span key={p.sign} className={cn("whitespace-nowrap", p.sign === "+" ? "text-foreground" : "text-muted-foreground")}>
          {p.sign}
          {limitSpan(p.minutes)}
        </span>
      ))}
    </span>
  )
}

/**
 * The limits tile: ALL FOUR limits as ONE chart (the owner, Dec 2026:
 * "instead of jumping from one chart to another, we track them in one new
 * chart … so user doesn't have to worry about 4 charts"). The line is how
 * close the CLOSEST limit is at each instant IN HOURS (`headroomAt` — the
 * fewest hours left of the four; "not by %", the owner: 10% of 1000h is not
 * 10% of 90h), so it never jumps when another window takes over; the band
 * under it names the binding one (`bindingRuns`).
 *
 * | | |
 * |---|---|
 * | top left | the BINDING limit at the pointer ("Duty 14d" — `tightestLimit`, the fewest hours left), the instant read under it ("Now", or the pointer's) |
 * | top right | what that limit has LEFT, in its state's colour |
 * | middle | the combined line toward the limit line near the top, the band naming which limit binds (`HeadroomSpark`) |
 * | bottom left | that limit's NEXT CHANGE: when, and "−5:10 +4:50" (`nextLimitChange`) |
 * | bottom right | its hours used, large, over a small "/90" |
 */
export function LimitsFace({ brief, size, fill = false }: { brief: FlightBrief; size?: TileSize; fill?: boolean }) {
  const { rows, atMs } = useLimitsAtPointer(brief)
  // The instant the figures are read at, to the minute — where the sparkline's dot sits.
  const readAt = Math.floor((atMs ?? brief.now) / 60_000) * 60_000
  const r = tightestLimit(rows)
  const change = React.useMemo(() => (r ? nextLimitChange(brief.rolling, r.id, readAt) : null), [brief.rolling, r, readAt])
  if (!r) return <p className="text-[12px] text-muted-foreground">Nothing logged yet</p>
  const cols = size?.cols ?? 1.5
  const short = !fill && (size?.rows ?? 1.25) < 1
  const narrow = cols < 1.25
  const tone = LIMIT_TONE[r.state]
  const when = atMs === null ? "Now" : `${brief.day(atMs).replace(/^\w+,?\s*/, "")}${narrow ? "" : ` ${brief.clock(atMs)}`}`
  return (
    <div className={cn("flex flex-col", !fill && "min-h-0 flex-1")}>
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[13px] font-semibold max-[350px]:text-[12px]" data-morph={`lim-name-${r.id}`}>
            {r.short}
          </span>
          {/* Narrow, what is LEFT takes the line under the name, in its
              colour — beside it, it cut the name to "Dut…" (Dec 2026 audit).
              The instant is the timeline's pointer, said over the tiles. */}
          {narrow && (
            <span className={cn("block truncate text-[12px] font-semibold tabular-nums", tone)} data-morph={`lim-left-${r.id}`}>
              {leftText(r.remainingMinutes)}
            </span>
          )}
        </span>
        {!narrow && (
          <span className={cn("shrink-0 whitespace-nowrap text-[12px] font-semibold leading-tight tabular-nums", tone)} data-morph={`lim-left-${r.id}`}>
            {leftText(r.remainingMinutes)}
          </span>
        )}
      </div>
      {/* The tile's own width: beside what is left, "27 Dec 06:00 AM" was cut. */}
      {!narrow && (
        <span className="block truncate text-[11px] leading-tight text-muted-foreground" suppressHydrationWarning>
          {when}
        </span>
      )}
      <div className={cn("my-1 flex flex-col", fill ? "h-20" : "min-h-0 flex-1")}>
        <HeadroomSpark index={brief.rolling} atMs={readAt} nowMs={brief.now} morph="lim-headroom" band={!short} />
      </div>
      <div className="flex items-end justify-between gap-2">
        {change && !narrow ? (
          <span className="min-w-0 leading-tight" data-morph={`lim-change-${r.id}`}>
            <span className="block whitespace-nowrap text-[11px] text-muted-foreground" suppressHydrationWarning>
              {changeDay(change, brief.now)}
            </span>
            {/* One under the other where they do not fit beside the hours used:
                on a 360px phone "+10:25" ran under the "58:30" (Dec 2026). */}
            <ChangeFigures change={change} className="flex flex-wrap gap-x-1.5 text-[11px] font-medium" />
          </span>
        ) : (
          <span />
        )}
        <p className="flex shrink-0 items-baseline leading-none tabular-nums" data-morph={`lim-used-${r.id}`}>
          <span className={cn("font-semibold tracking-tight", short || narrow ? "text-[20px]" : "text-[clamp(22px,6.3vw,26px)] max-[350px]:text-[18px]")}>{usedSpan(r.usedMinutes)}</span>
          <span className="ml-0.5 text-[12px] font-medium text-muted-foreground">/{Math.round(r.limitMinutes / 60)}</span>
        </p>
      </div>
    </div>
  )
}

/**
 * Under a TALL limits tile, every limit at the pointer — what each has left,
 * fewest hours first (it replaced "If This Duty Runs Late", which the owner
 * found of little value: the combined chart already says how close the day
 * runs to each).
 */
export function LimitsEach({ brief, narrow = false }: { brief: FlightBrief; narrow?: boolean }) {
  const { rows } = useLimitsAtPointer(brief)
  // The binding limit is the face's headline already: the list is the REST,
  // fewest hours left first (it read "Duty 14d 7:00 left" twice, Dec 2026).
  const ordered = [...rows].sort((a, b) => a.remainingMinutes - b.remainingMinutes).slice(1)
  return (
    <TileRows
      caption={narrow ? "Others" : "Other Limits"}
      rows={ordered.map((r) => ({
        key: r.id,
        label: r.short,
        sub: narrow ? undefined : `${usedSpan(r.usedMinutes)}/${Math.round(r.limitMinutes / 60)}`,
        value: leftText(r.remainingMinutes),
        tone: r.state === "ok" ? undefined : r.state,
      }))}
    />
  )
}
