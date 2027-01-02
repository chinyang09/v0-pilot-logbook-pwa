"use client"

/**
 * Renders `lib/utils/app-alert.ts` — the app's own alert, in place of the
 * browser's `confirm`/`alert`.
 *
 * Shaped like a platform alert: a compact card centred over a dimmed screen,
 * the title and message centred, the answers as a row of full-width buttons
 * under a hairline, the affirmative one on the right and in bold (when it is
 * destructive the SAFE answer takes the weight instead, as on iOS). It is the
 * one surface in the app that INTERRUPTS, so it is deliberately unlike a
 * sheet or a form: small, centred, two choices.
 *
 * Every way out goes through `useBackDismiss`, so Android's back gesture and
 * Escape both mean "Cancel" rather than leaving the alert behind a page.
 */

import { useEffect, useId, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { MODAL_SCRIM } from "@/components/ui/chrome-overlays"
import { useBackDismiss } from "@/hooks/use-back-dismiss"
import { useExitPresence } from "@/hooks/use-exit-presence"
import { settleAppAlert, useAppAlert, type AppAlert } from "@/lib/utils/app-alert"
import { cn } from "@/lib/utils"

export function AppAlertHost() {
  const alert = useAppAlert()
  // The alert last shown, kept through its exit: answering it settles it in
  // the store at once, and it used to vanish in that frame with its scrim.
  const [shown, setShown] = useState<AppAlert | null>(alert)
  if (alert && alert !== shown) setShown(alert)
  const { mounted } = useExitPresence(alert != null)
  if (!mounted && shown && !alert) setShown(null)
  if (!shown || typeof document === "undefined") return null
  // Keyed: each alert is its own mount, with its own history marker.
  return createPortal(<AlertCard key={shown.id} alert={shown} closing={alert?.id !== shown.id} />, document.body)
}

function AlertCard({ alert, closing }: { alert: AppAlert; closing: boolean }) {
  const titleId = useId()
  const messageId = useId()
  const answerRef = useRef(false)
  const dismiss = useBackDismiss(true, () => settleAppAlert(alert.id, answerRef.current))
  const confirmRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  const answer = (confirmed: boolean) => {
    answerRef.current = confirmed
    dismiss()
  }

  useEffect(() => {
    // A destructive question starts on the SAFE answer, so an Enter typed
    // without reading cannot lose anything.
    ;(alert.destructive && cancelRef.current ? cancelRef.current : confirmRef.current)?.focus()
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismiss()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [alert.destructive, dismiss])

  const twoButtons = alert.cancelLabel != null

  return (
    // Above everything, Radix's popper layer (z-150) included: an alert is
    // asked from anywhere and has to be answered before anything else. It
    // takes taps of its own: a Radix dialog turns them off on the whole body.
    <div className={cn("fixed inset-0 z-[160] flex items-center justify-center px-6", closing ? "pointer-events-none" : "pointer-events-auto")}>
      {/* Its own layer, so it fades in and out with the card instead of
          snapping on at full strength. */}
      <div aria-hidden className={cn("absolute inset-0", MODAL_SCRIM, closing ? "modal-scrim-out" : "modal-scrim-in")} />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={alert.message ? messageId : undefined}
        className={cn(
          "relative w-full max-w-[18rem] overflow-hidden rounded-2xl border border-border bg-card text-center shadow-2xl",
          closing ? "modal-pop-out" : "modal-pop-in"
        )}
      >
        <div className="px-5 pb-4 pt-5">
          <h2 id={titleId} className="text-[17px] font-semibold leading-snug text-foreground">
            {alert.title}
          </h2>
          {alert.message && (
            <p id={messageId} className="mt-1.5 whitespace-pre-line text-sm leading-snug text-muted-foreground">
              {alert.message}
            </p>
          )}
        </div>
        <div className={cn("grid border-t border-border", twoButtons ? "grid-cols-2 divide-x divide-border" : "grid-cols-1")}>
          {twoButtons && (
            <button
              ref={cancelRef}
              type="button"
              onClick={() => answer(false)}
              className={cn(
                "h-11 text-base text-primary transition-colors focus-visible:bg-muted focus-visible:outline-none",
                // iOS: when the other answer is destructive, the SAFE one is bold.
                alert.destructive && "font-semibold"
              )}
            >
              {alert.cancelLabel}
            </button>
          )}
          <button
            ref={confirmRef}
            type="button"
            onClick={() => answer(true)}
            className={cn(
              "h-11 text-base transition-colors focus-visible:bg-muted focus-visible:outline-none",
              alert.destructive && twoButtons ? "text-destructive" : cn("font-semibold", alert.destructive ? "text-destructive" : "text-primary")
            )}
          >
            {alert.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
