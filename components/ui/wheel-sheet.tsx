"use client"

import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react"
import { createPortal } from "react-dom"
import { MODAL_SCRIM } from "@/components/ui/chrome-overlays"
import { useDialogFocus } from "@/hooks/use-dialog-focus"
import { useExitPresence } from "@/hooks/use-exit-presence"
import { haptic } from "@/lib/utils/haptics"
import { cn } from "@/lib/utils"

/** A header button: a 20px line of text, its invisible ::after taking the target to ~44px without moving anything. */
export const SHEET_TEXT_BUTTON = "text-sm font-medium text-primary active:opacity-70 relative after:absolute after:-inset-3 after:content-['']"

/**
 * The bottom sheet the date and time wheels sit in — Cancel | (the picker's
 * own middle) | Save over its wheels. One shell for both pickers (they each
 * carried a copy, Dec 2026 audit).
 *
 * Portalled, and above the app chrome (header z-99, nav pill z-100): it used
 * to render in place at z-60, under the nav pill, which covered the bottom of
 * the sheet and stayed tappable over the scrim — and inside the mobile flight
 * overlay's own stacking context, so no z-index could lift it out. Below
 * Radix's popper layer (z-150). Escape and the scrim go through `dismiss`
 * (the picker's `useBackDismiss`), so Android's back gesture closes the sheet
 * instead of navigating the page out from under it. Focus goes IN to the
 * first wheel (they take the arrow keys), Tab stays inside, and closing hands
 * it back to the row that opened the picker.
 */
export function WheelSheet({
  open,
  label,
  dismiss,
  onSave,
  middle,
  children,
  canSave = true,
}: {
  open: boolean
  label: string
  dismiss: () => void
  onSave: () => void
  middle: ReactNode
  children: ReactNode
  /** False while what is typed is not a time yet. */
  canSave?: boolean
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismiss()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, dismiss])
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef, open, '[data-rwp][tabindex="0"]')
  useWheelTicks(dialogRef, open)
  const drag = useDragToClose(dialogRef, dismiss)

  // Drawn through its exit: the sheet slides back down and the scrim fades
  // with it on EXIT_MS (it used to vanish in one frame, design audit Dec 2026).
  const { mounted, closing } = useExitPresence(open)

  if (!mounted || typeof document === "undefined") return null
  return createPortal(
    <div
      className={cn("fixed inset-0 z-[120] flex items-end justify-center px-2", closing && "pointer-events-none")}
      // Nothing covers the sheet, so it only has to clear the home indicator.
      style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
      onClick={() => !closing && dismiss()}
    >
      {/* The scrim is its own layer so it can fade without fading the sheet. */}
      <div aria-hidden className={cn("absolute inset-0", MODAL_SCRIM, closing ? "modal-scrim-out" : "modal-scrim-in")} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={cn("relative w-full max-w-md rounded-2xl bg-card sideways:max-w-2xl", closing ? "modal-sheet-out" : "modal-sheet-in")}
        onClick={(e) => e.stopPropagation()}
      >
        {/* The grabber, and the bar under it, take a downward drag that
            follows the finger and closes past a third of the sheet or on a
            flick (design audit, Dec 2026). The wheels keep their own
            vertical drags, so only this strip starts one. */}
        <div {...drag} className="touch-none">
          <div aria-hidden className="flex justify-center pt-1.5">
            <span className="h-1 w-9 rounded-full bg-foreground/20" />
          </div>
        <div className="flex items-center justify-between border-b border-border/50 px-4 pb-3 pt-1.5">
          <button type="button" onClick={() => dismiss()} className={SHEET_TEXT_BUTTON}>
            Cancel
          </button>
          <div className="flex flex-col items-center">{middle}</div>
          <button
            type="button"
            disabled={!canSave}
            onClick={() => {
              haptic("tap")
              onSave()
            }}
            className={cn(SHEET_TEXT_BUTTON, "font-semibold disabled:text-muted-foreground disabled:active:opacity-100")}
          >
            Save
          </button>
        </div>
        </div>
        {/* A phone held sideways has no height for the rows over the wheels:
            Cancel, Save and the clock switch went off the top of the screen
            (Dec 2026). There the wheels (`data-wheels`) take the right half,
            whole, and the rest stands beside them. */}
        <div className="sideways:grid sideways:max-h-[calc(100dvh-4.5rem)] sideways:grid-cols-2 sideways:content-center sideways:overflow-hidden sideways:[&>[data-wheels]]:col-start-2 sideways:[&>[data-wheels]]:row-start-1 sideways:[&>[data-wheels]]:row-end-6 sideways:[&>[data-wheels]]:py-1">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/**
 * A tick for each row a wheel passes UNDER A FINGER — an iOS picker's feel,
 * and the haptics table's `tick` for a wheel row, which neither picker called
 * (design audit, Dec 2026). Only Android feels it (iOS web apps cannot
 * vibrate). Never while the wheel coasts after the lift: a haptic belongs to
 * the gesture that caused it.
 *
 * The wheel library reports a value only once it settles, so the row is read
 * off its highlight list's own `translateY` (one row = the highlight's
 * height), watched with a MutationObserver while the sheet is open.
 */
function useWheelTicks(ref: RefObject<HTMLDivElement | null>, open: boolean) {
  useEffect(() => {
    const box = ref.current
    if (!open || !box) return
    let touching = false
    const rows = new WeakMap<Element, number>()
    const rowOf = (list: HTMLElement): number | null => {
      const wrapper = list.parentElement
      const h = wrapper?.clientHeight ?? 0
      const m = /translateY\((-?[\d.]+)px\)/.exec(list.style.transform)
      if (!h || !m) return null
      return Math.round(-Number(m[1]) / h)
    }
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        const list = r.target as HTMLElement
        const row = rowOf(list)
        if (row === null) continue
        const was = rows.get(list)
        rows.set(list, row)
        if (touching && was !== undefined && was !== row) haptic("tick")
      }
    })
    const lists = box.querySelectorAll<HTMLElement>("[data-rwp-highlight-list]")
    lists.forEach((list) => {
      const row = rowOf(list)
      if (row !== null) rows.set(list, row)
      observer.observe(list, { attributes: true, attributeFilter: ["style"] })
    })
    const down = () => (touching = true)
    const up = () => (touching = false)
    box.addEventListener("pointerdown", down)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
    return () => {
      observer.disconnect()
      box.removeEventListener("pointerdown", down)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
    }
  }, [ref, open])
}

/** Past this share of the sheet's height, or this fast (px/ms), a drag closes it. */
const CLOSE_SHARE = 1 / 3
const CLOSE_VELOCITY = 0.6
/** Movement before a press on the bar becomes a drag (a tap on Cancel stays a tap). */
const DRAG_SLOP = 6

/**
 * The bottom sheet's downward drag. Pointer handlers for the sheet's top bar:
 * the sheet follows the finger on a transform; let go past `CLOSE_SHARE` of
 * its height or faster than `CLOSE_VELOCITY` and it closes (its exit then
 * plays from where the finger left it), else it settles back on the tap curve.
 */
function useDragToClose(ref: RefObject<HTMLDivElement | null>, dismiss: () => void) {
  const state = useRef<{ id: number; y0: number; y: number; t: number; v: number; dragging: boolean } | null>(null)
  const swallowClick = useRef(false)
  const place = (dy: number, settle: boolean) => {
    const el = ref.current
    if (!el) return
    el.style.transition = settle ? "transform var(--tap-ms) var(--tap-ease)" : ""
    el.style.transform = dy > 0 ? `translate3d(0, ${dy}px, 0)` : ""
  }
  return {
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.button !== 0) return
      state.current = { id: e.pointerId, y0: e.clientY, y: e.clientY, t: e.timeStamp, v: 0, dragging: false }
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const s = state.current
      if (!s || s.id !== e.pointerId) return
      const dy = e.clientY - s.y0
      if (!s.dragging) {
        if (dy < DRAG_SLOP) return
        s.dragging = true
        ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
      }
      const dt = e.timeStamp - s.t
      if (dt > 0) s.v = (e.clientY - s.y) / dt
      s.y = e.clientY
      s.t = e.timeStamp
      place(Math.max(0, dy), false)
    },
    onPointerUp: (e: ReactPointerEvent) => {
      const s = state.current
      state.current = null
      if (!s || !s.dragging) return
      swallowClick.current = true
      window.setTimeout(() => (swallowClick.current = false), 0)
      const h = ref.current?.offsetHeight ?? 0
      const dy = e.clientY - s.y0
      if ((h > 0 && dy > h * CLOSE_SHARE) || s.v > CLOSE_VELOCITY) {
        // The exit keyframe runs from this transform down.
        if (ref.current) ref.current.style.transition = ""
        dismiss()
      } else place(0, true)
    },
    onPointerCancel: () => {
      const s = state.current
      state.current = null
      if (s?.dragging) place(0, true)
    },
    // A drag that began on Cancel or Save is not a tap on it.
    onClickCapture: (e: ReactMouseEvent) => {
      if (!swallowClick.current) return
      swallowClick.current = false
      e.stopPropagation()
      e.preventDefault()
    },
  }
}
