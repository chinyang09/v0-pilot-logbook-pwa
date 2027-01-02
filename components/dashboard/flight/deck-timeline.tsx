"use client"

/**
 * The Flight Deck's TIMELINE (the owner, Nov 2026: "instead of timeline being
 * shown on a flight card, and selection of flights turning the pop up — a
 * working timeline, similar to that of FDP, but I want the look of the
 * timeline we have now. So we can scroll and select a duty. And the widgets
 * all work around the scrollable timeline").
 *
 * One strip across the top of the page, in the duty strip's look — its marks
 * behind the bars; the rest before each duty solid to
 * where its minimum is met, a shortfall red; each duty from report to off duty
 * with its FDP darker inside it and its legs filled; the Reg 14 maximum a
 * dotted outline on a duty still to fly — scrolled sideways under a FIXED
 * POINTER at its centre, as the FDP page's chart is.
 *
 * | | |
 * |---|---|
 * | the duty the page is about | the one under the pointer, else the next after it (`selectAt`) — published as it changes (`setChosenDuty`), so the page re-renders only when the pointer crosses into another duty |
 * | the limits | read at the pointer, minute by minute (`useDeckPointerMinute`) — the strip itself never re-renders for the pointer |
 * | a tap | brings the instant tapped to the pointer — on a duty, in a rest, anywhere |
 * | following now | until it is scrolled; back within ten minutes of now it follows again, and the header's Now brings it home |
 * | < and > | the first duty to report after the POINTER, the last to finish before it (`neighbourDuty`) — in a rest that is the duty either side of it, never one beyond |
 * | zoom | a pinch, ctrl-wheel or − / + keys — an hour from 2px to 120px; a pinch holds the time under the FINGERS, a wheel under the cursor (so a pinch pans too), as the FDP chart does; the keys hold the pointer's |
 * | no end | the strip lays out a WINDOW of time round an anchor and moves it on to the pointer whenever the pointer comes to rest near an edge, or a jump lands outside it (`deckWindow`, `needsRecentre`) — it scrolls into the past and the future without end |
 * | marks | full-height lines (`deckTicks`): a firmer one and a figure each MAJOR interval — an hour to a day, the shortest whose figures keep well apart, never a figure under the hour — a faint one each MINOR interval inside it (down to 15 minutes), every midnight bold, a dated one up to its date ("28 Nov", "3 Jan 27" outside this year) |
 *
 * It is one ROW of the deck tall (`height`, the grid's row). The marks are
 * drawn as LINES, each on a whole pixel, and only round what is on screen:
 * the repeating
 * gradients they were drawn with landed between device pixels at the strip's
 * fractional scale and blurred, and the thin ones vanished (the owner's
 * report, round 50).
 */

import * as React from "react"
import { cn } from "@/lib/utils"
import { RollingText } from "@/components/ui/rolling-text"
import { HOME_CLOCK, midnightOf, wall } from "@/lib/utils/home-clock"
import type { DutyBlock } from "@/lib/utils/roster/duty-timeline"
import { ChevronLeft, ChevronRight } from "lucide-react"
import {
  DECK_PX_PER_HOUR_MAX,
  DECK_PX_PER_HOUR_MIN,
  choosableOf,
  clockMarks,
  dayLabelEvery,
  deckTicks,
  deckWindow,
  needsRecentre,
  neighbourDuty,
  jumpTargetOf,
  selectAt,
  type Selectable,
} from "@/lib/utils/dashboard/deck-timeline"
import { setChosenDuty } from "@/hooks/use-dashboard-duty"
import { DUTY_FILL, FDP_FILL } from "./duty-clock"
import { getDeckPointer, requestDeckNow, setDeckPointer, setDeckSettled, useDeckAtRequest, useDeckDetached, useDeckNowRequest, useDeckPointer } from "@/hooks/use-deck-pointer"

const H = 3_600_000
const MIN = 60_000
const DAY_MS = 24 * H
/** How close to now a scroll comes to rest and follows the clock again. */
const NOW_SNAP_MS = 10 * MIN
/** The strip's scale: a phone shows about a day, a wide page a little more of it. */
const pxPerHourFor = (width: number) => Math.max(14, Math.min(30, width / 22))
/** The widest strip laid out, px — the FDP page's limit: the window's span is this much at the scale. */
const MAX_INNER_PX = 12_000_000

export interface DeckTimelineProps {
  blocks: readonly DutyBlock[]
  /** The duties a pointer can select (flying and standby) — ground duties are drawn, not chosen. */
  selectable: ReadonlySet<string>
  /** The duty the page is about. */
  selectedId: string | null
  now: number
  zulu: boolean
  /** A point in time as the app writes one, and a day. */
  clock: (ms: number) => string
  day: (ms: number) => string
  /** The OTHER clock at an instant — home base (SGT) beside Zulu, Zulu beside home base — for the pointer's label. */
  otherClock?: (ms: number) => string
  /** Its height, px — one row of the deck's grid. */
  height: number
}

/** The top line (the pointer's label, the days) and the bottom one (the hours), px. */
const TOP_PX = 22
const FOOT_PX = 16
/** The hours' figures' row, under the strip (h-3.5). */
const HOURS_ROW_PX = 14
/** A minor line's spacing at which it starts to fade in — `deckTicks`' threshold; fully drawn at twice it. */
const MINOR_FADE_FROM_PX = 20
/** How strongly a unit of a trackpad pinch's (ctrl-wheel) delta zooms. */
const WHEEL_ZOOM = 0.01
const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

// Memoised: the page re-renders whenever its model moves (a lookup answering,
// a tile's data), and the strip — every mark, bar and rolling digit of the
// pointer's label — has nothing to redraw for that unless its own props moved.
export const DeckTimeline = React.memo(function DeckTimeline({ blocks, selectable, selectedId, now, zulu, clock, day, otherClock, height }: DeckTimelineProps) {
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const [width, setWidth] = React.useState(0)
  React.useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentBoxSize?.[0]?.inlineSize ?? e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The scale: the width's default until the pilot zooms (kept while the page is up).
  const [zoom, setZoom] = React.useState<number | null>(null)
  const pxH = zoom ?? pxPerHourFor(width || 360)
  const midnight = React.useCallback(
    (ms: number) => midnightOf(ms, zulu),
    [zulu],
  )
  const minuteOfDay = React.useCallback((ms: number) => {
    const d = wall(ms, zulu)
    return d.getUTCHours() * 60 + d.getUTCMinutes()
  }, [zulu])
  // The one place on the deck that names the clock everything under it is in:
  // Zulu has its Z, home base's is said.
  const pointerClock = React.useMemo(() => (zulu ? clock : (ms: number) => `${clock(ms)} ${HOME_CLOCK}`), [zulu, clock])
  // A day as the strip writes it: the pilot's day, and its two-digit year
  // whenever it is not this year's (the owner, Nov 2026: "there is no way to
  // tell which year it is") — "3 Jan 27", in the dates and the pointer's label.
  const yearOf = React.useCallback((ms: number) => wall(ms, zulu).getUTCFullYear(), [zulu])
  const thisYear = yearOf(now)
  const dayY = React.useCallback(
    (ms: number) => {
      const y = yearOf(ms)
      return y === thisYear ? day(ms) : `${day(ms)} ${String(y).slice(-2)}`
    },
    [day, yearOf, thisYear],
  )
  // A day's number on the display clock — so "every second day" is the same days at every scroll.
  const dayNumber = React.useCallback((midnightMs: number) => {
    return Math.floor(wall(midnightMs + 12 * H, zulu).getTime() / (24 * H))
  }, [zulu])
  // The window laid out: the span a browser can lay out at this scale, round
  // an anchor DAY — today's until the window has to move on, so a minute's
  // tick does not move the strip. It moves on to the pointer (`recentre`).
  const nowDay = Math.floor(now / DAY_MS)
  const [anchorDay, setAnchorDay] = React.useState<number | null>(null)
  // The instant the drawn stretch is centred on (below, by the marks).
  const [viewAt, setViewAt] = React.useState<number | null>(null)
  const spanMs = (MAX_INNER_PX / pxH) * H
  const { fromMs, toMs } = React.useMemo(
    () => deckWindow((anchorDay ?? nowDay) * DAY_MS + 12 * H, spanMs, midnight),
    [anchorDay, nowDay, spanMs, midnight],
  )
  const recentre = React.useCallback((t: number | null) => setAnchorDay(t === null ? null : Math.floor(t / DAY_MS)), [])
  const pad = Math.round(width / 2)
  const xOf = React.useCallback((ms: number) => ((ms - fromMs) / H) * pxH, [fromMs, pxH])
  const tOf = React.useCallback((x: number) => fromMs + (x / pxH) * H, [fromMs, pxH])
  const inner = xOf(toMs)

  const choosable = React.useMemo<Selectable[]>(
    () => choosableOf(blocks.filter((b) => selectable.has(b.id))),
    [blocks, selectable],
  )

  /* ── The pointer ─────────────────────────────────────────────────────── */
  // Read, never subscribed to: the strip itself does not re-render for the
  // pointer — only the few small parts that show it do (`PointerLabel`,
  // `DayLabels`, `NowLine`, `JumpButtons`). It re-rendered its every mark and
  // bar on each frame of a scroll, as the FDP chart never did.
  const pointerRef = React.useRef<number | null>(getDeckPointer())
  // The day and clock as the strip writes them, for the scroll's own handler.
  const dayRef = React.useRef(dayY)
  const clockRef = React.useRef(clock)
  React.useEffect(() => {
    dayRef.current = dayY
    clockRef.current = clock
  }, [dayY, clock])
  const nowRef = React.useRef(now)
  React.useEffect(() => {
    nowRef.current = now
  }, [now])
  // The window as last laid out, for callbacks that ask whether an instant is in it.
  const windowRef = React.useRef({ fromMs, toMs })
  React.useEffect(() => {
    windowRef.current = { fromMs, toMs }
  }, [fromMs, toMs])
  // A scroll the page made itself (following the clock, a resize) is not the pilot's.
  const ownScroll = React.useRef<number | null>(null)
  // The part of a placement the scroll offset could not take. An engine keeps
  // `scrollLeft` to whole (or device) pixels, so placing an instant left it up
  // to half a pixel off the pointer, a different amount at every step of a
  // zoom — the bars shook about the pointer and the now line sat a pixel
  // beside it (the owner, Dec 2026). The content is moved by that remainder
  // (a transform), and every reading of the pointer adds it back, so the
  // instant placed is EXACTLY under the pointer.
  const residual = React.useRef(0)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const setResidual = React.useCallback((r: number) => {
    residual.current = r
    const c = contentRef.current
    if (c) c.style.transform = r ? `translate3d(${-r}px,0,0)` : ""
  }, [])
  // The content coordinate under the pointer.
  const atPointer = React.useCallback((el: HTMLElement) => el.scrollLeft + residual.current, [])
  // The duty last published as chosen (undefined: none yet).
  const lastChosen = React.useRef<string | null | undefined>(undefined)
  // A time tapped in a card moves the pointer but keeps THAT card's duty
  // chosen (a max IN lies in the rest after it, where the pointer would choose
  // the next duty and the card would change under the finger). Held until the
  // pilot moves the strip themselves.
  const pinned = React.useRef<{ id: string | null } | null>(null)
  // A travel to an instant (`placeAt(t, true)`) is the strip's OWN animation,
  // scrollLeft written per frame — never the browser's smooth scroll. A touch
  // during a native scroll animation only STOPS it: the phone swallows the
  // tap, so tapping the strip again before it settled did nothing, a few taps
  // in a row (the owner, Dec 2026). Nothing native is animating now, so every
  // tap is a click; the pilot's hand stops the travel (`stopTravel`).
  const travel = React.useRef(0)
  const stopTravel = React.useCallback(() => {
    if (travel.current) cancelAnimationFrame(travel.current)
    travel.current = 0
  }, [])
  const placeAt = React.useCallback(
    (t: number, smooth = false) => {
      const el = scrollRef.current
      if (!el || !width) return
      stopTravel()
      const left = Math.max(0, Math.min(inner, xOf(t)))
      const from = el.scrollLeft + residual.current
      const dist = Math.abs(left - from)
      if (smooth && dist >= 1 && !reducedMotion()) {
        setResidual(0)
        el.scrollLeft = from
        // Longer for a longer way, never long: 220ms to ~520ms, eased out.
        const dur = Math.min(520, 220 + 70 * Math.log2(1 + dist / 200))
        const start = performance.now()
        const frame = (now: number) => {
          // A frame's time is its START, which can be before the tap that asked for it: below 0 the strip set off the other way.
          const p = Math.max(0, Math.min(1, (now - start) / dur))
          if (p < 1) {
            el.scrollLeft = from + (left - from) * (1 - (1 - p) ** 3)
            travel.current = requestAnimationFrame(frame)
            return
          }
          // Lands exactly (the remainder a whole-pixel scroll cannot take is
          // the content's transform); the scroll's rest does the rest.
          travel.current = 0
          el.scrollLeft = left
          setResidual(left - el.scrollLeft)
        }
        travel.current = requestAnimationFrame(frame)
        return
      }
      el.scrollLeft = left
      // A travel asked for under reduced motion is still the pilot's move:
      // its scroll is read like any other, so the pointer follows it.
      if (!smooth) ownScroll.current = el.scrollLeft
      setResidual(left - el.scrollLeft)
    },
    [width, inner, xOf, setResidual, stopTravel],
  )
  React.useEffect(() => stopTravel, [stopTravel])

  // A zoom holds an instant still WHERE IT IS — the fingers' midpoint, the
  // wheel's cursor (px from the strip's left) — as the FDP page's chart does:
  // the time under the fingers stays under them, so a pinch also pans. The
  // pointer then reads whatever has come under it.
  const anchorRef = React.useRef<{ ms: number; x: number } | null>(null)
  const placeAnchor = React.useCallback(
    (ms: number, x: number) => {
      const el = scrollRef.current
      if (!el || !width) return
      const left = Math.max(0, Math.min(inner, xOf(ms) - (x - pad)))
      el.scrollLeft = left
      ownScroll.current = el.scrollLeft
      setResidual(left - el.scrollLeft)
      const t = tOf(left)
      pointerRef.current = t
      setDeckPointer(t)
      const id = pinned.current ? pinned.current.id : selectAt(choosable, t)
      if (id !== lastChosen.current) {
        lastChosen.current = id
        setChosenDuty(id)
      }
    },
    [width, inner, xOf, tOf, pad, setResidual, choosable],
  )
  // Where it starts, and where it stays through a zoom, a resize or new data:
  // the instant a zoom holds, else the pointer's (now while it follows the clock).
  const placeAnchorRef = React.useRef(placeAnchor)
  React.useLayoutEffect(() => {
    placeAnchorRef.current = placeAnchor
  }, [placeAnchor])
  React.useLayoutEffect(() => {
    const a = anchorRef.current
    if (a) placeAnchor(a.ms, a.x)
    else placeAt(pointerRef.current ?? nowRef.current)
  }, [placeAt, placeAnchor])
  // Following the clock: a minute's tick moves the strip under the pointer.
  // `now` stands still behind another tab (the page's clock stops,
  // `usePageTick`), so this follows only while the page is on screen — and
  // the page hiding is no prop change here (it was an `active` flag, which
  // redrew the strip and its rolling digits each time the deck hid).
  React.useLayoutEffect(() => {
    if (pointerRef.current === null) placeAt(now)
  }, [now, placeAt])
  // The header's Now (and coming back to the page): home, ONCE per request —
  // smoothly where the strip is on screen (the scroll's own rest snaps it to
  // now), at once where it is not. It used to answer every request ever made
  // whenever `placeAt` changed, i.e. on every zoom: after one visit to another
  // tab, each pinch threw the strip back to now (the owner, round 52).
  const nowRequest = useDeckNowRequest()
  const handledRequest = React.useRef(nowRequest)
  React.useEffect(() => {
    if (nowRequest === handledRequest.current) return
    handledRequest.current = nowRequest
    pinned.current = null
    const el = scrollRef.current
    const home = nowRef.current
    if (el && (el.checkVisibility?.() ?? true) && !needsRecentre(home, windowRef.current, 0)) {
      placeAt(home, true)
      return
    }
    // Off screen, or so far away now is outside the window laid out: home at
    // once, the window round it.
    lastChosen.current = undefined
    pointerRef.current = null
    setDeckPointer(null)
    setDeckSettled(null)
    setChosenDuty(null)
    setViewAt(null)
    recentre(null)
    placeAt(home)
  }, [nowRequest, placeAt, recentre])

  const idle = React.useRef(0)
  // A jump still travelling: a second press steps on from where the first is going.
  const jumping = React.useRef<number | null>(null)
  const raf = React.useRef(0)
  const onScroll = React.useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    if (ownScroll.current !== null && Math.abs(el.scrollLeft - ownScroll.current) < 1) {
      ownScroll.current = null
      return
    }
    ownScroll.current = null
    if (raf.current) return
    raf.current = requestAnimationFrame(() => {
      raf.current = 0
      const t = tOf(atPointer(el))
      pointerRef.current = t
      setDeckPointer(t)
      el.setAttribute("aria-valuenow", String(Math.round(t)))
      el.setAttribute("aria-valuetext", `${dayRef.current(t)} ${clockRef.current(t)}`)
      const id = pinned.current ? pinned.current.id : selectAt(choosable, t)
      if (id !== lastChosen.current) {
        lastChosen.current = id
        setChosenDuty(id)
      }
      window.clearTimeout(idle.current)
      idle.current = window.setTimeout(() => {
        // A jump's smooth scroll stops on a whole pixel — up to half a minute
        // short of the report at a fine scale, which read 01:59 for a 02:00
        // report and left the duty before it chosen. It lands on its target.
        const target = jumping.current
        jumping.current = null
        let at = tOf(atPointer(el))
        if (target !== null && Math.abs(at - target) < (2 / pxH) * H + MIN) {
          placeAt(target)
          at = target
          pointerRef.current = at
          setDeckPointer(at)
          const id = pinned.current ? pinned.current.id : selectAt(choosable, at)
          if (id !== lastChosen.current) {
            lastChosen.current = id
            setChosenDuty(id)
          }
        }
        // Come to rest by now: it follows the clock again.
        if (Math.abs(at - nowRef.current) < NOW_SNAP_MS) {
          // Following now again: a card's pin goes with it.
          pinned.current = null
          lastChosen.current = undefined
          pointerRef.current = null
          el.setAttribute("aria-valuetext", "Now")
          setDeckPointer(null)
          setDeckSettled(null)
          setChosenDuty(null)
          placeAt(nowRef.current)
          return
        }
        setDeckSettled(at)
        // Near an edge of the window: move it on, round the pointer — the
        // layout effect puts the pointer's instant back under it. At rest, so
        // no fling is cut short.
        if (needsRecentre(at, windowRef.current)) {
          pointerRef.current = at
          recentre(at)
        }
      }, 140)
    })
  }, [tOf, atPointer, choosable, placeAt, recentre, pxH])
  React.useEffect(
    () => () => {
      cancelAnimationFrame(raf.current)
      window.clearTimeout(idle.current)
    },
    [],
  )

  /* ── What is drawn ───────────────────────────────────────────────────── */
  // Labels only around what is on screen: re-read when the view has moved on
  // by half a screen.
  // Held as an INSTANT, not a scroll position (the owner, Nov 2026: the strip
  // flashed on every zoom): a zoom moves every pixel but keeps the pointer's
  // instant, so a window kept in time is right in the very render the new
  // scale lands in. Kept in pixels it pointed somewhere else entirely until the
  // scroll event caught up a frame later, and the frame between drew nothing.
  const halfScreenMs = width ? (width / 2 / pxH) * H : 0
  const onScrollLabels = React.useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const t = tOf(atPointer(el))
    setViewAt((cur) => (cur !== null && Math.abs(t - cur) < halfScreenMs ? cur : t))
  }, [tOf, atPointer, halfScreenMs])
  const viewCentre = viewAt ?? now
  // A screen and a half either side of the view.
  const labelFrom = viewCentre - 3 * halfScreenMs
  const labelTo = viewCentre + 3 * halfScreenMs
  // The two levels of mark at this scale — worked out only when the scale changes.
  const { majorMin, minorMin } = React.useMemo(() => deckTicks(pxH), [pxH])
  const everyDays = React.useMemo(() => dayLabelEvery(pxH), [pxH])
  const ticks = React.useMemo(
    () =>
      width
        ? clockMarks(Math.max(fromMs, labelFrom), Math.min(toMs, labelTo), midnight, minuteOfDay, minorMin ?? majorMin).map((m) => ({
            ...m,
            major: m.minute % majorMin === 0,
          }))
        : [],
    [width, fromMs, toMs, labelFrom, labelTo, midnight, minuteOfDay, minorMin, majorMin],
  )
  const marks = React.useMemo(() => ticks.filter((m) => m.major), [ticks])
  // The minor lines FADE in as their spacing opens past the threshold rather than popping in, so a pinch
  // across it does not flicker (the owner, Nov 2026: "vibration of ticks when I am zooming").
  const minorFade = minorMin ? Math.min(1, Math.max(0, ((minorMin / 60) * pxH - MINOR_FADE_FROM_PX) / MINOR_FADE_FROM_PX)) : 0
  // The duties drawn: those round what is on screen, as the marks are — the
  // strip now runs over the whole logbook, and a career's every duty in the
  // DOM is thousands of spans for the few a screen shows.
  const shownBlocks = React.useMemo(
    () =>
      blocks.filter(
        (b) => (b.restBefore?.startMs ?? b.startMs) <= labelTo && (b.restAfter ? toMs : Math.max(b.endMs, b.fdpLimitMs ?? 0)) >= labelFrom,
      ),
    [blocks, labelFrom, labelTo, toMs],
  )
  const days = React.useMemo(
    () => ticks.filter((m) => m.midnight && dayNumber(m.ms) % everyDays === 0).map((m) => m.ms),
    [ticks, dayNumber, everyDays],
  )
  const dated = React.useMemo(() => new Set(days), [days])

  const blockById = React.useMemo(() => new Map(blocks.map((b) => [b.id, b])), [blocks])
  // A duty's report, or the end of its FDP once it is over (`jumpTargetOf`).
  const targetOf = React.useCallback(
    (b: Selectable) => jumpTargetOf(blockById.get(b.id) ?? b, nowRef.current),
    [blockById],
  )
  // To an instant: smoothly inside the window laid out (the scroll's rest
  // lands it exactly — `jumping`), at once outside it, the window round it.
  const goTo = React.useCallback(
    (t: number) => {
      jumping.current = t
      if (!needsRecentre(t, windowRef.current, 0)) {
        placeAt(t, true)
        return
      }
      // Outside the window: there at once, the window round it.
      jumping.current = null
      setViewAt(t)
      pointerRef.current = t
      setDeckPointer(t)
      setDeckSettled(t)
      const id = pinned.current ? pinned.current.id : selectAt(choosable, t)
      lastChosen.current = id
      setChosenDuty(id)
      recentre(t)
    },
    [placeAt, choosable, recentre],
  )
  const step = (dir: -1 | 1) => {
    const from = jumping.current ?? pointerRef.current ?? nowRef.current
    const b = neighbourDuty(choosable, from, dir)
    if (!b) return
    pinned.current = null
    goTo(targetOf(b))
  }
  // A time tapped in a card (`requestDeckAt`): there, ONCE per request.
  const atRequest = useDeckAtRequest()
  const handledAt = React.useRef(atRequest?.n ?? 0)
  React.useEffect(() => {
    if (!atRequest || atRequest.n === handledAt.current) return
    handledAt.current = atRequest.n
    pinned.current = { id: lastChosen.current ?? null }
    goTo(atRequest.ms)
  }, [atRequest, goTo])

  // Zoom about the pointer: the layout effect above puts the pointer's
  // instant back under it at the new scale.
  // The window narrows as the scale grows: it is re-centred on the pointer so
  // the pointer stays inside it.
  const zoomBy = React.useCallback(
    (f: number) => {
      recentre(pointerRef.current)
      setZoom((z) => Math.min(DECK_PX_PER_HOUR_MAX, Math.max(DECK_PX_PER_HOUR_MIN, (z ?? pxPerHourFor(width || 360)) * f)))
    },
    [width, recentre],
  )
  // What the gesture's native handlers read as it stands (they are bound once).
  const latest = React.useRef({ tOf, pad, recentre, zoom, width })
  React.useLayoutEffect(() => {
    latest.current = { tOf, pad, recentre, zoom, width }
  })
  // A pinch (two fingers) and a trackpad's (ctrl-wheel), as the FDP page's
  // chart has them: the instant under the fingers (the cursor) stays under
  // them, so moving them pans while they spread. Native listeners, so the
  // touchmove can stop the browser's own handling of a two-finger gesture.
  React.useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let pinch: { spread: number; px: number; ms: number } | null = null
    let wheel: { ms: number; x: number; at: number } | null = null
    let wheelEnd = 0
    let left = 0
    let raf = 0
    let pending: { px: number; ms: number; x: number } | null = null
    const clampPx = (px: number) => Math.min(DECK_PX_PER_HOUR_MAX, Math.max(DECK_PX_PER_HOUR_MIN, px))
    const flush = () => {
      raf = 0
      if (!pending) return
      const { px, ms, x } = pending
      pending = null
      anchorRef.current = { ms, x }
      latest.current.recentre(ms)
      // The same scale: the anchor still moves (a pan) — placed at once.
      if (Math.abs(px - current()) < 1e-6) placeAnchorRef.current(ms, x)
      else setZoom(px)
    }
    const queue = (p: { px: number; ms: number; x: number }) => {
      pending = p
      if (!raf) raf = requestAnimationFrame(flush)
    }
    const current = () => latest.current.zoom ?? pxPerHourFor(latest.current.width || el.clientWidth || 360)
    const msAt = (x: number) => latest.current.tOf(el.scrollLeft + residual.current + x - latest.current.pad)
    const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const midX = (t: TouchList) => (t[0].clientX + t[1].clientX) / 2 - left
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return
      left = el.getBoundingClientRect().left
      pinch = { spread: spread(e.touches), px: current(), ms: msAt(midX(e.touches)) }
    }
    const onMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !pinch) return
      e.preventDefault()
      const d = spread(e.touches)
      if (d > 0 && pinch.spread > 0) queue({ px: clampPx((pinch.px * d) / pinch.spread), ms: pinch.ms, x: midX(e.touches) })
    }
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2 && pinch) {
        pinch = null
        anchorRef.current = null
      }
    }
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) {
        // A mouse wheel turns the STRIP as a trackpad's sideways swipe does —
        // and only the strip: handled on React's passive listener it could
        // not stop the page, so over the timeline one turn of the wheel moved
        // both the strip and the tiles under it (the deck scrolls under its
        // sticky timeline). A sideways move is the scroller's own.
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
        e.preventDefault()
        pinned.current = null
        stopTravel()
        jumping.current = null
        el.scrollBy({ left: e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY })
        return
      }
      e.preventDefault()
      const now = performance.now()
      left = el.getBoundingClientRect().left
      const x = e.clientX - left
      // One gesture holds one instant, however many events it takes.
      wheel = wheel && now - wheel.at < 250 ? { ...wheel, at: now } : { ms: msAt(x), x, at: now }
      queue({ px: clampPx((pending?.px ?? current()) * Math.exp(-e.deltaY * WHEEL_ZOOM)), ms: wheel.ms, x: wheel.x })
      window.clearTimeout(wheelEnd)
      wheelEnd = window.setTimeout(() => {
        anchorRef.current = null
      }, 260)
    }
    const onGesture = (e: Event) => e.preventDefault()
    el.addEventListener("touchstart", onStart, { passive: true })
    el.addEventListener("touchmove", onMove, { passive: false })
    el.addEventListener("touchend", onEnd, { passive: true })
    el.addEventListener("touchcancel", onEnd, { passive: true })
    el.addEventListener("wheel", onWheel, { passive: false })
    el.addEventListener("gesturestart", onGesture)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(wheelEnd)
      el.removeEventListener("touchstart", onStart)
      el.removeEventListener("touchmove", onMove)
      el.removeEventListener("touchend", onEnd)
      el.removeEventListener("touchcancel", onEnd)
      el.removeEventListener("wheel", onWheel)
      el.removeEventListener("gesturestart", onGesture)
    }
  }, [stopTravel])
  // The pointer as of this render (the scroll keeps the slider's value current between renders).
  const shownPointer = getDeckPointer()
  // The strip between the top line and the hours; the bars in its middle.
  const stripH = Math.max(28, height - TOP_PX - FOOT_PX)
  // The bars take most of it (the owner, Nov 2026: "increase height of bars").
  const barH = Math.min(60, Math.max(22, Math.round(stripH * 0.82)))

  return (
    <div className="relative shrink-0 overflow-hidden rounded-2xl border border-card-edge bg-card" style={{ height }} aria-label="Duty timeline">
      {/* A LAYOUT BOUNDARY round everything on the strip (absolute, so not a
          flex item, which Chrome never takes as one): the pointer's label rolls
          its digits on every frame of a scroll, and each roll laid out the
          whole page — the deck's tiles included — ~11ms a frame at 4× (Dec
          2026 audit). Contained, it lays out the strip alone. */}
      <div className="absolute inset-0 [contain:strict]">
      <div
        ref={scrollRef}
        onScroll={() => {
          onScroll()
          onScrollLabels()
        }}
        // The pilot's own hand on the strip releases a card's pin.
        onPointerDownCapture={() => {
          pinned.current = null
          stopTravel()
          jumping.current = null
        }}
        // A LAYOUT BOUNDARY (absolute, so not a flex item, which Chrome never
        // takes as one; `contain: strict`): what changes as it scrolls — the
        // marks scrolled in, the bars cut to the view — lays out the strip
        // alone, not the page under it (Dec 2026).
        className="absolute inset-0 overflow-x-auto overflow-y-hidden overscroll-contain scrollbar-hide [contain:strict]"
        // The FDP chart's: a vertical swipe still moves the page.
        style={{ touchAction: "pan-x pan-y" }}
        // A mouse wheel turns the strip (the native listener above); a
        // sideways swipe on a trackpad is the scroller's own, and releases a
        // card's pin as a hand on the strip does.
        onWheel={(e) => {
          if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) return
          pinned.current = null
          stopTravel()
          jumping.current = null
        }}
        role="slider"
        tabIndex={0}
        aria-label="Scroll to choose a duty"
        aria-valuemin={fromMs}
        aria-valuemax={toMs}
        // Kept up to date by the scroll itself (`onScroll`), so the strip does not re-render for them.
        aria-valuenow={Math.round(shownPointer ?? now)}
        aria-valuetext={shownPointer === null ? "Now" : `${dayY(shownPointer)} ${clock(shownPointer)}`}
        onKeyDown={(e) => {
          const el = scrollRef.current
          if (!el) return
          pinned.current = null
          stopTravel()
          const k = e.shiftKey ? 24 : 1
          if (e.key === "ArrowLeft") el.scrollBy({ left: -k * pxH })
          else if (e.key === "ArrowRight") el.scrollBy({ left: k * pxH })
          else if (e.key === "Home") requestDeckNow()
          else if (e.key === "+" || e.key === "=") zoomBy(1.5)
          else if (e.key === "-") zoomBy(1 / 1.5)
          else if (e.key === "PageDown") step(1)
          else if (e.key === "PageUp") step(-1)
          else return
          e.preventDefault()
        }}
      >
        <div
          ref={contentRef}
          className="relative h-full cursor-pointer"
          style={{ width: inner + 2 * pad }}
          // A tap brings the instant tapped to the pointer (the owner, Dec 2026:
          // "tapping on timeline should scroll to that position") — on a duty,
          // in a rest, anywhere. A swipe never clicks.
          onClick={(e) => {
            const x = e.clientX - e.currentTarget.getBoundingClientRect().left - pad
            const t = Math.max(fromMs, Math.min(toMs, fromMs + (x / pxH) * H))
            // Through `goTo`, so the scroll's rest lands on the instant tapped
            // exactly — a smooth scroll stops on a whole pixel.
            goTo(t)
          }}
        >
          <div className="absolute inset-y-0" style={{ left: pad, width: inner }}>
            {/* The days, at their midnights. */}
            <DayLabels midnights={days} xOf={xOf} day={dayY} clock={pointerClock} otherClock={otherClock} now={now} half={pad} />
            {/* What is past is faintly shaded, so the strip reads which side
                of now it is on without hunting for the line. */}
            {now > fromMs && (
              <span
                aria-hidden
                className="pointer-events-none absolute bg-foreground/[0.035]"
                style={{ top: TOP_PX, height: stripH, left: xOf(Math.max(fromMs, labelFrom)), width: Math.max(0, xOf(Math.min(now, toMs)) - xOf(Math.max(fromMs, labelFrom))) }}
              />
            )}
            {/* The marks, the strip's full height, each at its exact place —
                rounded one by one, neighbours' spacing alternated 17/18px as the
                scale moved, the zoom's "vibration" (the owner, Nov 2026): a
                faint line each minor interval, a firmer one each labelled
                major, and every midnight a bold one, a dated one reaching up to
                its date. */}
            <div aria-hidden className="pointer-events-none absolute inset-x-0" style={{ top: TOP_PX, height: stripH }}>
              {ticks.map((m) => (
                <span
                  key={m.ms}
                  data-tick={m.ms}
                  className={cn(
                    "absolute bottom-0",
                    // Midnight is bold only where hours are written between them; once
                    // every mark IS a midnight, a dated one is a firm line and the rest
                    // majors — a row of bold lines was the clutter (the owner, Nov 2026).
                    m.midnight && majorMin < 1440
                      ? cn("w-[2px] bg-foreground/55", dated.has(m.ms) ? "-top-1" : "top-0")
                      : m.midnight && dated.has(m.ms)
                        ? "-top-1 w-px bg-foreground/45"
                      : m.major
                        ? "top-0 w-px bg-foreground/30"
                        : "top-0 w-px bg-foreground/[0.11]",
                  )}
                  style={{ left: xOf(m.ms) - (m.midnight && majorMin < 1440 ? 1 : 0), opacity: m.midnight || m.major ? undefined : minorFade }}
                />
              ))}
            </div>
            {/* The bars, in the strip's middle. */}
            <div className="absolute inset-x-0" style={{ top: TOP_PX + Math.round((stripH - barH) / 2), height: barH }}>
              <Bars blocks={shownBlocks} xOf={xOf} now={now} selectedId={selectedId} fromMs={Math.max(fromMs, labelFrom)} toMs={Math.min(toMs, labelTo)} />
            </div>
            {/* NOW: an inverted TRIANGLE (the owner, 22 Dec 2026: "instead of
                dot use an inverted triangle. It can 'point' to a time"), its
                base where the pointer line ends, so following now the line
                runs down into it, and its tip on the hours' row. In the
                pointer's colour, edged in the card's so a figure or a mark
                behind it stops at its edge. */}
            {now > fromMs && now < toMs && (
              <svg
                aria-hidden
                width={NOW_MARK_W + 2}
                height={NOW_MARK_H + 2}
                viewBox={`-1 -1 ${NOW_MARK_W + 2} ${NOW_MARK_H + 2}`}
                className="pointer-events-none absolute z-[1] -translate-x-1/2 overflow-visible"
                style={{ left: xOf(now), top: TOP_PX + Math.round((stripH - barH) / 2) + barH + POINTER_REACH_PX - 1 }}
              >
                <path
                  d={`M0 0 H${NOW_MARK_W} L${NOW_MARK_W / 2} ${NOW_MARK_H} Z`}
                  className="fill-primary stroke-card"
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                />
              </svg>
            )}
            {/* The figures under the majors — never under the hour — graded:
                midnight in ink, the six-hourly ones firmer than the rest, so
                the time is read off the strongest figures first. */}
            {majorMin < 1440 && (
              <div className="absolute inset-x-0 h-3.5 text-[10.5px] leading-[14px] tabular-nums tracking-wide text-muted-foreground" style={{ top: TOP_PX + stripH + 1 }}>
                {marks.map((m) => (
                  <span
                    key={m.ms}
                    className={cn(
                      "absolute -translate-x-1/2 whitespace-nowrap",
                      m.midnight ? "font-semibold text-foreground" : m.minute % 360 === 0 && majorMin < 360 && "font-medium text-foreground/75",
                    )}
                    // A figure under the now triangle gives way to it: the old dot sat
                    // over "21", cutting the figure in half (Dec 2026 audit).
                    style={{ left: xOf(m.ms), opacity: Math.abs(xOf(m.ms) - xOf(now)) < 15 ? 0 : undefined }}
                  >
                    {String(Math.floor(m.minute / 60)).padStart(2, "0")}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      {/* The strip fades into its edges: painted over it, not a mask on the
          scroller, which is re-composited with every frame it scrolls. A
          short fade only: the design audit's solid card under the < and >
          (36px, fading to 56px) hid the strip's ends, and the owner preferred
          the old, wider view (Dec 2026: "I prefer the old timeline … lesser
          view"), so the arrows sit over the bars again. */}
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-7 bg-gradient-to-r from-card to-transparent" />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-card to-transparent" />
      {/* The pointer: fixed at the centre, the instant under it named above. */}
      {/* At `pad` exactly — the content's own origin — not at 50% of a box
          whose half may be half a pixel away from it. */}
      {/* Over the BARS only, no cap (the owner, Dec 2026: the strip does not
          read to the minute, so a line its full height said no more). */}
      <span
        aria-hidden
        className="pointer-events-none absolute w-0.5 -translate-x-1/2 rounded-full bg-primary shadow-[0_0_0_1px_var(--card)]"
        style={{ left: pad, top: TOP_PX + Math.round((stripH - barH) / 2) - POINTER_REACH_PX, height: barH + 2 * POINTER_REACH_PX }}
      />
      <PointerLabel clock={pointerClock} otherClock={otherClock} day={dayY} now={now} left={pad} />
      {/* The duty before and after the chosen one. */}
      <JumpButtons choosable={choosable} now={now} day={dayY} onStep={step} top={TOP_PX + stripH / 2} />
      {/* Back to now, in the strip itself on now's side — over the tiles and
          an open card, the chip it was hid them (the owner, Dec 2026). */}
      <NowChip now={now} />
      </div>
    </div>
  )
})

/**
 * "Now" at the top corner of the strip on the side now lies, while the pointer
 * is away from it — a tap brings it back and it follows the clock again.
 * Reads the pointer, so the strip does not.
 */
function NowChip({ now }: { now: number }) {
  const pointer = useDeckPointer()
  const detached = useDeckDetached()
  if (!detached || pointer === null) return null
  const ahead = now > pointer
  const Icon = ahead ? ChevronRight : ChevronLeft
  return (
    <button
      type="button"
      onClick={requestDeckNow}
      aria-label="Return to now"
      className={cn(
        "absolute top-0 z-[2] press-fade flex h-[19px] items-center gap-0.5 rounded-full bg-primary text-[11px] font-semibold leading-none text-primary-foreground",
        "after:absolute after:-inset-2 after:content-['']",
        ahead ? "right-1.5 pl-2 pr-1" : "left-1.5 flex-row-reverse pl-1 pr-2",
      )}
    >
      Now
      <Icon className="h-3 w-3" aria-hidden />
    </button>
  )
}

/** The < and >, dimmed where there is no duty that way from the pointer — read here, so the strip does not re-render for it. */
function JumpButtons({ choosable, now, day, onStep, top }: { choosable: Selectable[]; now: number; day: (ms: number) => string; onStep: (dir: -1 | 1) => void; top: number }) {
  const pointer = useDeckPointer()
  const prev = neighbourDuty(choosable, pointer ?? now, -1)
  const next = neighbourDuty(choosable, pointer ?? now, 1)
  return (
    <>
      <JumpButton dir={-1} disabled={!prev} onClick={() => onStep(-1)} top={top} label={prev ? `Previous duty, ${day(prev.startMs)}` : "No earlier duty"} />
      <JumpButton dir={1} disabled={!next} onClick={() => onStep(1)} top={top} label={next ? `Next duty, ${day(next.startMs)}` : "No later duty"} />
    </>
  )
}

/** A < or > at the strip's edge: the duty before or after the chosen one. */
function JumpButton({ dir, disabled, onClick, top, label }: { dir: -1 | 1; disabled: boolean; onClick: () => void; top: number; label: string }) {
  const Icon = dir < 0 ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        "control-surface absolute flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-foreground transition-opacity",
        "after:absolute after:-inset-1.5 after:content-['']",
        dir < 0 ? "left-1.5" : "right-1.5",
        disabled && "opacity-30",
      )}
      style={{ top }}
    >
      <Icon className="h-4 w-4" aria-hidden />
    </button>
  )
}

/**
 * The pointer label's three parts — the day, the time, the other clock — and
 * half its width with a gap either side (12px figures ~6.6px each, the parts'
 * gaps included), so a day label never runs in under it.
 */
const pointerParts = (pointer: number | null, now: number, clock: (ms: number) => string, day: (ms: number) => string, otherClock?: (ms: number) => string) => {
  const at = pointer ?? now
  return {
    day: pointer === null ? "Now" : day(pointer).replace(/^\w+,?\s*/, ""),
    time: clock(at),
    other: otherClock ? otherClock(at) : "",
  }
}
const pointerHalfPx = (p: { day: string; time: string; other: string }) =>
  ((p.day.length + p.time.length + p.other.length) * 6.6 + (p.other ? 26 : 14) + 20) / 2 + 8
/** The room the Now chip takes from its edge, a gap included. */
const NOW_CHIP_PX = 68
/** A 10px uppercase, tracked day label's width per character. */
const DAY_CHAR_PX = 7.2

/**
 * The days at their midnights — but none UNDER the pointer's label, which
 * sits on the same line: a day label running in under it showed its last
 * letters past the label's edge ("17 Nov · 00:29Z V"). Reads the pointer off
 * the store, so only these few spans re-render as the strip scrolls.
 */
function DayLabels({
  midnights,
  xOf,
  day,
  clock,
  otherClock,
  now,
  half,
}: {
  midnights: number[]
  xOf: (ms: number) => number
  day: (ms: number) => string
  clock: (ms: number) => string
  otherClock?: (ms: number) => string
  now: number
  /** Half the strip's width: the pointer's distance from either edge. */
  half: number
}) {
  const pointer = useDeckPointer()
  const detached = useDeckDetached()
  const centre = xOf(pointer ?? now)
  const clear = pointerHalfPx(pointerParts(pointer, now, clock, day, otherClock))
  // Nor under the Now chip, in the corner on now's side while it is up.
  const chip = detached && pointer !== null ? (now > pointer ? { from: centre + half - NOW_CHIP_PX, to: Infinity } : { from: -Infinity, to: centre - half + NOW_CHIP_PX }) : null
  return (
    <div className="absolute inset-x-0 top-1 h-4 text-[10px] font-medium uppercase leading-4 tracking-[0.08em] text-muted-foreground">
      {midnights.map((ms) => {
        // The short date — "28 Nov", no weekday — centred on its midnight.
        const text = day(ms + 12 * H).replace(/^\w+,\s*/, "")
        const x = xOf(ms)
        const w = (text.length * DAY_CHAR_PX) / 2
        if (x + w > centre - clear && x - w < centre + clear) return null
        // Nor one running off the strip's edge: half a date ("C" of "9 DEC")
        // read through the edge's fade (Dec 2026 audit).
        if (x - w < centre - half || x + w > centre + half) return null
        if (chip && x + w > chip.from && x - w < chip.to) return null
        return (
          <span key={ms} className="absolute -translate-x-1/2 whitespace-nowrap rounded-sm bg-card px-0.5" style={{ left: x }} suppressHydrationWarning>
            {text}
          </span>
        )
      })}
    </div>
  )
}

/** The instant under the pointer, read off the store so only this re-renders as the strip scrolls. */
function PointerLabel({
  clock,
  otherClock,
  day,
  now,
  left,
}: {
  clock: (ms: number) => string
  otherClock?: (ms: number) => string
  day: (ms: number) => string
  now: number
  left: number
}) {
  const pointer = useDeckPointer()
  const p = pointerParts(pointer, now, clock, day, otherClock)
  // Which way the digits roll: on as the pointer moves later, back as it
  // moves earlier (the owner, Dec 2026, after a scrub timeline). Kept in
  // state, set during render as the pointer moves.
  const at = pointer ?? now
  const [dir, setDir] = React.useState<{ at: number; d: "up" | "down" }>({ at, d: "up" })
  if (at !== dir.at) setDir({ at, d: at > dir.at ? "up" : "down" })
  // The day quiet, the time the one thing in ink, the other clock quiet
  // after a hairline — one line the eye reads time-first (the owner, Dec
  // 2026: "date and time to be more obvious", with the base time beside it).
  return (
    <span
      style={{ left }}
      className="pointer-events-none absolute top-0 flex h-[19px] -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-2 text-[12px] leading-none tabular-nums"
      suppressHydrationWarning
    >
      <RollingText text={p.day} direction={dir.d} className={cn("font-medium text-muted-foreground", pointer === null && "text-primary")} />
      <RollingText text={p.time} direction={dir.d} className="font-semibold tracking-tight text-foreground" />
      {p.other && (
        <>
          <span aria-hidden className="h-2.5 w-px bg-border" />
          <RollingText text={p.other} direction={dir.d} className="font-medium text-muted-foreground" />
        </>
      )}
    </span>
  )
}

/** How far the pointer's line reaches past the bars, above and below (the owner, Dec 2026: "slightly longer"). */
const POINTER_REACH_PX = 7
/** The now triangle: its base across, its depth down to the tip. */
const NOW_MARK_W = 10
const NOW_MARK_H = 7

// The duty and its FDP are solid tones of the card (`DUTY_FILL`, `FDP_FILL`,
// shared with the duty tile's bar): the duty's own tone a clear step off the
// strip with a hairline of its own — at 6% the post-flight half hour all but
// vanished on a dark card (the owner, Dec 2026) — the FDP the same step again.

/**
 * Every duty and the rest before it, in the strip's look. Memoised: the
 * labels re-render as the view moves; the bars only when the duties, the
 * selection or the minute do.
 */
const Bars = React.memo(function Bars({
  blocks,
  xOf,
  now,
  selectedId,
  fromMs,
  toMs,
}: {
  blocks: readonly DutyBlock[]
  xOf: (ms: number) => number
  now: number
  selectedId: string | null
  /** What is drawn: every span is cut to it — a rest of years would otherwise run the strip on past its window. */
  fromMs: number
  toMs: number
}) {
  const span = (a: number, b: number): React.CSSProperties => {
    // Wholly outside what is drawn (a duty shown for the long rest before it): nothing.
    if (Math.max(a, b) < fromMs || a > toMs) return { display: "none" }
    const l = Math.max(a, fromMs)
    const r = Math.min(Math.max(a, b), toMs)
    return { left: xOf(l), width: Math.max(1, xOf(Math.max(l, r)) - xOf(l)) }
  }
  return (
    <div aria-hidden className="absolute inset-0">
      {blocks.map((b) => {
        const rest = b.restBefore
        const after = b.restAfter
        const selected = b.id === selectedId
        const hatched = b.kind !== "flight" || b.code === "SIM" || b.code === "POS"
        const fdp = b.kind === "flight" && !hatched && b.fdpEndMs > b.startMs
        // The maximum continues the FDP's own box to the latest on-blocks it allows — a duty still to fly only.
        const extends_ = fdp && b.fdpLimitMs !== null && b.maxFdpMinutes > 0 && b.endMs > now && b.fdpLimitMs > b.fdpEndMs
        const over = fdp && b.limit === "over" && b.fdpLimitMs !== null && b.fdpEndMs > b.fdpLimitMs
        return (
          // ONE group per duty, its rest included (the owner, Nov 2026: "a dulled down color for non focused
          // flights … when a flight is in focus, the color lights up instead of a highlighted border").
          <div
            key={b.id}
            data-duty={b.id}
            data-selected={selected || undefined}
            className={cn("pointer-events-none absolute inset-0 transition-opacity duration-200", selected ? "opacity-100" : "opacity-35")}
          >
            {rest && (
              <>
                <span
                  className="absolute inset-y-[45%] rounded-l-full bg-foreground/35"
                  style={span(rest.startMs, Math.min(rest.minimumEndMs ?? b.startMs, b.startMs))}
                />
                {rest.minimumEndMs !== null && b.startMs > rest.minimumEndMs && (
                  <span className="absolute inset-y-[45%] bg-foreground/[0.13]" style={span(rest.minimumEndMs, b.startMs)} />
                )}
                {rest.status === "short" && rest.minimumEndMs !== null && rest.minimumEndMs > b.startMs && (
                  <span className={cn("absolute inset-y-[40%] rounded-full", rest.reduced ? "bg-status-warning" : "bg-destructive")} style={span(b.startMs, rest.minimumEndMs)} />
                )}
              </>
            )}
            {after && (
              <>
                <span className="absolute inset-y-[45%] rounded-l-full bg-foreground/35" style={span(after.startMs, after.minimumEndMs)} />
                <span className="absolute inset-y-[45%] bg-foreground/[0.13]" style={span(after.minimumEndMs, toMs)} />
              </>
            )}
            {/* The DUTY period, report to off duty: a faint box — what is left of
                it past the FDP is the post-flight half hour. A non-flight duty is
                hatched instead. */}
            <span
              className={cn(
                "absolute inset-y-0 rounded-[7px]",
                !hatched && "border border-foreground/20",
                hatched
                  ? "border border-foreground/25 bg-[repeating-linear-gradient(135deg,color-mix(in_oklch,var(--foreground)_16%,transparent)_0_2px,transparent_2px_6px)]"
                  : undefined,
              )}
              // Opaque — the grid's lines stop at the box rather than running through it.
              style={hatched ? span(b.startMs, b.endMs) : { ...span(b.startMs, b.endMs), background: DUTY_FILL }}
            />
            {/* On a duty still to fly, the Reg 14 MAXIMUM: the FDP's whole
                allowance, report to the latest on-blocks, a dashed box the FDP
                sits inside — both start at the report, so they share one
                rounded start, and the FDP ends in a rounded end of its own
                inside it (the owner, Dec 2026: the FDP's end was a straight
                line where the dashed part joined it). */}
            {extends_ && (
              <span className="absolute inset-y-0 rounded-[7px] border border-dashed border-foreground/30" style={span(b.startMs, b.fdpLimitMs!)} />
            )}
            {/* The FDP, report to the last on-blocks: a solid box. */}
            {fdp && (
              <span
                className="absolute inset-y-0 rounded-[7px] border border-foreground/30"
                style={{ ...span(b.startMs, b.fdpEndMs), background: FDP_FILL }}
              />
            )}
            {/* An FDP past its maximum: the part past it red, to the FDP's own rounded end. */}
            {over && <span className={cn("absolute inset-y-0 rounded-r-[7px]", b.extended ? "bg-status-warning" : "bg-destructive/85")} style={span(b.fdpLimitMs!, b.fdpEndMs)} />}
            {/* The flying, inside the FDP: flown in ink, scheduled in the accent. */}
            {b.sectors.map((s) =>
              s.positioning || s.simulator ? null : (
                <span
                  key={s.id}
                  className={cn("absolute inset-y-[25%] rounded-[4px]", s.planned ? "bg-primary" : "bg-foreground/75")}
                  style={span(s.outMs, s.inMs)}
                />
              ),
            )}
          </div>
        )
      })}
    </div>
  )
})
