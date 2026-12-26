"use client"

/**
 * The logbook and the OFP differ on a leg: said, with the change beside it.
 * Its number (`leg-brief.ts`: TR533 and TR553), on the brief and under the
 * flight form's Flight #; its schedule (a retime the plan has first), on the
 * brief. Never changed by itself; a locked flight says it and offers nothing.
 */

import { useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function OfpNote({ children, action, locked, onUse, className }: { children: ReactNode; action: string; locked?: boolean; onUse: () => void | Promise<unknown>; className?: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className={cn("flex items-center justify-between gap-3 px-4 py-2.5", className)} role="status">
      <span className="min-w-0 text-sm tabular-nums text-status-warning">{children}</span>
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
          {action}
        </Button>
      )}
    </div>
  )
}

export function OfpNumberNote({ logged, ofp, ...rest }: { logged: string; ofp: string; locked?: boolean; onUse: () => void | Promise<unknown>; className?: string }) {
  return (
    <OfpNote action={`Use ${ofp}`} {...rest}>
      The OFP is <span className="whitespace-nowrap font-semibold">{ofp}</span>, not {logged}
    </OfpNote>
  )
}
