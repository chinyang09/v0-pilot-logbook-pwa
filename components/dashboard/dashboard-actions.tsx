"use client"

import * as React from "react"
import { Calendar, Check, LocateFixed, Plus, SlidersHorizontal } from "lucide-react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "framer-motion"
import { DASHBOARD_TILES, addTile, useEnabledTiles, type DashboardTile } from "@/hooks/use-dashboard-layout"
import { WIDGET_HINT, WIDGET_TITLE } from "./flight/details"
import { showToast } from "@/lib/utils/undo-toast"

import { GlassButtonGroup, GlassGroupButton } from "@/components/ui/glass-icon-button"
import {
  PERIOD_PRESETS,
  useDashboardPeriod,
  type DashboardPreset,
} from "@/hooks/use-dashboard-period"
import { AlertsDropdown } from "./alerts-dropdown"
import { setArranging, useArranging } from "@/hooks/use-dashboard-layout"
import { requestDeckNow, useDeckDetached } from "@/hooks/use-deck-pointer"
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

/** A group button that opens a menu: an icon over a small label, like the period's. */
const MENU_BUTTON = cn(
  "flex h-10 min-w-10 flex-col items-center justify-center rounded-full px-2 text-foreground transition-colors",
  "hover:bg-[var(--on-glass-fill-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
)

/**
 * The FLIGHT DECK's chips — it has no header (the owner, Dec 2026: "For flight
 * deck on mobile I do not want the action buttons area. I would prefer to have
 * the full usable space above"). What the header carried floats over the foot
 * of the grid instead, where the undo toast sits, and only when it has
 * something to do:
 *
 * | | |
 * |---|---|
 * | Return to Now | only while the timeline has been scrolled away from now — a chip like the undo toast's, but in the accent ("a more prominent" one, the owner): back home, following the clock |
 * | Add Widget · Done | only while arranging — a long press on a tile enters Arrange |
 *
 * The briefing button went with the header: a leg's briefing is reached from
 * the Flight & Crew card and the Briefing tile. Portalled to `<body>` (a fixed
 * element inside the keep-alive stack's absolutely placed pages is not fixed
 * to the screen), and drawn only while the deck is the page on screen.
 */
export function DeckChips({ active }: { active: boolean }) {
  const detached = useDeckDetached()
  const arranging = useArranging()
  const [mounted, setMounted] = React.useState(false)
  React.useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true))
    return () => cancelAnimationFrame(id)
  }, [])
  if (!mounted || !active) return null
  const showNow = detached && !arranging
  return createPortal(
    <div
      className="pointer-events-none fixed inset-x-0 z-[94] flex justify-center gap-2 px-panel"
      style={{ bottom: "calc(var(--chrome-bottom) + 0.5rem)" }}
    >
      <AnimatePresence>
        {showNow && (
          <motion.button
            key="now"
            type="button"
            onClick={requestDeckNow}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
            className="pointer-events-auto flex h-11 items-center gap-2 rounded-full bg-primary pl-3.5 pr-4 text-sm font-semibold text-primary-foreground shadow-lg transition-[filter] active:brightness-95"
          >
            <LocateFixed className="h-[18px] w-[18px]" />
            Return to Now
          </motion.button>
        )}
        {arranging && (
          <motion.div
            key="arrange"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
            className="pointer-events-auto flex items-center gap-2"
          >
            <AddWidget />
            <button
              type="button"
              onClick={() => setArranging(false)}
              className="flex h-11 items-center gap-1.5 rounded-full bg-primary pl-3.5 pr-4 text-sm font-semibold text-primary-foreground shadow-lg"
            >
              <Check className="h-[18px] w-[18px]" />
              Done
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>,
    document.body,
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
        if (!addTile(id)) showToast(`No room for ${WIDGET_TITLE[id]} — remove a tile or make one smaller`)
      }}
      className="flex h-11 items-center gap-1.5 rounded-full border border-border bg-card pl-3.5 pr-4 text-sm font-semibold text-foreground shadow-lg transition-colors hover:bg-secondary disabled:opacity-40"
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
  const activePreset: DashboardPreset | null = period.kind === "preset" ? period.preset : null
  const filterLabel = period.kind === "preset" ? resolved.shortLabel : "Custom"
  return (
    <>
      <GlassButtonGroup>
        <GlassGroupButton
          ariaLabel="Date range"
          ariaPressed={showCalendar}
          active={showCalendar || period.kind === "custom"}
          onClick={() => setShowCalendar(!showCalendar)}
        >
          <Calendar className="h-5 w-5" />
        </GlassGroupButton>
        <ChoicePicker
          label="Period"
          value={activePreset ?? "custom"}
          options={PERIOD_OPTIONS}
          onValueChange={(v) => setPeriod({ kind: "preset", preset: v as DashboardPreset })}
          morph
          className={MENU_BUTTON}
        >
          <SlidersHorizontal className="h-[15px] w-[15px]" aria-hidden />
          <span className="mt-0.5 text-[10px] font-semibold leading-none tabular-nums">{filterLabel}</span>
        </ChoicePicker>
      </GlassButtonGroup>
      <GlassButtonGroup>
        <AlertsDropdown />
      </GlassButtonGroup>
    </>
  )
}
