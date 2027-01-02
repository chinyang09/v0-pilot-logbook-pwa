"use client"

/** The two-column table every Flight Deck card lists its facts in. */

import { cn } from "@/lib/utils"
import * as React from "react"
import { TimeTap } from "./time-tap"

/** A row of a card's table: what it is on the left, the value on the right. */
export interface CardRow {
  label: string
  value: React.ReactNode
  sub?: string
  tone?: "caution" | "fail"
  /** The tile's element this value is — it flies there from the face. */
  morph?: string
  /** The instant the value is — a tap takes the timeline there (`TimeTap`). */
  at?: number | null
}

/** "TR119 · Landing 06:52Z · in 1h 42m" breaks between its parts, never inside one. */
const wholeParts = (text: string) => (text.includes(" · ") ? text.split(" · ").map((p) => p.replace(/ /g, "\u00a0")).join(" · ") : text)

/**
 * The rows as a two-column table — the duty card's shape, shared.
 * `inlineSub`: each row's helper sits on the value's line, before it ("Today
 * +2:59"), not under it — a row a line shorter where a card has to fit.
 */
export function CardTable({ rows, inlineSub = false }: { rows: CardRow[]; inlineSub?: boolean }) {
  if (rows.length === 0) return null
  return (
    // Two columns, read down and then across, wherever it has the room — off
    // its OWN width (CSS columns), so a table beside another stays one.
    <dl className="[column-gap:2.5rem] [columns:20rem_2]">
      {rows.map((r, i) => (
        <div key={r.label} className={cn("flex break-inside-avoid items-baseline justify-between gap-4 py-1.5", i < rows.length - 1 && "border-b border-border/50")}>
          <dt className="shrink-0 text-[13px] text-muted-foreground">{r.label}</dt>
          <dd className={cn("min-w-0 text-right", inlineSub && "flex flex-wrap-reverse items-baseline justify-end gap-x-2")}>
            {inlineSub && r.sub && <span className="truncate text-[11px] text-muted-foreground" suppressHydrationWarning>{r.sub}</span>}
            <TimeTap at={r.at} label={r.label} className={cn(inlineSub && "shrink-0")}>
              <span
                className={cn(
                  "text-[15px] font-semibold tabular-nums",
                  inlineSub && "shrink-0",
                  r.tone === "fail" ? "text-destructive" : r.tone === "caution" ? "text-status-warning" : "text-foreground",
                )}
                suppressHydrationWarning
                data-morph={r.morph}
              >
                {typeof r.value === "string" ? wholeParts(r.value) : r.value}
              </span>
            </TimeTap>
            {!inlineSub && r.sub && <span className="block text-[11px] text-muted-foreground" suppressHydrationWarning>{r.sub}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
