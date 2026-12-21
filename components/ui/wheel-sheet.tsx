"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { MODAL_SCRIM } from "@/components/ui/chrome-overlays"
import { useDialogFocus } from "@/hooks/use-dialog-focus"
import { useExitPresence } from "@/hooks/use-exit-presence"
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
}: {
  open: boolean
  label: string
  dismiss: () => void
  onSave: () => void
  middle: ReactNode
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismiss()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, dismiss])
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef, open, '[data-rwp][tabindex="0"]')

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
        className={cn("relative w-full max-w-md rounded-2xl bg-card", closing ? "modal-sheet-out" : "modal-sheet-in")}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border/50 px-4 py-3">
          <button type="button" onClick={() => dismiss()} className={SHEET_TEXT_BUTTON}>
            Cancel
          </button>
          <div className="flex flex-col items-center">{middle}</div>
          <button type="button" onClick={onSave} className={cn(SHEET_TEXT_BUTTON, "font-semibold")}>
            Save
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}
