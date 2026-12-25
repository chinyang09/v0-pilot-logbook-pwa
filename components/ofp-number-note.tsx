"use client"

/**
 * The logbook and the OFP have different numbers for one leg (`leg-brief.ts`:
 * TR533 and TR553): said, with the change beside it, on the brief and under
 * the flight form's Flight #. Never changed by itself; a locked flight says it
 * and offers nothing.
 */

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function OfpNumberNote({ logged, ofp, locked, onUse, className }: { logged: string; ofp: string; locked?: boolean; onUse: () => void | Promise<unknown>; className?: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className={cn("flex items-center justify-between gap-3 px-4 py-2.5", className)} role="status">
      <span className="min-w-0 text-sm text-status-warning">
        The OFP is <span className="whitespace-nowrap font-semibold">{ofp}</span>, not {logged}
      </span>
      {!locked && (
        <Button
          size="sm"
          variant="outline"
          className="shrink-0"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void Promise.resolve(onUse()).finally(() => setBusy(false))
          }}
        >
          Use {ofp}
        </Button>
      )}
    </div>
  )
}
