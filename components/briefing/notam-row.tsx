"use client"

import * as React from "react"
import { Bookmark, ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import { setNotamFlag } from "@/lib/db"
import { refreshBriefingCaches } from "@/hooks/data/use-briefings"
import { notamBody, notamTitle, type TextBlock } from "@/lib/briefing/notam-text"
import type { Ask } from "@/lib/briefing/plain"
import type { NotamView } from "@/lib/briefing/notams"
import type { Severity } from "@/lib/briefing/significant"
import { Blocks, Fold, Marked, validity } from "./parts"

/** The one thing it asks, in plain words, and how many more there are under it. */
export function AskLine({ ask, open = false }: { ask: Ask; open?: boolean }) {
  return (
    <span className="mt-0.5 block text-[13px] leading-snug text-foreground">
      {ask.text}
      {ask.more > 0 && !open ? <span className="text-muted-foreground"> · {ask.more} more</span> : null}
    </span>
  )
}

/** What a NOTAM means to this flight: the line in place of its title, and where it bears. */
export interface NotamLead {
  headline: string
  why: string
  severity: Severity
  /** Its schedule could not be read against the flight's time. */
  checkTimes: boolean
  /** What it asks of the crew. */
  asks?: Ask | null
}

/**
 * One NOTAM as an ACCORDION row (the owner, Nov 2026: "ID or header or
 * title, with validity shown when collapsed, then expanded for fine
 * details"). The bookmark is its own target beside the row, never inside it;
 * a NOTAM whose title is all of it does not expand. `lead` says what it means
 * to THIS flight in place of its title (`significantNotams`); the title then
 * opens the words under it.
 */
export function NotamRow({ v, briefingId, lead }: { v: NotamView; briefingId: string; lead?: NotamLead }) {
  const [open, setOpen] = React.useState(false)
  const n = v.notam
  const flagged = v.status === "flagged"
  const title = notamTitle(n)
  const said = lead?.headline ?? title
  // "Do not use …: SID MATGI 7A" is the line itself, not said again under it.
  const asks = lead?.asks && !lead.asks.text.toUpperCase().startsWith(said.toUpperCase().slice(0, 40)) ? lead.asks : null
  const body = React.useMemo<TextBlock[]>(() => (lead && lead.headline !== title ? [{ kind: "para", text: title }, ...notamBody(n)] : notamBody(n)), [n, lead, title])
  // "FLW TWY CLSD DUE TO MAINT:" says nothing until what follows it is read.
  const follows = !lead && !open && /:$/.test(title.trim()) ? body.filter((b) => b.kind !== "rule").slice(0, 3).map((b) => b.text).join(" ") : ""
  const more = body.length > 0 || v.ids.length > 1 || !!n.limits
  return (
    <div className={cn("relative border-b border-border/60 last:border-b-0", v.status === "new" && "before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-primary")}>
      <div className="flex items-stretch">
        <button
          type="button"
          aria-pressed={flagged}
          aria-label={flagged ? `Unflag ${v.ids[0]}` : `Flag ${v.ids[0]}`}
          onClick={() => void setNotamFlag(n, !flagged, briefingId).then(refreshBriefingCaches)}
          className="flex w-11 shrink-0 items-start justify-center pt-3 press-fade"
        >
          <Bookmark className={cn("h-[18px] w-[18px]", flagged ? "fill-status-warning text-status-warning" : "text-muted-foreground/60")} />
        </button>
        <button
          type="button"
          aria-expanded={more ? open : undefined}
          disabled={!more}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-12 min-w-0 flex-1 items-start gap-2 py-2.5 pr-3 text-left disabled:cursor-default"
        >
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-2 text-[11px] tabular-nums text-muted-foreground">
              <span className="font-semibold text-foreground">{v.ids[0]}</span>
              {v.status === "new" && <span className="font-semibold text-primary">New</span>}
              <span>{validity(n)}</span>
              {n.schedule && <span className="truncate">· {n.schedule}</span>}
            </span>
            {/* Clamped only while the row can open to show the rest. A NOTAM with no body is
                all title, and a clamp there hid its last words with no way to read them. */}
            <span className={cn("mt-0.5 block text-[13px] leading-snug text-foreground", more && !open && "line-clamp-2")}>
              {lead ? (
                <span className={cn("font-semibold", lead.severity === "stop" && "text-destructive")}>{lead.severity === "stop" ? said : <Marked text={said} />}</span>
              ) : (
                <Marked text={follows ? `${said} ${follows}` : said} />
              )}
              {lead?.checkTimes ? <span className="text-muted-foreground"> · check its times</span> : null}
            </span>
            {asks && <AskLine ask={asks} open={open} />}
          </span>
          {more && <ChevronDown className={cn("mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")} aria-hidden />}
        </button>
      </div>
      {more && (
        <Fold open={open}>
          {open && (
            <div className="space-y-1.5 pb-3 pl-11 pr-4">
              {(v.ids.length > 1 || n.limits) && (
                <p className="text-[11px] tabular-nums text-muted-foreground">
                  {[v.ids.length > 1 ? `Also ${v.ids.slice(1).join(" · ")}` : "", n.limits].filter(Boolean).join(" · ")}
                </p>
              )}
              <Blocks blocks={body} />
            </div>
          )}
        </Fold>
      )}
    </div>
  )
}

