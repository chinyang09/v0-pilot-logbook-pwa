"use client"

/**
 * Renders `lib/utils/undo-toast.ts` — "Flight deleted · Undo" above the bottom
 * nav (or the bottom edge, where the nav is at the top).
 *
 * A solid surface, not glass: it floats over a list and has to be read. Motion
 * is opacity and transform only, on the app's curves (`lib/motion`).
 *
 * Like a Material snackbar (design audit, Dec 2026): its timer waits while a
 * finger is on it and while the app is in the background, a sideways swipe
 * sends it away, and an Undo that fails SAYS so — it used to close as if the
 * flight were back.
 */

import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion, type PanInfo } from "framer-motion"
import { EXIT, SPRING } from "@/lib/motion"
import {
  dismissUndoToast,
  holdUndoToast,
  releaseUndoToast,
  showToast,
  useUndoToast,
} from "@/lib/utils/undo-toast"

/** A swipe this far, or this fast, sends the toast away. */
const SWIPE_AWAY_PX = 72
const SWIPE_AWAY_VELOCITY = 500

export function UndoToastHost() {
  const toast = useUndoToast()
  const [busy, setBusy] = useState(false)
  const touchingRef = useRef(false)

  // The app in the background holds the timer: a delete made just before the
  // phone was locked still offers its Undo when it is woken.
  useEffect(() => {
    let hidden = false
    const sync = () => {
      const now = document.visibilityState === "hidden"
      if (now === hidden) return
      hidden = now
      if (now) holdUndoToast()
      else releaseUndoToast()
    }
    sync()
    document.addEventListener("visibilitychange", sync)
    return () => {
      document.removeEventListener("visibilitychange", sync)
      if (hidden) releaseUndoToast()
    }
  }, [])

  const touch = (on: boolean) => {
    if (touchingRef.current === on) return
    touchingRef.current = on
    if (on) holdUndoToast()
    else releaseUndoToast()
  }
  // A toast that leaves under the finger must not keep the hold.
  useEffect(() => {
    if (!toast) touch(false)
  }, [toast])

  const undo = async () => {
    if (!toast?.undo || busy) return
    setBusy(true)
    try {
      await toast.undo()
      dismissUndoToast()
    } catch (error) {
      console.error("[Undo] Restore failed:", error)
      // Replaces this one — the pilot must not believe the flight is back.
      showToast(toast.failed ?? "Couldn’t restore. It’s still in the Bin.")
    } finally {
      setBusy(false)
    }
  }

  const onDragEnd = (_: unknown, info: PanInfo) => {
    touch(false)
    if (Math.abs(info.offset.x) > SWIPE_AWAY_PX || Math.abs(info.velocity.x) > SWIPE_AWAY_VELOCITY) {
      dismissUndoToast()
    }
  }

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[95] flex justify-center px-panel"
      style={{ bottom: "calc(var(--chrome-bottom) + 0.5rem)" }}
      role="status"
      aria-live="polite"
    >
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.key}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0, x: 0, transition: SPRING }}
            exit={{ opacity: 0, y: 8, transition: EXIT }}
            drag="x"
            dragSnapToOrigin
            dragElastic={0.6}
            dragConstraints={{ left: 0, right: 0 }}
            onPointerDown={() => touch(true)}
            onPointerUp={() => touch(false)}
            onPointerCancel={() => touch(false)}
            onDragEnd={onDragEnd}
            style={{ touchAction: "pan-y" }}
            className={`pointer-events-auto flex h-11 max-w-full items-center gap-1 rounded-full border border-border bg-card pl-4 text-sm shadow-lg ${toast.undo ? "pr-1" : "pr-4"}`}
          >
            <span className="min-w-0 truncate">{toast.message}</span>
            {toast.undo && (
              <button
                type="button"
                onClick={undo}
                disabled={busy}
                className="h-9 shrink-0 rounded-full px-3 font-semibold text-primary transition-colors hover:bg-secondary disabled:opacity-50"
              >
                {toast.label ?? "Undo"}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
