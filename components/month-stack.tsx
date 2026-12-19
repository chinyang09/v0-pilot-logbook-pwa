"use client"

/**
 * The logbook's calendar BESIDE its list (the owner, Dec 2026: "when it is on
 * the side, can it be a vertical carousel like calendar, each month is an
 * 'object' so you can scroll the months … but it should eventually settle/snap
 * so each month 'object' doesn't get cut off"): the months stacked down a
 * column, one card each, as many as the column's height shows (three on an
 * iPad held upright), scrolled freely and SNAPPED so a month's top always
 * comes to rest at the column's top (`scroll-snap-type: y mandatory`, each
 * card `snap-start`) — none is left cut off above.
 *
 * Each card is a `LogbookCalendar` in its `stacked` mode: no swipe or wheel of
 * its own (the column is the scroller), its header the month's name alone.
 * Today and Duties are the column's, once, in a strip above the months.
 *
 * The month at the top is the calendar's month: once a scroll SETTLES it is
 * reported (`onMonthChange`, after `onScrollStart` marks the calendar as the
 * one moving, so the list follows it). A month set from outside — the list
 * scrolled, Today — scrolls the column to it (`scrollToMonth`, and a change of
 * `selectedMonth`), and that scroll reports nothing back.
 *
 * Only a WINDOW of months is drawn (`SPAN` either side of an anchor); the
 * window moves to the month on top when a settle lands near its edge, with
 * the column put back on that month in the same frame. (No
 * `content-visibility`: a card coming into view at its real height moved
 * the cards under a snap.)
 */

import * as React from "react"

import { LogbookCalendar, type CalendarHandle } from "@/components/logbook-calendar"
import { ChoicePicker, type MenuOption } from "@/components/ui/option-menu"
import { setDutiesView, useDutiesView, type DutiesView } from "@/hooks/use-calendar-spans"
import { Briefcase } from "lucide-react"
import { cn } from "@/lib/utils"
import type { FlightLog } from "@/lib/db"

/** Months drawn either side of the anchor. */
const SPAN = 12
/** A settle this close to the window's edge moves the window. */
const EDGE = 3
/** A scroll still this long has settled (where `scrollend` is missing). */
const SETTLE_MS = 160

type Month = { year: number; month: number }
const key = (m: Month) => m.year * 12 + m.month
const fromKey = (k: number): Month => ({ year: Math.floor(k / 12), month: ((k % 12) + 12) % 12 })

export interface MonthStackProps {
  flights: FlightLog[]
  selectedMonth: Month
  onMonthChange: (year: number, month: number) => void
  onDateSelect?: (date: string) => void
  selectedDate?: string | null
  /** The calendar starts moving (the list should follow it). */
  onScrollStart?: () => void
  onToday?: () => void
  /** The widest a month's grid gets (`MONTH_PANE_MAX_PX`). */
  paneMaxWidth?: number
  className?: string
}

export const MonthStack = React.memo(
  React.forwardRef<CalendarHandle, MonthStackProps>(function MonthStack(
    { flights, selectedMonth, onMonthChange, onDateSelect, selectedDate, onScrollStart, onToday, paneMaxWidth, className },
    ref,
  ) {
    const scrollerRef = React.useRef<HTMLDivElement>(null)
    const [anchor, setAnchor] = React.useState(() => key(selectedMonth))
    const months = React.useMemo(
      () => Array.from({ length: SPAN * 2 + 1 }, (_, i) => fromKey(anchor - SPAN + i)),
      [anchor],
    )

    /** The month whose card is at (or nearest) the column's top. */
    const topMonth = React.useCallback((): number | null => {
      const el = scrollerRef.current
      if (!el) return null
      const top = el.getBoundingClientRect().top
      let best: number | null = null
      let bestD = Infinity
      for (const card of el.querySelectorAll<HTMLElement>("[data-month-key]")) {
        const d = Math.abs(card.getBoundingClientRect().top - top)
        if (d < bestD) {
          bestD = d
          best = Number(card.dataset.monthKey)
        }
      }
      return best
    }, [])

    /** A scroll this component made: it reports nothing when it settles. */
    const ownScrollRef = React.useRef(false)
    /** The month the column was last put on or settled at. */
    const shownRef = React.useRef(key(selectedMonth))

    const scrollTo = React.useCallback((k: number, smooth: boolean) => {
      const el = scrollerRef.current
      const card = el?.querySelector<HTMLElement>(`[data-month-key="${k}"]`)
      if (!el || !card) return false
      const by = card.getBoundingClientRect().top - el.getBoundingClientRect().top
      if (Math.abs(by) < 1) return true
      ownScrollRef.current = true
      el.scrollTo({ top: el.scrollTop + by, behavior: smooth ? "smooth" : "auto" })
      return true
    }, [])

    // A month asked for that is not drawn moves the window there first; the
    // column is put on it once the new window is laid out.
    const pendingRef = React.useRef<{ k: number; smooth: boolean } | null>(null)
    const show = React.useCallback(
      (k: number, smooth: boolean) => {
        shownRef.current = k
        if (Math.abs(k - anchor) <= SPAN - 1 && scrollTo(k, smooth)) return
        pendingRef.current = { k, smooth: false }
        setAnchor(k)
      },
      [anchor, scrollTo],
    )
    React.useLayoutEffect(() => {
      const p = pendingRef.current
      if (!p) return
      pendingRef.current = null
      scrollTo(p.k, p.smooth)
    }, [anchor, scrollTo])

    // Opened on the selected month, at once.
    React.useLayoutEffect(() => {
      scrollTo(key(selectedMonth), false)
      // Only on mount.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    React.useImperativeHandle(
      ref,
      () => ({
        scrollToMonth: (year: number, month: number) => {
          const k = year * 12 + month
          // A far jump is put there; a near one glides.
          show(k, Math.abs(k - shownRef.current) <= 2)
        },
      }),
      [show],
    )

    // A month set from outside (Today) that the column is not on.
    React.useEffect(() => {
      const k = key(selectedMonth)
      if (k === shownRef.current) return
      show(k, Math.abs(k - shownRef.current) <= 2)
    }, [selectedMonth, show])

    // The pilot's own scroll: marked as the calendar moving as it starts,
    // and the month on top reported once it SETTLES (the snap's rest).
    React.useEffect(() => {
      const el = scrollerRef.current
      if (!el) return
      let timer = 0
      let moving = false
      const settle = () => {
        window.clearTimeout(timer)
        moving = false
        const own = ownScrollRef.current
        ownScrollRef.current = false
        const k = topMonth()
        if (k === null) return
        shownRef.current = k
        if (!own) {
          const m = fromKey(k)
          onMonthChange(m.year, m.month)
        }
        // Near the window's edge: the window moves to it, the column kept
        // on the same month (the layout effect above).
        if (Math.abs(k - anchor) >= SPAN - EDGE) {
          pendingRef.current = { k, smooth: false }
          setAnchor(k)
        }
      }
      const onScroll = () => {
        if (!moving && !ownScrollRef.current) {
          moving = true
          onScrollStart?.()
        }
        window.clearTimeout(timer)
        timer = window.setTimeout(settle, SETTLE_MS)
      }
      const hasScrollEnd = "onscrollend" in window
      el.addEventListener("scroll", onScroll, { passive: true })
      if (hasScrollEnd) el.addEventListener("scrollend", settle)
      return () => {
        window.clearTimeout(timer)
        el.removeEventListener("scroll", onScroll)
        if (hasScrollEnd) el.removeEventListener("scrollend", settle)
      }
    }, [anchor, onMonthChange, onScrollStart, topMonth])

    const dutiesView = useDutiesView()
    const dutyOptions: MenuOption<DutiesView>[] = [
      { value: "off", label: "Hidden" },
      { value: "calendar", label: "On Calendar" },
      { value: "all", label: "Calendar and List" },
    ]
    const noop = React.useCallback(() => {}, [])

    return (
      <div className={cn("flex h-full min-h-0 flex-col", className)}>
        {/* The column's tools, once — every card's header is its name alone. */}
        <div className="flex flex-none items-center justify-end gap-1 px-2 pb-1 pt-1.5">
          {onToday && (
            <button
              type="button"
              onClick={onToday}
              className="relative h-7 rounded-full px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-[var(--on-surface-fill-soft)] after:absolute after:-inset-y-1 after:inset-x-0 after:content-['']"
            >
              Today
            </button>
          )}
          <ChoicePicker<DutiesView>
            label="Duties"
            value={dutiesView}
            options={dutyOptions}
            onValueChange={setDutiesView}
            morph
            className={cn(
              "relative flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-colors after:absolute after:-inset-y-1 after:inset-x-0 after:content-['']",
              dutiesView !== "off"
                ? "bg-[var(--on-surface-active)] text-[var(--on-surface-active-fg)]"
                : "text-[var(--on-surface-muted)] hover:bg-[var(--on-surface-fill-soft)]",
            )}
          >
            <Briefcase className="size-3.5" aria-hidden />
            Duties
          </ChoicePicker>
        </div>
        <div
          ref={scrollerRef}
          className="min-h-0 flex-1 snap-y snap-mandatory overflow-y-auto overscroll-contain scrollbar-hide px-2 pb-[var(--chrome-bottom)]"
        >
          {months.map((m) => (
            <div
              key={key(m)}
              data-month-key={key(m)}
              // One month a card, its top where the column rests.
              className="snap-start pb-2"
            >
              <LogbookCalendar
                flights={flights}
                selectedMonth={m}
                onMonthChange={noop}
                onDateSelect={onDateSelect}
                selectedDate={selectedDate}
                stacked
                dutiesInList
                paneMaxWidth={paneMaxWidth}
              />
            </div>
          ))}
        </div>
      </div>
    )
  }),
)
