"use client"

import { flushSync } from "react-dom"

/**
 * The FDP page's timeline — the rolling limits and the duties that make them,
 * on ONE time axis, read at ONE pointer:
 *
 *    3 Nov          4 Nov          5 Nov            ← dates; gridlines full height
 *   ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄  90h       ← the limit
 *        ╱‾‾‾‾‾‾‾‾╲___╱‾‾‾‾‾┆‾ ‾ ‾ ‾ ‾             ← the rolling total, flown then scheduled
 *   ▐░▓▓▓░▓▓▓░▌┈┈┈┈┈┊       ┆ ▐░▓▓▓░▌               ← duty, its sectors inside, max FDP dotted
 *   ▒▒▒▒▒████████▒▒▒▒▒▒▒▒▒▒┆▒                      ← rest: the minimum solid, then the rest
 *                          ┆
 *                       pointer — everything above is read HERE, to the minute
 *
 * The rolling total is the pipeline's window at an INSTANT (`rolling-at.ts`):
 * a duty in progress counts as far as it has gone, so the line is exact at any
 * zoom, and the pointer reads it to the minute. Both halves sit in one
 * scroller, so they cannot fall out of step.
 *
 * Swipe to move; pinch (ctrl-wheel on a trackpad, or − / +) to zoom smoothly,
 * holding the time under the fingers still. "Now" brings the pointer back to
 * the present. Tap a duty or a rest to open it under the chart; tap the
 * rolling chart to bring that time to the pointer.
 *
 * Plain positioned elements and one SVG, not a chart library, and only what is
 * within a view either side of the screen is drawn — a career is thousands of
 * duties on one axis.
 */

import { PIC_FDP_DISCRETION_MIN, PIC_REST_DISCRETION_MIN } from "@/lib/utils/roster/regulation-definitions"
import { extendKey, shortenKey } from "@/lib/utils/divert-key"
import { ActionRow } from "@/components/ui/action-row"
import { formatDayAt } from "@/lib/utils/date"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { AlertTriangle, ChevronRight, Minus, Plus, X } from "lucide-react"
import { currencyFindings, currencyLapses } from "@/lib/utils/roster/currency-lapses"
import type { Currency } from "@/types/entities/roster.types"
import { cn } from "@/lib/utils"
import { FormSection } from "@/components/ui/form-section"
import { ReadOnlyRow } from "@/components/ui/settings-row"
import { usePreferences } from "@/components/providers/preferences-provider"
import { FDP_COLORS } from "@/components/roster/fdp-colors"
import { formatInstant, formatZulu, tzFormatter } from "@/lib/utils/tz-format"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { pointerState, REST_RULE_LABEL, type DutyBlock, type OpenRest, type RestBefore } from "@/lib/utils/roster/duty-timeline"
import { createRollingIndex, rollingAt, rollingSeries, type RollingIndex, type RollingKind } from "@/lib/utils/roster/rolling-at"
import { analyseDaysOff } from "@/lib/utils/roster/days-off"
import { formatRestSpan, LONG_REST_MIN, restMinimumText } from "@/lib/utils/dashboard/duty-status"

/**
 * A rest's minimum as its rule reads ("10:00 + night", "12:00") — never the
 * span to the night's completion ("11:56"), which read as a miscount.
 */
function minimumOf(
  r: { requiredMinutes: number | null; minimumMinutes?: number; withNight?: boolean },
  clock: (min: number) => string,
  short = false,
): string {
  if (r.requiredMinutes == null) return ""
  if (r.minimumMinutes === undefined) return clock(r.requiredMinutes)
  return short ? clock(r.minimumMinutes) : restMinimumText({ requiredMinutes: r.requiredMinutes, minimumMinutes: r.minimumMinutes, withNight: r.withNight }, clock)
}
import type { ForecastResult, FTLLimits } from "@/types/entities/roster.types"

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const YEAR = 365 * DAY

/** How much time the view spans, and the bounds of a zoom. */
const DEFAULT_SPAN = 7 * DAY
const MIN_SPAN = 3 * HOUR
/**
 * The furthest out a zoom goes is the WHOLE logbook to now (the owner, Nov
 * 2026: "see the entire history till present"), never less than this, never
 * more than `MAX_SPAN_CAP`.
 */
const MAX_SPAN = 180 * DAY
const MAX_SPAN_CAP = 30 * YEAR

/** Geometry, px — the date header, the rolling chart, then the duty deck. */
const AXIS_H = 22
const ROLL_TOP = AXIS_H + 10
const ROLL_H = 120
const DUTY_Y = ROLL_TOP + ROLL_H + 10
const DUTY_H = 36
const REST_Y = DUTY_Y + DUTY_H
const REST_H = 14
const LABEL_H = 14
const REST_LABEL_Y = REST_Y + REST_H + 3
const CHART_H = REST_LABEL_Y + LABEL_H + 5
/** Where the rolling chart's own floor sits in its fill, which carries on fainter behind the duties. */
const ROLL_FLOOR = ROLL_H / (CHART_H - ROLL_TOP)
/** The narrowest a tap target gets, centred on a bar narrower than it. */
const HIT_MIN = 28
/** Labels are 11px semibold tabular figures; this is a character's width. */
const CHAR_PX = 6.6
const LABEL_GAP = 6
/** The fewest pixels between two labelled gridlines: a date ("4 Nov"), and an hour ("08" — narrower, smaller). */
const TICK_MIN_PX = 42
const TICK_HOUR_MIN_PX = 30

/** How far the axis runs past the logbook (and now), either way. */
const AXIS_PAD = 3 * YEAR
/** The widest the scroller's content may be — past it, centred on now. */
const MAX_INNER_PX = 12_000_000

/** A trackpad pinch (ctrl + wheel): how strongly a unit of delta zooms. */
const WHEEL_ZOOM = 0.004


/** A duty that is not a flight duty period, by the code the timeline gives it. */
const NOT_FDP: Record<string, string | undefined> = { SIM: "Simulator", POS: "Positioning" }

const OVER = "var(--status-error)"
const SGT_ZONE = "Asia/Singapore"
const REST = "var(--muted-foreground)"
const NEAR_LIMIT = "var(--status-warning)"

/** A colour at a share of its strength — works for a hex and a CSS variable. */
function tint(color: string, pct: number): string {
  return `color-mix(in oklch, ${color} ${pct}%, transparent)`
}

function hatch(color: string): string {
  return `repeating-linear-gradient(135deg, ${tint(color, 70)} 0 3px, ${tint(color, 20)} 3px 6px)`
}

/** What runs past a limit: red stripes over whatever is beneath. */
const BREACH = `repeating-linear-gradient(135deg, ${OVER} 0 2px, transparent 2px 5px)`
/** The same, extended (or reduced) on the commander's discretion: amber. */
const EXTENDED = `repeating-linear-gradient(135deg, ${NEAR_LIMIT} 0 2px, transparent 2px 5px)`

/** A sector's own length, inside its solid bar: the bar's contrast ink. In the foreground it was grey on white behind a halo. */
const ON_SECTOR = { flown: { color: "var(--background)" }, planned: { color: "var(--primary-foreground)" } } as const
/**
 * A duty's figure over its bar, on a plate of the card's own colour: a bar is
 * tint, solid flying, hatching and red stripes side by side, and no one ink
 * reads over all four ("7:40/12:15" was pale on white across two flights).
 */
const ON_BAR = { color: "var(--foreground)", background: "color-mix(in oklch, var(--card) 86%, transparent)", borderRadius: 4, paddingInline: 3 }

/** The Legality Check's what-if, as the timeline draws it. */
export interface TimelineScenario {
  /** Every duty as the scenario leaves it. */
  blocks: DutyBlock[]
  /** The duties it took out, drawn as outlines where they were. */
  removed: DutyBlock[]
  /** How many problems the check found. */
  problems: number
}

interface RollingView {
  key: RollingKind
  label: string
  /** The limit, minutes. */
  limit: number
  limitName: string
  color: string
}

/** "after": the open rest after the last duty, keyed on that duty. */
type Selection = { kind: "duty" | "rest" | "after"; id: string } | null

function localZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

function startOfDay(ms: number, zulu: boolean): number {
  if (zulu) return Math.floor(ms / DAY) * DAY
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Day starts from `from` to `to` in the display clock (UTC when Zulu). */
function dayStarts(from: number, to: number, zulu: boolean): number[] {
  const out: number[] = []
  if (zulu) {
    for (let t = startOfDay(from, true); t <= to; t += DAY) out.push(t)
    return out
  }
  const d = new Date(startOfDay(from, false))
  while (d.getTime() <= to) {
    out.push(d.getTime())
    d.setDate(d.getDate() + 1) // calendar days, so a DST change is still one day
  }
  return out
}

/** A day's number — consecutive across the axis (a midnight is within 14h of a UTC one). */
const dayNumber = (dayStart: number) => Math.round(dayStart / DAY)

/**
 * The gridline step: the finest that leaves room for its label — hours (a
 * two-figure label, so they can sit closer), then days, then calendar MONTHS
 * once a fortnight is too tight (a whole career on a phone).
 */
const STEPS_H = [1, 2, 3, 6, 12]
const STEPS_D = [1, 2, 7, 14]
const STEPS_M = [1, 2, 3, 6, 12, 24, 60, 120]
type GridStep = { unit: "h" | "d" | "m"; n: number }
function gridStep(pxPerMs: number): GridStep {
  const h = STEPS_H.find((x) => x * HOUR * pxPerMs >= TICK_HOUR_MIN_PX)
  if (h) return { unit: "h", n: h }
  const d = STEPS_D.find((x) => x * DAY * pxPerMs >= TICK_MIN_PX)
  if (d) return { unit: "d", n: d }
  const m = STEPS_M.find((x) => x * 30.44 * DAY * pxPerMs >= TICK_MIN_PX)
  return { unit: "m", n: m ?? STEPS_M[STEPS_M.length - 1] }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
/** The first of each month from `from` to `to`, every `n`th by its number since year 0, in the display clock. */
function monthStarts(from: number, to: number, zulu: boolean, n: number): { ms: number; label: string }[] {
  const out: { ms: number; label: string }[] = []
  const f = new Date(from)
  let y = zulu ? f.getUTCFullYear() : f.getFullYear()
  let m = zulu ? f.getUTCMonth() : f.getMonth()
  for (;;) {
    const ms = zulu ? Date.UTC(y, m, 1) : new Date(y, m, 1).getTime()
    if (ms > to) break
    if (ms >= from && (y * 12 + m) % n === 0) {
      // "Nov 26" — the app's day, less the day; January carries the year's turn.
      out.push({ ms, label: `${MONTHS[m]} ${String(y % 100).padStart(2, "0")}` })
    }
    if (++m === 12) {
      m = 0
      y++
    }
  }
  return out
}

/** A tiny store for the pointer's instant: the readouts follow it, the chart does not re-render for it. */
function createPointerStore(initial: number) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (v: number) => {
      if (v === value) return
      value = v
      for (const l of listeners) l()
    },
    subscribe: (l: () => void) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }
}
type PointerStore = ReturnType<typeof createPointerStore>

const NO_CURRENCIES: readonly Currency[] = []

function usePointer(store: PointerStore): number {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

export function DutyTimeline({
  blocks: logged,
  limits,
  forecast,
  scenario = null,
  onClearScenario,
  currencies = NO_CURRENCIES,
  onRecord,
}: {
  blocks: DutyBlock[]
  limits: FTLLimits
  forecast?: ForecastResult
  scenario?: TimelineScenario | null
  onClearScenario?: () => void
  /** Open the form that records the commander's discretion for a duty (`extendKey` / `shortenKey`). */
  onRecord?: (selection: string) => void
  /** The pilot's documents: each lapse is a marker, and a duty flown on one is a finding. */
  currencies?: readonly Currency[]
}) {
  const blocks = scenario?.blocks ?? logged
  const removed = useMemo(() => scenario?.removed ?? [], [scenario])
  const { preferences } = usePreferences()
  const display = preferences.display
  const zulu = display.useZuluTime ?? true
  const zone = zulu ? "UTC" : localZone()
  const clock = useCallback((ms: number) => formatInstant(ms, display, zone), [display, zone])
  // The other clock beside the pointer's: Singapore time beside Zulu (the
  // home base, and the clock local nights are read in), Zulu beside local.
  const otherClock = useCallback(
    (ms: number) =>
      zulu
        ? `${formatInstant(ms, { ...display, useZuluTime: false }, SGT_ZONE)} SGT`
        : formatZulu(ms, display),
    [display, zulu],
  )
  const duration = useCallback(
    (min: number) => formatMinutesDisplay(min, display.timeFormat),
    [display.timeFormat],
  )
  const fmt = useMemo(() => {
    const hr = tzFormatter(zone, { hour: "2-digit", hourCycle: "h23" }, "hh")
    return {
      // "4 Nov" — the app's day (`formatDay`), less weekday and year.
      dayMonth: (ms: number) => formatDayAt(ms, zone, { weekday: false, year: false }),
      // "08" — the hour alone: ":00" on every line said nothing and cost the
      // room a finer step needs (the owner, Nov 2026).
      hour: (ms: number) => hr.format(new Date(ms)),
    }
  }, [zone])

  const views: RollingView[] = useMemo(
    () => [
      { key: "duty14", label: "Duty 14d", limit: limits.maxDuty14Days * 60, limitName: "14-day duty", color: FDP_COLORS.duty },
      { key: "duty28", label: "Duty 28d", limit: limits.maxDuty28Days * 60, limitName: "28-day duty", color: FDP_COLORS.duty },
      { key: "flight28", label: "Flight 28d", limit: limits.maxFlight28Days * 60, limitName: "28-day flight", color: FDP_COLORS.flight },
      { key: "flight365", label: "Flight 12m", limit: limits.maxFlight365Days * 60, limitName: "12-month flight", color: FDP_COLORS.flight },
    ],
    [limits],
  )
  const [series, setSeries] = useState<RollingKind>("duty14")
  const view = views.find((v) => v.key === series) ?? views[0]

  const index = useMemo(() => createRollingIndex(blocks), [blocks])
  const loggedIndex = useMemo(() => (scenario ? createRollingIndex(logged) : null), [scenario, logged])

  const [span, setSpan] = useState(DEFAULT_SPAN)
  const [width, setWidth] = useState(0)
  const [selection, setSelection] = useState<Selection>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)

  // One clock reading per mount: the "Now" line and the opening view. The
  // page is not kept alive, so it is current every time it is opened.
  const [nowMs] = useState(() => Date.now())
  const [pointer] = useState(() => createPointerStore(Math.floor(nowMs / MIN) * MIN))

  const pxPerMs = width > 0 ? width / span : 0
  // Out to the whole logbook: from the first duty to now, with a margin.
  const maxSpan = useMemo(() => {
    let first = nowMs
    for (const b of blocks) if (b.startMs < first) first = b.startMs
    return Math.min(MAX_SPAN_CAP, Math.max(MAX_SPAN, nowMs - first + 30 * DAY))
  }, [blocks, nowMs])

  // The axis runs years past the logbook either way — as good as endless to
  // scroll, while only what is near the view is ever drawn. At the finest
  // scale a career could outgrow what a browser will lay out, so the width is
  // capped and the range centred on now.
  const { rangeStart, rangeEnd } = useMemo(() => {
    let lo = nowMs
    let hi = nowMs
    for (const b of blocks) {
      if (b.startMs < lo) lo = b.startMs
      if (b.endMs > hi) hi = b.endMs
    }
    let a = lo - AXIS_PAD
    let z = hi + AXIS_PAD
    if (pxPerMs > 0 && (z - a) * pxPerMs > MAX_INNER_PX) {
      const half = MAX_INNER_PX / pxPerMs / 2
      a = Math.max(a, nowMs - half)
      z = Math.min(z, nowMs + half)
    }
    return { rangeStart: startOfDay(a, zulu), rangeEnd: z }
  }, [blocks, nowMs, pxPerMs, zulu])
  const xOf = useCallback((ms: number) => (ms - rangeStart) * pxPerMs, [rangeStart, pxPerMs])
  const wOf = useCallback((a: number, b: number) => Math.max(2, (b - a) * pxPerMs), [pxPerMs])

  // Where the view starts, quantised to a quarter of it, so a scroll
  // re-renders the chart only when what is drawn needs to move on. The
  // pointer reads the exact scroll on every frame without re-rendering it.
  const quantum = span / 4
  const [viewStart, setViewStart] = useState<number | null>(null)
  /** A time to hold at an x in the view across a scale change. */
  const anchorRef = useRef<{ ms: number; x: number } | null>(null)
  /** The exact instant at the centre — the store holds it floored to the minute. */
  const centreRef = useRef(nowMs)

  // A LAYOUT effect: observed after the first paint, the first width came a
  // frame late and that frame was drawn with an empty chart.
  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    let first = true
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0)
      // The FIRST width is rendered before the frame paints: without it the
      // page arrived with an empty chart for a frame or two and then drew it
      // — a second change after the page's own transition (the owner, Dec
      // 2026: "multiple transitions").
      if (first && w > 0) {
        first = false
        flushSync(() => setWidth(w))
        return
      }
      setWidth((prev) => (prev === w ? prev : w))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  /** The scroll the last placement left and the instant it put at the
   *  pointer: `scrollLeft` is whole pixels, and read back it moved the
   *  pointer by up to half a pixel's worth of time (minutes, zoomed out) —
   *  the pointer's time jumped as the page arrived. */
  const placedRef = useRef<{ left: number; centre: number } | null>(null)
  const readView = useCallback(() => {
    const el = scrollerRef.current
    if (!el || pxPerMs === 0) return
    const placed = placedRef.current
    if (placed && placed.left !== el.scrollLeft) placedRef.current = null
    const exact = placedRef.current?.centre
    const left = exact != null ? exact - width / 2 / pxPerMs : rangeStart + el.scrollLeft / pxPerMs
    centreRef.current = left + width / 2 / pxPerMs
    pointer.set(Math.floor(centreRef.current / MIN) * MIN)
    const next = Math.floor(left / quantum) * quantum
    setViewStart((prev) => (prev === next ? prev : next))
  }, [pointer, pxPerMs, quantum, rangeStart, width])

  // Apply a pending anchor once the scale it needs is known: the opening
  // view puts NOW at the pointer, a zoom holds the time under the fingers,
  // and anything else that moves the axis — new data shifting where it
  // starts, a resize — holds the pointer's own time where it was.
  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (!el || pxPerMs === 0) return
    const anchor = anchorRef.current ?? (viewStart == null ? { ms: nowMs, x: width / 2 } : { ms: centreRef.current, x: width / 2 })
    anchorRef.current = null
    el.scrollLeft = Math.max(0, xOf(anchor.ms) - anchor.x)
    placedRef.current = { left: el.scrollLeft, centre: anchor.ms + (width / 2 - anchor.x) / pxPerMs }
    readView()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on a scale change only; viewStart is read for the first run
  }, [pxPerMs, width, xOf, nowMs])

  const scrollRaf = useRef(0)
  const handleScroll = useCallback(() => {
    if (scrollRaf.current) return
    scrollRaf.current = requestAnimationFrame(() => {
      scrollRaf.current = 0
      readView()
    })
  }, [readView])
  useEffect(() => () => cancelAnimationFrame(scrollRaf.current), [])

  /** Bring a time to the pointer. */
  const scrollToTime = useCallback(
    (ms: number) => {
      const el = scrollerRef.current
      if (!el || pxPerMs === 0) return
      const left = Math.max(0, xOf(ms) - width / 2)
      // A jump of more than a few views goes straight there: smooth across
      // months is a long wait for nothing worth watching.
      el.scrollTo({ left, behavior: Math.abs(left - el.scrollLeft) > 3 * width ? "instant" : "smooth" })
    },
    [pxPerMs, width, xOf],
  )

  /** Zoom to `next`, holding the time at `x` (a position in the view) still. */
  const zoomTo = useCallback(
    (next: number, x?: number, heldMs?: number) => {
      const el = scrollerRef.current
      const clamped = Math.min(maxSpan, Math.max(MIN_SPAN, next))
      if (el && pxPerMs > 0) {
        const at = x ?? width / 2
        anchorRef.current = { ms: heldMs ?? rangeStart + (el.scrollLeft + at) / pxPerMs, x: at }
      }
      setSpan(clamped)
    },
    [pxPerMs, rangeStart, width, maxSpan],
  )
  // Read by the native gesture listeners. Written in the LAYOUT phase, beside
  // the scroll it pairs with — a passive effect left a frame in which the
  // new scrollLeft met the old scale, and a pinch held the wrong time still.
  const latest = useRef({ span, zoomTo, scrollToTime, pxPerMs, rangeStart, maxSpan })
  useLayoutEffect(() => {
    latest.current = { span, zoomTo, scrollToTime, pxPerMs, rangeStart, maxSpan }
  })

  // A new what-if is shown where it changed the roster — once per what-if,
  // not on every data refresh that rebuilds the same one.
  const firstChange = useMemo(() => {
    if (!scenario) return null
    const changed = [...scenario.blocks.filter((b) => b.scenario), ...scenario.removed]
    return changed.length ? Math.min(...changed.map((b) => b.startMs)) : null
  }, [scenario])
  useEffect(() => {
    if (firstChange != null) latest.current.scrollToTime(firstChange)
  }, [firstChange])

  // Pinch: the span follows the fingers' spread continuously, and the time
  // that was under them stays under them (so a pinch can also pan). Native
  // listeners, because a passive React touchmove cannot stop the browser
  // zooming the page instead. Applied once per frame.
  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    let pinch: { spread: number; span: number; ms: number } | null = null
    /** A wheel gesture's own running span and held time — the render may not have caught up between events. */
    let wheel: { span: number; ms: number; at: number } | null = null
    let pending: { span: number; x: number; ms: number } | null = null
    let raf = 0
    const flush = () => {
      raf = 0
      if (!pending) return
      latest.current.zoomTo(pending.span, pending.x, pending.ms)
      pending = null
    }
    const queue = (p: { span: number; x: number; ms: number }) => {
      pending = p
      if (!raf) raf = requestAnimationFrame(flush)
    }
    const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const midX = (t: TouchList) => (t[0].clientX + t[1].clientX) / 2 - el.getBoundingClientRect().left
    const msAt = (x: number) => {
      const { pxPerMs: k, rangeStart: r } = latest.current
      return k > 0 ? r + (el.scrollLeft + x) / k : 0
    }
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { spread: spread(e.touches), span: latest.current.span, ms: msAt(midX(e.touches)) }
    }
    const onMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !pinch) return
      e.preventDefault()
      const d = spread(e.touches)
      if (d > 0) queue({ span: (pinch.span * pinch.spread) / d, x: midX(e.touches), ms: pinch.ms })
    }
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null
    }
    // A trackpad pinch arrives as a ctrl-wheel; a plain wheel scrolls the page.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      const x = e.clientX - el.getBoundingClientRect().left
      const now = performance.now()
      const going = wheel && now - wheel.at < 250 ? wheel : null
      const span = Math.min(latest.current.maxSpan, Math.max(MIN_SPAN, (going?.span ?? latest.current.span) * Math.exp(e.deltaY * WHEEL_ZOOM)))
      wheel = { span, ms: going?.ms ?? msAt(x), at: now }
      queue({ span, x, ms: wheel.ms })
    }
    // Safari's own pinch gesture, which would otherwise zoom the page.
    const onGesture = (e: Event) => e.preventDefault()
    el.addEventListener("touchstart", onStart, { passive: true })
    el.addEventListener("touchmove", onMove, { passive: false })
    el.addEventListener("touchend", onEnd, { passive: true })
    el.addEventListener("touchcancel", onEnd, { passive: true })
    el.addEventListener("wheel", onWheel, { passive: false })
    el.addEventListener("gesturestart", onGesture)
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener("touchstart", onStart)
      el.removeEventListener("touchmove", onMove)
      el.removeEventListener("touchend", onEnd)
      el.removeEventListener("touchcancel", onEnd)
      el.removeEventListener("wheel", onWheel)
      el.removeEventListener("gesturestart", onGesture)
    }
  }, [])

  const viewFrom = viewStart ?? nowMs - span / 2
  const drawFrom = viewFrom - span
  const drawTo = viewFrom + 2 * span
  const visible = useMemo(
    () =>
      blocks.filter(
        (b) =>
          (b.restAfter ? Infinity : Math.max(b.endMs, b.showMax ? (b.fdpLimitMs ?? 0) : 0)) > drawFrom &&
          (b.restBefore?.startMs ?? b.startMs) < drawTo,
      ),
    [blocks, drawFrom, drawTo],
  )
  const ghosts = useMemo(() => removed.filter((b) => b.endMs > drawFrom && b.startMs < drawTo), [removed, drawFrom, drawTo])
  const byId = useMemo(() => new Map(blocks.map((b) => [b.id, b])), [blocks])

  // The axis: a gridline per step, full height, midnights stronger. A step
  // under a day labels hours and puts the date on each midnight; a step of a
  // day or more labels dates.
  const axis = useMemo(() => {
    if (pxPerMs === 0) return { lines: [] as { ms: number; midnight: boolean; label: string }[], bands: [] as number[] }
    const step = gridStep(pxPerMs)
    const from = Math.max(drawFrom, rangeStart)
    const to = Math.min(drawTo, rangeEnd)
    const lines: { ms: number; midnight: boolean; label: string }[] = []
    if (step.unit === "m") {
      for (const m of monthStarts(from, to, zulu, step.n)) lines.push({ ms: m.ms, midnight: true, label: m.label })
      return { lines, bands: [] as number[] }
    }
    const days = dayStarts(from, to, zulu)
    if (step.unit === "h") {
      for (const d of days) {
        lines.push({ ms: d, midnight: true, label: fmt.dayMonth(d) })
        for (let h = step.n; h < 24; h += step.n) lines.push({ ms: d + h * HOUR, midnight: false, label: fmt.hour(d + h * HOUR) })
      }
    } else {
      for (const d of days) if (dayNumber(d) % step.n === 0) lines.push({ ms: d, midnight: true, label: fmt.dayMonth(d) })
    }
    const bands = DAY * pxPerMs >= 6 ? days.filter((d) => dayNumber(d) % 2 === 1) : []
    return { lines, bands }
  }, [drawFrom, drawTo, fmt, pxPerMs, rangeEnd, rangeStart, zulu])

  // The rolling line across what is drawn, exact between its breakpoints.
  const chart = useMemo(() => {
    if (pxPerMs === 0) return null
    const points = rollingSeries(index, series, drawFrom, drawTo, [nowMs])
    const before = loggedIndex ? rollingSeries(loggedIndex, series, drawFrom, drawTo, [nowMs]) : null
    const peak = Math.max(view.limit * 1.1, ...points.map((p) => p.v), ...(before ?? []).map((p) => p.v))
    const yOf = (v: number) => ROLL_TOP + ROLL_H - (v / peak) * ROLL_H
    const left = xOf(drawFrom)
    const path = (pts: { t: number; v: number }[]) => pts.map((p, i) => `${i ? "L" : "M"}${(xOf(p.t) - left).toFixed(1)} ${yOf(p.v).toFixed(1)}`).join("")
    // The fill runs on down BEHIND the duty and rest rows to the chart's
    // floor, so the chart reads as one picture rather than stopping in a hard
    // edge above the duties.
    const area = (pts: { t: number; v: number }[]) =>
      pts.length < 2 ? "" : `${path(pts)}L${(xOf(pts[pts.length - 1].t) - left).toFixed(1)} ${CHART_H}L${(xOf(pts[0].t) - left).toFixed(1)} ${CHART_H}Z`
    const flown = points.filter((p) => p.t <= nowMs)
    const ahead = points.filter((p) => p.t >= nowMs)
    return {
      left,
      width: xOf(drawTo) - left,
      flown: path(flown),
      flownArea: area(flown),
      ahead: path(ahead),
      aheadArea: area(ahead),
      before: before ? path(before.filter((p) => p.t >= nowMs)) : "",
      limitY: yOf(view.limit),
      nearY: yOf(view.limit * 0.9),
    }
  }, [drawFrom, drawTo, index, loggedIndex, nowMs, pxPerMs, series, view.limit, xOf])

  const selectedDuty = selection?.kind === "duty" ? (byId.get(selection.id) ?? null) : null
  const restAfter = selection?.kind === "rest" ? (byId.get(selection.id) ?? null) : null
  const openRestOf = selection?.kind === "after" ? (byId.get(selection.id) ?? null) : null
  const restBefore = restAfter?.restBefore ? (byId.get(restAfter.restBefore.previousId) ?? null) : null

  const toggle = useCallback(
    (kind: "duty" | "rest" | "after", id: string) => setSelection((cur) => (cur?.kind === kind && cur.id === id ? null : { kind, id })),
    [],
  )
  // From a rest's detail to one of its duties: select it and bring it to the pointer.
  const showDuty = useCallback(
    (b: DutyBlock) => {
      setSelection({ kind: "duty", id: b.id })
      scrollToTime((b.startMs + b.endMs) / 2)
    },
    [scrollToTime],
  )

  const innerWidth = Math.max(width, (rangeEnd - rangeStart) * pxPerMs)

  // Labels, placed left to right per row; one that would overlap the last
  // placed is left out. A duty says its FDP against its maximum (or its
  // length, where no maximum applies), a sector its block time, a rest its
  // length against its minimum — each in the pilot's duration format.
  const labels = useMemo(() => {
    const out: Label[] = []
    const place = (items: Label[]) => {
      items.sort((a, b) => a.x - b.x)
      let right = -Infinity
      for (const l of items) {
        const half = (l.text.length * CHAR_PX) / 2
        if (l.x - half < right + LABEL_GAP) continue
        out.push(l)
        right = l.x + half
      }
    }
    const duty: Label[] = []
    const sector: Label[] = []
    const rest: Label[] = []
    for (const b of visible) {
      const left = xOf(b.startMs)
      const w = xOf(b.endMs) - left
      const text =
        b.kind === "flight" && b.maxFdpMinutes > 0
          ? `${duration(b.fdpMinutes)}/${duration(b.maxFdpMinutes)}`
          : b.kind === "standby"
            ? `SBY ${duration(b.dutyMinutes)}`
            : b.kind === "ground"
              ? `${b.code} ${duration(b.dutyMinutes)}`
              : duration(b.dutyMinutes)
      // Only where the label fits its own bar: zoomed out, a figure per duty
      // was a "x:xx/xx:xx" over every few pixels, and the pointer's row
      // already reads the duty it is on.
      if (fits(w, text)) duty.push({ key: `d${b.id}`, y: DUTY_Y + 3, x: left + w / 2, text, tone: b.limit === "over" ? (b.extended ? "near" : "over") : null, onBar: true })
      for (const s of b.sectors) {
        if (s.positioning || s.simulator) continue
        const sw = xOf(s.inMs) - xOf(s.outMs)
        const st = duration((s.inMs - s.outMs) / MIN)
        if (fits(sw, st)) sector.push({ key: `s${s.id}`, y: DUTY_Y + DUTY_H - LABEL_H - 2, x: xOf(s.outMs) + sw / 2, text: st, tone: null, onBar: true, sector: s.planned ? "planned" : "flown" })
      }
      const r = b.restBefore
      if (r) {
        // Days once it is days ("8d 8h"), the way the state row and the
        // dashboard say it — "200:05/12:00" is a number nobody reads, against
        // a minimum it passed a week ago.
        const text =
          r.minutes >= LONG_REST_MIN
            ? formatRestSpan(r.minutes, duration)
            : r.requiredMinutes != null
              ? `${duration(r.minutes)}/${minimumOf(r, duration, true)}`
              : duration(r.minutes)
        if (fits(xOf(b.startMs) - xOf(r.startMs), text)) rest.push({ key: `r${b.id}`, y: REST_LABEL_Y, x: (xOf(r.startMs) + xOf(b.startMs)) / 2, text, tone: r.status === "short" ? (r.reduced ? "near" : "over") : null, onBar: false })
      }
    }
    place(duty)
    place(sector)
    place(rest)
    return out
  }, [visible, xOf, duration])

  // A breach of ANY limit, not only the tab being drawn — one hidden behind
  // another tab was not shown at all. The first date per limit: a breach runs
  // on day after day, and three rows of the same one said nothing more.
  const exceedances = useMemo(() => {
    const out: { view: RollingView; date: string; projected: number; limit: number; regulation: string }[] = []
    for (const e of forecast?.exceedances ?? []) {
      const v = views.find((x) => e.limitName.startsWith(x.limitName))
      if (!v || out.some((o) => o.view.key === v.key)) continue
      out.push({ view: v, date: e.date, projected: e.projected, limit: e.limit, regulation: e.limitName.match(/\((Reg [^)]+)\)/)?.[1] ?? "" })
    }
    return out.sort((a, b) => a.date.localeCompare(b.date))
  }, [forecast, views])

  // Para 5 — days off — read off the same blocks the chart draws (the what-if's
  // when there is one). Listed from four weeks back: what is still to be flown,
  // and the month a pilot is about to account for.
  const daysOffState = useMemo(() => analyseDaysOff(scenario?.blocks ?? blocks), [scenario, blocks])
  // One list, in date order: what the schedule is heading for and what the
  // roster breaks are the same question — "what is wrong, and when".
  const findings = useMemo(() => {
    const rows: { key: string; atMs: number; severity: "violation" | "caution"; text: string; source: string; series?: RollingKind; open?: Selection }[] = []
    for (const e of exceedances) {
      const at = Date.parse(`${e.date}T12:00:00Z`)
      rows.push({
        key: e.view.key,
        atMs: at,
        severity: "violation",
        text: `${e.view.label} ${duration(e.projected * 60)}/${duration(e.limit * 60)}`,
        source: e.regulation,
        series: e.view.key,
      })
    }
    for (const f of daysOffState.findings) {
      if (f.atMs < nowMs - 28 * DAY) continue
      rows.push({ key: `${f.rule}${f.atMs}`, atMs: f.atMs, severity: f.severity, text: f.label, source: `Para ${f.rule}` })
    }
    // An FDP that ran past its maximum and a rest that fell short, until the
    // commander's discretion is recorded for them — or, ahead, a schedule
    // that is not legal as it stands. A short rest was red on the chart and
    // in no list (Dec 2026).
    for (const b of scenario?.blocks ?? blocks) {
      if (b.startMs < nowMs - 28 * DAY || b.kind !== "flight" || b.unlogged) continue
      if (b.maxFdpMinutes > 0 && b.fdpMinutes > b.maxFdpMinutes && !b.extended) {
        rows.push({ key: `fdp${b.id}`, atMs: b.startMs, severity: "violation", text: `FDP ${duration(b.fdpMinutes)}/${duration(b.maxFdpMinutes)}`, source: "Para 14", open: { kind: "duty", id: b.id } })
      }
      const r = b.restBefore
      if (r?.status === "short" && !r.reduced && r.requiredMinutes != null) {
        rows.push({ key: `rest${b.id}`, atMs: b.startMs, severity: "violation", text: `Rest ${duration(r.minutes)}, minimum ${minimumOf(r, duration)}`, source: r.rule?.startsWith("4") ? "Para 4" : "Para 3", open: { kind: "rest", id: b.id } })
      }
    }
    // The documents: a duty that flies on an expired one, else one about to lapse.
    for (const f of currencyFindings(currencies, scenario?.blocks ?? blocks, nowMs)) rows.push(f)
    return rows.sort((a, b) => a.atMs - b.atMs).slice(0, 8)
  }, [exceedances, daysOffState, nowMs, duration, currencies, scenario, blocks])
  const lapses = useMemo(() => currencyLapses(currencies), [currencies])
  /** A breach row switches to its limit's tab; every row brings its date to the pointer. */
  const openFinding = (f: { atMs: number; series?: RollingKind; open?: Selection }) => {
    if (f.series) setSeries(f.series)
    if (f.open) setSelection(f.open)
    scrollToTime(f.atMs)
  }

  return (
    <FormSection>
      <div className="space-y-2.5 px-3 py-3">
        <div className="flex items-center justify-between gap-2">
          <PointerClock store={pointer} clock={clock} otherClock={otherClock} dayMonth={fmt.dayMonth} />
          <div className="flex shrink-0 items-center gap-1.5">
            <button type="button" onClick={() => zoomTo(span * 1.6)} aria-label="Zoom out" className="control-surface flex h-9 w-9 items-center justify-center rounded-full">
              <Minus className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => zoomTo(span / 1.6)} aria-label="Zoom in" className="control-surface flex h-9 w-9 items-center justify-center rounded-full">
              <Plus className="h-4 w-4" />
            </button>
            <NowButton store={pointer} nowMs={nowMs} span={span} onNow={() => scrollToTime(nowMs)} />
          </div>
        </div>

        <PointerStateRow store={pointer} blocks={blocks} clock={clock} dayMonth={fmt.dayMonth} duration={duration} />

        <RollingTabs store={pointer} index={index} views={views} value={series} onChange={setSeries} duration={duration} />

        {scenario && (
          <div className="flex items-center justify-between gap-2 rounded-lg py-1 pl-3 pr-1" style={{ background: tint(FDP_COLORS.scenario, 14) }}>
            <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold" style={{ color: FDP_COLORS.scenario }}>
              {scenario.problems > 0 && <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />}
              <span className="truncate">
                What-If · {scenario.problems > 0 ? `${scenario.problems} problem${scenario.problems === 1 ? "" : "s"}` : "Legal"}
              </span>
            </p>
            {onClearScenario && (
              <button type="button" onClick={onClearScenario} className="control-surface h-9 shrink-0 rounded-full px-3.5 text-sm font-medium">
                Clear
              </button>
            )}
          </div>
        )}

        <div className="relative overflow-hidden rounded-lg border border-border/60 bg-card">
          <div
            ref={scrollerRef}
            onScroll={handleScroll}
            className="relative overflow-x-auto overflow-y-hidden overscroll-x-contain scrollbar-hide"
            style={{ height: CHART_H, touchAction: "pan-x pan-y" }}
            role="group"
            aria-label="Duty timeline"
          >
            {pxPerMs > 0 && (
              <div className="relative h-full" style={{ width: innerWidth }}>
                {/* Every other day banded, so a day reads as a column. */}
                {axis.bands.map((d) => (
                  <div key={`band${d}`} className="pointer-events-none absolute bottom-0 bg-foreground/[0.035]" style={{ left: xOf(d), width: DAY * pxPerMs, top: AXIS_H }} />
                ))}
                {/* Gridlines the full height, so where a bar ends can be read off the axis. */}
                {/* Each label is centred ON its line — the line is the instant, so a
                    label beside it read as the hour after. The line starts as a
                    tick under the label rather than running through it. */}
                {axis.lines.map((l) => (
                  <div
                    key={`g${l.ms}`}
                    className={cn("pointer-events-none absolute bottom-0 border-l", l.midnight ? "border-border" : "border-border/40")}
                    style={{ left: xOf(l.ms), top: AXIS_H - 5 }}
                  >
                    <span
                      className={cn(
                        "absolute left-0 -translate-x-1/2 whitespace-nowrap leading-[14px] tabular-nums",
                        l.midnight ? "text-[11px] font-semibold text-foreground" : "text-[10px] text-muted-foreground",
                      )}
                      style={{ top: -(AXIS_H - 8) }}
                    >
                      {l.label}
                    </span>
                  </div>
                ))}
                <div className="pointer-events-none absolute inset-x-0 border-t border-border/50" style={{ top: AXIS_H }} />

                {/* The rolling total: flown, then scheduled; tap to bring a time to the pointer. */}
                {chart && (
                  <svg
                    className="absolute top-0 cursor-pointer"
                    style={{ left: chart.left, width: chart.width, height: CHART_H }}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect()
                      scrollToTime(drawFrom + (e.clientX - r.left) / pxPerMs)
                    }}
                    aria-hidden
                  >
                    <defs>
                      {/* In chart space, so the fade is the same at every height of line. */}
                      <linearGradient id="roll-flown" gradientUnits="userSpaceOnUse" x1="0" y1={ROLL_TOP} x2="0" y2={CHART_H}>
                        <stop offset="0%" style={{ stopColor: view.color, stopOpacity: 0.4 }} />
                        <stop offset={ROLL_FLOOR} style={{ stopColor: view.color, stopOpacity: 0.14 }} />
                        <stop offset="100%" style={{ stopColor: view.color, stopOpacity: 0.04 }} />
                      </linearGradient>
                      <linearGradient id="roll-ahead" gradientUnits="userSpaceOnUse" x1="0" y1={ROLL_TOP} x2="0" y2={CHART_H}>
                        <stop offset="0%" style={{ stopColor: scenario ? FDP_COLORS.scenario : FDP_COLORS.planned, stopOpacity: 0.3 }} />
                        <stop offset={ROLL_FLOOR} style={{ stopColor: scenario ? FDP_COLORS.scenario : FDP_COLORS.planned, stopOpacity: 0.1 }} />
                        <stop offset="100%" style={{ stopColor: scenario ? FDP_COLORS.scenario : FDP_COLORS.planned, stopOpacity: 0.03 }} />
                      </linearGradient>
                    </defs>
                    <line x1={0} x2={chart.width} y1={chart.nearY} y2={chart.nearY} strokeDasharray="3 3" strokeOpacity={0.6} style={{ stroke: NEAR_LIMIT }} />
                    <line x1={0} x2={chart.width} y1={chart.limitY} y2={chart.limitY} strokeWidth={1.5} style={{ stroke: FDP_COLORS.violation }} />
                    <path d={chart.flownArea} fill="url(#roll-flown)" />
                    <path d={chart.aheadArea} fill="url(#roll-ahead)" />
                    {chart.before && <path d={chart.before} fill="none" strokeWidth={1.5} strokeDasharray="5 3" strokeOpacity={0.6} style={{ stroke: FDP_COLORS.planned }} />}
                    <path d={chart.flown} fill="none" strokeWidth={2} style={{ stroke: view.color }} />
                    <path d={chart.ahead} fill="none" strokeWidth={2} strokeDasharray="5 3" style={{ stroke: scenario ? FDP_COLORS.scenario : FDP_COLORS.planned }} />
                  </svg>
                )}

                {/* A duty the what-if took out — an outline where it was. */}
                {ghosts.map((b) => (
                  <span
                    key={`x${b.id}`}
                    className="pointer-events-none absolute rounded-md border-2 border-dashed"
                    style={{ left: xOf(b.startMs), width: wOf(b.startMs, b.endMs), top: DUTY_Y, height: DUTY_H, borderColor: tint(FDP_COLORS.scenario, 70), background: `repeating-linear-gradient(135deg, ${tint(FDP_COLORS.scenario, 25)} 0 2px, transparent 2px 6px)` }}
                    aria-hidden
                  />
                ))}

                {visible.map((b) => (
                  <DutyDeck
                    key={b.id}
                    block={b}
                    xOf={xOf}
                    wOf={wOf}
                    clock={clock}
                    duration={duration}
                    dutySelected={selection?.kind === "duty" && selection.id === b.id}
                    restSelected={selection?.kind === "rest" && selection.id === b.id}
                    afterSelected={selection?.kind === "after" && selection.id === b.id}
                    openEndMs={drawTo}
                    onSelect={toggle}
                  />
                ))}

                {labels.map((l) => (
                  <span
                    key={l.key}
                    className="pointer-events-none absolute -translate-x-1/2 whitespace-nowrap text-[11px] font-semibold leading-[14px] tabular-nums"
                    style={{
                      left: l.x,
                      top: l.y,
                      ...(l.sector ? ON_SECTOR[l.sector] : l.onBar ? ON_BAR : { color: "var(--muted-foreground)" }),
                      ...(l.tone === "over" ? { color: OVER } : l.tone === "near" ? { color: "var(--status-warning)" } : null),
                    }}
                  >
                    {l.text}
                  </span>
                ))}

                {/* Each document's lapse — 00:00 SGT after its last valid day. */}
                {lapses
                  .filter((l) => l.lapseMs > drawFrom && l.lapseMs < drawTo)
                  .map((l) => {
                    // A lapse still ahead is a warning (amber); one already
                    // passed is an expired document (red).
                    const gone = l.lapseMs <= nowMs
                    return (
                      <div
                        key={l.id}
                        className={cn("pointer-events-none absolute bottom-0 border-l-2", gone ? "border-destructive/70" : "border-status-warning/70")}
                        style={{ left: xOf(l.lapseMs), top: AXIS_H }}
                      >
                        <span
                          className={cn(
                            "absolute left-1 top-4 max-w-28 truncate rounded px-1 text-[9px] font-semibold uppercase leading-[12px]",
                            gone ? "bg-destructive/90 text-white" : "bg-status-warning/90 text-background",
                          )}
                        >
                          {l.short} exp
                        </span>
                      </div>
                    )
                  })}

                {/* Now — between what has happened and what is scheduled. */}
                {nowMs > drawFrom && nowMs < drawTo && (
                  <div className="pointer-events-none absolute bottom-0 border-l-2 border-dashed border-foreground/50" style={{ left: xOf(nowMs), top: AXIS_H }}>
                    <span className="absolute left-1 top-1 rounded bg-foreground/80 px-1 text-[9px] font-semibold uppercase leading-[12px] text-background">Now</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Outside the scroller, so they stay put: the limit's figure, and the pointer. */}
          {chart && (
            <span
              className="pointer-events-none absolute left-1.5 -translate-y-full rounded bg-card/80 px-1 text-[10px] font-semibold tabular-nums"
              // The line is FDP_COLORS.violation; the FIGURE is text, which
              // has to clear 4.5:1 (#b04e3a measured 3.6 on the dark card).
              style={{ top: chart.limitY - 1, color: "var(--destructive-text)" }}
            >
              {duration(view.limit)}
            </span>
          )}
          <div className="pointer-events-none absolute bottom-0 left-1/2 z-10 -translate-x-1/2" style={{ top: AXIS_H }} aria-hidden>
            <div className="h-full w-0.5 bg-primary" />
            <div className="absolute -top-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 bg-primary" />
          </div>
        </div>

        {/* The key — a limit is drawn, not coloured: the maximum dotted, the
            minimum rest solid, what runs past either struck red. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11px] text-muted-foreground" aria-hidden>
          <Key swatch={<span className="h-2.5 w-3.5 rounded-sm" style={{ background: tint(FDP_COLORS.duty, 13) }} />} label="Duty" />
          <Key swatch={<span className="h-2.5 w-3.5 rounded-sm" style={{ background: tint(FDP_COLORS.duty, 24) }} />} label="FDP" />
          <Key swatch={<span className="h-2.5 w-3.5 rounded-sm" style={{ background: tint(FDP_COLORS.flight, 90) }} />} label="Flight" />
          <Key swatch={<span className="h-2.5 w-3.5 rounded-sm border-2 border-dotted" style={{ borderColor: FDP_COLORS.duty }} />} label="Max FDP" />
          <Key swatch={<span className="h-2 w-3.5 rounded-sm" style={{ background: tint(REST, 80) }} />} label="Minimum Rest" />
          <Key swatch={<span className="h-2 w-3.5 rounded-sm" style={{ background: tint(REST, 28) }} />} label="Rest" />
          <Key swatch={<span className="h-2.5 w-3.5 rounded-sm" style={{ background: tint(FDP_COLORS.planned, 75) }} />} label="Scheduled" />
          <Key swatch={<span className="h-2.5 w-3.5 rounded-sm" style={{ background: hatch(FDP_COLORS.duty) }} />} label="Standby / Ground" />
          {scenario && <Key swatch={<span className="h-2.5 w-3.5 rounded-sm" style={{ background: tint(FDP_COLORS.scenario, 45) }} />} label="What-If" />}
        </div>

        {/* What the schedule is heading for — a rolling breach, a pattern of
            days off it breaks (para 5). One row shape for both; a tap brings
            it to the pointer. */}
        {findings.length > 0 && (
          <div className="space-y-1">
            {findings.map((f) => (
              <FindingRow key={f.key} severity={f.severity} text={`${fmt.dayMonth(f.atMs)} · ${f.text}`} source={f.source} onClick={() => openFinding(f)} />
            ))}
          </div>
        )}

        {selectedDuty && <DutyDetail block={selectedDuty} clock={clock} duration={duration} onRecord={onRecord} onClose={() => setSelection(null)} />}
        {openRestOf?.restAfter && (
          <OpenRestDetail
            block={openRestOf}
            rest={openRestOf.restAfter}
            nowMs={nowMs}
            clock={clock}
            duration={duration}
            onDuty={showDuty}
            onClose={() => setSelection(null)}
          />
        )}
        {restAfter?.restBefore && (
          <RestDetail
            after={restAfter}
            before={restBefore}
            daysOff={daysOffState.daysOff.filter((o) => o.startMs >= restAfter.restBefore!.signOffMs && o.endMs <= restAfter.startMs).length}
            clock={clock}
            duration={duration}
            onDuty={showDuty}
            onRecord={onRecord}
            onClose={() => setSelection(null)}
          />
        )}
      </div>
    </FormSection>
  )
}

/** One thing the roster breaks, as a row: what and when, then the rule. */
function FindingRow({
  severity,
  text,
  source,
  onClick,
}: {
  severity: "violation" | "caution"
  text: string
  source: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-h-9 w-full items-center justify-between gap-3 rounded-md px-3 py-1.5 text-left text-xs",
        severity === "violation" ? "bg-status-error/10 text-status-error" : "bg-status-warning/10 text-status-warning",
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5 font-semibold">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="tabular-nums">{text}</span>
      </span>
      {source && <span className="shrink-0 opacity-80">{source}</span>}
    </button>
  )
}

interface Label {
  key: string
  y: number
  x: number
  text: string
  tone: "over" | "near" | null
  /** Drawn over a bar rather than on the chart's ground. */
  onBar: boolean
  /** On a sector's solid bar: which one. */
  sector?: "flown" | "planned"
}

/** When the pointer is — the instant, to the minute. */
function PointerClock({
  store,
  clock,
  otherClock,
  dayMonth,
}: {
  store: PointerStore
  clock: (ms: number) => string
  otherClock: (ms: number) => string
  dayMonth: (ms: number) => string
}) {
  const t = usePointer(store)
  return (
    // Two lines, inside the controls' height: beside them a phone had no room.
    <p className="flex min-w-0 flex-col px-1 tabular-nums">
      <span className="truncate text-base min-[400px]:text-lg font-semibold leading-tight">
        {dayMonth(t)} {clock(t)}
      </span>
      <span className="truncate text-xs font-medium leading-tight text-muted-foreground">{otherClock(t)}</span>
    </p>
  )
}

interface StateCell {
  caption: string
  value: string
  over?: boolean
  /** Something the pilot has to put right: amber. */
  caution?: boolean
  muted?: boolean
}

/** The leg at `t`: the one in the air or at the gate, else the next to fly, else the last. */
/** A stored route ("WSSS-WIII-WSSS") as every other page writes one: en dashes. */
const routeText = (route: string | undefined): string => (route ?? "").replace(/-/g, "–")

function legAt(b: DutyBlock, t: number): string {
  const legs = b.sectors.filter((x) => x.from || x.to).slice().sort((x, y) => x.outMs - y.outMs)
  const leg = legs.find((x) => t < x.inMs) ?? legs[legs.length - 1]
  return leg ? `${leg.from}–${leg.to}` : routeText(b.route) || "Duty"
}

/** The three cells of the state row, at the instant `t`. */
function stateCells(
  blocks: readonly DutyBlock[],
  t: number,
  clock: (ms: number) => string,
  dayMonth: (ms: number) => string,
  duration: (min: number) => string,
): [StateCell, StateCell, StateCell] {
  const s = pointerState(blocks, t)
  const none: StateCell = { caption: "", value: "—", muted: true }
  // A duty ahead: when it signs on, and the FDP it asks for against its max.
  const ahead = (next: DutyBlock | null): [StateCell, StateCell] => {
    if (!next) return [{ caption: "Next Duty", value: "None", muted: true }, { ...none, caption: "FDP" }]
    // The date only when it is not the pointer's own day — "5 Nov 01:00Z"
    // did not fit a phone's third of the row.
    const when = dayMonth(next.startMs) === dayMonth(t) ? clock(next.startMs) : `${dayMonth(next.startMs)} ${clock(next.startMs)}`
    if (next.kind !== "flight" || next.maxFdpMinutes <= 0) {
      // Not an FDP: what it is, and how long it runs.
      const what = next.kind === "standby" ? "Standby" : NOT_FDP[next.code] ?? (next.code || "Duty")
      return [{ caption: "Next Duty", value: when, muted: true }, { caption: what, value: duration(next.dutyMinutes), muted: true }]
    }
    // The next duty's FDP is what it will ASK, not a clock running now — so it
    // reads dimmed beside the rest, which is.
    return [
      { caption: "Next Duty", value: when, muted: true },
      { caption: "Next FDP", value: `${duration(next.fdpMinutes)}/${duration(next.maxFdpMinutes)}`, over: next.fdpMinutes > next.maxFdpMinutes, muted: true },
    ]
  }
  if (s.kind === "duty") {
    const b = s.block
    // The caption says what kind of duty it is; the value says WHERE in it the
    // pointer is — the leg being flown, or the next one to fly, or the duty's
    // own code — rather than restating "On Duty".
    const state = b.scenario ? "What-If" : b.isFuture && !b.open ? "Scheduled" : "On Duty"
    if (b.kind === "flight" && b.maxFdpMinutes > 0) {
      // An IN is missing: how long the FDP ran is not known, so it is not said.
      if (b.unlogged && t > (b.unloggedFromMs ?? b.startMs))
        return [{ caption: state, value: legAt(b, t) }, { caption: "FDP", value: "Not logged", caution: true }, { caption: "Flight", value: duration(s.flightMinutes) }]
      return [
        { caption: state, value: legAt(b, t) },
        { caption: "FDP", value: `${duration(s.fdpMinutes)}/${duration(b.maxFdpMinutes)}`, over: s.fdpMinutes > b.maxFdpMinutes && !b.extended, caution: s.fdpMinutes > b.maxFdpMinutes },
        { caption: "Flight", value: duration(s.flightMinutes) },
      ]
    }
    if (b.kind === "standby") {
      return [{ caption: "Standby", value: b.code || "SBY" }, { caption: "Elapsed", value: `${duration(s.dutyMinutes)}/${duration(18 * 60)}` }, { ...none, caption: "Flight" }]
    }
    if (b.kind === "ground") {
      return [{ caption: "Ground Duty", value: b.code || "Ground" }, { caption: "Elapsed", value: duration(s.dutyMinutes) }, { ...none, caption: "Flight" }]
    }
    return [
      { caption: NOT_FDP[b.code] ?? state, value: b.code === "POS" ? legAt(b, t) : b.sectors[0]?.flightNumber || b.code },
      { caption: "Elapsed", value: duration(s.dutyMinutes) },
      // A simulator or positioning duty flies nothing.
      { ...none, caption: "Flight" },
    ]
  }
  if (s.kind === "rest") {
    const req = s.rest.requiredMinutes
    const min = minimumOf(s.rest, duration)
    // Past 100 hours "x:xx/xx:xx" no longer fits a third of a phone's row
    // ("477:23/11…"), so a long rest reads in days and hours and its minimum
    // moves up into the caption.
    const long = s.minutes >= LONG_REST_MIN
    // "So Far", and out of the whole rest where it ends in a duty: the deck's
    // duty tile shows the WHOLE rest to report (21:54) and this showed the
    // rest at the pointer (9:45), both captioned just "Rest" — two numbers
    // for one rest, read against each other (design audit, Dec 2026).
    const caption = req != null ? `Rest So Far · Min ${min}` : "Rest So Far"
    const whole = "status" in s.rest ? s.rest.minutes : null
    const over = "status" in s.rest && s.rest.status === "short" && !s.rest.reduced
    const rest: StateCell =
      s.minutes < 0
        ? { caption: "Rest", value: `In ${duration(-s.minutes)}`, muted: true }
        : long
          ? { caption, value: formatRestSpan(s.minutes), over }
          : { caption, value: whole != null && whole < LONG_REST_MIN ? `${duration(s.minutes)}/${duration(whole)}` : duration(s.minutes), over }
    return [...ahead(s.block), rest]
  }
  return [...ahead(s.next), { ...none, caption: "Rest" }]
}

/**
 * What the pilot was doing at the pointer, in a row of three that never
 * changes height: on duty, the duty / its FDP against the maximum / flight so
 * far; at rest, the next duty / its FDP against the maximum / rest against
 * its minimum. A line of prose wrapped onto a second row as it changed, and
 * the card's height moved under the reader.
 */
function PointerStateRow({
  store,
  blocks,
  clock,
  dayMonth,
  duration,
}: {
  store: PointerStore
  blocks: DutyBlock[]
  clock: (ms: number) => string
  dayMonth: (ms: number) => string
  duration: (min: number) => string
}) {
  const t = usePointer(store)
  const cells = stateCells(blocks, t, clock, dayMonth, duration)
  return (
    <div className="grid grid-cols-[1.4fr_1fr_1fr] rounded-lg bg-muted/50 px-1 py-1">
      {cells.map((c, i) => (
        <div key={i} className="min-w-0 px-1 min-[400px]:px-1.5">
          {/* One line: a second part that does not fit drops whole — on a phone
              the rest's minimum was cut to "Mi…". */}
          <span className="flex h-[1.25em] flex-wrap gap-x-1 overflow-hidden text-[11px] font-medium leading-tight text-muted-foreground">
            {(c.caption || "\u00a0").split(" · ").map((part, j) => (
              <span key={j} className="max-w-full truncate">{j > 0 ? `· ${part}` : part}</span>
            ))}
          </span>
          <span
            className={cn(
              "block truncate text-[13px] font-semibold leading-tight tabular-nums min-[400px]:text-sm",
              c.over ? "text-status-error" : c.caution ? "text-status-warning" : c.muted ? "text-muted-foreground" : "text-foreground",
            )}
          >
            {c.value}
          </span>
        </div>
      ))}
    </div>
  )
}

/** Back to the present — needed only once the pointer has left it. */
function NowButton({ store, nowMs, span, onNow }: { store: PointerStore; nowMs: number; span: number; onNow: () => void }) {
  const t = usePointer(store)
  const atNow = Math.abs(t - nowMs) < Math.max(MIN, span / 200)
  return (
    <button
      type="button"
      onClick={onNow}
      disabled={atNow}
      className="control-surface h-9 shrink-0 rounded-full px-3.5 text-sm font-medium transition-opacity disabled:opacity-40"
    >
      Now
    </button>
  )
}

/** The four rolling limits as at the pointer; the chosen one is drawn. */
function RollingTabs({
  store,
  index,
  views,
  value,
  onChange,
  duration,
}: {
  store: PointerStore
  index: RollingIndex
  views: RollingView[]
  value: RollingKind
  onChange: (k: RollingKind) => void
  duration: (min: number) => string
}) {
  const t = usePointer(store)
  return (
    <div className="grid grid-cols-4 gap-1" role="tablist" aria-label="Rolling limit">
      {views.map((v) => {
        const used = rollingAt(index, v.key, t)
        const pct = v.limit > 0 ? (used / v.limit) * 100 : 0
        // Dark cockpit, as the Flight Deck's limits: ink with room, amber from
        // 80%, red at the limit — never green.
        const bar = pct >= 100 ? "bg-status-error" : pct >= 80 ? "bg-status-warning" : "bg-muted-foreground"
        const active = v.key === value
        return (
          <button
            key={v.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(v.key)}
            className={cn("min-w-0 border-b-2 px-1 pb-1 pt-0.5 text-left transition-colors", active ? "border-foreground text-foreground" : "border-transparent text-muted-foreground")}
          >
            <span className="block truncate text-[11px] font-medium leading-tight">{v.label}</span>
            <span className="block truncate text-xs font-bold leading-tight tabular-nums text-foreground">{duration(used)}</span>
            <span className="block truncate text-[11px] leading-tight tabular-nums text-muted-foreground">/{duration(v.limit)}</span>
            <span className="mt-0.5 block h-1 rounded-full bg-muted">
              <span className={cn("block h-full rounded-full", bar)} style={{ width: `${Math.min(pct, 100)}%` }} />
            </span>
          </button>
        )
      })}
    </div>
  )
}

function Key({ swatch, label }: { swatch: React.ReactNode; label: string }) {
  return (
    <span className="flex items-center gap-1">
      {swatch}
      {label}
    </span>
  )
}

/** Whether a label fits inside a span `width` px wide, with a little air. */
const fits = (width: number, text: string) => width >= text.length * CHAR_PX + 8

/** A tap target at least `HIT_MIN` wide, centred on the bar it opens. */
function hit(left: number, width: number): { left: number; width: number; inset: number } {
  if (width >= HIT_MIN) return { left, width, inset: 0 }
  const pad = (HIT_MIN - width) / 2
  return { left: left - pad, width: HIT_MIN, inset: pad }
}

/**
 * One duty's deck: the duty bar the full height of its row, its sectors
 * inside it top to bottom, its maximum dotted round it while it is still to
 * come, and the rest before it directly under.
 */
function DutyDeck({
  block: b,
  xOf,
  wOf,
  clock,
  duration,
  dutySelected,
  restSelected,
  afterSelected,
  openEndMs,
  onSelect,
}: {
  block: DutyBlock
  xOf: (ms: number) => number
  wOf: (a: number, b: number) => number
  clock: (ms: number) => string
  duration: (min: number) => string
  dutySelected: boolean
  restSelected: boolean
  afterSelected: boolean
  /** Where an open rest is drawn to: the right edge of what is drawn. */
  openEndMs: number
  onSelect: (kind: "duty" | "rest" | "after", id: string) => void
}) {
  const future = b.isFuture
  // The duty and its FDP are ink, scheduled or flown, as on the Flight Deck;
  // only the FLYING still to come is the accent.
  const base = b.scenario ? FDP_COLORS.scenario : FDP_COLORS.duty
  const flightColor = b.scenario ? FDP_COLORS.scenario : future ? FDP_COLORS.planned : FDP_COLORS.flight
  const left = xOf(b.startMs)
  const width = wOf(b.startMs, b.endMs)
  const h = hit(left, width)
  const name = b.kind === "flight" ? NOT_FDP[b.code] ?? (routeText(b.route) || "Duty") : b.kind === "standby" ? "Standby" : `Ground duty ${b.code}`
  const ring = "ring-2 ring-primary ring-offset-1 ring-offset-card"
  const limitAt = b.fdpLimitMs
  // The FDP is what is limited, so a breach runs from where it reached its
  // maximum to its own end — the last on-blocks — never into the post-flight
  // half hour after it, which is duty but not FDP.
  const breachFrom = limitAt != null && !b.unlogged && b.fdpEndMs > limitAt ? Math.max(limitAt, b.startMs) : null
  const isFdp = b.kind === "flight" && b.maxFdpMinutes > 0
  const fdpEnd = Math.max(b.startMs, Math.min(b.fdpEndMs, b.endMs))

  return (
    <>
      <button
        type="button"
        onClick={() => onSelect("duty", b.id)}
        aria-pressed={dutySelected}
        aria-label={`${name}, ${clock(b.startMs)}–${clock(b.endMs)}, duty ${duration(b.dutyMinutes)}${b.maxFdpMinutes > 0 ? `, FDP ${duration(b.fdpMinutes)} of ${duration(b.maxFdpMinutes)}` : ""}${b.limit === "over" ? (b.extended ? ", extended on the commander's discretion" : ", over the FDP limit") : ""}${b.scenario ? ", what-if" : future ? ", scheduled" : ""}`}
        className="absolute"
        style={{ left: h.left, width: h.width, top: DUTY_Y, height: DUTY_H }}
      >
        <span
          className={cn("absolute inset-y-0 rounded-md", (future || b.scenario) && "border border-dashed", dutySelected && ring)}
          style={{ left: h.inset, width, borderColor: tint(base, 40), background: b.kind === "flight" ? tint(base, future || b.scenario ? 10 : 13) : hatch(base) }}
        />
      </button>

      {/* The FDP inside the duty: sign-on to the last on-blocks. What is left
          of the duty after it is the post-flight checks — duty, not FDP. */}
      {isFdp && fdpEnd > b.startMs && (
        <span
          className="pointer-events-none absolute rounded-l-md"
          style={{ left, width: wOf(b.startMs, fdpEnd), top: DUTY_Y, height: DUTY_H, background: tint(base, future || b.scenario ? 18 : 24) }}
          aria-hidden
        />
      )}

      {/* The flying, inside the duty, its full height. */}
      {b.sectors.map((s) => (
        <span
          key={s.id}
          className={cn("pointer-events-none absolute rounded-[3px]", (s.positioning || s.simulator) && "border border-dashed")}
          style={{
            left: xOf(s.outMs),
            width: wOf(s.outMs, s.inMs),
            top: DUTY_Y + 1,
            height: DUTY_H - 2,
            borderColor: flightColor,
            background: s.positioning ? "transparent" : s.simulator ? hatch(flightColor) : tint(flightColor, future || b.scenario ? 75 : 85),
          }}
        />
      ))}

      {/* The FDP maximum, dotted round the window it allows: sign-on to the
          latest on-blocks. */}
      {b.showMax && limitAt != null && limitAt > b.startMs && (
        <span
          className="pointer-events-none absolute rounded-md border-2 border-dotted"
          style={{ left, width: wOf(b.startMs, limitAt), top: DUTY_Y, height: DUTY_H, borderColor: base }}
          aria-hidden
        />
      )}
      {/* The FDP past its maximum, ending at the last on-blocks. */}
      {breachFrom != null && (
        <span className="pointer-events-none absolute" style={{ left: xOf(breachFrom), width: wOf(breachFrom, b.fdpEndMs), top: DUTY_Y, height: DUTY_H, background: b.extended ? EXTENDED : BREACH, borderRight: `2px solid ${b.extended ? "var(--status-warning)" : OVER}` }} aria-hidden />
      )}

      {b.restBefore && (
        <RestBar rest={b.restBefore} signOnMs={b.startMs} future={future} selected={restSelected} xOf={xOf} wOf={wOf} duration={duration} onSelect={() => onSelect("rest", b.id)} />
      )}
      {b.restAfter && b.restAfter.startMs < openEndMs && (
        <OpenRestBar rest={b.restAfter} endMs={openEndMs} future={future} selected={afterSelected} xOf={xOf} wOf={wOf} duration={duration} onSelect={() => onSelect("after", b.id)} />
      )}
    </>
  )
}

/**
 * The rest after the LAST duty: commenced an hour after sign-off, the minimum
 * solid, then the rest running on with no duty to end it — drawn to the edge
 * of what is drawn and faded there, because it has no end yet.
 */
function OpenRestBar({
  rest,
  endMs,
  future,
  selected,
  xOf,
  wOf,
  duration,
  onSelect,
}: {
  rest: OpenRest
  endMs: number
  future: boolean
  selected: boolean
  xOf: (ms: number) => number
  wOf: (a: number, b: number) => number
  duration: (min: number) => string
  onSelect: () => void
}) {
  const left = xOf(rest.startMs)
  const width = wOf(rest.startMs, endMs)
  const h = hit(left, width)
  return (
    <>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Rest after the last duty, minimum ${minimumOf(rest, duration)}`}
        className="absolute"
        style={{ left: h.left, width: h.width, top: REST_Y, height: REST_LABEL_Y + LABEL_H - REST_Y }}
      >
        <span
          className={cn("absolute rounded-bl-sm", future && "border border-r-0 border-t-0 border-dashed", selected && "ring-2 ring-primary ring-offset-1 ring-offset-card")}
          style={{
            left: h.inset,
            top: 0,
            height: REST_H,
            width,
            borderColor: REST,
            background: `linear-gradient(to right, ${tint(REST, future ? 18 : 28)} 70%, transparent)`,
          }}
        />
      </button>
      <span
        className="pointer-events-none absolute rounded-bl-sm"
        style={{ left, width: wOf(rest.startMs, Math.min(rest.minimumEndMs, endMs)), top: REST_Y, height: REST_H, background: tint(REST, future ? 60 : 80) }}
        aria-hidden
      />
    </>
  )
}

function OpenRestDetail({
  block,
  rest,
  nowMs,
  clock,
  duration,
  onDuty,
  onClose,
}: {
  block: DutyBlock
  rest: OpenRest
  nowMs: number
  clock: (ms: number) => string
  duration: (min: number) => string
  onDuty: (b: DutyBlock) => void
  onClose: () => void
}) {
  const sofar = Math.floor((nowMs - rest.startMs) / MIN)
  return (
    <div className="space-y-2 pt-1">
      <DetailHeader
        title="Rest After the Last Duty"
        subtitle={`From ${clock(rest.startMs)} · no duty after it`}
        onClose={onClose}
        closeLabel="Close rest details"
      />
      <div className="overflow-hidden rounded-xl border bg-card">
        {sofar > 0 && <ReadOnlyRow label="Rest So Far" value={formatRestSpan(sofar, duration)} />}
        <ReadOnlyRow label="Minimum" value={minimumOf(rest, duration)} />
        <ReadOnlyRow label="Legal From" value={clock(rest.minimumEndMs)} />
        <ReadOnlyRow label="Rule" value={REST_RULE_LABEL[rest.rule]} />
        <ReadOnlyRow label="Signed Off" value={clock(rest.signOffMs)} />
        <ReadOnlyRow label="Rest Commenced" value={clock(rest.startMs)} />
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <NeighbourRow caption="Before" block={block} when={`Sign-off ${clock(block.endMs)}`} onSelect={() => onDuty(block)} />
      </div>
    </div>
  )
}

/**
 * The rest before a duty, decked under it from when the rest COMMENCES — an
 * hour after the duty before is free of all duties (First Schedule); the hour
 * itself is neither duty nor rest, so nothing is drawn there. Then the minimum
 * the regulation required (solid), then the rest beyond it to the sign-on. A
 * minimum that runs past the sign-on is struck red there, directly under the
 * duty that came too soon.
 */
function RestBar({
  rest,
  signOnMs,
  future,
  selected,
  xOf,
  wOf,
  duration,
  onSelect,
}: {
  rest: RestBefore
  signOnMs: number
  future: boolean
  selected: boolean
  xOf: (ms: number) => number
  wOf: (a: number, b: number) => number
  duration: (min: number) => string
  onSelect: () => void
}) {
  const left = xOf(rest.startMs)
  const width = wOf(rest.startMs, signOnMs)
  const h = hit(left, width)
  const short = rest.status === "short"
  const minEnd = rest.minimumEndMs
  return (
    <>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Rest ${duration(rest.minutes)}${rest.requiredMinutes != null ? `, minimum ${minimumOf(rest, duration)}` : ""}${short ? ", short" : ""}`}
        className="absolute"
        style={{ left: h.left, width: h.width, top: REST_Y, height: REST_LABEL_Y + LABEL_H - REST_Y }}
      >
        <span
          className={cn("absolute rounded-b-sm", future && "border border-t-0 border-dashed", selected && "ring-2 ring-primary ring-offset-1 ring-offset-card")}
          style={{ left: h.inset, top: 0, height: REST_H, width, borderColor: REST, background: tint(REST, future ? 18 : 28) }}
        />
      </button>
      {minEnd != null && (
        <span
          className="pointer-events-none absolute"
          style={{ left: xOf(rest.startMs), width: wOf(rest.startMs, Math.min(minEnd, signOnMs)), top: REST_Y, height: REST_H, background: tint(REST, future ? 60 : 80) }}
          aria-hidden
        />
      )}
      {minEnd != null && minEnd > signOnMs && (
        // The rest still owed when the next duty signed on.
        <span className="pointer-events-none absolute rounded-br-sm" style={{ left: xOf(signOnMs), width: wOf(signOnMs, minEnd), top: REST_Y, height: REST_H, background: rest.reduced ? EXTENDED : BREACH }} aria-hidden />
      )}
    </>
  )
}

function DetailHeader({ title, subtitle, tag, onClose, closeLabel }: { title: string; subtitle: string; tag?: React.ReactNode; onClose: () => void; closeLabel: string }) {
  return (
    <div className="flex items-center justify-between gap-2 px-1">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">
          {title}
          {tag}
        </p>
        <p className="text-xs text-muted-foreground tabular-nums">{subtitle}</p>
      </div>
      <button type="button" onClick={onClose} aria-label={closeLabel} className="control-surface flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

/** "22:13Z · sched 21:50Z" — the schedule said only where it differs. */
function withScheduled(actual: number, scheduled: number | undefined, clock: (ms: number) => string): string {
  if (scheduled == null || Math.abs(actual - scheduled) < MIN) return clock(actual)
  return `${clock(actual)} · sched ${clock(scheduled)}`
}

/** A row whose value carries a verdict colour. */
function VerdictRow({ label, value, tone }: { label: string; value: string; tone: "over" | "near" | null }) {
  return (
    <div className="row-divider flex items-center justify-between gap-3 px-4 py-3.5">
      <span className="shrink-0 text-foreground">{label}</span>
      <span className={cn("min-w-0 text-right", tone === "over" ? "font-semibold text-status-error" : tone === "near" ? "font-medium text-status-warning" : "text-muted-foreground")}>
        {value}
      </span>
    </div>
  )
}

/** A schedule: not begun, or a what-if. A duty under way with nothing logged yet is still marked `isFuture`. */
const ahead = (b: DutyBlock) => b.scenario || (b.isFuture && !b.open && !b.running)

function DutyDetail({
  block: b,
  clock,
  duration,
  onRecord,
  onClose,
}: {
  /** Open the form that records the commander's discretion (`extendKey` / `shortenKey`). */
  onRecord?: (selection: string) => void
  block: DutyBlock
  clock: (ms: number) => string
  duration: (min: number) => string
  onClose: () => void
}) {
  const regs = Array.from(new Set(b.sectors.map((s) => s.registration).filter(Boolean)))
  const aircraft = [b.types.join(", "), regs.join(", ")].filter(Boolean).join(" · ")
  const rest = b.restBefore
  const notFdp = b.kind === "flight" ? NOT_FDP[b.code] : undefined
  const title = notFdp ?? (b.kind === "flight" ? routeText(b.route) || "Duty" : b.kind === "standby" ? "Standby" : b.about || b.code)
  // An IN is missing (`unlogged`): the FDP ran to an instant nobody recorded.
  const fdp =
    b.maxFdpMinutes > 0 && b.unlogged
      ? "Not logged"
      : b.maxFdpMinutes > 0
      ? `${duration(b.fdpMinutes)} of ${duration(b.maxFdpMinutes)} max${b.limit === "over" ? ` · over by ${duration(b.fdpMinutes - b.maxFdpMinutes)}` : ""}`
      : ""
  const over = b.maxFdpMinutes > 0 && !b.unlogged ? b.fdpMinutes - b.maxFdpMinutes : 0
  // Para 13: the commander may extend an FDP by up to 3 hours in UNFORESEEN
  // operational circumstances — never for a duty still to be flown, which is
  // a schedule over its maximum.
  const note = b.discretion?.fdp
  const discretion =
    over <= 0
      ? note
        ? { value: note.reason, tone: null }
        : null
      : ahead(b)
        ? { value: "None for a schedule (para 13)", tone: "over" as const }
        : over > PIC_FDP_DISCRETION_MIN
          ? { value: "Beyond the PIC's 3:00 (para 13)", tone: "over" as const }
          : note
            ? { value: `${duration(over)} of 3:00 · ${note.reason}`, tone: "near" as const }
            : { value: "Not recorded · within the PIC's 3:00", tone: "over" as const }
  const recordOn = onRecord && !ahead(b) && (note || over > 0) ? b.sectors[b.sectors.length - 1]?.id : undefined
  return (
    <div className="space-y-2 pt-1">
      <DetailHeader
        title={title}
        subtitle={`${clock(b.startMs)} – ${clock(b.endMs)}`}
        tag={
          b.scenario ? (
            <span className="ml-1.5 text-xs font-medium" style={{ color: FDP_COLORS.scenario }}>What-If</span>
          ) : b.isFuture ? (
            <span className="ml-1.5 text-xs font-medium" style={{ color: FDP_COLORS.planned }}>Scheduled</span>
          ) : undefined
        }
        onClose={onClose}
        closeLabel="Close duty details"
      />
      <div className="overflow-hidden rounded-xl border bg-card">
        <ReadOnlyRow label="Sign-On" value={withScheduled(b.startMs, b.planned?.startMs, clock)} />
        <ReadOnlyRow label="Sign-Off" value={withScheduled(b.endMs, b.planned?.endMs, clock)} />
        <ReadOnlyRow label="Duty" value={duration(b.dutyMinutes)} />
        {fdp && <VerdictRow label="FDP" value={fdp} tone={b.unlogged || b.extended ? "near" : b.limit} />}
        {discretion && <VerdictRow label="Discretion" value={discretion.value} tone={discretion.tone} />}
        {(notFdp || b.kind === "ground") && <ReadOnlyRow label="FDP" value="Not a flight duty period" />}
        {b.kind === "flight" && b.about && <ReadOnlyRow label="Includes" value={b.about} />}
        {b.kind === "flight" && b.maxFdpMinutes > 0 && !b.unlogged && <ReadOnlyRow label="FDP End" value={`${clock(b.fdpEndMs)} · last on-blocks`} />}
        {b.showMax && b.fdpLimitMs != null && <ReadOnlyRow label="Latest On-Blocks" value={clock(b.fdpLimitMs)} />}
        {b.kind === "standby" && b.limit === "over" && <VerdictRow label="Limit" value="Over the 18:00 standby cap" tone="over" />}
        {b.kind === "flight" && !notFdp && <ReadOnlyRow label="Flight Time" value={duration(b.flightMinutes)} />}
        {b.kind === "flight" && !notFdp && (
          <ReadOnlyRow label="Sectors" value={String(b.sectors.filter((s) => !s.positioning && !s.simulator).length)} />
        )}
        {aircraft && <ReadOnlyRow label="Aircraft" value={aircraft} />}
        {rest && (
          <VerdictRow
            label="Rest Before"
            value={rest.requiredMinutes ? `${formatRestSpan(rest.minutes, duration)} · min ${minimumOf(rest, duration)}` : formatRestSpan(rest.minutes, duration)}
            tone={rest.status === "short" ? (rest.reduced ? "near" : "over") : rest.status === "tight" ? "near" : null}
          />
        )}
      </div>
      {recordOn && <ActionRow label={note ? "Change Discretion" : "Record Discretion"} onClick={() => onRecord!(extendKey(recordOn))} />}
      {b.sectors.length > 0 && (
        <div className="overflow-hidden rounded-xl border bg-card">
          {b.sectors.map((s) => (
            <div key={s.id} className="row-divider flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {s.flightNumber || "—"} <span className="text-muted-foreground">{s.from}–{s.to}</span>
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {[s.type, s.registration, s.positioning ? "Positioning" : "", s.simulator ? "Simulator" : "", s.planned ? "Scheduled" : ""].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm tabular-nums">{clock(s.outMs)} – {clock(s.inMs)}</p>
                <p className="text-xs text-muted-foreground tabular-nums">{duration((s.inMs - s.outMs) / MIN)}</p>
                {!s.planned && s.scheduled && (Math.abs(s.scheduled.startMs - s.outMs) >= MIN || Math.abs(s.scheduled.endMs - s.inMs) >= MIN) && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    sched {clock(s.scheduled.startMs)} – {clock(s.scheduled.endMs)}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function RestDetail({
  after,
  before,
  daysOff,
  clock,
  duration,
  onDuty,
  onRecord,
  onClose,
}: {
  onRecord?: (selection: string) => void
  after: DutyBlock
  before: DutyBlock | null
  /** Days off (para 5) this rest holds. */
  daysOff: number
  clock: (ms: number) => string
  duration: (min: number) => string
  onDuty: (b: DutyBlock) => void
  onClose: () => void
}) {
  const rest = after.restBefore!
  const short = rest.status === "short"
  const owed = rest.requiredMinutes != null ? rest.requiredMinutes - rest.minutes : null
  // Para 3(2): the commander may reduce a minimum rest by no more than 2 hours
  // in unforeseen circumstances, "if the requirement for a local night, where
  // required, is satisfied" — and never on a schedule.
  const nightRequired = rest.rule === "3d" || rest.rule === "4a" || rest.rule === "4b"
  const note = after.discretion?.rest
  const discretion =
    !short || owed == null || owed <= 0
      ? note
        ? { value: note.reason, tone: null }
        : null
      : ahead(after)
        ? { value: "None for a schedule (para 3(2))", tone: "over" as const }
        : owed <= PIC_REST_DISCRETION_MIN && (!nightRequired || rest.includesLocalNight)
          ? note
            ? { value: `${duration(owed)} of 2:00 · ${note.reason}`, tone: "near" as const }
            : { value: "Not recorded · within the PIC's 2:00", tone: "over" as const }
          : { value: "Beyond the PIC's 2:00 (para 3(2))", tone: "over" as const }
  const recordOn = onRecord && after.kind === "flight" && !ahead(after) && (note || (short && (owed ?? 0) > 0)) ? after.sectors[0]?.id : undefined
  return (
    <div className="space-y-2 pt-1">
      <DetailHeader
        title={`Rest ${formatRestSpan(rest.minutes, duration)}`}
        subtitle={`${clock(rest.startMs)} – ${clock(after.startMs)}`}
        tag={
          short ? (
            <span className={cn("ml-1.5 text-xs font-semibold", rest.reduced ? "text-status-warning" : "text-status-error")}>{rest.reduced ? "Reduced" : "Short"}</span>
          ) : rest.status === "tight" ? (
            <span className="ml-1.5 text-xs font-semibold text-status-critical">Close to Minimum</span>
          ) : undefined
        }
        onClose={onClose}
        closeLabel="Close rest details"
      />
      <div className="overflow-hidden rounded-xl border bg-card">
        <VerdictRow label="Rest" value={formatRestSpan(rest.minutes, duration)} tone={short && !rest.reduced ? "over" : short || rest.status === "tight" ? "near" : null} />
        {rest.requiredMinutes != null && <ReadOnlyRow label="Minimum" value={minimumOf(rest, duration)} />}
        {rest.minimumEndMs != null && <ReadOnlyRow label="Legal From" value={clock(rest.minimumEndMs)} />}
        {rest.rule && <ReadOnlyRow label="Rule" value={REST_RULE_LABEL[rest.rule]} />}
        {rest.includesLocalNight != null && <ReadOnlyRow label="Local Night (SGT)" value={rest.includesLocalNight ? "Included" : "Not included"} />}
        {short && owed != null && owed > 0 && <VerdictRow label="Short By" value={duration(owed)} tone={rest.reduced ? "near" : "over"} />}
        {discretion && <VerdictRow label="Discretion" value={discretion.value} tone={discretion.tone} />}
        {daysOff > 0 && <ReadOnlyRow label="Days Off (Para 5)" value={String(daysOff)} />}
        {!short && owed != null && <ReadOnlyRow label="Margin" value={duration(-owed)} />}
        <ReadOnlyRow label="Signed Off" value={clock(rest.signOffMs)} />
        <ReadOnlyRow label="Rest Commenced" value={clock(rest.startMs)} />
      </div>
      {recordOn && <ActionRow label={note ? "Change Discretion" : "Record Discretion"} onClick={() => onRecord!(shortenKey(recordOn))} />}
      <div className="overflow-hidden rounded-xl border bg-card">
        {before && <NeighbourRow caption="Before" block={before} when={`Sign-off ${clock(before.endMs)}`} onSelect={() => onDuty(before)} />}
        <NeighbourRow caption="After" block={after} when={`Sign-on ${clock(after.startMs)}`} onSelect={() => onDuty(after)} />
      </div>
    </div>
  )
}

function NeighbourRow({ caption, block: b, when, onSelect }: { caption: string; block: DutyBlock; when: string; onSelect: () => void }) {
  const name = b.kind === "flight" ? NOT_FDP[b.code] ?? (routeText(b.route) || "Duty") : b.kind === "standby" ? "Standby" : b.code
  return (
    <button type="button" onClick={onSelect} className="row-divider flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{caption}</p>
        <p className="truncate text-sm font-medium">{name}</p>
      </div>
      <span className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground tabular-nums">
        {when}
        <ChevronRight className="h-4 w-4" />
      </span>
    </button>
  )
}
