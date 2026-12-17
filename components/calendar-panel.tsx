"use client"

/**
 * THE floating calendar panel — one presentation, used by the logbook and the
 * dashboard.
 *
 * Both pages were already rendering `LogbookCalendar`; what made them look like
 * different calendars was everything AROUND it. The logbook had a collapsing
 * height panel across the full panel width, the calendar rendered transparent
 * inside the panel, a 20px radius, dual-month where the layout allows, and the
 * month/year picker opened from the calendar's own header. The dashboard had a
 * spring-in floating card capped at `max-w-md`, a 24px radius, its own surface,
 * no dual month, and a second month label in the ACTION BAR — the exact thing
 * the logbook removed for saying the same thing twice.
 *
 * So the wrapper lives here rather than in either page, and a page supplies
 * only what genuinely differs: the logbook picks a single date, the dashboard
 * picks a range.
 *
 * ── Why the calendar is always MOUNTED ──────────────────────────────────────
 *
 * Collapsed to `height: 0` rather than conditionally rendered, so its natural
 * height is always measurable. It does NOT animate its height (a layout of
 * the panel on every frame): the box takes its new height in one layout and
 * the calendar SLIDES on a transform — down out from under the header as it
 * opens (`PANEL_MS`), back up as it closes (`EXIT_MS`), the box keeping its
 * height until the slide is over. The list it pushes moves on the same clock
 * and curve (`useFlipPush`), so the calendar's foot and the list's top are one
 * edge. `onNaturalHeight` is what feeds that.
 */

import * as React from "react"

import { LogbookCalendar, type CalendarHandle } from "@/components/logbook-calendar"
import { cn } from "@/lib/utils"
import { MONTH_PANE_PX, SINGLE_PANE_PX } from "@/lib/layout/panel-widths"
import { EXIT_MS, PANEL_EASE_CSS, PANEL_MS } from "@/lib/motion"

/** ONE clock for the panel and anything reserving space for it. */
export { PANEL_MS, EXIT_MS }
export const PANEL_EASE = PANEL_EASE_CSS
/** A spacer marker: "push me" (anything but "none"). No height is ever transitioned. */
export const PANEL_MOTION = `transform ${PANEL_MS}ms ${PANEL_EASE_CSS}`

type CalendarProps = React.ComponentProps<typeof LogbookCalendar>

export interface CalendarPanelProps
  extends Omit<
    CalendarProps,
    "className" | "panel" | "cornerRadius" | "paneMaxWidth" | "view" | "headerActive"
  > {
  /** Open state. The panel is mounted either way — see the note above. */
  open: boolean
  /** Show the month/year picker instead of the day grid. */
  monthYearView?: boolean
  /**
   * Reported whenever the content's natural height changes, so a caller can
   * reserve exactly this much (the logbook's list spacer).
   */
  onNaturalHeight?: (height: number) => void
  /**
   * Split layout — a month is then always ONE PANE wide, so the calendar is the
   * same height with one month as with two and the width toggle stops resizing
   * whatever sits under it. A phone has no dual mode to match, so it keeps the
   * full-width default.
   */
  splitLayout?: boolean
}

// Memoised: the logbook re-renders on every selection (each flight opened),
// and redrawing the month grid for it cost ~5ms of every open at a 4× throttle.
export const CalendarPanel = React.memo(React.forwardRef<CalendarHandle, CalendarPanelProps>(
  function CalendarPanel(
    { open, monthYearView = false, onNaturalHeight, splitLayout, ...calendar },
    ref,
  ) {
    const contentRef = React.useRef<HTMLDivElement>(null)
    const [naturalHeight, setNaturalHeight] = React.useState(0)
    const lastHeightRef = React.useRef(0)

    // Measured, not guessed: the height depends on how many week rows the month
    // has and on whether one pane or two are showing.
    //
    // The parent is told from the observer callback, never from inside a
    // `setState` updater: React runs updaters DURING render, so a parent
    // setState there is "Cannot update LogbookPage while rendering
    // CalendarPanel" — logged on every logbook mount.
    React.useEffect(() => {
      const el = contentRef.current
      if (!el) return
      const observer = new ResizeObserver(() => {
        const h = el.offsetHeight
        if (h === lastHeightRef.current) return
        lastHeightRef.current = h
        setNaturalHeight(h)
        onNaturalHeight?.(h)
      })
      observer.observe(el)
      return () => observer.disconnect()
    }, [onNaturalHeight])

    // Opening / closing slide, from the change of `open` (never on mount: a
    // panel that starts open is simply there).
    const [phase, setPhase] = React.useState<"open" | "opening" | "closing" | "closed">(open ? "open" : "closed")
    const [shownOpen, setShownOpen] = React.useState(open)
    if (shownOpen !== open) {
      setShownOpen(open)
      setPhase(open ? "opening" : "closing")
    }
    const onAnimationEnd = (e: React.AnimationEvent) => {
      if (e.target !== e.currentTarget) return
      setPhase((p) => (p === "closing" ? "closed" : p === "opening" ? "open" : p))
    }

    return (
      <div
        className="overflow-hidden"
        style={{ height: phase === "closed" ? 0 : naturalHeight }}
        aria-hidden={!open}
        // Collapsed to 0px but still MOUNTED (its height has to stay
        // measurable), so without `inert` a keyboard user tabbed through 42
        // invisible day buttons. aria-hidden alone hides them from a screen
        // reader while leaving them focusable, which is worse than either.
        inert={!open}
      >
        <div
          ref={contentRef}
          // Edge to edge of the sheet (the owner, Dec 2026: "go edge to edge
          // … so it forms a smooth continuation"): no side inset, its top
          // corners the sheet's own (the fillets round them at the band), its
          // bottom corners the panel's.
          className={cn("calendar-sheet pb-2", phase === "opening" && "cal-panel-in", phase === "closing" && "cal-panel-out")}
          onAnimationEnd={onAnimationEnd}
          style={{
            ["--cal-h" as string]: `${naturalHeight}px`,
            // Stowed once closed: still laid out (its height stays
            // measurable), never painted.
            visibility: phase === "closed" ? "hidden" : undefined,
          }}
        >
          <LogbookCalendar
            ref={ref}
            // Transparent INSIDE the panel — the surrounding surface is the
            // panel's face, so the calendar must not paint a second one.
            className="bg-transparent shadow-none border-none [&>.SurfaceContent]:rounded-t-[var(--sheet-radius)]"
            panel
            cornerRadius={20}
            // Two months: each one pane wide. ONE month: the width of a
            // phone's, so a day holds "TR560 RPMD" on one line as it does on
            // a phone (the rows are a fixed height, so the two modes are the
            // same height whatever the width). A phone: the width it has.
            paneMaxWidth={splitLayout ? (calendar.dualMonth ? MONTH_PANE_PX : SINGLE_PANE_PX) : undefined}
            view={monthYearView ? "monthYear" : "calendar"}
            headerActive={monthYearView}
            {...calendar}
          />
        </div>
      </div>
    )
  },
))
