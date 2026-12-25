"use client"

/**
 * One END of a route — the departure's Taxi and SID, or the arrival's STAR,
 * approach and Taxi — as the pilot keeps it from colleagues, under the SID or
 * STAR the OFP plans.
 *
 * The notes are written by RUNWAY, so the end names the one it is read for:
 * the OFP's, or the one the pilot picks when the ATIS says otherwise, and that
 * runway's lines are lit. What else the pilot knows of the same procedure is
 * put beside it: the OFP's name where the note has another, another route's
 * note where the two differ, and that route's note to start a blank one from.
 */

import * as React from "react"
import { ChevronDown } from "lucide-react"
import { FormSection } from "@/components/ui/form-section"
import { ChoicePicker, type MenuOption } from "@/components/ui/option-menu"
import { useRunwayPick, type RunwayEndOf } from "@/hooks/use-runway-pick"
import { useRunways } from "@/hooks/use-runways"
import { refreshBriefingCaches, useBriefingNote, useRouteNotes } from "@/hooks/data/use-briefings"
import { procedureNamed, procedureText } from "@/lib/briefing/procedure"
import { addForRunway, againstPlan, differsElsewhere, isRunway, noteFromAnotherRoute, noteRunways } from "@/lib/briefing/runway-notes"
import { routeNotesText } from "@/lib/briefing/share-notes"
import type { Briefing } from "@/lib/briefing/types"
import { saveProcedureNote } from "@/lib/db"
import { runwayEnds } from "@/lib/runways/ends"
import { cn } from "@/lib/utils"
import type { ProcedureRow } from "@/types/entities/briefing.types"
import { NoteText } from "./note-text"
import { EditedLine, ShareIconButton, shareNotes } from "./own-notes"
import { useAirportCode } from "@/hooks/use-airport-code"

/** The rows of each end, in the order they are flown. */
export const END_ROWS: Record<RunwayEndOf, { row: ProcedureRow; label: string }[]> = {
  dep: [
    { row: "taxiOut", label: "Taxi" },
    { row: "sid", label: "SID" },
  ],
  arr: [
    { row: "star", label: "STAR" },
    { row: "app", label: "APP" },
    { row: "taxiIn", label: "Taxi" },
  ],
}

/** The runway the OFP plans at this end, unless the brief is only another flight's to prepare from. */
export const plannedRunway = (b: Briefing | null, end: RunwayEndOf, prepared: boolean) => (b && !prepared ? (end === "dep" ? b.route.depRunway : b.route.arrRunway) || null : null)

export function RouteEnd({
  end,
  route,
  b = null,
  flightId = null,
  from,
  title,
}: {
  end: RunwayEndOf
  /** "WSSS-ZGHA" */
  route: string
  b?: Briefing | null
  /** The flight's briefing id, which keeps the runway picked; null — picked for as long as it is looked at. */
  flightId?: string | null
  /** `b` is another flight's ("TR552"), dressed as this one's: its SID or STAR is said to be that flight's. */
  from?: string
  title?: string
}) {
  const note = useBriefingNote("route", route)
  const codes = useAirportCode()
  const [kept, keep] = useRunwayPick(flightId, end)
  const [looked, look] = React.useState<string | null>(null)
  const pick = flightId ? kept : looked
  const setPick = flightId ? keep : look
  const planned = plannedRunway(b, end, !!from)
  const runway = pick ?? planned
  const rows = END_ROWS[end]
  const airport = route.split("-")[end === "dep" ? 0 : 1]
  const noted = noteRunways(rows.map(({ row }) => note?.procedures?.[row]?.sector))
  const save = (row: ProcedureRow, side: "plan" | "sector", text: string) => void saveProcedureNote(route, row, side, text).then(refreshBriefingCaches)
  const named = end === "dep" ? "sid" : "star"
  const elsewhere = useRouteNotes(note !== undefined)
  // How the pilot writes this airport's runways ("02", never "02L"), off the notes for its other routes.
  const sameEnd = elsewhere.filter((n) => n.ref !== route && n.ref.split("-")[end === "dep" ? 0 : 1] === airport).map((n) => n.procedures?.[named]?.sector ?? "")
  const ends = runwayEnds(useRunways([airport], true)[airport])
  // The runways to choose from: those the notes are written for, and the OFP's.
  const options: MenuOption<string>[] = [
    ...(planned ? [{ value: planned, label: planned, hint: "The OFP's" }] : [{ value: "", label: flightId ? "Not known yet" : "Every runway" }]),
    // "02" in a note is the OFP's 02L already.
    ...noted.filter((r) => !planned || !isRunway(r, planned)).map((r) => ({ value: r, label: r })),
    ...(pick && pick !== planned && !noted.includes(pick) ? [{ value: pick, label: pick }] : []),
  ]
  return (
    <FormSection
      title={title ?? "Procedures"}
      action={
        options.length > 1 ? (
          <ChoicePicker
            label={`${end === "dep" ? "Departure" : "Arrival"} runway`}
            value={runway ?? ""}
            options={options}
            onValueChange={(v) => setPick(v === "" || v === planned ? null : v)}
            className="relative -my-1 -mr-2 flex h-7 items-center gap-1 rounded-full bg-[var(--control)] px-2.5 text-[12px] font-semibold normal-case tracking-normal tabular-nums text-foreground after:absolute after:-inset-1 after:content-['']"
          >
            {runway ? `RWY ${runway}` : "Runway"}
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
          </ChoicePicker>
        ) : runway ? (
          <span className="text-[12px] font-semibold normal-case tracking-normal tabular-nums text-foreground">RWY {runway}</span>
        ) : undefined
      }
    >
      {rows.map(({ row, label }) => {
        const text = note?.procedures?.[row]?.sector ?? ""
        const typedPlan = note?.procedures?.[row]?.plan ?? ""
        const name = row === "sid" ? procedureNamed(b?.sid) : row === "star" ? procedureNamed(b?.star) : undefined
        const shown = row === "sid" ? procedureText(b?.sid, "SID") : row === "star" ? procedureText(b?.star, "STAR", true) : undefined
        const plan = planned && runway === planned ? againstPlan(text, planned, name) : null
        // Another of the pilot's notes has this procedure differently: said until the OFP has settled which is right.
        const differs = row === named && !plan ? differsElsewhere(elsewhere, route, named, text) : null
        const other = row === named && !text ? noteFromAnotherRoute(elsewhere, route, named, name) : null
        // The runway the OFP plans, where the note has the others only: its own line, a tap away.
        const add = row === named && planned && !other ? addForRunway(text, planned, name, sameEnd) : null
        return (
          <div key={row} className="row-divider px-4 py-3">
            <p className="mb-1 flex items-baseline justify-between gap-3">
              <span className="text-[12px] font-semibold text-muted-foreground">{label}</span>
              {shown && (
                <span className={cn("text-[12px] tabular-nums", plan === "differs" ? "font-semibold text-status-warning" : "text-muted-foreground")}>
                  {from ?? "OFP"} {plan === "differs" ? "has " : ""}
                  <span className={cn(plan !== "differs" && "font-semibold text-foreground")}>{shown}</span>
                </span>
              )}
            </p>
            <NoteText label={`${label} note`} value={text} placeholder="Add" onCommit={(t) => save(row, "sector", t)} runway={runway} runways={{ ends, others: rows.map((r) => note?.procedures?.[r.row]?.sector) }} />
            {typedPlan && <NoteText label={`${label} OFP note`} value={typedPlan} onCommit={(t) => save(row, "plan", t)} className="mt-1 text-muted-foreground" />}
            {other && (
              <button type="button" onClick={() => save(row, "sector", other.text)} className="control-surface mt-1.5 flex min-h-9 max-w-full flex-col items-start rounded-[18px] px-3 py-1.5 text-left">
                <span className="text-[12px] font-semibold text-foreground">Use {codes.route(other.route)}&apos;s</span>
                <span className="whitespace-pre-line text-[12px] leading-snug text-muted-foreground">{other.text}</span>
              </button>
            )}
            {add && (
              <button type="button" onClick={() => save(row, "sector", add.text)} className="control-surface mt-1.5 inline-flex min-h-9 items-center rounded-full px-3 text-[12px] font-semibold tabular-nums text-foreground">
                Add {add.line}
              </button>
            )}
            {differs && (
              <p className="mt-1 text-[12px] font-medium text-status-warning">
                {codes.route(differs.route)} has {differs.runways.map((r) => `${r.runway}: ${r.designator}`).join(", ")}
              </p>
            )}
          </div>
        )
      })}
      {routeNotesText(route, note) && (
        <div className="flex min-h-11 items-center justify-between gap-3 px-4">
          <EditedLine note={note} texts={rows.flatMap((r) => [note?.procedures?.[r.row]?.sector ?? "", note?.procedures?.[r.row]?.plan ?? ""])} className="py-2.5" />
          <span className="ml-auto">
            <ShareIconButton label={`Share your ${codes.route(route)} notes as text`} onClick={() => void shareNotes(routeNotesText(route, note, codes))} />
          </span>
        </div>
      )}
    </FormSection>
  )
}
