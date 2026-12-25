"use client"

/**
 * A flight's briefing (`/briefing?id=brief:438:2026-11-22:WSSS`) — opened by
 * swiping the flight's card right in the logbook, or straight after its PDF
 * is imported.
 *
 * Main / detail, as Settings: the main panel lists the briefing's sections in
 * the order the aeroplane is prepared (DIFSRIP — `BRIEFING_SECTIONS`), each
 * with a line of what it holds; a section opens in the detail panel, beside
 * the list on a tablet and over it on a phone. It was one page scrolled
 * top to bottom (the owner, Nov 2026: "scrolling of the briefing should be
 * like the other pages").
 *
 * A flight with NO brief yet is PREPARED from an earlier one (`prep.ts`; the
 * owner, Dec 2026: "reference the last flown flight to the same destination
 * … so preparation could start early and only 'top up' with changes when
 * actual latest is uploaded"): the last brief on the same route, or one the
 * pilot picks — another flight's PDF imported for it included — gives the
 * route, procedures, alternates, NOTAMs still valid, INTAMs and airports.
 * Init A, Init B and Perf wait for this flight's own brief (its aeroplane and
 * load). Once that is in, a Changes row says what differs from the brief it
 * was prepared from.
 *
 * The duty's other sectors are one tap away (`SectorSwitch`; the owner, Dec
 * 2026: flights "are usually turnaround"): over the section list, and over
 * the open section on a phone. Switching keeps the section open — the return
 * leg's NOTAMs from the outbound's — and REPLACES the page's entry, so Back
 * still goes where it went (the Flight Deck, the logbook).
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Building2, Check, ChevronRight, CloudSun, FileDiff, FileText, FileUp, Fuel, History, MapPinned, Plane, PlaneLanding, PlaneTakeoff, ScrollText } from "lucide-react"
import { PageContainer } from "@/components/page-container"
import { HeaderIconButton } from "@/components/ui/header-controls"
import { useRegisterHeaderBack } from "@/lib/layout/header-chrome"
import { useRegisterMainActions } from "@/hooks/use-page-actions"
import { PageLoading } from "@/components/ui/page-loading"
import { EmptyState } from "@/components/ui/empty-state"
import { Button } from "@/components/ui/button"
import { FormSection } from "@/components/ui/form-section"
import {
  ANSWER_KEYS,
  BRIEFING_SECTIONS,
  END_KEYS,
  BriefingSectionPanel,
  FlightAircraftPanel,
  FlightAirportsPanel,
  PREP_KEYS,
  READ_KEYS,
  RouteNotesPanel,
  SectorSwitch,
  type BriefingSector,
  groundTempOf,
  sectionSummary,
  concernTone,
  useAlternateConcerns,
  type BriefingSectionKey,
} from "@/components/briefing/briefing-view"
import {
  aircraftAnswerLine,
  endAnswerLine,
  fuelAnswerLine,
  notamAnswerLine,
  toneClass,
  useAircraftAnswer,
  useFlightAnswers,
  weatherAnswerLine,
  type AircraftQuestion,
  type Answer,
} from "@/components/briefing/answers"
import { END_ROWS } from "@/components/briefing/route-end"
import { useRunwayPick } from "@/hooks/use-runway-pick"
import { isFlownFlight } from "@/lib/utils/flight-calculations"
import { warmUpRuleOf } from "@/lib/briefing/warm-up"
import { flightClock } from "@/lib/briefing/significant"
import type { Briefing } from "@/lib/briefing/types"
import type { BriefingRecord } from "@/types/entities/briefing.types"
import { briefingChanges, changesSummary, latestOnRoute, prepBriefing, type PrepFlight } from "@/lib/briefing/prep"
import { refreshBriefingCaches, useBriefing, useBriefingNote, useNotamRegister, useRouteBriefings, useStartingPick } from "@/hooks/data/use-briefings"
import { briefingNumberChanges, confirmAircraftChanges, confirmNumberChanges } from "@/lib/briefing/apply-aircraft"
import { flightsOfBrief, otherNumber } from "@/lib/briefing/leg-brief"
import { OfpNumberNote } from "@/components/ofp-number-note"
import { importBriefingFile } from "@/lib/briefing/import"
import { aircraftChange, importMessage, revisionSummary } from "@/lib/briefing/revision"
import { groupNotams, notamCounts, readByMs } from "@/lib/briefing/notams"
import { warmPdfReader } from "@/lib/utils/pdf-reader"
import { showToast } from "@/lib/utils/undo-toast"
import { appAlert } from "@/lib/utils/app-alert"
import { formatDay, formatDayAt } from "@/lib/utils/date"
import { formatInstant } from "@/lib/utils/tz-format"
import { scheduledInMs, scheduledOutMs } from "@/lib/utils/flight-day"
import { usePreferences } from "@/components/providers/preferences-provider"
import { flightBriefingId, routeRef } from "@/lib/briefing/ids"
import { useFlights } from "@/hooks/data/use-flights"
import { dutySectorsOf } from "@/lib/utils/dashboard/duty-flights"
import { refreshAllData } from "@/hooks/data/use-db"
import type { FlightLog } from "@/types/entities/flight.types"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { goBackToDeck, useDeckReturn } from "@/hooks/use-deck-return"
import { cn } from "@/lib/utils"
import { useAirportCode } from "@/hooks/use-airport-code"
import type { AirportCodes } from "@/lib/airports/airport-codes"

const ICONS: Partial<Record<BriefingSectionKey, React.ComponentType<{ className?: string }>>> = {
  aircraft: Plane,
  fuel: Fuel,
  notams: ScrollText,
  intams: FileText,
  airports: Building2,
  weather: CloudSun,
  departure: PlaneTakeoff,
  arrival: PlaneLanding,
  changes: History,
  revision: FileDiff,
}

const isSection = (s: string | null): s is BriefingSectionKey => !!s && BRIEFING_SECTIONS.some((x) => x.key === s)

/**
 * The logbook's flight a briefing id is about (`brief:<digits>:<date>:<dep>`)
 * — for a flight with NO briefing imported, whose airports and their notes
 * are still the pilot's to read and write.
 */
function flightOfBriefingId(id: string | null, flights: readonly FlightLog[]): FlightLog | null {
  if (!id?.startsWith("brief:")) return null
  return flights.find((f) => !!f.flightNumber && !!f.departureIcao && flightBriefingId(f) === id) ?? null
}

/** The date a briefing id carries (`brief:<digits>:<date>:<dep>`). */
const dateOfBriefingId = (id: string | null) => id?.split(":")[2] ?? ""

/**
 * The sectors of the duty `self` is in, each by its briefing id — a sector
 * with no brief yet opens as one to prepare. Under two, none: nothing to
 * switch to. On a turnaround each segment names its route; a longer day
 * names only where each goes, so four still fit a phone.
 */
function sectorsOf(self: FlightLog | null, flights: readonly FlightLog[], short: AirportCodes["short"]): BriefingSector[] {
  if (!self) return []
  const legs = dutySectorsOf(flights, self)
  const seen = new Set<string>()
  const out: BriefingSector[] = []
  for (const f of legs) {
    const id = flightBriefingId(f)
    if (seen.has(id)) continue
    seen.add(id)
    const to = short(f.arrivalIcao, f.arrivalIata) || "?"
    out.push({ id, label: legs.length > 2 ? `${f.flightNumber} ${to}` : `${f.flightNumber} ${short(f.departureIcao, f.departureIata)}–${to}` })
  }
  return out.length > 1 ? out : []
}

/** What to show in place of a section this sector cannot: a page of the MCDU waits for the brief, so its route; an answer or a read one, its airports. */
function nearestSection(want: BriefingSectionKey, available: readonly BriefingSectionKey[]): BriefingSectionKey | null {
  if (available.includes(want)) return want
  const near: BriefingSectionKey = [...ANSWER_KEYS, ...READ_KEYS].includes(want) ? "arrival" : "fpln"
  return available.includes(near) ? near : (available[0] ?? null)
}

/** A starting point as the page names it ("TR438 · 22 Nov"). */
const briefName = (r: Pick<BriefingRecord, "flightNumber" | "date">) => `${r.flightNumber} · ${formatDay(r.date, { weekday: false })}`

function BriefingPage() {
  const router = useRouter()
  const params = useSearchParams()
  const id = params.get("id")
  const { briefing, isLoading } = useBriefing(id)
  const { flights, isLoading: flightsLoading } = useFlights()
  // The logbook's flight this page is about — with no briefing, it is the
  // page: its airports' notes are the pilot's.
  // A brief no flight answers to by number is its LEG's (TR553's, on the
  // logbook's TR533), and the page is that flight's.
  const self = useMemo(() => flightOfBriefingId(id, flights) ?? (briefing ? (flightsOfBrief(briefing, flights)[0] ?? null) : null), [id, flights, briefing])
  const flight = briefing === null ? self : null
  const register = useNotamRegister()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const { selectedId, setSelectedId, setDetailContent, selectionExplicit } = useDetailPanel()
  const isDesktop = useIsDesktop()
  const { display } = usePreferences().preferences
  const codes = useAirportCode()

  // The duty's sectors. A switch rewrites `id` in place — the History API, as
  // the detail panel writes `?selected=`, so it needs no server round trip
  // and keeps the open section — and adds no entry.
  const sectors = useMemo(() => sectorsOf(self, flights, codes.short), [self, flights, codes])
  const switchSector = useCallback(
    (next: string) => {
      if (next === id) return
      const q = new URLSearchParams(window.location.search)
      q.set("id", next)
      window.history.replaceState(null, "", `${window.location.pathname}?${q.toString()}`)
    },
    [id],
  )
  const sectorSwitch = useMemo(
    () => (id && sectors.length ? <SectorSwitch sectors={sectors} value={self ? flightBriefingId(self) : id} onChange={switchSector} /> : null),
    [id, self, sectors, switchSector],
  )
  // Over the open section on a phone only: on a tablet the list beside it carries the switch.
  const detailSwitch = isDesktop ? null : sectorSwitch

  // The brief this flight is prepared from (no brief yet), or topped up
  // from (its brief in): the pilot's pick, else the last one on the route.
  const dep = briefing?.dep ?? flight?.departureIcao ?? null
  const arr = briefing?.arr ?? flight?.arrivalIcao ?? null
  const routeBriefings = useRouteBriefings(dep, arr)
  const [pick, setPick] = useStartingPick(id)
  // A pick on ANOTHER route (a PDF imported for it) is read by id.
  const offRoute = pick && pick !== "none" && routeBriefings && !routeBriefings.some((r) => r.id === pick) ? pick : null
  const { briefing: offRouteRecord } = useBriefing(offRoute)
  const latest = useMemo(
    () => (id && dep && arr && routeBriefings ? latestOnRoute(routeBriefings, { id, date: briefing?.date ?? dateOfBriefingId(id), dep, arr }) : null),
    [id, dep, arr, routeBriefings, briefing?.date],
  )
  // A flight already flown has nothing to prepare for: with no brief kept, the
  // page is what the pilot wrote for its route and airports. It offered last
  // month's flight an earlier brief to "prepare" from.
  const flown = !!flight && isFlownFlight(flight)
  const startingPoint: BriefingRecord | null = useMemo(() => {
    if (!id || pick === "none" || flown) return null
    const picked = pick ? (routeBriefings?.find((r) => r.id === pick) ?? (offRoute ? offRouteRecord : null)) : null
    if (picked?.data && picked.id !== id) return picked
    return latest?.data ? latest : null
  }, [id, pick, flown, routeBriefings, offRoute, offRouteRecord, latest])
  // The starting point dressed as THIS flight's (its date, schedule, aeroplane; NOTAMs still valid).
  const prepRecord: BriefingRecord | null = useMemo(() => {
    if (!flight || !startingPoint?.data || !flight.departureIcao || !flight.arrivalIcao) return null
    const f: PrepFlight = {
      flightNumber: flight.flightNumber,
      date: dateOfBriefingId(id) || flight.date,
      dep: flight.departureIcao,
      arr: flight.arrivalIcao,
      scheduledOut: flight.scheduledOut ?? "",
      scheduledIn: flight.scheduledIn ?? "",
      aircraftReg: flight.aircraftReg ?? "",
      aircraftType: flight.aircraftType ?? "",
    }
    return { ...startingPoint, data: prepBriefing(startingPoint.data, f) }
  }, [flight, startingPoint, id])
  const fromLabel = startingPoint ? briefName(startingPoint) : ""

  // Its PDF may be read where there is no signal.
  useEffect(warmPdfReader, [])

  const onFile = async (file: File | undefined, asStart = false) => {
    if (!file) return
    setBusy(true)
    try {
      const result = await importBriefingFile(file)
      const { record, aircraft, aircraftChanges } = result
      await refreshBriefingCaches()
      // A flight logged on another aeroplane than its OFP: asked, never written unasked.
      const changed = await confirmAircraftChanges(aircraftChanges)
      const numbers = asStart ? [] : await briefingNumberChanges(record)
      const renumbered = await confirmNumberChanges(numbers)
      if (changed || aircraft || renumbered) void refreshAllData()
      await refreshBriefingCaches()
      // The leg on this page, under another number: it is this flight's brief.
      const here = record.id === id || (!!self && !renumbered && numbers.some((n) => n.flightId === self.id))
      // Another flight's brief, to prepare this one from: kept as that
      // flight's, and this page stays on this flight.
      if (asStart && record.id !== id) {
        setPick(record.id)
        showToast(`${record.flightNumber} ${codes.route(routeRef(record.dep, record.arr))} · ${formatDay(record.date, { weekday: false })} saved · preparing from it`)
        return
      }
      showToast(codes.text(importMessage(result)))
      // A new plan over this one: beside the list, straight to what it changed.
      if (result.kind === "revised" && isDesktop && here) setSelectedId("revision", { explicit: false })
      if (!here) router.replace(`/briefing?id=${encodeURIComponent(record.id)}`, { scroll: false })
    } catch (e) {
      void appAlert({ title: "Briefing Not Imported", message: e instanceof Error ? e.message : "This PDF could not be read as a briefing package." })
    } finally {
      setBusy(false)
    }
  }

  const asStart = useRef(false)
  const pickFile = useCallback(() => {
    asStart.current = false
    input.current?.click()
  }, [])
  const pickStart = useCallback(() => {
    asStart.current = true
    input.current?.click()
  }, [])
  // The page's own Back is the ONLY one (the shell's stands down here,
  // `OWN_BACK_PATHS`); sent from the Flight Deck it goes back to the deck.
  const fromDeck = useDeckReturn() === "/briefing"
  useRegisterHeaderBack(
    { label: fromDeck ? "Back to Flight Deck" : "Back", onBack: () => (fromDeck ? goBackToDeck(router) : router.back()) },
    true,
  )
  const actions = useMemo(
    () => (
      <HeaderIconButton ariaLabel="Import a briefing PDF" disabled={busy} onClick={pickFile}>
        <FileUp />
      </HeaderIconButton>
    ),
    [busy, pickFile],
  )
  useRegisterMainActions(actions, true)

  const b = briefing?.data
  // Which aeroplane, off the logbook and the OFP, and the sector flown before
  // it: on a turnaround the aeroplane is the one the pilot brings in.
  const aircraft = useMemo<AircraftQuestion>(() => {
    const legs = self ? dutySectorsOf(flights, self) : []
    const at = self ? legs.indexOf(self) : -1
    return {
      flight: self,
      before: at > 0 ? legs[at - 1] : null,
      ofpRegistration: b?.flight.registration ?? "",
      ofpType: b?.flight.aircraftType ?? "",
      dep: b?.flight.dep ?? self?.departureIcao ?? "",
      offMs: b ? (flightClock(b)?.depMs ?? null) : self ? scheduledOutMs(self) : null,
    }
  }, [self, flights, b])
  const counts = useMemo(() => (b && briefing ? notamCounts(groupNotams(b.notams.items, register, briefing.id)) : undefined), [b, briefing, register])
  const prepCounts = useMemo(
    () => (prepRecord?.data ? notamCounts(groupNotams(prepRecord.data.notams.items, register, prepRecord.id, readByMs(prepRecord))) : undefined),
    [prepRecord, register],
  )
  // The top up: what this flight's brief says differently from the one before it.
  const changes = useMemo(() => (b && startingPoint?.data ? briefingChanges(startingPoint.data, b) : null), [b, startingPoint])

  // Still reading — the page, or the sector just switched to.
  const loading = isLoading || briefing === undefined || (briefing === null && !!id && flightsLoading) || (!!flight && routeBriefings === undefined)

  // The detail panel follows the selection, as Settings' does.
  useEffect(() => {
    // The open section stays as it is until the sector switched to is read.
    if (loading) return
    // What this sector can show, how, and what opens when nothing is chosen.
    let available: BriefingSectionKey[] = []
    let first: BriefingSectionKey | null = null
    let panel: (key: BriefingSectionKey) => ReactNode = () => null
    if (briefing && b) {
      available = BRIEFING_SECTIONS.map((s) => s.key).filter((k) => (k === "changes" ? !!startingPoint : k !== "revision" || !!b.revision))
      // A plan that replaced another opens on what it changed.
      first = b.revision?.changes.length ? "revision" : "aircraft"
      panel = (key) =>
        key === "changes" ? (
          <BriefingSectionPanel record={briefing} section="changes" aircraft={aircraft} changesFrom={startingPoint} sectors={detailSwitch} />
        ) : (
          <BriefingSectionPanel record={briefing} section={key} aircraft={aircraft} sectors={detailSwitch} />
        )
    } else if (!briefing && flight && flight.departureIcao && flight.arrivalIcao) {
      if (prepRecord) {
        // Prepared from an earlier brief: what carries over, as this flight's.
        available = [...PREP_ANSWERS, ...END_KEYS, ...PREP_KEYS, ...READ_KEYS]
        first = "aircraft"
        panel = (key) => <BriefingSectionPanel record={prepRecord} section={key} aircraft={aircraft} from={fromLabel} flightId={id} sectors={detailSwitch} />
      } else {
        // Nothing to start from: the route's and the airports' own notes, the pilot's to write.
        const dep = flight.departureIcao
        const arr = flight.arrivalIcao
        const description = `${flight.flightNumber} ${codes.route(routeRef(dep, arr))} · ${formatDay(flight.date, { weekday: false })}`
        available = ["aircraft", ...END_KEYS, "fpln", "airports"]
        first = "aircraft"
        panel = (key) =>
          key === "airports" ? (
            <FlightAirportsPanel dep={dep} arr={arr} description={description} sectors={detailSwitch} />
          ) : key === "aircraft" ? (
            <FlightAircraftPanel aircraft={aircraft} description={description} sectors={detailSwitch} />
          ) : (
            <RouteNotesPanel section={key as "fpln" | "departure" | "arrival"} dep={dep} arr={arr} description={description} sectors={detailSwitch} flightId={id} />
          )
      }
    }
    const want = isSection(selectedId) ? selectedId : null
    if (want && available.includes(want)) setDetailContent(panel(want))
    else if (want && available.length) {
      // A section this sector has not got — the outbound's Init A open when
      // the return leg has no brief yet: the nearest one it has, still open.
      setSelectedId(nearestSection(want, available), { explicit: selectionExplicit })
    }
    // explicit:false — a programmatic default must not open the phone's overlay.
    else if (isDesktop && first) setSelectedId(first, { explicit: false })
    else setDetailContent(null)
  }, [id, loading, briefing, b, flight, prepRecord, fromLabel, startingPoint, selectedId, selectionExplicit, isDesktop, detailSwitch, aircraft, codes, setDetailContent, setSelectedId])

  // With the sector tabs up, each tab names its flight, so the title only
  // repeated the chosen one ("TR308 WSSS–WIII" twice — the audit, 21 Dec 2026).
  const title = sectors.length > 1
    ? "Briefing"
    : b
    ? `${b.flight.number} ${codes.route(routeRef(b.flight.dep, b.flight.arr))}`
    : flight?.departureIcao && flight.arrivalIcao
      ? `${flight.flightNumber} ${codes.route(routeRef(flight.departureIcao, flight.arrivalIcao))}`
      : "Briefing"
  // Its day and its times on the pilot's one clock: an evening off in UTC is the next morning's at Changi.
  const when = (t: { depMs: number | null; arrMs: number | null } | null, date: string) =>
    t?.depMs != null && t.arrMs != null
      ? [formatDayAt(t.depMs, display.useZuluTime ? "UTC" : undefined), `${formatInstant(t.depMs, display)}–${formatInstant(t.arrMs, display)}`]
      : [formatDay(date)]
  return (
    <PageContainer title={title}>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          void onFile(e.target.files?.[0], asStart.current)
          e.target.value = ""
        }}
      />
      {loading ? (
        <>
          {/* The switch holds still while the sector it moved to is read. */}
          {sectorSwitch && <div className="px-panel pt-4">{sectorSwitch}</div>}
          <PageLoading />
        </>
      ) : briefing && b ? (
        <div className="space-y-4 px-panel pt-4">
          {sectorSwitch}
          <FlightLine
            parts={[
              ...when(flightClock(b), b.flight.date),
              `OFP ${b.flight.ofpVersion}`,
            ]}
          />
          {self && otherNumber(self, briefing) && (
            <FormSection>
              <OfpNumberNote
                logged={self.flightNumber}
                ofp={briefing.flightNumber}
                locked={self.isLocked}
                onUse={() => briefingNumberChanges(briefing).then(confirmNumberChanges).then((done) => {
                  if (!done) return
                  router.replace(`/briefing?id=${encodeURIComponent(briefing.id)}`, { scroll: false })
                  return refreshAllData()
                })}
              />
            </FormSection>
          )}
          {b.revision && (
            <SectionList
              title={`Revised · OFP ${b.revision.ofpVersion} → OFP ${b.flight.ofpVersion}`}
              keys={["revision"]}
              render={() => revisionSummary(b.revision!)}
              selected={isDesktop ? selectedId : null}
              onSelect={(k) => setSelectedId(k)}
              // Another aeroplane is a caution: its fuel, weights and speeds are all to be keyed again.
              tone={() => (aircraftChange(b.revision!) ? "text-status-warning" : b.revision!.changes.length ? "text-primary" : undefined)}
            />
          )}
          {changes && startingPoint && (
            <SectionList
              title="Top Up"
              keys={["changes"]}
              render={() => `Since ${briefName(startingPoint)} • ${codes.text(changesSummary(changes), changes.filter((c) => c.kind === "alternate").map((c) => c.label.split(" ")[1] ?? ""))}`}
              selected={isDesktop ? selectedId : null}
              onSelect={(k) => setSelectedId(k)}
              tone={() => (changes.length ? "text-primary" : undefined)}
            />
          )}
          <BriefingSectionLists b={b} flightId={briefing.id} pageId={briefing.id} aircraft={aircraft} counts={counts} selected={isDesktop ? selectedId : null} onSelect={(k) => setSelectedId(k)} />
        </div>
      ) : flight && flight.departureIcao && flight.arrivalIcao ? (
        <div className="space-y-4 px-panel pt-4">
          {sectorSwitch}
          <FlightLine
            parts={[
              ...when({ depMs: scheduledOutMs(flight), arrMs: scheduledInMs(flight) }, flight.date),
              [flight.aircraftReg, flight.aircraftType].filter(Boolean).join(" "),
            ]}
          />
          <FormSection title="Company Briefing">
            <button
              type="button"
              onClick={pickFile}
              disabled={busy}
              className="row-divider flex w-full items-center px-4 py-3.5 text-left transition-colors hover:bg-secondary/50 active:bg-secondary/50 disabled:opacity-60"
            >
              <FileUp className="mr-3 h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{busy ? "Reading the PDF…" : "Import PDF"}</span>
                <span className="block truncate text-xs text-muted-foreground">{flown ? "Kept 90 days" : "INIT A to PERF, NOTAMs, INTAMs"}</span>
              </span>
              <ChevronRight className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          </FormSection>
          {!flown && <StartFrom
            options={(routeBriefings ?? []).filter((r) => r.id !== id)}
            offRoute={offRoute && offRouteRecord?.data ? offRouteRecord : null}
            chosen={startingPoint}
            latestId={latest?.id ?? null}
            none={pick === "none"}
            busy={busy}
            onChoose={(r) => setPick(r === "none" ? "none" : r.id === latest?.id ? null : r.id)}
            onImport={pickStart}
          />}
          {prepRecord?.data ? (
            <BriefingSectionLists
              b={prepRecord.data}
              flightId={null}
              pageId={id}
              aircraft={aircraft}
              counts={prepCounts}
              prepFrom={fromLabel}
              selected={isDesktop ? selectedId : null}
              onSelect={(k) => setSelectedId(k)}
            />
          ) : (
            <>
              <AircraftRow aircraft={aircraft} selected={isDesktop ? selectedId : null} onSelect={(k) => setSelectedId(k)} />
              <NotesOnlyEnds dep={flight.departureIcao} arr={flight.arrivalIcao} pageId={id} selected={isDesktop ? selectedId : null} onSelect={(k) => setSelectedId(k)} />
              <SectionList
                title="Look Up"
                keys={["fpln", "airports"]}
                render={(k) => (k === "fpln" ? "Frequencies" : `${codes.short(flight.departureIcao, flight.departureIata)} • ${codes.short(flight.arrivalIcao, flight.arrivalIata)}`)}
                selected={isDesktop ? selectedId : null}
                onSelect={(k) => setSelectedId(k)}
              />
            </>
          )}
        </div>
      ) : (
        // Inside the page's gutter, as every other page's empty state (it ran edge to edge — Dec 2026 audit).
        <div className="px-panel pt-4">
          <EmptyState
            icon={MapPinned}
            title="No Briefing Yet"
            description={id ? undefined : "Or swipe a flight right in the logbook."}
            action={
              <Button onClick={pickFile} disabled={busy}>
                <FileUp className="h-4 w-4" /> {busy ? "Reading the PDF…" : "Import PDF"}
              </Button>
            }
          />
        </div>
      )}
    </PageContainer>
  )
}

/** The answers a flight prepared from an earlier brief has: its fuel is its own, and waits for it. */
const PREP_ANSWERS = ANSWER_KEYS.filter((k) => k !== "fuel")

function useAircraftLine(aircraft: AircraftQuestion): Answer {
  const answer = useAircraftAnswer(aircraft)
  const { preferences } = usePreferences()
  const note = useBriefingNote("aircraft", answer.registration || null)
  return aircraftAnswerLine(answer, note?.notes?.trim() ?? "", (ms) => formatInstant(ms, preferences.display), warmUpRuleOf(preferences.dutyTimeDefaults))
}

/** A flight with no brief at all still has an aeroplane to find. */
function AircraftRow({ aircraft, selected, onSelect }: { aircraft: AircraftQuestion; selected: string | null; onSelect: (key: BriefingSectionKey) => void }) {
  const line = useAircraftLine(aircraft)
  return <AnswerList title="The Brief" keys={["aircraft"]} answer={() => line} selected={selected} onSelect={onSelect} />
}

/** Each end of a flight with no brief: what the pilot keeps of it, there to read and add to. */
function NotesOnlyEnds({ dep, arr, pageId, selected, onSelect }: { dep: string; arr: string; pageId: string | null; selected: string | null; onSelect: (key: BriefingSectionKey) => void }) {
  const note = useBriefingNote("route", routeRef(dep, arr))
  const { short } = useAirportCode()
  const [depPick] = useRunwayPick(pageId, "dep")
  const [arrPick] = useRunwayPick(pageId, "arr")
  const line = (key: BriefingSectionKey): Answer => {
    const end = key === "departure" ? "dep" : "arr"
    const pick = end === "dep" ? depPick : arrPick
    const kept = END_ROWS[end].filter((r) => note?.procedures?.[r.row]?.sector?.trim()).map((r) => r.label)
    return { headline: [short(end === "dep" ? dep : arr), pick ? `RWY ${pick}` : ""].filter(Boolean).join(" · "), parts: [{ text: kept.length ? `Your notes: ${kept.join(", ")}` : "No notes yet" }] }
  }
  return <AnswerList title="Departure and Arrival" keys={END_KEYS} answer={line} selected={selected} onSelect={onSelect} />
}

/** The flight in one line, broken only between its parts. */
function FlightLine({ parts }: { parts: string[] }) {
  return (
    <p className="flex flex-wrap gap-x-1 px-1 text-[13px] tabular-nums text-muted-foreground">
      {parts.filter(Boolean).map((t, i) => (
        <span key={i} className="whitespace-nowrap">
          {i > 0 ? "· " : ""}
          {t}
        </span>
      ))}
    </p>
  )
}

/**
 * The page in the order it is used: THE BRIEF — four questions answered, each
 * row its answer (the owner, Dec 2026) —, each END of the flight as it is
 * briefed to the other seat, what is keyed (DIFSRIP), and what is there to
 * look up.
 */
function BriefingSectionLists({
  b,
  flightId,
  pageId,
  aircraft,
  counts,
  prepFrom,
  selected,
  onSelect,
}: {
  b: Briefing
  /** The briefing's id; null for one prepared from another flight's. */
  flightId: string | null
  /** The flight the page is about — what its runway is kept under. */
  pageId: string | null
  aircraft: AircraftQuestion
  counts: { flagged: number; new: number } | undefined
  /** Prepared from an earlier brief (named "TR438 · 22 Nov"): only what carries over is listed. */
  prepFrom?: string
  selected: string | null
  onSelect: (key: BriefingSectionKey) => void
}) {
  // "TR438", of "TR438 · 22 Nov 26".
  const fromFlight = prepFrom?.split(" · ")[0]
  const answers = useFlightAnswers(b, flightId)
  const plane = useAircraftLine(aircraft)
  const concerns = useAlternateConcerns(b, answers.wx)
  const note = useBriefingNote("route", routeRef(b.flight.dep, b.flight.arr))
  const [depPick] = useRunwayPick(pageId, "dep")
  const [arrPick] = useRunwayPick(pageId, "arr")
  const ctx = { groundTempC: groundTempOf(b, answers.wx.briefs), plan: answers.plan, codes: answers.codes }
  const altTone = concernTone(concerns)
  const end = (e: "dep" | "arr") => {
    const planned = prepFrom ? null : (e === "dep" ? b.route.depRunway : b.route.arrRunway) || null
    return endAnswerLine(answers, b, e, { runway: (e === "dep" ? depPick : arrPick) ?? planned, planned, procedures: note?.procedures ?? null, from: fromFlight })
  }
  const answer = (key: BriefingSectionKey): Answer =>
    key === "aircraft" ? plane : key === "weather" ? weatherAnswerLine(answers) : key === "notams" ? notamAnswerLine(answers, counts, fromFlight) : key === "fuel" ? fuelAnswerLine(answers) : end(key === "departure" ? "dep" : "arr")
  const line = (key: BriefingSectionKey) => sectionSummary(key, b, ctx)
  const tone = (key: BriefingSectionKey) => (key === "sec" && altTone ? toneClass(altTone === "unsuitable" ? "stop" : "caution") : undefined)
  return (
    <>
      <AnswerList title="The Brief" keys={prepFrom ? PREP_ANSWERS : answers.over ? ANSWER_KEYS.filter((k) => k !== "weather") : ANSWER_KEYS} answer={answer} selected={selected} onSelect={onSelect} />
      <AnswerList title="Departure and Arrival" keys={END_KEYS} answer={answer} selected={selected} onSelect={onSelect} />
      <SectionList
        title={prepFrom ? `Prepare · from ${prepFrom}` : "Prepare · DIFSRIP"}
        keys={prepFrom ? PREP_KEYS : BRIEFING_SECTIONS.filter((s) => s.letter).map((s) => s.key)}
        render={line}
        selected={selected}
        onSelect={onSelect}
        tone={tone}
      />
      <SectionList title="Look Up" keys={READ_KEYS} render={line} selected={selected} onSelect={onSelect} tone={tone} />
    </>
  )
}

/**
 * Rows that are ANSWERS: the question small, its answer the thing read, and
 * what is under it — each part in its own colour, so the one that matters is
 * the one that stands out.
 */
function AnswerList({ title, keys, answer, selected, onSelect }: { title: string; keys: BriefingSectionKey[]; answer: (key: BriefingSectionKey) => Answer; selected: string | null; onSelect: (key: BriefingSectionKey) => void }) {
  return (
    <FormSection title={title}>
      {keys.map((key) => {
        const Icon = ICONS[key]!
        const active = selected === key
        const a = answer(key)
        return (
          <button
            key={key}
            type="button"
            onClick={() => onSelect(key)}
            className={cn("row-divider flex w-full items-start px-4 py-3 text-left transition-colors", active ? "bg-primary/10" : "hover:bg-secondary/50 active:bg-secondary/50")}
          >
            <Icon className={cn("mr-3 mt-0.5 h-4 w-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
            <span className="min-w-0 flex-1" suppressHydrationWarning>
              <span className={cn("block text-[12px] leading-tight", active ? "text-primary" : "text-muted-foreground")}>{BRIEFING_SECTIONS.find((s) => s.key === key)!.label}</span>
              <span className={cn("mt-0.5 block text-[15px] font-semibold leading-snug tabular-nums text-foreground", toneClass(a.tone))}>{a.headline}</span>
              {a.parts.length > 0 && (
                <span className="mt-0.5 line-clamp-3 text-[13px] leading-snug tabular-nums text-muted-foreground">
                  {a.parts.map((p, i) => (
                    <span key={i}>
                      {i > 0 ? " · " : ""}
                      <span className={cn(toneClass(p.tone), p.tone && "font-medium")}>{p.text}</span>
                    </span>
                  ))}
                </span>
              )}
            </span>
            <ChevronRight className="ml-2 mt-4 h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        )
      })}
    </FormSection>
  )
}

function SectionList({
  title,
  keys,
  render,
  selected,
  onSelect,
  tone,
}: {
  title: string
  keys: BriefingSectionKey[]
  render: (key: BriefingSectionKey) => string
  selected: string | null
  onSelect: (key: BriefingSectionKey) => void
  tone?: (key: BriefingSectionKey) => string | undefined
  /** A line under the rows. */
}) {
  return (
    <FormSection title={title}>
      {keys.map((key) => {
        const def = BRIEFING_SECTIONS.find((s) => s.key === key)!
        const Icon = ICONS[key]
        const active = selected === key
        return (
          <button
            key={key}
            type="button"
            onClick={() => onSelect(key)}
            className={cn(
              "row-divider flex w-full items-center px-4 py-3 text-left transition-colors",
              active ? "bg-primary/10 text-primary" : "hover:bg-secondary/50 active:bg-secondary/50",
            )}
          >
            {def.letter ? (
              <span aria-hidden className={cn("mr-3 w-4 shrink-0 text-center text-[13px] font-semibold", active ? "text-primary" : "text-muted-foreground")}>
                {def.letter}
              </span>
            ) : Icon ? (
              <Icon className={cn("mr-3 h-4 w-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
            ) : null}
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{def.label}</span>
              <span className={cn("block truncate text-xs tabular-nums text-muted-foreground", tone?.(key))} suppressHydrationWarning>
                {render(key)}
              </span>
            </span>
            <ChevronRight className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        )
      })}
    </FormSection>
  )
}

/**
 * Where a flight with no brief yet starts from: the briefs kept for its
 * route, the last one flown before it ticked by default ("Latest on this route" — it may be another crew's PDF, so not "Last flown"), a
 * PDF of another flight's imported for it, or nothing (the route's and
 * airports' own notes alone). A row each, as Settings' choices are.
 */
function StartFrom({
  options,
  offRoute,
  chosen,
  latestId,
  none,
  busy,
  onChoose,
  onImport,
}: {
  options: BriefingRecord[]
  /** A pick on another route, kept by id. */
  offRoute: BriefingRecord | null
  chosen: BriefingRecord | null
  latestId: string | null
  none: boolean
  busy: boolean
  onChoose: (r: BriefingRecord | "none") => void
  onImport: () => void
}) {
  // The last four on the route, and the chosen one wherever it is.
  const shown = options.slice(0, 4)
  const { route } = useAirportCode()
  if (chosen && !shown.some((r) => r.id === chosen.id)) shown.push(chosen)
  if (offRoute && !shown.some((r) => r.id === offRoute.id)) shown.push(offRoute)
  const row = (key: string, active: boolean, label: string, sub: string, onClick: () => void, icon?: ReactNode) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-pressed={active}
      className="row-divider flex w-full items-center px-4 py-3.5 text-left transition-colors hover:bg-secondary/50 active:bg-secondary/50 disabled:opacity-60"
    >
      {icon ?? <History className="mr-3 h-4 w-4 shrink-0 text-muted-foreground" />}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block truncate text-xs tabular-nums text-muted-foreground">{sub}</span>
      </span>
      {active ? <Check className="ml-2 h-4 w-4 shrink-0 text-primary" aria-label="Chosen" /> : null}
    </button>
  )
  return (
    <FormSection title="Start From">
      {shown.map((r) =>
        row(
          r.id,
          !none && chosen?.id === r.id,
          briefName(r),
          [r.id === latestId ? "Latest on this route" : route(routeRef(r.dep, r.arr)), r.registration].filter(Boolean).join(" • "),
          () => onChoose(r),
        ),
      )}
      {row(
        "import",
        false,
        busy ? "Reading the PDF…" : "Another Flight's Briefing",
        "Import its PDF",
        onImport,
        <FileUp className="mr-3 h-4 w-4 shrink-0 text-muted-foreground" />,
      )}
      {row(
        "none",
        none || !chosen,
        "Nothing",
        "Your notes only",
        () => onChoose("none"),
        <MapPinned className="mr-3 h-4 w-4 shrink-0 text-muted-foreground" />,
      )}
    </FormSection>
  )
}

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <BriefingPage />
    </Suspense>
  )
}
