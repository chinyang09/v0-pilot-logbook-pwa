"use client"

import type React from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * The header's controls — every action in a header bar is built from these,
 * so geometry and look stay one thing everywhere (the owner, Dec 2026, after
 * the Claude app: no glass, flat buttons that JOIN):
 *
 * - `HeaderControl` — the flat surface (`--control`, no glass, no rim, no
 *   shadow): `data-hc`, 44px tall. Its shape is decided by its neighbours,
 *   not by the page — see below.
 * - `HeaderIconButton` — an icon action on one surface.
 * - `HeaderTextButton` — a text action on one (Cancel / Save / Edit).
 * - `HeaderToggleButton` — an icon action that is ON or OFF (the calendar),
 *   lit with the selected-thing fill while on.
 * - `HeaderSearch` (components/ui/header-search.tsx) — the search; idle it is
 *   an icon button like the rest.
 *
 * ## The shape is the ROW's (globals.css, `[data-header-actions]`)
 *
 * | Controls in the row | Shape |
 * |---|---|
 * | one | a CIRCLE (a stadium for a text button) |
 * | two | joined: each round on its OUTER side, a small corner on the inner, a 2px gap |
 * | three or more | the same two ends, and every control between them a squircle |
 *
 * So a page puts its actions in in order and never says how they look.
 * Order is still the header rule: SEARCH first, then VIEW (calendar, period),
 * TOOLS (import, Legality Check, alerts, read-from-photo), CREATE (+) last. The
 * leading button (drawer, Back, ←) stands alone on the left, a circle.
 *
 * There is no Refresh anywhere: every list follows every write and every sync
 * on its own, so it re-read a table to show the same rows.
 */
/**
 * Act on the PRESS, not the click, for a control that acts on a field being
 * typed in (the search's ← and ×). Its pointerdown keeps the focus in the
 * field (`preventDefault`) and runs the action there and then; the click that
 * follows is swallowed. Acting on the click, a phone took TWO taps to close a
 * focused search (the owner, Dec 2026): the first tap's blur ended editing
 * and turned ← back into the drawer under the finger before its click landed.
 */
export function pressAction(action: (() => void) | undefined) {
  return (e: React.PointerEvent | React.MouseEvent) => {
    e.preventDefault()
    if (!action || ("button" in e && e.button !== 0)) return
    action()
    // The press's own click lands on whatever is under the finger NOW (the
    // drawer the ← has turned back into): take it, once.
    const swallow = (ev: MouseEvent) => {
      ev.preventDefault()
      ev.stopPropagation()
    }
    // Not past the next PRESS: when the pressed control unmounts no click
    // may come at all, and the swallow then took the next tap's.
    const stop = () => {
      window.removeEventListener("click", swallow, { capture: true })
      window.removeEventListener("pointerdown", stop, { capture: true })
    }
    window.addEventListener("click", swallow, { capture: true, once: true })
    window.addEventListener("pointerdown", stop, { capture: true })
    window.setTimeout(stop, 600)
  }
}

export function HeaderControl({
  active,
  className,
  children,
}: {
  /** Lit with the selected-thing fill (a toggle that is on). */
  active?: boolean
  className?: string
  children: React.ReactNode
}) {
  return (
    <div data-hc data-active={active ? "" : undefined} className={cn("header-control", className)}>
      {children}
    </div>
  )
}

export function HeaderIconButton({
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
  /** Act on the PRESS and leave focus where it is (`pressAction`) — a button
   *  that acts on a field being typed in (the search's ←) must not blur it
   *  first. A keyboard's Enter / Space still clicks. */
  keepFocus?: boolean
  children: React.ReactNode
}) {
  const onPress = keepFocus ? pressAction(onClick) : undefined
  return (
    <HeaderControl>
      <Button
        variant="ghost"
        size="icon"
        aria-label={ariaLabel}
        // With keepFocus the press acts; a click is then the keyboard's.
        onClick={keepFocus ? (e) => { if (e.detail === 0) onClick?.() } : onClick}
        onPointerDown={onPress}
        onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
        disabled={disabled}
        className={cn(HEADER_BUTTON, "w-11 [&_svg]:!size-5", className)}
      >
        {children}
      </Button>
    </HeaderControl>
  )
}

export function HeaderTextButton({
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
    <HeaderControl>
      <Button
        variant="ghost"
        onClick={onClick}
        disabled={disabled}
        className={cn(HEADER_BUTTON, "px-4 text-sm", primary && "text-primary font-semibold", className)}
      >
        {children}
      </Button>
    </HeaderControl>
  )
}

export function HeaderToggleButton({
  onClick,
  disabled,
  ariaLabel,
  active,
  className,
  children,
}: {
  onClick?: () => void
  disabled?: boolean
  ariaLabel?: string
  /** On — lit with the selected-thing fill, and `aria-pressed`. */
  active?: boolean
  className?: string
  children: React.ReactNode
}) {
  return (
    <HeaderControl active={active}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={ariaLabel}
        aria-pressed={!!active}
        onClick={onClick}
        disabled={disabled}
        className={cn(HEADER_BUTTON, "w-11 [&_svg]:!size-5", className)}
      >
        {children}
      </Button>
    </HeaderControl>
  )
}

/**
 * A button that fills its `HeaderControl` — for a control that is not one of
 * the three above (a menu trigger: the +, the period, the bell). The surface
 * clips it to its shape; the press is the surface's own `:active`, so the
 * button draws no hover fill of its own.
 */
export const HEADER_BUTTON =
  "h-11 min-w-11 rounded-none bg-transparent active:bg-transparent text-inherit shadow-none hover:bg-transparent dark:hover:bg-transparent focus-visible:ring-inset"
