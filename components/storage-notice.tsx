"use client"

/**
 * Says so when the logbook's database could not be opened.
 *
 * Without it a failed open looked exactly like an EMPTY logbook — every page
 * rendered its empty state, and the dashboard read "NO FLIGHTS YET" over a
 * pilot's whole history. The open is retried on a backoff (`use-db.ts`); this
 * is the honest state while it is, with a way to try now or reload.
 *
 * Placed where the undo toast sits and styled the same: a solid surface over
 * content, opacity/transform motion only.
 */

import { useSyncExternalStore } from "react"
import { useDBReady, retryDBOpen } from "@/hooks/data/use-db"
import { isReferenceDBFailed, onReferenceDB } from "@/lib/db/reference-db"

export function StorageNotice() {
  const { failed } = useDBReady()
  // The pilot's records are another database, and are fine: only this is missing.
  const noReference = useSyncExternalStore(onReferenceDB, isReferenceDBFailed, () => false)
  if (!failed && !noReference) return null
  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[96] flex justify-center px-panel"
      style={{ bottom: "calc(var(--chrome-bottom) + 0.5rem)" }}
      role="alert"
    >
      <div className="pointer-events-auto flex max-w-full items-center gap-1 rounded-2xl border border-border bg-card py-1 pl-4 pr-1 text-sm shadow-lg">
        <span className="min-w-0 py-1.5">{failed ? "Couldn't open your logbook on this device." : "Airport and aircraft details can't be read. Your flights are fine."}</span>
        {failed && (
          <button
            type="button"
            onClick={retryDBOpen}
            className="control-surface control-surface-primary h-9 shrink-0 rounded-full px-3 font-semibold"
          >
            Retry
          </button>
        )}
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="control-surface h-9 shrink-0 rounded-full px-3 font-semibold"
        >
          Reload
        </button>
      </div>
    </div>
  )
}
