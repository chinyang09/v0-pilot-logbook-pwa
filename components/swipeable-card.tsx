"use client"

import type React from "react"
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import {
  animate,
  AnimatePresence,
  motion,
  useDragControls,
  useMotionValue,
  useTransform,
  type MotionValue,
  type PanInfo,
} from "framer-motion"
import { cn } from "@/lib/utils"
import { EXIT, SPRING } from "@/lib/motion"
import { CountdownConfirmButton } from "@/components/ui/countdown-confirm-button"
import {
  armPendingAction,
  cancelPendingAction,
  getPendingDeadline,
  subscribePendingActions,
} from "@/lib/utils/pending-actions"
import { HoldProgressBorder } from "@/components/ui/hold-progress-border"
import { isMenuOpen, useMenuOpen } from "@/lib/utils/menu-lock"

/** An unarmed row's content style — stable, so it is not a new prop each render. */
const UNARMED_STYLE = { touchAction: "pan-y" } as const

const SWIPE_CLOSE_EVENT = "swipe-card-close-others"
const NO_ACTIONS: SwipeAction[] = []

/**
 * The row swiped OPEN, if any, and the one document listener that closes it
 * (the owner, Nov 2026: tapping anywhere else used to close a swiped card,
 * and a tap on ANOTHER card both closed this one and opened that flight).
 *
 * A press anywhere outside the open row closes it — the header, the calendar,
 * the page — and a press that lands on another swipeable row is ONLY that:
 * its click is swallowed, so the first tap closes and the second opens, as a
 * native list does. A press that turns into a scroll or a swipe has no click
 * to swallow, so the flag lapses with the next press. While a menu the row
 * opened is up (the `…` cascade) the menu owns the taps. A TAP on the open
 * row itself (not one of its buttons) closes it too, on the lift, and its
 * click is swallowed — decided here at the document, not by the row's own
 * handlers, which missed the first tap on an iPhone.
 */
let openRow: { id: string; el: HTMLElement | null } | null = null
let swallowClick = false
/** A press on the open row's own content (not its buttons), closed on the lift if it stays a tap. */
let selfPress: { id: number; x: number; y: number } | null = null
let outsideListening = false
const closeAll = () => window.dispatchEvent(new CustomEvent(SWIPE_CLOSE_EVENT, { detail: { id: null } }))
function listenOutside() {
  if (outsideListening || typeof document === "undefined") return
  outsideListening = true
  document.addEventListener(
    "pointerdown",
    (e) => {
      swallowClick = false
      selfPress = null
      const row = openRow
      if (!row || isMenuOpen()) return
      const target = e.target as Element | null
      if (target && row.el?.isConnected && row.el.contains(target)) {
        // The row's own buttons do what they say; a tap anywhere else on it
        // closes it — handled HERE, at the document, on the lift: the row's
        // own handlers missed the first tap on device (WebKit), so it took
        // two taps on the row itself (the owner's report, twice).
        if (!target.closest?.("[data-swipe-actions]")) selfPress = { id: e.pointerId, x: e.clientX, y: e.clientY }
        return
      }
      openRow = null
      // The close event every row hears; only the open one has anything to do.
      closeAll()
      if (target?.closest?.("[data-swipe-card]")) swallowClick = true
    },
    { capture: true },
  )
  document.addEventListener(
    "pointerup",
    (e) => {
      const press = selfPress
      selfPress = null
      if (!press || press.id !== e.pointerId || !openRow) return
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP_PX) return
      openRow = null
      closeAll()
      swallowClick = true
    },
    { capture: true },
  )
  document.addEventListener(
    "pointercancel",
    () => {
      selfPress = null
    },
    { capture: true },
  )
  document.addEventListener(
    "click",
    (e) => {
      if (!swallowClick) return
      swallowClick = false
      e.stopPropagation()
      e.preventDefault()
    },
    { capture: true },
  )
}

/** How far a press may travel and still be a tap on the open row (px). */
const TAP_SLOP_PX = 8

/** Width of each revealed action button (px) */
const BUTTON_WIDTH = 64
/** How far a press must travel sideways before it is a swipe and arms the row. */
const ARM_SLOP = 6
/** Gap between adjacent action buttons (px, matches gap-2) */
const GAP = 8
/** Gap between the card and the buttons, on the leading (left) side only —
 *  the trailing button sits flush with the card's right edge. */
const PANEL_PAD = 8
/** Elastic resistance once dragged past the natural open position */
const DRAG_ELASTIC = 0.14

export interface SwipeAction {
  label?: string
  /**
   * Accessible name for an icon-only action (no visible text). Delete/logout and
   * similar destructive actions are icon-only app-wide; this keeps them labelled
   * for screen readers.
   */
  ariaLabel?: string
  /** Optional — actions may be label-only (e.g. "Clear") */
  icon?: React.ReactNode
  /**
   * Receives the BUTTON's own box, so an action that opens something can
   * anchor it to itself (the flight card's `…` cascade). Ignore it otherwise.
   */
  onClick: (rect?: DOMRect) => void
  /**
   * Leave the action panel open after the tap. For an action that reveals more
   * actions: the row is the thing they belong to, so it stays put beneath them
   * rather than snapping shut as they appear.
   */
  keepOpen?: boolean
  /**
   * Fire on the LIFT rather than on the synthesised click.
   *
   * A click is the fragile half of a tap: it can be suppressed by the engine
   * after a drag, swallowed by a capture-phase guard, or arrive after the
   * element that wanted it has re-rendered. For an action that OPENS something
   * (the `…`), that showed up as the first tap after a swipe doing nothing at
   * all — on device only, which is exactly the kind of bug a click's ordering
   * produces. `pointerup` is the same gesture, one step earlier and with none
   * of that.
   *
   * ON BY DEFAULT for every action (`false` opts out): Delete had the same
   * lost first tap after a swipe that `…` had, and every swipe action is
   * reached the same way — straight after a drag. The lift counts only when
   * the press STARTED on the button, so a swipe released over Delete never
   * deletes. A confirm (`holdToConfirm`) action keeps the click.
   */
  fireOnPointerUp?: boolean
  variant?: "default" | "destructive" | "secondary"
  className?: string
  disabled?: boolean
  /**
   * When true the action is not fired on a tap. Instead, tapping closes the
   * action panel and raises a confirm overlay over the row: the action is now
   * COUNTING DOWN, and the button cancels it. Left alone, it fires when the
   * countdown ends. Used for destructive actions in place of a dialog.
   *
   * (Previously a press-and-hold. Holding asked the person who wanted the
   * outcome to work for it and gave the person who mis-tapped nothing to grab.)
   */
  holdToConfirm?: boolean
  /** Countdown in ms before the action fires (default 10000). */
  holdDuration?: number
  /** Verb shown on the cancel button, e.g. "Cancel delete". */
  cancelLabel?: string
}

interface SwipeableCardProps {
  children: React.ReactNode
  actions?: SwipeAction[]
  /**
   * Actions revealed by swiping RIGHT, out of the row's leading edge — the
   * flight card's Briefing. Same buttons, same rules as `actions`.
   */
  leadingActions?: SwipeAction[]
  onClick?: () => void
  /** Class applied to the moving content wrapper */
  className?: string
  /** Class applied to the outer container */
  containerClassName?: string
  disabled?: boolean
  id?: string
  /**
   * "card" (default) — standalone rounded card with its own background.
   * "row" — inline divider row inside a grouped section card. On swipe the row
   * morphs into a rounded, lifted card and (when {@link separated}) its divider
   * line fades out.
   */
  variant?: "card" | "row"
  /**
   * Row variant only — render a bottom divider that disappears as the row morphs
   * into a card on swipe. Use for grouped list/detail rows.
   */
  separated?: boolean
  /**
   * Pointer hooks on the OUTER container, for a consumer that wants a gesture
   * of its own on top of the swipe — the flight card's press-and-hold menu.
   * They are listeners, not handlers: the swipe still owns the drag, and the
   * consumer is expected to give up on any movement (see the flight list).
   */
  onPointerDown?: (e: React.PointerEvent) => void
  onPointerMove?: (e: React.PointerEvent) => void
  onPointerUp?: (e: React.PointerEvent) => void
  onPointerCancel?: (e: React.PointerEvent) => void
}

/**
 * Every swipe action is the app's ACTION SURFACE (`.control-surface`, see
 * globals.css): a capsule on the glass control face, red for a destructive
 * one. They were `bg-secondary` / `bg-muted` rectangles — the card's own
 * vocabulary — so a revealed button read as more row.
 */
function variantClasses(variant?: SwipeAction["variant"]): string {
  // `-inset`: these sit INSIDE the row, which clips (it has to — the content
  // slides out of it), so a drop shadow is cut off at the row's edge.
  return cn("control-surface control-surface-inset", variant === "destructive" && "control-surface-destructive")
}

/**
 * A single revealed action button that scales/pops in as the card
 * is dragged open, staggered by its position. Rests at opacity 0 when closed so
 * nothing peeks at the card's edge. A tap fires the action (or, for a
 * hold-to-confirm action, asks the parent to show the confirm overlay).
 */
function SwipeActionButton({
  action,
  x,
  startX,
  endX,
  onClose,
  onRequestConfirm,
}: {
  action: SwipeAction
  x: MotionValue<number>
  startX: number
  endX: number
  onClose: () => void
  onRequestConfirm: (action: SwipeAction) => void
}) {
  // 0 (hidden) → 1 (fully revealed) across this button's stagger window —
  // negative x for a trailing button, positive for a leading one.
  const reveal = useTransform(x, (v) => Math.min(1, Math.max(0, (v - startX) / (endX - startX))))
  // The pop is the rise from 0.4 and the fade, read straight off the reveal:
  // the row's own motion (the finger, then the settle's tween) is the clock.
  // It went through a spring each, a rAF loop on every frame of a swipe — and
  // the spring's overshoot only ever showed as the button clipped by the
  // panel.
  const scale = useTransform(reveal, [0, 1], [0.4, 1])
  const opacity = reveal
  const onLift = action.fireOnPointerUp !== false && !action.holdToConfirm
  // The press must START here: a swipe released with the finger over this
  // button is a pointerup on it with no pointerdown, and must not fire it.
  const pressedRef = useRef(false)

  return (
    <motion.button
      type="button"
      aria-label={action.ariaLabel ?? action.label}
      onPointerDown={() => {
        pressedRef.current = true
      }}
      onPointerLeave={() => {
        pressedRef.current = false
      }}
      onPointerCancel={() => {
        pressedRef.current = false
      }}
      onPointerUp={(e: React.PointerEvent) => {
        const pressed = pressedRef.current
        pressedRef.current = false
        if (!onLift || !pressed || action.disabled) return
        e.stopPropagation()
        action.onClick(e.currentTarget.getBoundingClientRect())
        if (!action.keepOpen) onClose()
      }}
      onClick={(e: React.MouseEvent) => {
        e.stopPropagation()
        // A `fireOnPointerUp` action already ran on the lift — except from the
        // KEYBOARD, where Enter/Space produce a click with no pointer at all
        // (`detail === 0`). Skipping every click left the flight card's `…`
        // unreachable without a pointer.
        if (action.disabled || (onLift && e.detail !== 0)) return
        // Confirm actions don't fire on tap — they hand off to an overlay
        // where the action counts down and the button cancels it.
        if (action.holdToConfirm) {
          onRequestConfirm(action)
          return
        }
        action.onClick(e.currentTarget.getBoundingClientRect())
        if (!action.keepOpen) onClose()
      }}
      disabled={action.disabled}
      style={{ scale, opacity, width: BUTTON_WIDTH, touchAction: "manipulation" }}
      className={cn(
        "shrink-0 self-stretch flex flex-col items-center justify-center gap-0.5",
        "rounded-full overflow-hidden select-none",
        // NOT `disabled:opacity-50`: the reveal drives `opacity` as an inline
        // style, which always beats the class, so a disabled action (Delete on
        // a LOCKED flight) looked exactly as live as an enabled one. A filter
        // is not animated, so it holds.
        "disabled:grayscale disabled:brightness-[0.6] disabled:cursor-not-allowed",
        variantClasses(action.variant),
        action.className
      )}
    >
      {action.icon}
      {action.label && (
        <span className="text-xs font-medium leading-none">{action.label}</span>
      )}
    </motion.button>
  )
}

/**
 * A reusable swipe-to-reveal row.
 *
 * Actions are anchored to the trailing edge as separate, rounded buttons that
 * pop in with spring physics (Wear OS M2.5 / iOS feel) and fill the row height.
 * On swipe a "row" variant morphs into a rounded, lifted card and its divider
 * fades out. Release settles with a spring. Vertical gestures are ignored via
 * direction locking so the list keeps scrolling cleanly.
 */
export function SwipeableCard({
  children,
  actions = [],
  leadingActions = NO_ACTIONS,
  onClick,
  className,
  containerClassName,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  disabled = false,
  id,
  variant = "card",
  separated = false,
}: SwipeableCardProps) {
  // Identity for close-others coordination AND for the pending-action registry.
  //
  // Pass a `id` derived from the row's data wherever a row can be armed: the
  // fallback `useId()` changes when a virtualised list recycles the component,
  // which orphans the registry entry and loses the overlay mid-countdown.
  const autoId = useId()
  const cardId = useRef(id || autoId)
  const containerRef = useRef<HTMLDivElement>(null)
  const isCard = variant === "card"

  const hasActions = (actions.length > 0 || leadingActions.length > 0) && !disabled

  /**
   * The row's gesture machinery is ARMED on first contact, not on mount.
   *
   * A row is mostly read, not swiped: the flight form has ~50 of them and a
   * pilot opening a flight touches one or two. Each one used to mount, up
   * front, a framer drag gesture (pointer listeners plus a layout measure),
   * the action panel and, per button, two transforms and two springs — on the
   * tap that opened the form, ~800ms of a 4×-throttled phone before the form
   * could paint. Unarmed, the row is the same DOM without any of that.
   *
   * The arming touch must still SWIPE, so its pointerdown is handed to the
   * drag controls once the drag feature exists (framer mounts features in the
   * child's layout effect, which runs before ours). The content element stays
   * a `motion.div` either way — only `drag` and `dragControls` toggle (framer
   * mounts its drag feature for EITHER prop, so the controls must not be
   * passed to an unarmed row) — because swapping it for
   * a plain div would remount the row's children and drop the very field the
   * tap was focusing. Keyboard focus arms it too, so Tab reaches the actions
   * after the row, in that order.
   */
  const [armed, setArmed] = useState(false)
  const armingPointer = useRef<PointerEvent | null>(null)
  const dragControls = useDragControls()
  const arm = useCallback(
    (e?: React.PointerEvent) => {
      if (armed || !hasActions) return
      if (e) armingPointer.current = e.nativeEvent
      setArmed(true)
    },
    [armed, hasActions]
  )

  /**
   * A pointer arms the row only once it MOVES SIDEWAYS past `ARM_SLOP` — a tap
   * never arms it, and neither does a scroll.
   *
   * Arming mounts framer's drag feature, and drag brings a layout-projection
   * node with it: every later commit that re-renders the row then runs
   * framer's `willUpdate`, which reads the document's scroll and so forces a
   * layout of the whole app mid-commit. Armed on pointerdown, the tap that
   * opened a flight paid that (`measureScroll`, ~210ms at 4×), and a flight
   * form row tapped to open its picker stayed armed — so every keystroke in
   * the form paid it again. The first sideways move is handed to the drag
   * controls, so the swipe still starts from the same touch.
   */
  const pressRef = useRef<{ id: number; x: number; y: number } | null>(null)
  const onArmDown = useCallback(
    (e: React.PointerEvent) => {
      // A press inside a PORTAL the row opened (a row's option menu, rendered
      // in <body>) still bubbles here through the React tree; a sideways move
      // across that menu must not arm the row behind it.
      const own = (e.currentTarget as Node).contains(e.target as Node)
      pressRef.current = armed || !hasActions || !own ? null : { id: e.pointerId, x: e.clientX, y: e.clientY }
    },
    [armed, hasActions]
  )
  const onArmMove = useCallback(
    (e: React.PointerEvent) => {
      const press = pressRef.current
      if (!press || press.id !== e.pointerId) return
      const dx = Math.abs(e.clientX - press.x)
      const dy = Math.abs(e.clientY - press.y)
      if (dx < ARM_SLOP && dy < ARM_SLOP) return
      pressRef.current = null
      if (dx > dy) arm(e) // a vertical move is the scroller's
    },
    [arm]
  )
  const onArmEnd = useCallback(() => {
    pressRef.current = null
  }, [])

  // And DISARMED again once the row has settled shut — the projection node
  // would otherwise stay for the life of the row (see above). Not while focus
  // is inside it: a keyboard user's focus is on the action buttons, which
  // only exist while armed.
  const disarm = useCallback(() => {
    const root = containerRef.current
    if (root && typeof document !== "undefined" && root.contains(document.activeElement)) return
    setArmed(false)
  }, [containerRef])
  useLayoutEffect(() => {
    if (!armed || !armingPointer.current) return
    dragControls.start(armingPointer.current)
    armingPointer.current = null
  }, [armed, dragControls])
  // Keyboard: an unarmed row has no action buttons to Tab to, and most rows'
  // content is not focusable, so nothing would ever arm them. A bare stand-in
  // takes the actions' place in the tab order; focusing it arms the row and
  // hands focus to the first real button, which opens the panel as before.
  // (Its flag is set by the root's onFocusCapture below.)
  const panelRef = useRef<HTMLDivElement>(null)
  const focusActionsOnArm = useRef(false)
  useEffect(() => {
    if (!armed || !focusActionsOnArm.current) return
    // A task later: the arming render runs INSIDE Tab's focus change, and a
    // focus() made there is overridden when the browser finishes it — on the
    // stand-in this render just removed, which leaves focus on <body>.
    const t = window.setTimeout(() => {
      focusActionsOnArm.current = false
      panelRef.current?.querySelector<HTMLElement>("button")?.focus()
    }, 0)
    return () => window.clearTimeout(t)
  }, [armed])
  const menuOpen = useMenuOpen()
  const count = actions.length
  const trailingIndex = count - 1
  const openWidth =
    count > 0 ? count * BUTTON_WIDTH + (count - 1) * GAP + PANEL_PAD : 0
  const leadCount = leadingActions.length
  const leadWidth =
    leadCount > 0 ? leadCount * BUTTON_WIDTH + (leadCount - 1) * GAP + PANEL_PAD : 0

  // x drives the card translation; the panel width derives from it so the
  // buttons are revealed out of the trailing edge as you swipe.
  const x = useMotionValue(0)
  const panelWidth = useTransform(x, (v) => Math.max(0, -v))
  const leadPanelWidth = useTransform(x, (v) => Math.max(0, v))
  // True while the row is swiped open or mid-gesture (drives the card morph).
  const [active, setActive] = useState(false)

  // When a hold-to-confirm action is tapped, the panel closes and this confirm
  // overlay covers the row: the content behind desaturates ("the past"), a red
  // tint fills in lock-step with the hold, and a centred pill must be held to
  // fire the action. `confirmProgress` mirrors the button's hold 0→1 so the tint
  // fills together with it.
  const [confirmingAction, setConfirmingAction] = useState<SwipeAction | null>(null)
  // Epoch ms the armed action fires at. Owned by the pending-actions registry
  // so it outlives this component.
  const [pendingDeadline, setPendingDeadline] = useState<number | undefined>(undefined)
  const confirmProgress = useMotionValue(0)

  // Tracks whether the last pointer interaction actually moved (drag vs tap).
  const movedRef = useRef(false)

  const settle = useCallback(
    (target: number) => {
      if (target !== 0) {
        setActive(true)
        listenOutside()
        openRow = { id: cardId.current, el: containerRef.current }
      } else if (openRow?.id === cardId.current) openRow = null
      // A tween on the panel curve (opening) or the exit (shutting), not a
      // spring: no physics loop, and what is shutting clears at once.
      animate(x, target, {
        ...(target === 0 ? EXIT : SPRING),
        onComplete: () => {
          if (target === 0) {
            setActive(false)
            disarm()
          }
        },
      })
    },
    [x, disarm]
  )

  const close = useCallback(() => settle(0), [settle])
  // A row that unmounts while open (a virtualised list recycles it) is not the open one any more.
  useEffect(
    () => () => {
      if (openRow?.id === cardId.current) openRow = null
    },
    [],
  )

  // A keyboard user tabbing along the list reaches the action buttons, which
  // rest at opacity 0 behind the content — so Tab used to stop, invisibly, on
  // "More actions" and "Delete" under every row. Keyboard focus now OPENS the
  // panel (closing any other), and focus leaving it closes it again. Only
  // keyboard focus (:focus-visible) does this, and only a panel opened this
  // way closes on blur, so a tap's "keepOpen" (the … cascade) is untouched.
  const openedByFocusRef = useRef(false)
  const onActionsFocus = useCallback(
    (e: React.FocusEvent) => {
      if (!(e.target as HTMLElement).matches?.(":focus-visible")) return
      if (Math.abs(x.get()) >= openWidth - 1) return
      openedByFocusRef.current = true
      window.dispatchEvent(new CustomEvent(SWIPE_CLOSE_EVENT, { detail: { id: cardId.current } }))
      settle(-openWidth)
    },
    [openWidth, settle, x]
  )
  // A RIGHT-CLICK (a mouse, or an iPad's trackpad) opens the trailing actions,
  // as a swipe does: with a trackpad there was no visible way to delete or
  // duplicate a flight (the audit, 21 Dec 2026). A second right-click shuts
  // them. Touch keeps its own long-press (the browser's contextmenu after a
  // long press is left to the row's hold), so only a mouse-type pointer counts.
  const lastPointerTypeRef = useRef<string>("")
  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (disabled || actions.length === 0 || lastPointerTypeRef.current !== "mouse") return
      e.preventDefault()
      arm()
      window.dispatchEvent(new CustomEvent(SWIPE_CLOSE_EVENT, { detail: { id: cardId.current } }))
      settle(x.get() <= -openWidth + 1 ? 0 : -openWidth)
    },
    [disabled, actions.length, arm, settle, x, openWidth]
  )
  const onLeadFocus = useCallback(
    (e: React.FocusEvent) => {
      if (!(e.target as HTMLElement).matches?.(":focus-visible")) return
      if (x.get() >= leadWidth - 1) return
      openedByFocusRef.current = true
      window.dispatchEvent(new CustomEvent(SWIPE_CLOSE_EVENT, { detail: { id: cardId.current } }))
      settle(leadWidth)
    },
    [leadWidth, settle, x]
  )
  const onActionsBlur = useCallback(
    (e: React.FocusEvent) => {
      if (!openedByFocusRef.current) return
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
      openedByFocusRef.current = false
      close()
    },
    [close]
  )


  // Close this card's SWIPE PANEL when another card opens or is tapped.
  //
  // It must not touch a pending confirm: this event fires on any interaction
  // with any other row, so clearing `confirmingAction` here made it impossible
  // to arm a delete and carry on — the overlay vanished the moment you touched
  // the next row, leaving a countdown running with no way to cancel it.
  useEffect(() => {
    const handler = (e: Event) => {
      if ((e as CustomEvent).detail?.id !== cardId.current) {
        // Every row hears this on every swipe start and tap. A row already
        // shut has nothing to do — it used to start a spring to 0 and set two
        // states, so a screen of cards re-rendered on the first frame of
        // every swipe (the owner's "sometimes janky").
        if (Math.abs(x.get()) < 0.5) return
        if (openRow?.id === cardId.current) openRow = null
        animate(x, 0, {
          ...EXIT,
          onComplete: () => {
            setActive(false)
            disarm()
          },
        })
      }
    }
    window.addEventListener(SWIPE_CLOSE_EVENT, handler)
    return () => window.removeEventListener(SWIPE_CLOSE_EVENT, handler)
  }, [x, disarm])

  // Tapping a confirm action ARMS it: the action is scheduled in the registry
  // (so it outlives this row), the panel closes and the overlay goes up.
  const requestConfirm = useCallback(
    (action: SwipeAction) => {
      confirmProgress.set(0)
      armPendingAction(
        cardId.current,
        action.holdDuration ?? 10_000,
        action.onClick
      )
      setConfirmingAction(action)
      settle(0)
    },
    [settle, confirmProgress]
  )

  // NOTE: tapping outside deliberately does NOT disarm. Once armed the action
  // is running, and the user is free to carry on with other rows while it does
  // — only the Cancel button stops it. (An outside-tap dismissal made it
  // impossible to arm one delete and move on, which is the whole point of a
  // countdown over a modal.)

  // Follow the armed action so the overlay survives this row unmounting and
  // remounting (a virtualised list recycles rows as it scrolls).
  useEffect(() => {
    const sync = () => {
      const deadline = getPendingDeadline(cardId.current)
      setPendingDeadline(deadline)
      if (deadline === undefined) {
        setConfirmingAction((prev) => (prev ? null : prev))
        confirmProgress.set(0)
      }
    }
    sync()
    return subscribePendingActions(sync)
  }, [confirmProgress])

  const closeOthers = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent(SWIPE_CLOSE_EVENT, { detail: { id: cardId.current } })
    )
  }, [])

  const handleDragStart = useCallback(() => {
    movedRef.current = false
    setActive(true)
    // Swiping dismisses any focused field (e.g. a row's inline input).
    if (typeof document !== "undefined") {
      const el = document.activeElement
      if (el instanceof HTMLElement) el.blur()
    }
    closeOthers()
  }, [closeOthers])

  const handleDrag = useCallback((_: unknown, info: PanInfo) => {
    if (Math.abs(info.offset.x) > 6) movedRef.current = true
  }, [])

  const handleDragEnd = useCallback(
    (_: unknown, info: PanInfo) => {
      // A finger that never left tap range was a TAP, and a tap on the row
      // closes it. Framer starts a drag at ~3px, so a tap on the open row that
      // drifted a few pixels — most taps on a phone — ended here AFTER the
      // document's lift had closed it, read the row as still open and settled
      // it open again: the owner's "sometimes one tap, sometimes two" (Pixel).
      if (Math.hypot(info.offset.x, info.offset.y) <= TAP_SLOP_PX) {
        settle(0)
        return
      }
      const current = x.get()
      const velocity = info.velocity.x
      if (current > 0) {
        const shouldOpenLead = leadWidth > 0 && (current > leadWidth / 2 || velocity > 500)
        settle(shouldOpenLead ? leadWidth : 0)
        return
      }
      const shouldOpen = openWidth > 0 && (-current > openWidth / 2 || velocity < -500)
      settle(shouldOpen ? -openWidth : 0)
    },
    [openWidth, leadWidth, settle, x]
  )

  // Capture-phase guard: swallow the click synthesised at the end of a drag, and
  // close (rather than navigate) when the row is open — before it reaches a child.
  const handleClickCapture = useCallback(
    (e: React.MouseEvent) => {
      const isOpen = Math.abs(x.get()) > 2
      if (movedRef.current || isOpen) {
        e.stopPropagation()
        e.preventDefault()
        if (isOpen) close()
        movedRef.current = false
      }
    },
    [close, x]
  )

  const contentRef = useRef<HTMLDivElement>(null)
  const handleClick = useCallback(() => {
    closeOthers()
    if (onClick) {
      onClick()
      return
    }
    // No explicit handler: focus a blended inline input/textarea inside the row
    // (its pointer events are disabled so the swipe can start over it).
    // It opens with the caret at the END — the field's own pointer events are
    // off until it has focus, so a caret left at the start (where focus()
    // puts it in a textarea) could not be moved to delete what is there.
    const field = contentRef.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")
    if (!field || document.activeElement === field) return
    field.focus()
    try {
      const end = field.value.length
      field.setSelectionRange(end, end)
    } catch {
      // Some input types (number, date) have no selection to set.
    }
  }, [closeOthers, onClick])

  // Per-button stagger windows (in x space). The trailing button reveals first.
  const unit = count > 0 ? openWidth / count : 0

  return (
    <div
      ref={containerRef}
      id={id}
      data-swipe-row={separated ? "" : undefined}
      data-swipe-active={separated && active ? "true" : undefined}
      // Unconditional, where `data-swipe-active` above is scoped to `separated`
      // rows (it drives their divider morph). A consumer that owns a gesture on
      // the same pointer needs to know the panel is out whatever the variant —
      // the flight card's press-and-hold reads this to stand down, because a
      // thumb resting on a revealed row is aiming at a button, not holding the
      // card.
      data-swipe-open={active ? "true" : undefined}
      // Any row a swipe can open: a press on one while another is open only closes that one.
      data-swipe-card={hasActions ? "" : undefined}
      className={cn(
        "relative overflow-hidden",
        isCard && "rounded-lg",
        // Inset divider that fades out (along with the one above) as the row
        // morphs — see .row-divider / [data-swipe-active] rules in globals.css.
        separated && "row-divider",
        containerClassName
      )}
      // THE answer to "a menu is open, so this row is not operable".
      //
      // Blocking events at the capture phase says the same thing, but only for
      // the events you thought to block, in the order the engine happens to
      // deliver them — which is why this took three passes and still moved a
      // little on iOS. `pointer-events: none` is not an interception: the row
      // simply stops being a hit-test target, so nothing can drag it, focus
      // it, activate it or even give it `:active`, whatever any engine sends.
      //
      // And it costs nothing that matters, because a touch that misses the row
      // lands on the SCROLLER behind it — which still scrolls, natively, on
      // the compositor. Untouchable and still scrollable is exactly the state
      // the menu wants everything behind it to be in.
      style={menuOpen ? { pointerEvents: "none" } : undefined}
      onPointerDownCapture={(e) => {
        lastPointerTypeRef.current = e.pointerType
        onArmDown(e)
      }}
      onContextMenu={onContextMenu}
      onPointerMoveCapture={onArmMove}
      onPointerUpCapture={onArmEnd}
      onPointerCancelCapture={onArmEnd}
      onFocusCapture={(e) => {
        // Read HERE, not in the stand-in's own onFocus: arming commits during
        // the capture phase and removes the stand-in, so its handler never runs.
        //
        // ONLY the stand-in arms. Any other focus inside the row is a field
        // being typed into (a tap on the row focuses its input), and an armed
        // row costs every later render of it a forced layout (see `onArmMove`)
        // — which, in the flight form, was every keystroke in Remarks.
        if ((e.target as HTMLElement).dataset?.swipeStandIn === undefined) return
        focusActionsOnArm.current = true
        arm()
      }}
      onPointerDown={
        onPointerDown &&
        ((e: React.PointerEvent) => {
          if ((e.currentTarget as Node).contains(e.target as Node)) onPointerDown(e)
        })
      }
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {/* Separated, rounded action buttons that pop in and fill the row height */}
      {hasActions && !armed && (
        <button type="button" className="sr-only" aria-label="Show actions" data-swipe-stand-in="" />
      )}
      {hasActions && armed && leadCount > 0 && (
        <motion.div
          data-swipe-actions
          onFocus={onLeadFocus}
          onBlur={onActionsBlur}
          className="absolute inset-y-0 left-0 flex items-stretch justify-start gap-2 overflow-hidden"
          style={{ width: leadPanelWidth }}
        >
          {leadingActions.map((action, index) => {
            // The one nearest the card comes first, as on the trailing side.
            const lunit = leadWidth / leadCount
            const startReveal = (leadCount - 1 - index) * lunit * 0.5
            return (
              <SwipeActionButton
                key={action.label ?? action.ariaLabel ?? index}
                action={action}
                x={x}
                startX={startReveal}
                endX={startReveal + lunit}
                onClose={close}
                onRequestConfirm={requestConfirm}
              />
            )
          })}
        </motion.div>
      )}
      {hasActions && armed && count > 0 && (
        <motion.div
          ref={panelRef}
          // Marked so a consumer's own gesture can tell "the row" from "the
          // row's controls" — see the flight card's hold.
          data-swipe-actions
          onFocus={onActionsFocus}
          onBlur={onActionsBlur}
          className="absolute inset-y-0 right-0 flex items-stretch justify-end gap-2 overflow-hidden"
          style={{ width: panelWidth }}
        >
          {actions.map((action, index) => {
            const revFromRight = trailingIndex - index
            const startReveal = revFromRight * unit * 0.5
            const endReveal = startReveal + unit
            return (
              <SwipeActionButton
                key={action.label ?? action.ariaLabel ?? index}
                action={action}
                x={x}
                startX={-startReveal}
                endX={-endReveal}
                onClose={close}
                onRequestConfirm={requestConfirm}
              />
            )
          })}
        </motion.div>
      )}

      {/* Swipeable content — morphs into a lifted card on swipe (row variant).
          Dragging is disabled while a confirm overlay is up so the row can't be
          inadvertently swiped while holding. */}
      <motion.div
        ref={contentRef}
        // `menuOpen` is the load-bearing one: while a press-and-hold menu is
        // up, drag is torn down entirely rather than merely starved of events
        // (see lib/utils/menu-lock).
        drag={armed && hasActions && !confirmingAction && !menuOpen ? "x" : false}
        dragControls={armed ? dragControls : undefined}
        dragDirectionLock
        dragConstraints={{ left: -openWidth, right: leadWidth }}
        dragElastic={DRAG_ELASTIC}
        dragMomentum={false}
        onDragStart={handleDragStart}
        onDrag={handleDrag}
        onDragEnd={handleDragEnd}
        onClickCapture={handleClickCapture}
        onClick={handleClick}
        // `x` is bound only while armed. An unarmed row sits at 0, and a bound
        // motion value is a frame-loop render scheduled for every row as it
        // mounts — a fling mounts a dozen a frame. Unbound, the element keeps
        // its last transform, which is 0: a row disarms only once settled
        // shut.
        style={armed ? { x, touchAction: "pan-y" } : UNARMED_STYLE}
        className={cn("relative z-[1]", className)}
      >
        <div
          className={cn(
            "relative overflow-hidden bg-card transition-colors duration-150",
            isCard && "rounded-lg",
            !isCard && active && "rounded-lg bg-secondary"
          )}
        >
          {/* Content is muted while confirming — desaturated, slightly blurred
              and darkened — so it clearly reads as "backgrounded" (and is
              distinguishable from an already-white completed card). */}
          <div
            className={cn(
              // At once — a filter is not animated (paint on every frame).
              confirmingAction && "grayscale blur-[1.5px]"
            )}
          >
            {children}
          </div>
          {/* Confirm overlay: a black mute, the progress border traced around
              the CARD as the countdown runs, and a centred pill that cancels
              it. Above the content (and the .row-divider z-2). */}
          <AnimatePresence>
            {confirmingAction && (
              <motion.div
                className="absolute inset-0 z-[3] flex items-center justify-center"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Constant black mute (no red wash — the gradient border + the
                    pill fill carry the destructive cue). */}
                <div aria-hidden className="pointer-events-none absolute inset-0 bg-black/45" />
                {/* Progress border traced around the card */}
                <HoldProgressBorder progress={confirmProgress} radius={isCard || active ? 8 : 0} />
                <CountdownConfirmButton
                  className="h-10 rounded-full px-6 text-[15px] shadow-md"
                  radius={999}
                  showBorder={false}
                  progress={confirmProgress}
                  /* No ariaLabel override: the button CANCELS, so it must not
                     inherit the delete action's label. The countdown component
                     announces itself with the seconds remaining. */
                  icon={confirmingAction.icon}
                  label={confirmingAction.cancelLabel ?? "Cancel"}
                  duration={confirmingAction.holdDuration ?? 10_000}
                  deadline={pendingDeadline}
                  onCancel={() => {
                    cancelPendingAction(cardId.current)
                    confirmProgress.set(0)
                    setConfirmingAction(null)
                  }}
                  /* The registry fires the action; this only clears the UI. */
                  onConfirm={() => {
                    confirmProgress.set(0)
                    setConfirmingAction(null)
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  )
}
