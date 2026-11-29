"use client"

import * as React from "react"
import { Calendar, Check, LocateFixed, Plus, ScrollText, SlidersHorizontal } from "lucide-react"
import { GlassContainer } from "@/components/ui/glass-container"
import { DASHBOARD_TILES, addTile, useEnabledTiles, type DashboardTile } from "@/hooks/use-dashboard-layout"
import { WIDGET_HINT, WIDGET_TITLE } from "./flight/details"
import { showToast } from "@/lib/utils/undo-toast"
import { useRouter } from "next/navigation"

import { GlassButtonGroup, GlassGroupButton } from "@/components/ui/glass-icon-button"
import {
  PERIOD_PRESETS,
  useDashboardPeriod,
  type DashboardPreset,
} from "@/hooks/use-dashboard-period"
import { AlertsDropdown } from "./alerts-dropdown"
import { setArranging, useArranging } from "@/hooks/use-dashboard-layout"
import { useDeckDuty } from "@/hooks/use-dashboard-duty"
import { requestDeckNow, useDeckDetached } from "@/hooks/use-deck-pointer"
import { markDeckReturn } from "@/hooks/use-deck-return"
import { ChoicePicker, type MenuOption } from "@/components/ui/option-menu"
import { cn } from "@/lib/utils"
import { pageOf } from "./flight/pager"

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
 * The FLIGHT DECK's header (the owner, Nov 2026: the flight dashboard and the
 * summary are two pages now, each with its own header).
 *
 * | | |
 * |---|---|
 * | Now | only while the timeline has been scrolled away from now: back home, following the clock (the duty menu that was here went with the timeline — the owner: scroll the timeline to choose a duty) |
 * | Briefing | the briefing of the leg the flights tile is on (else the leg the duty is on); a leg with none opens the briefing page to import one |
 * | Done | only while arranging — a long press on a tile enters Arrange |
 *
 * No bell: import notes are not a Flight Deck question (the owner, Nov 2026) —
 * the Summary and the Discrepancies page carry them.
 */
export function FlightDeckActions() {
  const duty = useDeckDuty()
  const detached = useDeckDetached()
  const arranging = useArranging()
  const router = useRouter()
  // Read at the tap: the leg the flights tile was swiped to is the one meant.
  const openBriefing = React.useCallback(() => {
    if (!duty || duty.briefings.length === 0) return
    const at = pageOf(`flight:${duty.atMs}`) ?? duty.legNow
    const id = duty.briefings[Math.min(Math.max(0, at), duty.briefings.length - 1)]
    markDeckReturn("/briefing")
    router.push(id ? `/briefing?id=${encodeURIComponent(id)}` : "/briefing")
  }, [duty, router])
  const hasLegs = !!duty && duty.briefings.some(Boolean)
  return (
    <>
      {detached && !arranging && (
        <GlassButtonGroup>
          <GlassGroupButton ariaLabel="Back to now" onClick={requestDeckNow}>
            <LocateFixed className="h-5 w-5" />
          </GlassGroupButton>
        </GlassButtonGroup>
      )}
      {/* Arranging: the tiles not on the deck, to add (the owner: "add and remove widget"). */}
      {arranging && <AddWidget />}
      {(arranging || hasLegs) && (
        <GlassButtonGroup>
          {arranging && (
            <GlassGroupButton ariaLabel="Done arranging" ariaPressed active onClick={() => setArranging(false)}>
              <Check className="h-5 w-5" />
            </GlassGroupButton>
          )}
          {hasLegs && !arranging && (
            <GlassGroupButton ariaLabel="Briefing for this duty" onClick={openBriefing}>
              <ScrollText className="h-5 w-5" />
            </GlassGroupButton>
          )}
        </GlassButtonGroup>
      )}
    </>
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
    <GlassContainer cornerRadius={22} overBlur>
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
        morph
        className="flex h-11 w-11 items-center justify-center rounded-full text-foreground transition-colors hover:bg-[var(--on-glass-fill-soft)] disabled:opacity-40"
      >
        <Plus className="h-5 w-5" />
      </ChoicePicker>
    </GlassContainer>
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
