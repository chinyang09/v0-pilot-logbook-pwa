"use client"

import * as React from "react"
import { Calendar, Check, Plus, RotateCcw, SlidersHorizontal } from "lucide-react"
import { motion } from "framer-motion"
import { DASHBOARD_TILES, addTile, resetDeck, useEnabledTiles, type DashboardTile } from "@/hooks/use-dashboard-layout"
import { WIDGET_HINT, WIDGET_TITLE } from "./flight/details"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"

import { HEADER_BUTTON, HeaderControl, HeaderToggleButton } from "@/components/ui/header-controls"
import {
  PERIOD_PRESETS,
  todayIso,
  useDashboardPeriod,
  type DashboardPreset,
} from "@/hooks/use-dashboard-period"
import { useDayKey } from "@/hooks/use-day-key"
import { spanChoices, spanShort } from "@/lib/utils/calendar-period"
import { AlertsDropdown } from "./alerts-dropdown"
import { setArranging } from "@/hooks/use-dashboard-layout"
import { ChoicePicker, type MenuOption } from "@/components/ui/option-menu"
import { cn } from "@/lib/utils"

const PERIOD_HINTS: Record<DashboardPreset, string> = {
  "7d": "Last 7 days",
  "28d": "Last 28 days",
  "1y": "Last 12 months",
  all: "Whole logbook",
}
const PERIOD_OPTIONS: Array<MenuOption<string>> = PERIOD_PRESETS.map((p) => ({
  value: p.value,
  label: p.label,
  hint: PERIOD_HINTS[p.value],
}))

/** A header button that opens a menu: an icon over a small label, like the period's. */
const MENU_BUTTON = cn(
  HEADER_BUTTON,
  "flex flex-col items-center justify-center px-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
)

/**
 * ARRANGE's controls, in the TIMELINE's place (the owner, Dec 2026: "move the
 * add widget and done to timeline. Since adding widget doesn't require the
 * timeline space and user wouldn't scroll timeline or use timeline when adding
 * widget, it will also prevent blocking of placement of widget"). Drawn over
 * the timeline, which stays mounted (and invisible) under it, so the deck
 * keeps its height and the strip its place. They floated over the foot of
 * the grid, over the very cells a tile could be dropped on.
 */
export function ArrangeBar() {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-foreground/25 px-3 text-center"
    >
      <div className="flex items-center gap-2">
        {/* Back to the default deck (the re-audit, 22 Dec 2026), at once and
            with Undo — recoverable, not confirmed, like every delete here. */}
        <button
          type="button"
          aria-label="Reset to the default layout"
          title="Reset to the default layout"
          onClick={() => {
            const undo = resetDeck()
            showUndoToast("Flight Deck reset to the default layout", undo)
          }}
          className="control-surface flex h-11 w-11 items-center justify-center rounded-full text-foreground"
        >
          <RotateCcw className="h-[18px] w-[18px]" />
        </button>
        <AddWidget />
        <button
          type="button"
          onClick={() => setArranging(false)}
          className="control-surface control-surface-primary flex h-11 items-center gap-1.5 rounded-full pl-3.5 pr-4 text-sm font-semibold"
        >
          <Check className="h-[18px] w-[18px]" />
          Done
        </button>
      </div>
      <p className="text-[11px] leading-tight text-muted-foreground">Drag a tile to move it · pull an edge to resize</p>
    </motion.div>
  )
}

/** The Add Widget menu: every tile not on the deck, what it answers under its name. */
function AddWidget() {
  const enabled = useEnabledTiles()
  const options = React.useMemo<Array<MenuOption<string>>>(
    () =>
      DASHBOARD_TILES.filter((id) => !enabled.includes(id)).map((id) => ({
        value: id,
        label: WIDGET_TITLE[id],
        hint: WIDGET_HINT[id],
      })),
    [enabled],
  )
  return (
    <ChoicePicker
      label="Add Widget"
      value=""
      options={options}
      disabled={options.length === 0}
      onValueChange={(v) => {
        const id = v as DashboardTile
        // A home screen with no room says so, rather than pushing a tile off.
        if (!addTile(id)) {
          showToast(`No room for ${WIDGET_TITLE[id]} — remove a tile or make one smaller`)
          return
        }
        // The tile lands where it is SEEN: a free place on the second screen
        // was below the fold, and the menu closed on nothing (the re-audit).
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            document.querySelector(`[data-tile-slot="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
          ),
        )
      }}
      className="control-surface flex h-11 items-center gap-1.5 rounded-full pl-3.5 pr-4 text-sm font-semibold text-foreground disabled:opacity-40"
    >
      <Plus className="h-[18px] w-[18px]" />
      Add Widget
    </ChoicePicker>
  )
}

/**
 * The SUMMARY's header: the date range (its calendar), the period, the bell.
 *
 * NO month label: the calendar's own header is the date selector — a second
 * one in the action bar says the same thing twice, and it is what grew the
 * left action group into the centred nav pill on the logbook. The period is a
 * MENU that grows out of its button, not pills that expand inline: the left
 * group is anchored to the viewport edge and the nav pill is centred, so a
 * bar that grew pushed its last buttons under the pill.
 */
export function SummaryActions() {
  const { period, resolved, setPeriod, showCalendar, setShowCalendar } = useDashboardPeriod()
  const chosen = period.kind === "preset" ? period.preset : period.kind === "calendar" ? period.span : "custom"
  // Months and years by name, off today: a new day may be a new month.
  const dayKey = useDayKey()
  const options = React.useMemo<Array<MenuOption<string>>>(() => {
    void dayKey
    const spans = spanChoices(todayIso())
    // One opened from the Experience page may be none of the four.
    if (period.kind === "calendar" && !spans.some((s) => s.span === period.span)) spans.push({ span: period.span, hint: "" })
    return [...PERIOD_OPTIONS, ...spans.map((s) => ({ value: s.span, label: spanShort(s.span), hint: s.hint || undefined }))]
  }, [dayKey, period])
  return (
    <>
      <HeaderToggleButton
        ariaLabel="Date range"
        active={showCalendar || period.kind === "custom"}
        onClick={() => setShowCalendar(!showCalendar)}
      >
        <Calendar className="h-5 w-5" />
      </HeaderToggleButton>
      <HeaderControl>
        <ChoicePicker
          label="Period"
          value={chosen}
          options={options}
          onValueChange={(v) => setPeriod(/^\d{4}/.test(v) ? { kind: "calendar", span: v } : { kind: "preset", preset: v as DashboardPreset })}
          morph
          className={MENU_BUTTON}
        >
          <SlidersHorizontal className="h-[15px] w-[15px]" aria-hidden />
          <span className="mt-0.5 text-[11px] font-semibold leading-none tabular-nums">{resolved.shortLabel}</span>
        </ChoicePicker>
      </HeaderControl>
      <HeaderControl>
        <AlertsDropdown />
      </HeaderControl>
    </>
  )
}
