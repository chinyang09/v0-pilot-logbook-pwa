"use client"

/** The crew on the flight tile: a strip across its foot, or a line each where there is height. */

import { shownDay } from "@/lib/utils/shown-time"
import { cn } from "@/lib/utils"
import type { FlightBrief } from "./model"
import type { CrewMate } from "@/lib/utils/dashboard/flight-brief"
import { crewRole, shortName, crewKey, briefName, shortDay } from "./leg-facts"

/**
 * The leg's FLIGHT CREW as a STRIP across the tile's foot (the owner, Dec
 * 2026: the panel at the right "wasted too much space yet names get [cut]" —
 * a column 40% wide, mostly empty, beside a leg squeezed into the rest).
 * Across the full width each member has room for the whole name:
 *
 * | | |
 * |---|---|
 * | `names` | a chip each — the name with the seat right after it as the pilot's logbook rules name it, and (where the tile is tall) how often they have flown together — as many as the width gives ~150px, "+N" for the rest |
 * | `initials` | the surname alone, a row of them, "+N" (the initials it once showed meant nothing at a glance — the owner, 22 Dec 2026) |
 *
 * The cabin is the card's.
 */
export function CrewStrip({
  brief,
  crew,
  mode,
  tall,
  cols,
  rows = 1,
}: {
  brief: FlightBrief
  crew: CrewMate[]
  mode: "names" | "initials" | "list"
  tall: boolean
  cols: number
  /** `list`: how many lines the tile has room for. */
  rows?: number
}) {
  const flightCrew = crew.filter((m) => !m.cabin)
  if (flightCrew.length === 0) return null
  if (mode === "list") return <CrewList brief={brief} crew={flightCrew} rows={rows} narrow={cols < 2.5} narrowest={cols < 2} />
  // A phone's third is ~120px: a chip wants ~150, a short name alone ~70.
  const fits = mode === "names" ? Math.max(1, Math.floor((cols * 120) / 150)) : Math.max(1, Math.floor((cols * 120) / 70) - 1)
  const n = flightCrew.length > fits ? Math.max(1, fits - (mode === "names" ? 0 : 1)) : flightCrew.length
  const shown = flightCrew.slice(0, n)
  const more = flightCrew.length - shown.length
  const role = (r: string) => crewRole(r, brief.authority)
  return (
    <div
      className="-mx-3 -mb-3 mt-1.5 flex min-w-0 shrink-0 items-center gap-3 border-t border-border/60 bg-muted/40 px-3 py-1.5"
      aria-label={mode === "names" ? undefined : `Crew: ${shown.map((m) => shortName(m.name)).join(", ")}`}
    >
      {shown.map((m) => (
        // The name with its seat right after it (the owner, 22 Dec 2026) —
        // no initials badge: two letters "doesn't correlate to anyone".
        <div key={m.personId ?? m.name} className={cn("flex min-w-0 items-baseline gap-1.5 leading-tight", mode === "names" && "flex-1")}>
          {/* The NAME keeps its room; the seat gives way first. */}
          <span className="min-w-0 truncate text-[12px] font-medium text-foreground" data-morph={`crew-name-${crewKey(m)}`}>
            {mode === "names" ? shortName(m.name) : briefName(m.name)}
          </span>
          {/* The role and the history fly into the card's row. */}
          {mode === "names" && (
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
              <span data-morph={`crew-role-${crewKey(m)}`}>{role(m.role)}</span>
              {tall && (
                <>
                  {" · "}
                  <span data-morph={`crew-last-${crewKey(m)}`}>{m.last ? `${m.count}×` : "New"}</span>
                </>
              )}
            </span>
          )}
        </div>
      ))}
      {more > 0 && <span className="shrink-0 text-[11px] font-medium text-muted-foreground">+{more}</span>}
    </div>
  )
}

/**
 * The flight crew a LINE each, one column (the owner, Dec 2026: "each a line
 * one column will do … show how many and last flown with crew"): the
 * name, the seat right after it as the pilot's logbook rules name it, and at
 * the right how often flown together and when last — "New" never before. As
 * many lines as the tile has room for, the last saying "+N more" for the rest.
 */
function CrewList({ brief, crew, rows, narrow = false, narrowest = false }: { brief: FlightBrief; crew: CrewMate[]; rows: number; narrow?: boolean; narrowest?: boolean }) {
  const fit = Math.max(1, rows)
  // Room for ONE line: that line is the first name with "+1" at its end —
  // a lone "+2 more" under an empty band named nobody (Dec 2026 audit).
  const shown = crew.length > fit ? crew.slice(0, Math.max(1, fit - 1)) : crew
  const more = crew.length - shown.length
  const inline = more > 0 && shown.length === fit
  return (
    <div className="-mx-3 -mb-3 mt-1.5 flex min-w-0 shrink-0 flex-col border-t border-border/60 bg-muted/40 px-3 py-1">
      {shown.map((m) => (
        <div key={m.personId ?? m.name} className="flex h-[22px] min-w-0 items-center gap-2 text-[12px] leading-tight">
          <span className="min-w-0 truncate font-medium text-foreground" data-morph={`crew-name-${crewKey(m)}`}>
            {shortName(m.name)}
          </span>
          {/* Narrow, the seat goes (the card says it): the name and how often flown together keep the line. */}
          {!narrow && (
            <span className="shrink-0 text-[11px] text-muted-foreground" data-morph={`crew-role-${crewKey(m)}`}>
              {crewRole(m.role, brief.authority)}
            </span>
          )}
          <span className="ml-auto shrink-0 pl-1 text-[11px] tabular-nums text-muted-foreground" suppressHydrationWarning data-morph={`crew-last-${crewKey(m)}`}>
            {/* Half a phone's row: the count alone, so the name is not cut to "Tan Wei …". */}
            {/* "2× · last 1 Jun": the date was a bare "1 Jun" beside the count,
                which read as cryptic on the closed card (the audit, 21 Dec 2026). */}
            {m.last ? (narrowest ? `${m.count}×` : `${m.count}× · last ${shortDay(shownDay(m.last, brief.display?.useZuluTime ?? true))}`) : "New"}
          </span>
          {inline && m === shown[shown.length - 1] && <span className="shrink-0 text-[11px] font-medium text-muted-foreground">+{more}</span>}
        </div>
      ))}
      {more > 0 && !inline && <p className="h-[22px] text-[11px] font-medium leading-[22px] text-muted-foreground">+{more} more</p>}
    </div>
  )
}
export const CREW_LINE_PX = 22
