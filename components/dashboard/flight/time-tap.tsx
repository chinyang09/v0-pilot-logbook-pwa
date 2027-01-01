"use client"

import * as React from "react"
import { requestDeckAt } from "@/hooks/use-deck-pointer"
import { cn } from "@/lib/utils"

/**
 * A TIME in a Flight Deck card that takes the timeline there (the owner, Dec
 * 2026: "tapping on different time, report, in, max, scrolls timeline to
 * specific time as well"). It reads as the figure it is, with a faint dotted
 * rule under it to say it can be pressed; its hit area reaches past the text
 * (a row keeps its height). Without an instant it is plain text.
 */
export function TimeTap({
  at,
  label,
  className,
  children,
}: {
  at: number | null | undefined
  /** What the instant is, for the accessible name ("Report", "Max IN"). */
  label?: string
  className?: string
  children: React.ReactNode
}) {
  if (at == null || !Number.isFinite(at)) return <span className={className}>{children}</span>
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        requestDeckAt(at)
      }}
      // Its name is the time it shows: as the label alone, a screen reader
      // heard "Report: show on the timeline" and never when.
      className={cn(
        "relative inline press-fade cursor-pointer rounded-sm text-inherit underline decoration-muted-foreground/40 decoration-dotted decoration-1 underline-offset-[3px]",
        "after:absolute after:-inset-x-1.5 after:-inset-y-2 after:content-['']",
        "focus-visible:outline-2 focus-visible:outline-offset-2",
        className,
      )}
    >
      {label && <span className="sr-only">{label} </span>}
      {children}
    </button>
  )
}
