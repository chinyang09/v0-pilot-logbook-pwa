"use client"

/**
 * DEPARTURE and ARRIVAL — each end of the flight on one page, the way it is
 * briefed to the other seat: the runway and what is flown off or onto it, the
 * weather there at that time, what the NOTAMs take away, and what the pilot
 * keeps about the route's end and the airport (the owner, 24 Dec 2026: "make
 * brief a 10/10"). They were on four pages — F-PLN, Weather, NOTAMs, Airports —
 * with the pilot's own notes under "Look Up".
 *
 * With no brief yet the same page holds the notes alone.
 */

import * as React from "react"
import { ChevronRight } from "lucide-react"
import { FormSection } from "@/components/ui/form-section"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useAirportByIcao } from "@/hooks/data"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import type { RunwayEndOf } from "@/hooks/use-runway-pick"
import { concernText } from "@/lib/briefing/flight-wx"
import { routeRef } from "@/lib/briefing/ids"
import { procedureText } from "@/lib/briefing/procedure"
import { flightClock } from "@/lib/briefing/significant"
import { stationLocal } from "@/lib/utils/station-local"
import { DEFAULT_HOME_BASE } from "@/lib/utils/roster/days-off"
import { formatInstant, offsetHoursFromName, tzOffsetName } from "@/lib/utils/tz-format"
import { cn } from "@/lib/utils"
import type { BriefingRecord } from "@/types/entities/briefing.types"
import { useFlightAnswers, VerdictRow } from "./answers"
import { NotamRow } from "./notam-row"
import { useNotamViews } from "./notam-views"
import { AirportNotesSection } from "./own-notes"
import { Fig, kg } from "./parts"
import { RouteEnd } from "./route-end"
import { useAirportCode } from "@/hooks/use-airport-code"

const nameOf = (end: RunwayEndOf) => (end === "dep" ? "Departure" : "Arrival")

/** The page with no brief: the pilot's notes, for this flight's runway once it is picked. */
export function EndNotes({ end, dep, arr, flightId }: { end: RunwayEndOf; dep: string; arr: string; flightId: string | null }) {
  const { route } = useAirportCode()
  return (
    <div className="space-y-4">
      <RouteEnd end={end} route={routeRef(dep, arr)} flightId={flightId} title={`${nameOf(end)} · ${route(routeRef(dep, arr))}`} />
      <AirportNotesSection icao={end === "dep" ? dep : arr} />
    </div>
  )
}

export function EndSection({ end, record, from, flightId }: { end: RunwayEndOf; record: BriefingRecord; /** The flight whose brief this one is only prepared from ("TR552"): its runway, SID, load and bulletin are named as that one's. */ from?: string; /** The flight this page is about — with a brief borrowed from another, not that one's. */ flightId: string | null }) {
  const b = record.data!
  const prepared = !!from
  const a = useFlightAnswers(b, prepared ? null : record.id)
  const { setSelectedId } = useDetailPanel()
  const { preferences } = usePreferences()
  const clock = React.useCallback((ms: number) => formatInstant(ms, preferences.display), [preferences.display])
  const [now] = React.useState(Date.now)
  const icao = end === "dep" ? b.flight.dep : b.flight.arr
  const airport = useAirportByIcao(icao)
  const views = useNotamViews(record)
  const times = flightClock(b)
  const atMs = times ? (end === "dep" ? times.depMs : times.arrMs) : null
  const local = atMs !== null && airport?.tz ? stationLocal(atMs, { offsetHours: offsetHoursFromName(tzOffsetName(airport.tz, "longOffset", new Date(atMs))), code: icao, home: DEFAULT_HOME_BASE.includes(icao) }, preferences.display) : null
  const verdict = a.verdicts.find((v) => v.role === (end === "dep" ? "departure" : "destination"))
  const picked = a.notams.filter((n) => n.location === icao && n.why === (end === "dep" ? "Departure" : "Destination"))
  const flagged = views.all.filter((v) => v.status === "flagged" && v.notam.location === icao && !picked.some((n) => n.notam.key === v.key))
  const rest = views.all.filter((v) => v.notam.location === icao).length - picked.length - flagged.length
  const weight = end === "dep" ? { label: "TOW", kg: a.plan.towKg, max: Math.min(b.weights.tow.max ?? Infinity, b.rtow?.rtowKg ?? Infinity) } : { label: "LW", kg: a.plan.lwKg, max: b.weights.lw.max ?? Infinity }
  const had = { runway: end === "dep" ? b.route.depRunway : b.route.arrRunway, name: end === "dep" ? procedureText(b.sid, "SID") : procedureText(b.star, "STAR") }
  return (
    <div className="space-y-4">
      <FormSection>
        <div className={cn("grid", prepared ? "grid-cols-2" : "grid-cols-3", "divide-x divide-border/70")}>
          <Fig label={end === "dep" ? "STD" : "STA"} value={atMs !== null ? clock(atMs) : "—"} sub={local?.split(" · ")[0].replace(/ at .*$/, " local")} />
          {prepared ? (
            // Another flight's load says nothing of this one's, and its runway was its own day's.
            <Fig label={`${from} had`} value={had.runway || "—"} sub={had.name} />
          ) : (
            <>
              <Fig label="Runway" value={had.runway || "—"} sub={had.name} />
              <Fig label={weight.label} value={kg(weight.kg)} sub={Number.isFinite(weight.max) ? `max ${kg(weight.max)}` : undefined} />
            </>
          )}
        </div>
      </FormSection>
      <RouteEnd end={end} route={routeRef(b.flight.dep, b.flight.arr)} b={b} flightId={flightId} from={from} title={end === "dep" ? "Taxi and SID" : "STAR, Approach and Taxi"} />
      {verdict && !a.over && (
        <FormSection title="Weather">
          <VerdictRow v={verdict} wx={a.wx} clock={clock} now={now} />
        </FormSection>
      )}
      <FormSection title={prepared ? `NOTAMs · ${from}'s Bulletin` : "NOTAMs"}>
        {picked.map((n) => (
          <NotamRow key={n.key} v={views.of(n.notam)} briefingId={record.id} lead={{ headline: n.headline, why: n.why, severity: n.severity, checkTimes: n.checkTimes }} />
        ))}
        {flagged.map((v) => (
          <NotamRow key={v.key} v={v} briefingId={record.id} />
        ))}
        <button type="button" onClick={() => setSelectedId("notams")} className="flex min-h-11 w-full items-center justify-between gap-3 px-4 text-left text-[13px] text-muted-foreground active:bg-secondary/50">
          {picked.length + flagged.length === 0
            ? prepared
              ? `Nothing in ${from}'s bulletin · yours not in yet`
              : rest > 0
                ? `Nothing for this flight · ${rest} in the bulletin`
                : "None in the bulletin"
            : rest > 0
              ? `${rest} more in ${prepared ? `${from}'s` : "the"} bulletin`
              : "The whole bulletin"}
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
        </button>
      </FormSection>
      <AirportNotesSection icao={icao} title={`${a.codes.short(icao)} · Your Notes`} />
      {end === "arr" && b.alternates.length > 0 && (
        <FormSection title={`If Not ${a.codes.short(icao)}`}>
          {b.alternates.map((x) => {
            const v = a.verdicts.find((y) => y.role === "alternate" && y.icao === x.icao)
            return (
              <button key={x.icao} type="button" onClick={() => setSelectedId("sec")} className="row-divider flex w-full items-center gap-3 px-4 py-2.5 text-left active:bg-secondary/50">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] tabular-nums">
                    <span className="font-semibold text-foreground">
                      {a.codes.short(x.icao)}
                      {x.runway ? `/${x.runway}` : ""}
                    </span>{" "}
                    <span className="text-muted-foreground">{[x.approach, x.minima].filter(Boolean).join(" ")}</span>
                  </span>
                  <span className="block text-[13px] tabular-nums text-muted-foreground">{[x.distNm !== null ? `${x.distNm}nm` : "", x.time ?? "", x.fuelKg !== null ? `${kg(x.fuelKg)}kg` : ""].filter(Boolean).join(" • ")}</span>
                  {v?.concerns.map((c, i) => (
                    <span key={i} className={cn("block text-[13px] font-medium", c.severity === "unsuitable" ? "text-destructive" : "text-status-warning")}>
                      {concernText(c)}
                      {c.severity === "unsuitable" ? ", below minima" : ""}
                    </span>
                  ))}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            )
          })}
        </FormSection>
      )}
    </div>
  )
}
