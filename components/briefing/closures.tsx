"use client"

import * as React from "react"
import { ChevronDown } from "lucide-react"
import { Disclosure } from "@/components/ui/disclosure"
import { waysText, type taxiwayClosures } from "@/lib/briefing/taxi"
import type { Notam } from "@/lib/briefing/types"
import { cn } from "@/lib/utils"
import type { BriefingRecord } from "@/types/entities/briefing.types"
import { NotamRow } from "./notam-row"
import { useNotamViews } from "./notam-views"

/** The taxiways shut at the flight's time, with their hours; the NOTAMs themselves a tap under. */
export function Closures({ record, now, later }: { record: BriefingRecord } & ReturnType<typeof taxiwayClosures>) {
  const [open, setOpen] = React.useState(false)
  const views = useNotamViews(record)
  if (now.length === 0 && later.length === 0) return null
  const ways = [...new Set(now.filter((c) => !c.check && !c.when).flatMap((c) => c.ways))]
  // Those that shut after the flight is due there, or open before it: with their hour.
  const parts = [...new Set(now.flatMap((c) => (c.when && c.ways.length ? [c.when] : [])))].map((w) => ({ w, ways: [...new Set(now.filter((c) => c.when === w).flatMap((c) => c.ways))] }))
  const check = now.filter((c) => c.check)
  const unsaid = now.filter((c) => !c.check && c.ways.length === 0).length
  const row = (n: Notam) => <NotamRow key={n.key} v={views.of(n)} briefingId={record.id} />
  return (
    <div className="mt-1.5">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-9 w-full items-start gap-2 py-1 text-left text-[14px] leading-snug tabular-nums">
        <span className="min-w-0 flex-1">
          {now.length > 0 ? (
            <>
              {(ways.length > 0 || parts.length === 0) && (
                <>
                  <span className="text-muted-foreground">Closed </span>
                  <span className="font-semibold text-status-warning">{waysText(ways) || (check.length ? "" : "see NOTAMs")}</span>
                </>
              )}
              {parts.map((x, i) => (
                <React.Fragment key={x.w}>
                  {(i > 0 || ways.length > 0) && <span className="text-muted-foreground"> · </span>}
                  <span className="text-muted-foreground">{x.w.replace(/^closes/, "Closed from").replace(/^closed/, "Closed")} </span>
                  <span className="font-semibold text-status-warning">{waysText(x.ways)}</span>
                </React.Fragment>
              ))}
              {unsaid > 0 && ways.length > 0 && <span className="text-muted-foreground"> and {unsaid} more</span>}
              {check.length > 0 && (
                <span className="text-status-warning">
                  {ways.length ? " · " : ""}check times: {waysText([...new Set(check.flatMap((c) => c.ways))]) || `${check.length}`}
                </span>
              )}
            </>
          ) : (
            <span className="text-muted-foreground">No taxiway closed at your time</span>
          )}
          {later.length > 0 && <span className="text-muted-foreground"> · {later.length} at other times</span>}
        </span>
        <ChevronDown className={cn("mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")} aria-hidden />
      </button>
      <Disclosure open={open}>{open && <div className="-mx-4 border-t border-border/70">{[...now.map((c) => c.notam), ...later].map(row)}</div>}</Disclosure>
    </div>
  )
}
