"use client"

import type React from "react"
import { GlassContainer } from "@/components/ui/glass-container"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * The floating liquid-glass header-control system. Every header/detail action
 * across the app is built from these primitives so geometry, radius (28px pill)
 * and the FULL glass material stay identical everywhere — never hand-build
 * `GlassContainer > Button` blocks or introduce reduced glass variants:
 *
 * - `GlassIconButton` — a standalone icon action in its own glass pill (56px).
 * - `GlassTextButton` — a standalone text action in its own glass pill
 *   (56px tall, e.g. detail-panel Edit / Cancel / Save).
 * - `GlassButtonGroup` — a glass pill holding several 48px controls; use
 *   `GlassGroupButton` for icon actions inside it, or pass custom children
 *   (month picker label, period pills, import/alerts triggers).
 * - `GlassSearchButton` (components/ui/glass-search-button.tsx) — the
 *   expanding search control; collapsed it matches `GlassIconButton`.
 *
 * ## Which controls share a capsule — the header rule
 *
 * A header bar reads left to right as "what am I looking at → what can I do →
 * what can I make", and each of those ROLES gets one capsule. Controls that
 * share a role share a capsule; a role with one control is one capsule. It
 * used to be decided page by page: the logbook put import in with search and
 * the calendar, the roster put it in with Add, the currencies page left Refresh
 * and Add as two loose buttons, so nothing taught the reader what a grouping
 * meant.
 *
 * | Role | Controls | Capsule |
 * |---|---|---|
 * | Page switch | Legal / Summary | its own segmented capsule, FIRST |
 * | View | search, calendar, date range, period | one group |
 * | Tools | import, Quick Check, alerts, read-from-photo | one group |
 * | Create | + | ALONE, and LAST — the primary act of a list page |
 * | Detail commits | Cancel, Save, Edit; Back | one capsule EACH |
 *
 * There is no Refresh anywhere: every list follows every write and every sync
 * on its own, so it re-read a table to show the same rows — and read as
 * "sync", which is the cloud in the nav.
 *
 * All of them carry `overBlur`: a header control is, by definition, sitting in
 * the header's `ChromeFade` band, which has already blurred and darkened
 * whatever is scrolling under it. A thick undercoat on top of that only buries
 * a backdrop that is unreadable anyway, so the material is thinner here and
 * you can actually see the app through the controls. See the
 * `[data-over-blur]` rule in globals.css.
 */
/**
 * The shared corner radius. It has to be half the control height or the pill
 * stops being a stadium — 22 for the 44px controls (they were 56/28, sized to
 * match another app's chrome on the same iPad, which read as oversized).
 */
const CONTROL_RADIUS = 22

export function GlassIconButton({
  onClick,
  disabled,
  ariaLabel,
  className,
  keepFocus,
  children,
}: {
  onClick?: () => void
  disabled?: boolean
  ariaLabel?: string
  className?: string
  /** Leave focus where it is on a press — a button that acts on a field being
   *  typed in (the search's ←) must not blur it first. */
  keepFocus?: boolean
  children: React.ReactNode
}) {
  const hold = keepFocus ? (e: React.SyntheticEvent) => e.preventDefault() : undefined
  return (
    <GlassContainer cornerRadius={CONTROL_RADIUS} overBlur>
      <Button
        variant="ghost"
        size="icon"
        aria-label={ariaLabel}
        onClick={onClick}
        onPointerDown={hold}
        onMouseDown={hold}
        disabled={disabled}
        className={cn("h-11 w-11 rounded-full [&_svg]:!size-5", className)}
      >
        {children}
      </Button>
    </GlassContainer>
  )
}

export function GlassTextButton({
  onClick,
  disabled,
  primary = false,
  className,
  children,
}: {
  onClick?: () => void
  disabled?: boolean
  /** Emphasized (primary-colored, semibold) — e.g. Save / Edit. */
  primary?: boolean
  className?: string
  children: React.ReactNode
}) {
  return (
    <GlassContainer cornerRadius={CONTROL_RADIUS} overBlur>
      <Button
        variant="ghost"
        onClick={onClick}
        disabled={disabled}
        className={cn("h-11 px-3.5 rounded-full text-sm", primary && "text-primary font-semibold", className)}
      >
        {children}
      </Button>
    </GlassContainer>
  )
}

/**
 * How far a highlight sits inside the capsule that holds it: 2px, the same in
 * every capsule — a header group, the nav's bars, a segmented control. A
 * group is h-11 with `px-0.5`, so what goes in it is `h-10` (`GROUP_ITEM`) and
 * its highlight fills the capsule but for a hairline of glass. It was 4px in
 * the groups and 6px in the nav, and the highlight read as a smaller thing
 * floating inside the control rather than the part of it you are on.
 */
export const GROUP_ITEM = "h-10 min-w-10"

export function GlassButtonGroup({ children }: { children: React.ReactNode }) {
  return (
    <GlassContainer cornerRadius={CONTROL_RADIUS} overBlur>
      <div className="flex items-center gap-0.5 px-0.5 h-11">{children}</div>
    </GlassContainer>
  )
}

export function GlassGroupButton({
  onClick,
  disabled,
  ariaLabel,
  ariaPressed,
  active,
  className,
  children,
}: {
  onClick?: () => void
  disabled?: boolean
  ariaLabel?: string
  ariaPressed?: boolean
  /** Highlight as the active option of a toggle group. */
  active?: boolean
  className?: string
  children: React.ReactNode
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        GROUP_ITEM,
        "w-10 rounded-full [&_svg]:!size-[19px]",
        // `--on-glass-active` is THE selected-thing fill, shared with the nav's
        // gravity blob — see the token. Its foreground is a separate token
        // because `--primary` on a 32% tint of itself is the same hue at a
        // similar lightness, which is what made this read as barely selected.
        active && "text-[var(--on-glass-active-fg)] bg-[var(--on-glass-active)]",
        className
      )}
    >
      {children}
    </Button>
  )
}
