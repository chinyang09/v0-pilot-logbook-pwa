"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { syncService } from "@/lib/sync"
import { useAuth } from "@/components/providers/auth-provider"
import { useWholeLogbook } from "@/hooks/use-whole-logbook"

/** Nothing arriving for this long: say so, and offer the way in. */
const STALLED_MS = 40_000
/** An old copy caught up within this is nobody's business. */
const QUIET_MS = 6_000

const subscribe = (l: () => void) => syncService.subscribe(l)

/**
 * A logbook not all here yet says so, and never looks like an empty one.
 *
 * The FIRST download covers the app and counts what has come, for as long as it
 * is coming. It was given up after 15 seconds, and a new phone on a slow link
 * then read "No Flights Logged. Import your reports" for the two minutes its
 * flights were arriving (27 Dec 2026). Once the server does not answer there is
 * a way in, and the notice stays until everything is here. A device a month
 * behind (`resync`) keeps its old copy on screen meanwhile, under the notice.
 */
export function FirstSyncSplash() {
  const { isAuthenticated } = useAuth()
  const { whole, flights, resync, movedAt } = useWholeLogbook()
  const status = useSyncExternalStore(subscribe, () => syncService.getStatus(), () => "offline" as const)
  const [opened, setOpened] = useState(false)
  const [stalledAt, setStalledAt] = useState(0)
  const [slow, setSlow] = useState(false)
  const [hidden, setHidden] = useState(false)

  const missing = isAuthenticated && whole === false
  useEffect(() => {
    if (!missing) return
    const t = setTimeout(() => setStalledAt(movedAt), STALLED_MS)
    return () => clearTimeout(t)
  }, [missing, movedAt])
  useEffect(() => {
    if (!missing) return
    const t = setTimeout(() => setSlow(true), QUIET_MS)
    return () => clearTimeout(t)
  }, [missing])

  if (!missing) return null
  const soFar = `${flights} flight${flights === 1 ? "" : "s"} so far`

  if (resync || opened) {
    if (!slow || hidden) return null
    return (
      <div
        className="pointer-events-none fixed inset-x-0 z-[96] flex justify-center px-panel"
        style={{ bottom: "calc(var(--chrome-bottom) + 0.5rem)" }}
        role="status"
      >
        <div className="pointer-events-auto flex max-w-full items-center gap-1 rounded-2xl border border-border bg-card py-1 pl-4 pr-1 text-sm shadow-lg">
          <span className="min-w-0 py-1.5">{resync ? "Over a month old, updating" : `Still downloading · ${soFar}`}</span>
          <button type="button" onClick={() => setHidden(true)} className="control-surface h-9 shrink-0 rounded-full px-3 font-semibold">
            OK
          </button>
        </div>
      </div>
    )
  }

  const stuck = status === "offline" || status === "error" || stalledAt === movedAt
  // z-[130]: it covers the WHOLE app, chrome included. At z-[100] — the nav
  // pill's own level — the pill came later in the DOM and drew over the
  // splash, live and tappable, on both the phone and the iPad layouts.
  return (
    <div className="fixed inset-0 z-[130] flex flex-col items-center justify-center bg-background safe-area-inset">
      <div className="flex flex-col items-center">
        {/* OOOI brand */}
        <h1 className="text-5xl font-bold tracking-[0.3em] text-foreground">OOOI</h1>
        <p className="mt-1.5 text-[0.65rem] tracking-[0.5em] uppercase text-muted-foreground">
          Out &middot; Off &middot; On &middot; In
        </p>

        <div className="mt-12 flex flex-col items-center gap-3" role="status">
          {!stuck && <Loader2 className="h-6 w-6 animate-spin text-primary" />}
          <p className="text-sm font-medium text-foreground">{stuck ? "Couldn't reach the server" : "Setting up your logbook"}</p>
          <p className="text-xs tabular-nums text-muted-foreground">{flights > 0 ? soFar : stuck ? "Your logbook is not on this device yet" : "Downloading…"}</p>
          {stuck && (
            <div className="mt-2 flex gap-2">
              <Button size="sm" onClick={() => void syncService.forceSyncNow()}>
                Try Again
              </Button>
              <Button size="sm" variant="outline" onClick={() => setOpened(true)}>
                Open Anyway
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
