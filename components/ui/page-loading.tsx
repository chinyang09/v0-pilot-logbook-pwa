"use client"

import { Loader2 } from "lucide-react"
import type { ReactNode } from "react"
import { useFlatGround } from "@/lib/layout/flat-ground"

/**
 * The single route-level loading state — used by every `loading.tsx` and by the
 * keep-alive Suspense fallback so all tabs share one first-paint behavior
 * (previously: two tabs flashed blank, two showed different spinners).
 */
export function PageLoading() {
  return (
    <div className="flex flex-1 min-h-[60vh] items-center justify-center bg-background">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  )
}

/**
 * The same state for a DETAIL PANEL, which already has its height from the
 * pane it fills (so no `min-h`).
 *
 * The aircraft, airports and crew pages each carried their own copy of a
 * hand-rolled ring (`border-2 border-primary border-t-transparent`) — the same
 * markup three times, and a different spinner from the one every route-level
 * load shows. Waiting for a pane looked like a different kind of waiting
 * depending on which tab you were on.
 */
export function PanelLoading() {
  // The ground of what it becomes: every panel is flat, and waiting on a sheet
  // of its own the panel changed colour as the record arrived.
  useFlatGround("detail")
  return (
    <div className="page-flat flex h-full items-center justify-center bg-[var(--chrome)]">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  )
}

/**
 * A detail panel with nothing to show: a record that is not on this device,
 * or one in the Bin. A title, the reason in a sentence, and a way on if there
 * is one. The flight form said so this way; the crew and airport panels each
 * printed a bare grey line in a different place.
 */
export function PanelMessage({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: ReactNode
}) {
  useFlatGround("detail")
  return (
    <div className="page-flat bg-[var(--chrome)] flex h-full flex-col items-center justify-center gap-3 px-panel pt-chrome pb-chrome text-center">
      <p className="text-base font-semibold">{title}</p>
      {description && <p className="max-w-xs text-sm text-muted-foreground">{description}</p>}
      {children}
    </div>
  )
}
