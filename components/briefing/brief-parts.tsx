"use client"

/** The pieces the brief's pages are laid out with: a card, a step on the way, a figure against its limit. */

import * as React from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { Disclosure } from "@/components/ui/disclosure"
import { cn } from "@/lib/utils"
import { kg } from "./parts"

export function BriefCard({ title, aside, children, className }: { title?: string; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn("brief-card overflow-hidden rounded-xl border border-border bg-card px-4 py-3.5", className)}>
      {(title || aside) && (
        <div className="mb-2 flex min-h-5 items-center justify-between gap-3">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h2>
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

/** A thing done on the way, in its order: a dot on the line, what it is, and what is known of it. */
export function Step({ title, aside, children, last = false }: { title: string; aside?: React.ReactNode; children: React.ReactNode; last?: boolean }) {
  return (
    <div className={cn("relative grid grid-cols-[0.75rem_minmax(0,1fr)] gap-x-3.5", !last && "pb-5")}>
      {!last && <span aria-hidden className="absolute bottom-[-0.25rem] left-[5px] top-2.5 w-0.5 bg-border" />}
      <span aria-hidden className="relative mt-[3px] h-3 w-3 rounded-full border-[3px] border-muted-foreground bg-card" />
      <div className="min-w-0">
        <div className="flex min-h-[18px] items-baseline justify-between gap-3">
          <h3 className="text-[13px] font-medium leading-[18px] text-muted-foreground">{title}</h3>
          {aside}
        </div>
        {children}
      </div>
    </div>
  )
}

/** The answer a step gives, large. */
export const StepValue = ({ children }: { children: React.ReactNode }) => <p className="mt-0.5 text-[19px] font-semibold leading-snug tabular-nums text-foreground">{children}</p>

/** A weight against its limit: how much of it is taken, red past it. */
export function LimitBar({ label, value, max }: { label: string; value: number | null; max: number | null }) {
  if (value === null) return null
  const over = max !== null && value > max
  return (
    <div className="mt-2 grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-2.5 text-[13px] tabular-nums">
      <span className="text-muted-foreground">{label}</span>
      <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-[var(--control)]">
        <span className={cn("block h-full origin-left rounded-full", over ? "bg-destructive" : "bg-foreground/75")} style={{ transform: `scaleX(${max ? Math.min(1, value / max) : 0})` }} />
      </span>
      <span>
        <span className={cn("font-semibold", over ? "text-destructive" : "text-foreground")}>{kg(value)}</span>
        {max !== null && <span className="text-muted-foreground"> of {kg(max)}</span>}
      </span>
    </div>
  )
}

/** A row that opens under itself. */
export function OpenRow({ children, more, label, className }: { children: React.ReactNode; more: () => React.ReactNode; label?: string; className?: string }) {
  const [open, setOpen] = React.useState(false)
  return (
    <div className={className}>
      <button type="button" aria-expanded={open} aria-label={label} onClick={() => setOpen((o) => !o)} className="flex min-h-11 w-full items-start gap-2 py-2.5 text-left">
        <span className="min-w-0 flex-1">{children}</span>
        <ChevronDown className={cn("mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")} aria-hidden />
      </button>
      <Disclosure open={open}>{open && <div className="pb-3">{more()}</div>}</Disclosure>
    </div>
  )
}

/** Two things to look up, side by side. */
export function LookUp({ items }: { items: { title: string; line: React.ReactNode; onClick: () => void }[] }) {
  return (
    <div className={cn("grid gap-3", items.length > 1 && "grid-cols-2")}>
      {items.map((x) => (
        <button key={x.title} type="button" onClick={x.onClick} className="flex min-w-0 items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors active:bg-secondary/50">
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold text-foreground">{x.title}</span>
            <span className="block text-[13px] leading-snug tabular-nums text-muted-foreground">{x.line}</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      ))}
    </div>
  )
}

/** "+0:36" from take-off. */
export const plus = (min: number) => `+${Math.floor(min / 60)}:${String(Math.round(min) % 60).padStart(2, "0")}`
