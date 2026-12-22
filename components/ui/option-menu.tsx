"use client"

/**
 * THE picker for a choice among a few — every one in the app.
 *
 * It replaced the native `<select>` laid invisibly over a row (Settings, the
 * duty and currency forms, the flight form's Pilot Role, a crew member's role,
 * an approach's type) and the one Radix Select (the signer). Those opened the
 * browser's or the OS's own control — a wheel on iOS, a sheet on Android, a
 * plain list on a desktop — so the same choice looked different on every
 * device and like none of the rest of the app.
 *
 * It is a pull-down MENU hung off the control that opened it, the way an iOS
 * menu hangs off its button: a flat floating face (`.menu-surface`), one
 * 44px row per option, a check beside the chosen one. It opens downward from
 * the control and flips upward when there is no room below; it is clamped to
 * the viewport and scrolls inside itself when the list is long.
 *
 * - A tap outside dismisses it WITHOUT reaching what is underneath (a
 *   transparent scrim takes it), the system back gesture closes it
 *   (`useBackDismiss`), and so does Escape.
 * - A choice is applied as the dismissal's follow-up, so it lands on a clean
 *   history stack (the hook's rule).
 * - Keyboard: it opens with the chosen option focused; arrows, Home/End move;
 *   Enter/Space choose; Tab or Escape close and hand focus back to the
 *   control.
 * - It animates opacity and scale only, from the corner nearest its control.
 */

import { haptic } from "@/lib/utils/haptics"
import { forwardRef, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "framer-motion"
import { cn } from "@/lib/utils"
import { EXIT_MS, PANEL_EASE, PANEL_MS } from "@/lib/motion"
import { useBackDismiss } from "@/hooks/use-back-dismiss"

export interface MenuOption<T extends string> {
  value: T
  label: string
  /** A quieter second line, or a trailing note (a crew member's seat). */
  hint?: string
}

const ROW_H = 44
const MARGIN = 12
const GAP = 6
const MIN_W = 200
const MAX_W = 320

export interface Placement {
  left: number
  top?: number
  bottom?: number
  maxHeight: number
  width: number
  originX: "left" | "right"
  originY: "top" | "bottom"
  /**
   * Set when the menu GROWS OUT OF its control (`placeOver`): the clip that
   * cuts the menu down to exactly the control's box AND corner — a circle or
   * a capsule at the control's own radius — which the open widens to the
   * whole menu and the close narrows back.
   */
  from?: {
    clip: string
    /** The control's box inside the menu's — where its glyph is drawn. */
    box: { left: number; top: number; width: number; height: number }
    /** The control's corner radius — the menu keeps it, so the corners match. */
    radius: number
    /**
     * What to take off screen while the menu is up: the control's surface
     * (`data-hc`). The menu IS the control for that time.
     */
    hide?: HTMLElement
    /**
     * The control's own FILL when it has one (the calendar's Duties, lit while
     * duties show): the growing surface starts in that colour and turns into
     * the menu's face as it widens, so the control changes colour WITH the
     * menu instead of a lit button becoming the plain face on the first frame.
     */
    fill?: string
  }
}

/** A DOM write, outside the component: the control is the PAGE's element. */
function setOpacity(el: HTMLElement, value: string) {
  el.style.opacity = value
}

/** Anything with a box: a DOMRect, or one built from the control's surface. */
export type Box = Pick<DOMRect, "left" | "top" | "width" | "height" | "right" | "bottom">

/**
 * The box a header menu grows from, and what it stands in for.
 *
 * A header control is a button on its own flat surface (`data-hc`,
 * `HeaderControl`): the menu starts as that SURFACE — its box, each of its
 * corners (a joined button is round on its outer side only) and its fill —
 * and hides it while open. A control on no such surface (the calendar's
 * Duties) is its own box.
 */
export function controlBox(el: HTMLElement): { rect: Box; hide: HTMLElement; fill?: string; corners?: string } {
  const surface = el.closest<HTMLElement>("[data-hc]")
  const target = surface && surface.getBoundingClientRect().height <= 56 ? surface : el
  const rect = target.getBoundingClientRect()
  // Read in the TAP (never mid-commit): the fill the growing menu starts in,
  // and the corners it starts with.
  const cs = getComputedStyle(target)
  const bg = cs.backgroundColor
  const fill = bg && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(bg) && !bg.endsWith(" / 0)") ? bg : undefined
  const corner = (v: string) => `${Math.min(parseFloat(v) || 0, rect.height / 2)}px`
  const corners = surface
    ? [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map(corner).join(" ")
    : undefined
  return { rect, hide: target, fill, corners }
}

/**
 * The horizontal room a menu may take: the PANEL its control belongs to.
 * Beside a detail panel, a menu from the main panel's calendar ran across the
 * divider into the detail (the owner: "respect the confines of each
 * section"). A control over neither panel — a phone, or the header strip
 * over the sidebar — has the whole viewport.
 */
function regionFor(rect: Box): { left: number; right: number } {
  const vw = window.innerWidth
  const cx = rect.left + rect.width / 2
  for (const sel of [".split-main", ".split-detail"]) {
    const r = document.querySelector<HTMLElement>(sel)?.getBoundingClientRect()
    if (r && r.width > 0 && r.width < vw - 1 && cx >= r.left && cx <= r.right) return { left: r.left, right: r.right }
  }
  return { left: 0, right: vw }
}


/** Where the menu goes for a control at `rect` — read in the tap, never mid-commit. */
function place(rect: DOMRect, count: number, align: "start" | "end"): Placement {
  const region = regionFor(rect)
  const vh = window.innerHeight
  const want = count * ROW_H + 12
  const below = vh - rect.bottom - GAP - MARGIN
  const above = rect.top - GAP - MARGIN
  const down = below >= Math.min(want, 240) || below >= above
  const width = Math.min(MAX_W, Math.max(MIN_W, Math.min(rect.width, MAX_W)), region.right - region.left - MARGIN * 2)
  const rawLeft = align === "end" ? rect.right - width : rect.left
  const left = Math.min(Math.max(region.left + MARGIN, rawLeft), region.right - MARGIN - width)
  return {
    left,
    width,
    maxHeight: Math.max(ROW_H * 2, down ? below : above),
    ...(down ? { top: rect.bottom + GAP } : { bottom: vh - rect.top + GAP }),
    originX: align === "end" ? "right" : "left",
    originY: down ? "top" : "bottom",
  }
}

/**
 * Where a menu goes when it GROWS OUT OF a header control: its top corner on
 * the control's top corner (the right one for a control at the right of the
 * bar, the left one otherwise), so the control reads as enlarging into the
 * menu rather than a menu appearing under it. `from` is the scale that puts
 * the menu's box exactly over the control's, which is where the open starts
 * and the close ends — transform and opacity only, nothing laid out per frame.
 */
export function placeOver(
  rect: Box,
  estimatedHeight: number,
  width = MIN_W,
  hide?: HTMLElement,
  fill?: string,
  /** The control's four corners (`controlBox`) — a joined button is round on one side only. */
  corners?: string
): Placement {
  const { left: lo, right: hi } = regionFor(rect)
  const vh = window.innerHeight
  // The corner is the one on the control's side of the screen: a control in
  // the left half grows rightward from its top-left, one in the right half
  // leftward from its top-right — and if the menu does not fit that way, the
  // other way, so it never slides off its control to stay on screen. Only a
  // menu wider than the room on both sides is clamped (the scale still starts
  // from the control's corner, `ox`).
  let w = Math.min(width, hi - lo - MARGIN * 2)
  const prefer: "start" | "end" = rect.left + rect.width / 2 < (lo + hi) / 2 ? "start" : "end"
  // Fits neither way (the bell's 288px notes on a phone): NARROW it to the
  // room on the control's own side, down to MIN_W, rather than clamping it
  // across the screen — clamped, its corner left the control and it spread
  // both ways out of the middle of the bar.
  const room = prefer === "start" ? hi - MARGIN - rect.left : rect.right - MARGIN - lo
  if (rect.left + w > hi - MARGIN && rect.right - w < lo + MARGIN && room >= MIN_W) w = room
  const fitsStart = rect.left + w <= hi - MARGIN
  const fitsEnd = rect.right - w >= lo + MARGIN
  const align: "start" | "end" =
    prefer === "start" ? (fitsStart || !fitsEnd ? "start" : "end") : fitsEnd || !fitsStart ? "end" : "start"
  const rawLeft = align === "end" ? rect.right - w : rect.left
  const left = Math.min(Math.max(lo + MARGIN, rawLeft), hi - MARGIN - w)
  const maxHeight = Math.max(ROW_H * 2, vh - rect.top - MARGIN)
  // The control's box inside the menu's, as an inset clip: what is left
  // showing at the start is the control's own shape, its own corner radius
  // (half its height — every header control is a circle or a capsule).
  const l = Math.max(0, rect.left - left)
  const r = Math.max(0, left + w - rect.right)
  const radius = Math.min(rect.width, rect.height) / 2
  return {
    left,
    top: rect.top,
    width: w,
    maxHeight,
    originX: align === "end" ? "right" : "left",
    originY: "top",
    from: {
      // The BOTTOM inset is against the menu's own height (`calc`), not an
      // estimate of it: rows with a second line (the period's "Last 7 days")
      // made the menu taller than estimated, and the first frame was the
      // button with a strip hanging down below it.
      clip: `inset(0px ${r}px calc(100% - ${rect.height}px) ${l}px round ${corners ?? `${radius}px ${radius}px ${radius}px ${radius}px`})`,
      box: { left: l, top: 0, width: rect.width, height: rect.height },
      radius,
      hide,
      fill,
    },
  }
}

/** The height a menu of `rows` 44px rows under a heading will come out at. */
export const menuHeight = (rows: number) => rows * ROW_H + 40

// The motion rules (lib/motion.ts): a menu growing is a panel arriving.
const MORPH_EASE = PANEL_EASE

/**
 * The menu face, placed and animated.
 *
 * With `placement.from` it EXPANDS OUT OF its control. The menu is laid out
 * at its full size from the first frame and REVEALED by a clip that starts as
 * exactly the control — the same box and the same round corner — and widens
 * to the menu's own 18px corner; the close runs it back into the control.
 * Nothing is scaled, so the corner is never stretched (a scale from a 44px
 * circle drew a squashed rectangle at the start, not the button) and the text
 * is never squeezed. Its rows fade up a beat after the face, so for the first
 * frames the control simply grows.
 *
 * A clip also clips the box-shadow, so the lift is a SIBLING layer under the
 * face, faded in once the face has reached it. Opacity is animated on the
 * face itself (its own `backdrop-filter` keeps sampling — only an ANCESTOR's
 * opacity makes a backdrop root) and on the shadow layer, never on a parent.
 *
 * Without `from`, the plain pop from the nearest corner.
 */
export const MorphSurface = forwardRef<
  HTMLDivElement,
  {
    placement: Placement
    role: string
    label: string
    id?: string
    className?: string
    onKeyDown?: (e: React.KeyboardEvent) => void
    /**
     * The control's own face (its icon, its label), drawn on the surface's
     * first frames exactly where the control is and faded into the menu — so
     * the CONTROL turns into the menu rather than a menu opening over it.
     */
    glyph?: ReactNode
    children: ReactNode
  }
>(function MorphSurface({ placement, role, label, id, className, onKeyDown, glyph, children }, ref) {
  const from = placement.from
  // The control is off screen for exactly as long as this is mounted — from
  // the first frame, under a glyph copy of itself, until the close has run
  // back into its box. Opacity, not visibility: focus goes back to it as the
  // menu dismisses, and a hidden element cannot take it.
  const hideEl = from?.hide
  useLayoutEffect(() => {
    if (!hideEl) return
    const prev = hideEl.style.opacity
    setOpacity(hideEl, "0")
    return () => setOpacity(hideEl, prev)
  }, [hideEl])
  if (!from) {
    return (
      <motion.div
        ref={ref}
        id={id}
        role={role}
        aria-label={label}
        onKeyDown={onKeyDown}
        initial={{ opacity: 0, scale: 0.92 }}
        animate={{ opacity: 1, scale: 1, transition: { duration: 0.16, ease: MORPH_EASE } }}
        exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15, ease: MORPH_EASE } }}
        className={cn("menu-surface fixed z-[201] overflow-y-auto overscroll-contain", className)}
        style={{
          left: placement.left,
          top: placement.top,
          bottom: placement.bottom,
          width: placement.width,
          maxHeight: placement.maxHeight,
          transformOrigin: `${placement.originY} ${placement.originX}`,
        }}
      >
        {children}
      </motion.div>
    )
  }
  return (
    <div
      className="fixed z-[201]"
      // The lift is a DROP SHADOW of what is drawn, so it follows the clip as
      // it opens. It was a box-shadow on a sibling with the full shape, which
      // showed round the face's still-closed corners as dark corners (the
      // owner, Dec 2026). None on the dark theme (`--menu-drop`): a dark
      // shadow on a dark ground reads as a smudge; the hairline separates.
      style={{ left: placement.left, top: placement.top, width: placement.width, filter: "var(--menu-drop)" }}
    >
      <motion.div
        ref={ref}
        id={id}
        role={role}
        aria-label={label}
        onKeyDown={onKeyDown}
        // The menu's face, with the control itself taken off screen
        // (`from.hide`): the control grows into the menu. It starts with the
        // control's own four corners (a joined button is round on one side)
        // and opens to the control's full radius (22 for a 44px button).
        initial={{ clipPath: from.clip }}
        animate={{
          // The same template as the start's, so it interpolates term by term.
          clipPath: `inset(0px 0px calc(0% - 0px) 0px round ${from.radius}px ${from.radius}px ${from.radius}px ${from.radius}px)`,
          transition: { clipPath: { duration: PANEL_MS / 1000, ease: MORPH_EASE } },
        }}
        exit={{ clipPath: from.clip, transition: { clipPath: { duration: EXIT_MS / 1000, ease: MORPH_EASE } } }}
        className={cn("menu-surface relative overflow-y-auto overscroll-contain", className)}
        // The hairline INSIDE the face (an inset ring), so the clip cuts it
        // with the face and never leaves a ring round nothing.
        style={{ maxHeight: placement.maxHeight, borderRadius: from.radius, boxShadow: "inset 0 0 0 0.5px var(--border)" }}
      >
        {from.fill && (
          // The lit control's colour over the whole face, fading to the menu
          // as the clip widens — and back as it closes, so the menu lands
          // as the lit button again.
          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ background: from.fill }}
            initial={{ opacity: 1 }}
            animate={{ opacity: 0, transition: { duration: PANEL_MS / 1000, ease: MORPH_EASE } }}
            exit={{ opacity: 1, transition: { duration: 0.16, ease: MORPH_EASE } }}
          />
        )}
        <motion.div
          className="relative"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.14, delay: 0.1 } }}
          exit={{ opacity: 0, transition: { duration: 0.06 } }}
        >
          {children}
        </motion.div>
      </motion.div>
      {/* The control's face, over the surface where the control is: there on
          the first frame, gone as the menu's rows arrive — and back as the
          close lands, so what unmounts is a copy of the control over the
          control. */}
      {glyph && (
        <motion.div
          aria-hidden
          className="pointer-events-none absolute flex items-center justify-center text-foreground"
          style={from.box}
          initial={{ opacity: 1 }}
          animate={{ opacity: 0, transition: { duration: 0.1 } }}
          exit={{ opacity: 1, transition: { duration: 0.08, delay: 0.12 } }}
        >
          {glyph}
        </motion.div>
      )}
    </div>
  )
})

/**
 * A control that opens the menu. Its children are what the control shows
 * (a row's label and value, a bare value with a chevron); it is a real
 * `button`, so the whole area is the target and it is reachable by keyboard.
 */
export function ChoicePicker<T extends string>({
  label,
  value,
  options,
  onValueChange,
  disabled = false,
  align = "end",
  morph = false,
  className,
  children,
}: {
  /** What is being chosen — the menu's heading and the control's name. */
  label: string
  value: T
  options: Array<MenuOption<T>>
  onValueChange: (value: T) => void
  disabled?: boolean
  /** Which edge of the control the menu lines up with. */
  align?: "start" | "end"
  /**
   * A HEADER control: the menu grows out of it, its top corner over the
   * control's (`placeOver`), instead of hanging below a row.
   */
  morph?: boolean
  className?: string
  children: ReactNode
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  // The control's name carries its VALUE too — an aria-label replaces the
  // button's text, so on its own it would announce "Pilot role" and not which.
  const current = options.find((o) => o.value === value)?.label
  const [placement, setPlacement] = useState<Placement | null>(null)
  const listId = useId()

  const open = () => {
    const el = triggerRef.current
    if (!el || disabled) return
    if (morph) {
      const { rect, hide, fill, corners } = controlBox(el)
      setPlacement(placeOver(rect, menuHeight(options.length), undefined, hide, fill, corners))
    } else {
      setPlacement(place(el.getBoundingClientRect(), options.length + 1, align))
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={placement !== null}
        aria-controls={placement ? listId : undefined}
        aria-label={current ? `${label}: ${current}` : label}
        onClick={open}
        className={className}
      >
        {children}
      </button>
      <OptionMenu
        id={listId}
        label={label}
        placement={placement}
        options={options}
        value={value}
        onSelect={onValueChange}
        // The control's own face, which the morph starts from: the same
        // classes, so a filled control (the calendar's Duties) starts filled.
        glyph={
          morph ? (
            <span className={className} style={{ width: "100%", height: "100%" }}>
              {children}
            </span>
          ) : undefined
        }
        onClosed={() => {
          setPlacement(null)
          triggerRef.current?.focus({ preventScroll: true })
        }}
      />
    </>
  )
}

function OptionMenu<T extends string>({
  id,
  label,
  placement,
  options,
  value,
  onSelect,
  onClosed,
  glyph,
}: {
  id: string
  label: string
  placement: Placement | null
  options: Array<MenuOption<T>>
  value: T
  onSelect: (value: T) => void
  onClosed: () => void
  glyph?: ReactNode
}) {
  const active = placement !== null
  const dismiss = useBackDismiss(active, onClosed)
  const listRef = useRef<HTMLDivElement>(null)

  // The chosen option takes focus as the menu opens — a DOM call, not a
  // layout read.
  useEffect(() => {
    if (!active) return
    const list = listRef.current
    const target =
      list?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list?.querySelector<HTMLElement>('[role="option"]')
    target?.focus({ preventScroll: true })
  }, [active])

  const choose = useCallback(
    (v: T) => {
      haptic("tick")
      dismiss(() => {
        if (v !== value) onSelect(v)
      })
    },
    [dismiss, onSelect, value]
  )

  const onKeyDown = (e: React.KeyboardEvent) => {
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])
    const at = items.indexOf(document.activeElement as HTMLElement)
    const move = (i: number) => items[(i + items.length) % items.length]?.focus()
    if (e.key === "ArrowDown") (e.preventDefault(), move(at + 1))
    else if (e.key === "ArrowUp") (e.preventDefault(), move(at - 1))
    else if (e.key === "Home") (e.preventDefault(), move(0))
    else if (e.key === "End") (e.preventDefault(), move(items.length - 1))
    else if (e.key === "Escape" || e.key === "Tab") (e.preventDefault(), dismiss())
  }

  if (typeof document === "undefined") return null
  return createPortal(
    <AnimatePresence>
      {placement && (
        <>
          {/* Takes the dismissing tap so it does not land on what is beneath. */}
          <div key="scrim" aria-hidden className="fixed inset-0 z-[200]" onPointerDown={(e) => (e.preventDefault(), dismiss())} />
          <MorphSurface
            key="menu"
            ref={listRef}
            id={id}
            role="listbox"
            label={label}
            onKeyDown={onKeyDown}
            glyph={glyph}
            placement={placement}
            className="py-1.5"
          >
            <div className="px-4 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {label}
            </div>
            {options.map((option) => {
              const selected = option.value === value
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => choose(option.value)}
                  // The chosen row is lit the way the nav lights its tab — the
                  // selected-thing fill in a capsule inset from the menu's
                  // edge — not ticked (the owner, Nov 2026: "instead of a
                  // tick, uniformity same squircle highlight like nav bar").
                  // A STADIUM at any height: a row with a hint under it (the
                  // duty chooser's two lines) kept a 22px corner and read
                  // squarer than every other highlight (the owner's report).
                  className={cn(
                    "relative z-[2] mx-1.5 flex min-h-11 w-[calc(100%-0.75rem)] items-center gap-3 rounded-full px-4 text-left text-[15px] outline-none transition-colors",
                    selected
                      ? "bg-[var(--on-surface-active)] text-[var(--on-surface-active-fg)]"
                      : "hover:bg-[var(--on-surface-fill-soft)] focus-visible:bg-[var(--on-surface-fill-soft)] active:bg-[var(--on-surface-fill)]",
                  )}
                >
                  <span className="min-w-0 flex-1 py-2.5">
                    <span className={cn("block truncate", selected && "font-semibold")}>{option.label}</span>
                    {/* A hint WRAPS: cut at the menu's width it lost the
                        half that said what the choice is (the Add Widget
                        catalogue, the re-audit, 22 Dec 2026). The menu
                        scrolls when the rows outgrow it. */}
                    {option.hint && (
                      <span className={cn("block text-xs leading-snug", selected ? "text-[var(--on-surface-active-fg)] opacity-80" : "text-muted-foreground")}>
                        {option.hint}
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
          </MorphSurface>
        </>
      )}
    </AnimatePresence>,
    document.body
  )
}
