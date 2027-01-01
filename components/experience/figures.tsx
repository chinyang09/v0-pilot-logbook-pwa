"use client"

/** The Summary's rows: what it is on the left, the period and the total on the right. */

import type { ReactNode } from "react"
import { ChevronRight } from "lucide-react"
import { FormSection } from "@/components/ui/form-section"
import { cn } from "@/lib/utils"
import { SELECTED_ROW } from "@/lib/utils/selected-row"

const PERIOD_COL = "w-[4.25rem] shrink-0 text-right max-[350px]:w-14"
const TOTAL_COL = "w-[5rem] shrink-0 text-right max-[350px]:w-[4.25rem]"

/** A section whose rows carry two figures, its columns named once in the header band. */
export function FigureSection({
  title,
  opens = false,
  columns,
  children,
}: {
  title: string
  /** Its rows open something: the columns keep the chevron's room. */
  opens?: boolean
  columns: readonly [string, string]
  children: ReactNode
}) {
  return (
    <FormSection
      title={title}
      action={
        <span className={cn("flex text-[11px] text-muted-foreground", opens && "pr-6")}>
          <span className={PERIOD_COL}>{columns[0]}</span>
          <span className={TOTAL_COL}>{columns[1]}</span>
        </span>
      }
    >
      {children}
    </FormSection>
  )
}

export function FigureRow({
  label,
  sub,
  period,
  total,
  onOpen,
  selected = false,
}: {
  label: string
  sub?: string
  period?: string
  total: string
  onOpen?: () => void
  selected?: boolean
}) {
  const body = (
    <>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-[15px] leading-tight text-foreground">{label}</span>
        {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
      </span>
      <span className={cn(PERIOD_COL, "text-[15px] tabular-nums text-muted-foreground")}>{period ?? ""}</span>
      <span className={cn(TOTAL_COL, "text-[15px] font-semibold tabular-nums text-foreground")}>{total}</span>
      {onOpen && <ChevronRight className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
    </>
  )
  const box = "row-divider flex min-h-[54px] w-full items-center px-4 py-2"
  if (!onOpen) return <div className={box}>{body}</div>
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={selected || undefined}
      className={cn(box, "transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring", selected && SELECTED_ROW)}
    >
      {body}
    </button>
  )
}

/** One figure, no columns. */
export function PlainRow({ label, sub, value, onOpen, selected = false }: { label: string; sub?: string; value: string; onOpen?: () => void; selected?: boolean }) {
  const body = (
    <>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[15px] text-foreground">{label}</span>
        {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
      </span>
      <span className="shrink-0 text-[15px] font-semibold tabular-nums text-foreground">{value}</span>
      {onOpen && <ChevronRight className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
    </>
  )
  const box = "row-divider flex min-h-[54px] w-full items-center px-4 py-2"
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      aria-current={selected || undefined}
      className={cn(box, "transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring", selected && SELECTED_ROW)}
    >
      {body}
    </button>
  ) : (
    <div className={box}>{body}</div>
  )
}
