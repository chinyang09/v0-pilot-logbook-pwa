"use client"

/**
 * What the pilot has KEPT about an airport, on the airport card (the audit, 25
 * Dec 2026): the route's own STAR, approach and taxi for the leg that lands
 * there, taxi and SID for the leg that leaves, each read for ONE runway — and
 * the airport's company and community notes a tap under them. They were in
 * the brief alone, three taps and a page away from the runway in use that
 * says which of their lines is the flight's.
 *
 * The runway is the one the pilot picked for the flight, else the one the
 * traffic is using, else the OFP's, else the wind's — and which of those it
 * is is said. A note that names runways but not this one is shown whole:
 * nothing is guessed. The airport's notes are WRITTEN here too: what is worth
 * noting is learnt on the day, and the page to write it on was elsewhere.
 */

import * as React from "react"
import { ChevronDown, PlaneLanding, PlaneTakeoff } from "lucide-react"
import { Disclosure } from "@/components/ui/disclosure"
import { EditedLine } from "@/components/briefing/own-notes"
import { NoteText } from "@/components/briefing/note-text"
import { refreshBriefingCaches } from "@/hooks/data/use-briefings"
import { saveBriefingNote } from "@/lib/db"
import { useRunwayPick, type RunwayEndOf } from "@/hooks/use-runway-pick"
import { flightBriefingId, noteId, routeRef } from "@/lib/briefing/ids"
import { noteForRunway, staleProcedure } from "@/lib/briefing/runway-notes"
import { isOperatedFlight } from "@/lib/utils/entry-type"
import { cn } from "@/lib/utils"
import type { FlightLog } from "@/types/entities/flight.types"
import type { ProcedureRow } from "@/types/entities/briefing.types"
import type { FlightBrief } from "./model"
import type { AirportRunwayState } from "./runway-state"

const ROWS: Record<RunwayEndOf, [ProcedureRow, string][]> = {
  arr: [["star", "STAR"], ["app", "APP"], ["taxiIn", "Taxi"]],
  dep: [["taxiOut", "Taxi"], ["sid", "SID"]],
}

const NOTE_FIELDS = [
  ["company", "Company", "Add"],
  ["community", "Community", "Add"],
] as const

/** The next landing and the next departure here still to come, in the order they come. */
export function endsHere(legs: readonly FlightLog[], icao: string): { leg: FlightLog; index: number; end: RunwayEndOf }[] {
  const out: { leg: FlightLog; index: number; end: RunwayEndOf }[] = []
  legs.forEach((leg, index) => {
    if (!isOperatedFlight(leg)) return
    if (leg.departureIcao === icao && !leg.outTime && !out.some((e) => e.end === "dep")) out.push({ leg, index, end: "dep" })
    if (leg.arrivalIcao === icao && !leg.inTime && !out.some((e) => e.end === "arr")) out.push({ leg, index, end: "arr" })
  })
  return out
}

export function AirportCardNotes({ brief, icao, rwy }: { brief: FlightBrief; icao: string; rwy: AirportRunwayState }) {
  const own = brief.notes?.get(noteId("airport", icao))
  const kept = NOTE_FIELDS.filter(([field]) => own?.[field]?.trim())
  const ends = endsHere(brief.duty.legs, icao).filter(({ leg, end }) => {
    const p = brief.notes?.get(noteId("route", routeRef(leg.departureIcao, leg.arrivalIcao)))?.procedures
    return ROWS[end].some(([row]) => p?.[row]?.sector?.trim())
  })
  const [open, setOpen] = React.useState(false)
  return (
    <div className="mt-2.5 space-y-2.5 border-t border-border/70 pt-2.5">
      {ends.map((e) => (
        <EndNotes key={`${e.leg.id}:${e.end}`} brief={brief} {...e} rwy={rwy} />
      ))}
      <div>
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="relative flex w-full items-center justify-between gap-2 text-left after:absolute after:-inset-y-2 after:inset-x-0 after:content-['']">
          <span className="text-[13px] font-medium text-foreground">Your Notes</span>
          <span className="flex items-center gap-1 text-[12px] text-muted-foreground">
            {kept.length ? kept.map(([, l]) => l).join(" · ") : "Add"}
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-150", open && "rotate-180")} aria-hidden />
          </span>
        </button>
        <Disclosure open={open}>
          {open && (
            <div className="space-y-2 pt-2">
              {NOTE_FIELDS.map(([field, label, prompt]) => (
                <div key={`${icao}:${field}`}>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
                  <NoteText
                    label={`${brief.code(icao)} ${label.toLowerCase()} notes`}
                    value={own?.[field] ?? ""}
                    placeholder={prompt}
                    className="text-[13px]"
                    onCommit={(t) => void saveBriefingNote("airport", icao, { [field]: t }).then(refreshBriefingCaches)}
                  />
                </div>
              ))}
              <EditedLine note={own} texts={[own?.company ?? "", own?.community ?? ""]} />
            </div>
          )}
        </Disclosure>
      </div>
    </div>
  )
}

function EndNotes({ brief, leg, index, end, rwy }: { brief: FlightBrief; leg: FlightLog; index: number; end: RunwayEndOf; rwy: AirportRunwayState }) {
  const [pick] = useRunwayPick(leg.flightNumber ? flightBriefingId(leg) : null, end)
  const plan = brief.plannedRoutes?.[index]
  const planned = (end === "arr" ? plan?.arrRunway : plan?.depRunway) || null
  const inUse = (end === "arr" ? rwy.landing : rwy.departing)?.ident ?? null
  // "23/24" is no one runway: the note is read whole.
  const wind = rwy.favoured && !rwy.favoured.ident.includes("/") ? rwy.favoured.ident : null
  const [runway, why] = pick ? [pick, "your pick"] : inUse ? [inUse, "in use"] : planned ? [planned, "OFP"] : wind ? [wind, "by wind"] : [null, null]
  const procedures = brief.notes?.get(noteId("route", routeRef(leg.departureIcao, leg.arrivalIcao)))?.procedures
  const Glyph = end === "arr" ? PlaneLanding : PlaneTakeoff
  return (
    <div data-selectable>
      <p className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
        <Glyph className={cn("h-3.5 w-3.5 shrink-0", end === "arr" ? "text-primary" : "text-foreground")} aria-label={end === "arr" ? "Landing" : "Departing"} />
        <span>{leg.flightNumber}</span>
        {runway && (
          <span className="ml-auto text-[12px] tabular-nums text-muted-foreground">
            <span className="font-semibold text-foreground">{runway}</span> {why}
          </span>
        )}
      </p>
      <div className="mt-1 space-y-1">
        {ROWS[end].map(([row, label]) => {
          const text = procedures?.[row]?.sector?.trim()
          if (!text) return null
          const read = runway ? noteForRunway(text, runway) : null
          const name = row === "sid" ? plan?.sid : row === "star" ? plan?.star : undefined
          const stale = planned && runway === planned ? staleProcedure(text, planned, name) : null
          return (
            <div key={row} className="flex items-baseline gap-2 text-[13px] leading-snug">
              <span className="w-9 shrink-0 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
              <span className="min-w-0 flex-1 whitespace-pre-line break-words text-foreground">
                {read ?? text}
                {stale && <span className="font-medium text-status-warning"> OFP has {stale}</span>}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
