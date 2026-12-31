"use client"

/**
 * One place's notes (`/notes`): a tab for each route flown to and from it and
 * one for the airport itself. The same fields a flight's briefing has, so
 * what is written here is there on the day.
 */

import { useFlightDay } from "@/hooks/use-flight-day"
import * as React from "react"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { SegmentedTabs } from "@/components/ui/segmented-tabs"
import { useAirportByIcao } from "@/hooks/data"
import { useBriefingNote } from "@/hooks/data/use-briefings"
import type { NotePlace } from "@/lib/briefing/note-places"
import { formatDay } from "@/lib/utils/date"
import { DEFAULT_HOME_BASE } from "@/lib/utils/roster/days-off"
import { PageTabs, SwipePages, useBriefPage, type PageKey } from "./brief-pages"
import { Frequencies } from "./frequencies"
import { AirportNotesSection } from "./own-notes"
import { EndPage } from "./end-page"
import { useAirportCode } from "@/hooks/use-airport-code"

export function PlaceNotesPanel({ place }: { place: NotePlace }) {
  const name = useAirportByIcao(place.icao)?.name ?? ""
  const codes = useAirportCode()
  const dayOf = useFlightDay()
  // Home base is nobody's way out: its own notes alone.
  const home = DEFAULT_HOME_BASE.includes(place.icao)
  const base = DEFAULT_HOME_BASE[0]
  // Both ways, whatever is written so far.
  const routes = home ? place.routes : [...new Set([...place.routes, `${base}-${place.icao}`, `${place.icao}-${base}`])].slice(0, 4)
  const [tab, setTab] = React.useState(place.kept.length === 1 && place.kept[0] === "Airport" ? place.icao : (routes[0] ?? place.icao))
  return (
    <ReadingPanel
      title={codes.code(place.icao)}
      description={[name, place.next ? `${place.next.flightNumber} on ${formatDay(dayOf(place.next), { weekday: false })}` : ""].filter(Boolean).join(" · ")}
    >
      {routes.length > 0 && (
        <SegmentedTabs tabs={[...routes.map((r) => ({ value: r, label: codes.route(r) })), { value: place.icao, label: "Airport" }]} value={tab} onChange={setTab} dense={routes.length > 2} />
      )}
      {tab === place.icao ? <AirportNotesSection icao={place.icao} title="Airport" /> : <RouteNotes key={tab} route={tab} />}
    </ReadingPanel>
  )
}

const PAGES: PageKey[] = ["departure", "route", "arrival"]

/** A route's notes on the brief's own pages, so what is written here is where it is read on the day. */
function RouteNotes({ route }: { route: string }) {
  const note = useBriefingNote("route", route)
  const [page, setPage] = useBriefPage(`notes:${route}`, "departure", PAGES)
  return (
    <div className="space-y-3">
      <PageTabs pages={PAGES} value={page} onChange={setPage} />
      <SwipePages pages={PAGES} value={page} onChange={setPage}>
        {page !== "route" ? (
          <EndPage key={page} end={page === "arrival" ? "arr" : "dep"} route={route} live={false} airport={false} />
        ) : (
          note !== undefined && <Frequencies note={note} route={route} />
        )}
      </SwipePages>
    </div>
  )
}
