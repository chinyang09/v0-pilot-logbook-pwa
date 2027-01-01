"use client"

/**
 * NOTES — everything the pilot keeps of the routes and airports they fly, in
 * one place, by where it is (`note-places.ts`): where they go next first,
 * then the rest. They were to be reached only through some flight's briefing.
 * A place opens in the detail panel: the way out, the way back, the airport.
 */

import { useFlightDay } from "@/hooks/use-flight-day"
import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import { ChevronRight, NotebookPen } from "lucide-react"
import { PageContainer } from "@/components/page-container"
import { AirportMatches } from "@/components/airport-field"
import { PlaceNotesPanel } from "@/components/briefing/place-notes"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { FormSection } from "@/components/ui/form-section"
import { HeaderSearch } from "@/components/ui/header-search"
import { PageLoading } from "@/components/ui/page-loading"
import { useAirportsByIcao } from "@/hooks/data/use-airports-by-icao"
import { usePlaceNotes } from "@/hooks/data/use-briefings"
import { useFlights } from "@/hooks/data/use-flights"
import { useAirportByIcao } from "@/hooks/data"
import { useDayKey } from "@/hooks/use-day-key"
import { NOTHING_TO_SELECT, useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { useRegisterMainActions } from "@/hooks/use-page-actions"
import { placeName } from "@/lib/airports/place-name"
import { listedPlaces, notePlaces, searchPlaces, type NotePlace } from "@/lib/briefing/note-places"
import { formatDay, utcDayOfKey } from "@/lib/utils/date"
import { isOperatedFlight } from "@/lib/utils/entry-type"
import { DEFAULT_HOME_BASE } from "@/lib/utils/roster/days-off"
import { cn } from "@/lib/utils"
import { useAirportCode } from "@/hooks/use-airport-code"
import { getAirportByIata } from "@/lib/db"
import { SELECTED_ROW } from "@/lib/utils/selected-row"

/** A place looked for by its code that nothing is written about yet. */
const blank = (icao: string): NotePlace => ({ icao, routes: [`${DEFAULT_HOME_BASE[0]}-${icao}`, `${icao}-${DEFAULT_HOME_BASE[0]}`], kept: [], editedAt: 0, next: null, words: "" })

function NotesPage() {
  const notes = usePlaceNotes()
  const { flights, isLoading: flightsLoading } = useFlights()
  const today = utcDayOfKey(useDayKey())
  const { selectedId, setSelectedId, setDetailContent } = useDetailPanel()
  const isDesktop = useIsDesktop()
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState("")

  const places = useMemo(() => {
    const ahead = today ? flights.filter((f) => f.date >= today && !f.inTime && isOperatedFlight(f) && !!f.departureIcao && !!f.arrivalIcao) : []
    return notePlaces(notes ?? [], ahead, DEFAULT_HOME_BASE)
  }, [notes, flights, today])
  const airports = useAirportsByIcao(useMemo(() => places.map((p) => p.icao), [places]))
  // By PLACE, as the page is: "Xi'an", not "Xi'an Xianyang International Airp…". Either finds it.
  const cityOf = useCallback((icao: string) => placeName(icao, airports.get(icao)?.city, airports.get(icao)?.name).replace(/^[A-Z]{4}$/, ""), [airports])
  const { code } = useAirportCode()
  const dayOf = useFlightDay()
  const nameOf = useCallback((icao: string) => `${airports.get(icao)?.iata ?? ""} ${cityOf(icao)} ${airports.get(icao)?.name ?? ""}`, [airports, cityOf])
  const listed = useMemo(() => (today ? listedPlaces(places, today) : places), [places, today])
  const found = useMemo(() => searchPlaces(query.trim() ? places : listed, query, nameOf), [places, listed, query, nameOf])
  // A code nothing is written about, ICAO or IATA: the place to start writing.
  const typed = query.trim().toUpperCase()
  const [byIata, setByIata] = useState<{ iata: string; icao: string } | null>(null)
  useEffect(() => {
    if (!/^[A-Z]{3}$/.test(typed)) return
    let alive = true
    void getAirportByIata(typed).then((a) => alive && a && setByIata({ iata: typed, icao: a.icao }))
    return () => {
      alive = false
    }
  }, [typed])
  const asked = byIata?.iata === typed ? byIata.icao : typed
  const other = useAirportByIcao(/^[A-Z]{4}$/.test(asked) && (asked === typed || found.length === 0) && !places.some((p) => p.icao === asked) ? asked : "")

  const selected = useMemo(() => (selectedId ? (places.find((p) => p.icao === selectedId) ?? (/^[A-Z]{4}$/.test(selectedId) ? blank(selectedId) : null)) : null), [places, selectedId])
  useEffect(() => {
    if (!notes) return
    if (selected) setDetailContent(<PlaceNotesPanel key={selected.icao} place={selected} />)
    else if (isDesktop && listed.length) {
      // Not off the notes alone: the next place flown leads only once the flights are read.
      if (!flightsLoading) setSelectedId(listed[0].icao, { explicit: false })
    } else setDetailContent(listed.length || flightsLoading ? null : NOTHING_TO_SELECT)
  }, [notes, flightsLoading, selected, isDesktop, listed, setDetailContent, setSelectedId])

  const actions = useMemo(
    () => <HeaderSearch isOpen={searching} onToggle={() => setSearching((s) => !s)} value={query} onChange={setQuery} placeholder="Place, runway, frequency…" />,
    [searching, query],
  )
  useRegisterMainActions(actions, true)

  const row = (p: NotePlace, line = "") => (
    <button
      key={p.icao}
      type="button"
      onClick={() => setSelectedId(p.icao)}
      className={cn("row-divider flex w-full items-center gap-3 px-4 py-3 text-left transition-colors", isDesktop && selectedId === p.icao ? SELECTED_ROW : "hover:bg-secondary/50")}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-foreground">
          {code(p.icao, airports.get(p.icao)?.iata)}
          {cityOf(p.icao) ? <span className="font-normal text-muted-foreground"> · {cityOf(p.icao)}</span> : null}
        </span>
        {(line || p.kept.length > 0) && <span className="block truncate text-[13px] text-muted-foreground">{line || p.kept.join(" · ")}</span>}
      </span>
      {p.next && (
        <span className="shrink-0 text-right text-[12px] leading-snug tabular-nums text-muted-foreground">
          <span className="block font-medium text-foreground">{p.next.flightNumber}</span>
          {formatDay(dayOf(p.next), { weekday: false, year: false })}
        </span>
      )}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
  const next = found.filter((f) => f.place.next)
  const rest = found.filter((f) => !f.place.next)
  return (
    <PageContainer flat title="Notes">
      {notes === undefined ? (
        <PageLoading />
      ) : (
        <div className="space-y-6 px-panel pt-3">
          {next.length > 0 && <FormSection title="Coming Up">{next.map((f) => row(f.place, f.line))}</FormSection>}
          {rest.length > 0 && <FormSection title={next.length || query ? "Kept" : undefined}>{rest.map((f) => row(f.place, f.line))}</FormSection>}
          {other && (
            <FormSection title="Start Notes">
              <button type="button" onClick={() => setSelectedId(other.icao)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-secondary/50">
                <NotebookPen className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-foreground">
                  {code(other.icao, other.iata)} <span className="font-normal text-muted-foreground">· {other.name}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </FormSection>
          )}
          {/* No code, and nothing kept by that name: the airports it could be ("Hong Kong", "Bali"). */}
          {found.length === 0 && !other && typed.length > 2 && (
            <FormSection title="Start Notes">
              <div className="pt-3">
                <AirportMatches query={query} onPick={setSelectedId} />
              </div>
            </FormSection>
          )}
          {found.length === 0 && !other && typed.length < 3 && (
            <EmptyState
              icon={NotebookPen}
              title={query ? "Nothing Found" : "No Notes Yet"}
              action={
                query ? undefined : (
                  <Button size="sm" onClick={() => setSearching(true)}>
                    Find an Airport
                  </Button>
                )
              }
            />
          )}
        </div>
      )}
    </PageContainer>
  )
}

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <NotesPage />
    </Suspense>
  )
}
