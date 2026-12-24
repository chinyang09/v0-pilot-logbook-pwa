"use client"

import { RefreshCw } from "lucide-react"
import { cn } from "@/lib/utils"

/** Ask again for something looked up — an icon alone, beside when it was last asked. */
export function RecheckButton({ onClick, spinning, label }: { onClick: () => void; spinning: boolean; label: string }) {
  return (
    <button type="button" onClick={onClick} className="control-surface flex h-9 w-9 shrink-0 items-center justify-center rounded-full" aria-label={label}>
      <RefreshCw className={cn("h-3.5 w-3.5", spinning && "animate-spin")} aria-hidden />
    </button>
  )
}
