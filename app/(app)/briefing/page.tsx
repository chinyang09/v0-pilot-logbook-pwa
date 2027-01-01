"use client"

/**
 * A flight's briefing (`/briefing?id=brief:438:2026-11-22:WSSS`) — opened by
 * swiping the flight's card right in the logbook, or straight after its PDF
 * is imported.
 *
 * FIVE PAGES (the owner, 26 Dec 2026, on the drawing): the BRIEF, said to the
 * other seat before anything is keyed — aircraft, weather, NOTAMs, fuel —, then
 * the flight as it is flown, Departure, Route and Arrival, each with the
 * pilot's own notes where they are used, and the MCDU's screens. It opens on
 * the one wanted now: the brief on the ground, the departure once off blocks,
 * the route in the air, the arrival near the end (`progress.ts`). On a phone
 * the pages are tabs of this one; on a tablet the brief keeps the main panel
 * and the others stand beside it. What is only looked up (the bulletin, the
 * INTAMs, the airports, the nav log, what changed) opens as a detail.
 *
 * A flight with NO brief yet is PREPARED from an earlier one (`prep.ts`; the
 * owner, Dec 2026: "reference the last flown flight to the same destination
 * … so preparation could start early and only 'top up' with changes when
 * actual latest is uploaded"): the last brief on the same route, or one the
 * pilot picks. Its fuel and the MCDU's pages wait for this flight's own; once
 * that is in, a row says what differs from the brief it was prepared from.
 *
 * The duty's other sectors are in the header (the owner, Dec 2026: flights
 * "are usually turnaround"), each on the page wanted for it; a switch REPLACES the
 * entry, so Back still goes where it went.
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Check, ChevronDown, ChevronRight, FileUp, History, MapPinned } from "lucide-react"
import { PageContainer } from "@/components/page-container"
import { HEADER_BUTTON, HeaderControl, HeaderIconButton, HeaderToggleButton } from "@/components/ui/header-controls"
import { ChoicePicker } from "@/components/ui/option-menu"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { Disclosure } from "@/components/ui/disclosure"
import { useRegisterHeaderBack } from "@/lib/layout/header-chrome"
import { useRegisterMainActions } from "@/hooks/use-page-actions"
import { PageLoading } from "@/components/ui/page-loading"
import { EmptyState } from "@/components/ui/empty-state"
import { Button } from "@/components/ui/button"
import { FormSection } from "@/components/ui/form-section"
import { useAircraftAnswer, type AircraftQuestion } from "@/components/briefing/answers"
import { useBriefModel, type BriefInput } from "@/components/briefing/brief-model"
import { AircraftCard, BriefPage, BulletinCard, EndsWeather, FlightCard, type FlightHead } from "@/components/briefing/brief-page"
import { LookUp } from "@/components/briefing/brief-parts"
import { PageTabs, SwipePages, useBriefPage, type PageKey } from "@/components/briefing/brief-pages"
import { EndPage } from "@/components/briefing/end-page"
import { Frequencies } from "@/components/briefing/frequencies"
import { McduPage } from "@/components/briefing/mcdu-page"
import { FlightAirportsPanel, isReference, ReferencePanel, type ReferenceKey } from "@/components/briefing/reference-panel"
import { RoutePage } from "@/components/briefing/route-page"
import { isFlownFlight } from "@/lib/utils/flight-calculations"
import { flightClock } from "@/lib/briefing/significant"
import type { BriefingRecord } from "@/types/entities/briefing.types"
import { flightProfile } from "@/lib/briefing/profile"
import { flightProgress } from "@/lib/briefing/progress"
import { briefingChanges, bulletinFor, changesSummary, freshBulletin, latestOnRoute, prepBriefing, withBulletin, type PrepFlight } from "@/lib/briefing/prep"
import { refreshBriefingCaches, useBriefing, useBriefingNote, useBriefingsBefore, useRouteBriefings, useStartingPick } from "@/hooks/data/use-briefings"
import { briefingNumberChanges, confirmNumberChanges } from "@/lib/briefing/apply-aircraft"
import { flightAhead, flightsOfBrief, otherNumber, otherSchedule, type OtherSchedule } from "@/lib/briefing/leg-brief"
import { OfpNote, OfpNumberNote } from "@/components/ofp-note"
import { afterImport, importBriefingFiles } from "@/lib/briefing/import-files"
import { aircraftChange, importsMessage, revisionSummary } from "@/lib/briefing/revision"
import { warmPdfReader } from "@/lib/utils/pdf-reader"
import { showToast } from "@/lib/utils/undo-toast"
import { takeSchedule } from "@/lib/utils/take-schedule"
import { appAlert } from "@/lib/utils/app-alert"
import { formatDay } from "@/lib/utils/date"
import { scheduledInMs, scheduledOutMs } from "@/lib/utils/flight-day"
import { flightBriefingId, routeRef } from "@/lib/briefing/ids"
import { useFlights } from "@/hooks/data/use-flights"
import { dutySectorsOf } from "@/lib/utils/dashboard/duty-flights"
import { refreshAllData } from "@/hooks/data/use-db"
import type { FlightLog } from "@/types/entities/flight.types"
import { NOTHING_TO_SELECT, useDetailPanel } from "@/hooks/use-detail-panel"
import { useComingAircraft, useExpectedTimes, type ExpectedTimes } from "@/hooks/use-expected-times"
import { useMinute } from "@/hooks/use-minute"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { goBackToDeck, useDeckReturn } from "@/hooks/use-deck-return"
import { cn } from "@/lib/utils"
import { withProvisionalTimes } from "@/lib/utils/tracked-times"
import { useAirportCode } from "@/hooks/use-airport-code"
import { usePreferences } from "@/components/providers/preferences-provider"
import { formatInstant } from "@/lib/utils/tz-format"
import type { AirportCodes } from "@/lib/airports/airport-codes"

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

interface BriefingSector {
  /** The sector's briefing id (`flightBriefingId`) — imported or not. */
  id: string
  number: string
  route: string
}

/**
 * The sectors of the duty `self` is in, each by its briefing id — a sector
 * with no brief yet opens as one to prepare. Under two, none: nothing to
 * switch to.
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
    out.push({ id, number: f.flightNumber, route: `${short(f.departureIcao, f.departureIata)}–${short(f.arrivalIcao, f.arrivalIata) || "?"}` })
  }
  return out.length > 1 ? out : []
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
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const { selectedId, setSelectedId, setDetailContent } = useDetailPanel()
  const isDesktop = useIsDesktop()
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
  // What the logbook knows of a flight with no brief yet.
  const prepFlight = useMemo<PrepFlight | null>(() => {
    if (!flight || !flight.departureIcao || !flight.arrivalIcao) return null
    return {
      flightNumber: flight.flightNumber,
      date: dateOfBriefingId(id) || flight.date,
      dep: flight.departureIcao,
      arr: flight.arrivalIcao,
      scheduledOut: flight.scheduledOut ?? "",
      scheduledIn: flight.scheduledIn ?? "",
      aircraftReg: flight.aircraftReg ?? "",
      aircraftType: flight.aircraftType ?? "",
    }
  }, [flight, id])
  // The way out's bulletin, newer than anything held for the way back.
  const before = useBriefingsBefore(prepFlight && !flown ? prepFlight.date : null)
  const fresh = useMemo(() => (prepFlight && id && !flown ? freshBulletin(before, { id, ...prepFlight }, startingPoint?.data) : null), [prepFlight, id, flown, before, startingPoint])
  // The starting point dressed as THIS flight's (its date, schedule, aeroplane; NOTAMs still valid).
  const prepRecord: BriefingRecord | null = useMemo(() => {
    if (!prepFlight || !startingPoint?.data) return null
    const data = prepBriefing(startingPoint.data, prepFlight)
    return { ...startingPoint, data: fresh?.data ? withBulletin(data, fresh.data, prepFlight) : data }
  }, [prepFlight, startingPoint, fresh])
  const bulletin = useMemo<BriefingRecord | null>(() => (prepFlight && fresh?.data && !prepRecord ? { ...fresh, data: bulletinFor(fresh.data, prepFlight) } : null), [prepFlight, fresh, prepRecord])
  const fromLabel = startingPoint ? briefName(startingPoint) : ""

  // Its PDF may be read where there is no signal.
  useEffect(warmPdfReader, [])

  const onFiles = async (files: File[], asStart = false) => {
    if (files.length === 0) return
    setBusy(true)
    try {
      const { saved, failed, numbers, renumbered, logbook } = await importBriefingFiles(files, { onSaved: refreshBriefingCaches, asStart })
      if (logbook) void refreshAllData()
      await refreshBriefingCaches()
      if (failed.length) void appAlert({ title: "Briefing Not Imported", message: `${saved.length ? `${importsMessage(saved)}. ` : ""}${failed.join(" ")}` })
      if (saved.length === 0) return
      // The leg on this page, under its own number or another: it is this flight's brief.
      const mine = saved.find((s) => s.record.id === id) ?? (!!self && !renumbered && numbers.some((n) => n.flightId === self.id) ? saved[0] : undefined)
      // Another flight's brief, to prepare this one from: kept as that
      // flight's, and this page stays on this flight.
      if (asStart && !mine) {
        const { record } = saved[0]
        setPick(record.id)
        showToast(`${record.flightNumber} ${codes.route(routeRef(record.dep, record.arr))} · ${formatDay(record.date, { weekday: false })} saved · preparing from it`)
        return
      }
      // Another day's packages: this flight, or the pilot's own on that route, is prepared from them.
      const after = mine ? { id, message: importsMessage(saved) } : await afterImport(saved, id)
      if (!failed.length) showToast(codes.text(after.message))
      // A new plan over this one: beside the list, straight to what it changed.
      if (mine?.kind === "revised" && isDesktop) setSelectedId("revision", { explicit: false })
      if (after.id && after.id !== id) router.replace(`/briefing?id=${encodeURIComponent(after.id)}`, { scroll: false })
    } catch (e) {
      void appAlert({ title: "Briefing Not Imported", message: e instanceof Error ? e.message : "This PDF could not be read as a briefing package." })
    } finally {
      setBusy(false)
    }
  }

  const asStart = useRef(false)
  const choose = useCallback((start: boolean) => {
    if (!input.current) return
    asStart.current = start
    // A turnaround's packages come together; one alone is prepared from.
    input.current.multiple = !start
    input.current.click()
  }, [])
  const pickFile = useCallback(() => choose(false), [choose])
  const pickStart = useCallback(() => choose(true), [choose])
  // The page's own Back is the ONLY one (the shell's stands down here,
  // `OWN_BACK_PATHS`); sent from the Flight Deck it goes back to the deck.
  const fromDeck = useDeckReturn() === "/briefing"
  useRegisterHeaderBack(
    { label: fromDeck ? "Back to Flight Deck" : "Back", onBack: () => (fromDeck ? goBackToDeck(router) : router.back()) },
    true,
  )
  const here = self ? flightBriefingId(self) : id
  const actions = useMemo(
    () => (
      <>
        {sectors.length === 2 &&
          sectors.map((x) => (
            <HeaderToggleButton key={x.id} ariaLabel={`${x.number} ${x.route}`} active={x.id === here} onClick={() => switchSector(x.id)} className="w-auto px-3 text-[13px] font-semibold tabular-nums max-[350px]:px-2">
              {x.number}
            </HeaderToggleButton>
          ))}
        {sectors.length > 2 && (
          <HeaderControl>
            <ChoicePicker
              label="Sector"
              value={here ?? ""}
              options={sectors.map((x) => ({ value: x.id, label: x.number, hint: x.route }))}
              onValueChange={switchSector}
              morph
              className={cn(HEADER_BUTTON, "flex items-center gap-1 px-3.5 text-[13px] font-semibold tabular-nums")}
            >
              {sectors.find((x) => x.id === here)?.number ?? "Sector"}
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
            </ChoicePicker>
          </HeaderControl>
        )}
        <HeaderIconButton ariaLabel="Import a briefing PDF" disabled={busy} onClick={pickFile}>
          <FileUp />
        </HeaderIconButton>
      </>
    ),
    [busy, pickFile, sectors, here, switchSector],
  )
  useRegisterMainActions(actions, true)

  const b = briefing?.data
  const expected = useExpectedTimes(self)
  const coming = useComingAircraft(self)
  // When it is there, brief or none: as expected, else its schedule.
  const times = useMemo<Pick<ExpectedTimes, "depMs" | "arrMs"> | null>(() => {
    const [depMs, arrMs] = self && !expected ? [scheduledOutMs(self), scheduledInMs(self)] : [null, null]
    return expected ?? (depMs !== null && arrMs !== null ? { depMs, arrMs } : null)
  }, [self, expected])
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
      leavesMs: expected?.depMs ?? null,
      coming,
    }
  }, [self, flights, b, expected, coming])
  // The top up: what this flight's brief says differently from the one before it.
  const changes = useMemo(() => (b && startingPoint?.data ? briefingChanges(startingPoint.data, b) : null), [b, startingPoint])

  // Still reading — the page, or the sector just switched to.
  const loading = isLoading || briefing === undefined || (briefing === null && !!id && flightsLoading) || (!!flight && routeBriefings === undefined)

  // What the pages are made of: this flight's own brief, the one it is
  // prepared from dressed as it, or — neither — the pilot's notes alone.
  const record = briefing?.data ? briefing : (prepRecord ?? null)
  const from = !briefing && prepRecord ? fromLabel.split(" · ")[0] : undefined
  const model = useMemo<BriefInput | null>(() => (record ? { record, flight: self, from, bulletin: from ? fresh?.flightNumber : undefined, flightId: id, expected, aircraft } : null), [record, self, from, fresh, id, expected, aircraft])
  const ends = useMemo(() => (dep && arr ? { dep, arr } : null), [dep, arr])
  const pages = useMemo<PageKey[]>(() => (b ? ALL_PAGES : ALL_PAGES.filter((p) => p !== "mcdu")), [b])
  // The page wanted now, as the flight stood when it was opened: it does not
  // turn by itself under the pilot's eyes.
  const now = useMinute()
  const phaseKey = loading ? "" : `${id}:${self?.id ?? ""}`
  const phase = useMemo(() => {
    if (!phaseKey || !self || flown) return "brief" as const
    return flightProgress(withProvisionalTimes([self])[0], record?.data ? flightProfile(record.data) : null, expected ?? (record?.data ? flightClock(record.data) : null), now, expected?.goneMs, expected?.airborneMs, expected?.landed).page
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per flight opened, never as a time is stamped behind it
  }, [phaseKey])
  const [page, setPage] = useBriefPage(`${id}:${phase}`, phase, pages)
  const beside = pages.filter((p) => p !== "brief")
  // In: what is left to write down is how it came in, not how it left.
  const isIn = !!self && (flown || !!withProvisionalTimes([self])[0].inTime)
  const besidePage = page === "brief" ? (isIn ? "arrival" : "departure") : page

  const open = useCallback((key: ReferenceKey) => setSelectedId(key), [setSelectedId])
  // The detail panel: what is looked up, else — on a tablet — the flight's pages.
  useEffect(() => {
    // What is open stays as it is until the sector switched to is read.
    if (loading) return
    const tabs = isDesktop ? (
      <PageTabs
        pages={beside}
        value={null}
        onChange={(p) => {
          setPage(p)
          setSelectedId(null)
        }}
      />
    ) : undefined
    const want = isReference(selectedId) ? selectedId : null
    if (want && record && (want !== "changes" || startingPoint) && (want !== "revision" || record.data?.revision)) {
      setDetailContent(<ReferencePanel record={record} section={want} from={from} changesFrom={startingPoint} tabs={tabs} />)
    } else if (want === "airports" && ends) setDetailContent(<FlightAirportsPanel dep={ends.dep} arr={ends.arr} tabs={tabs} />)
    else if (want) setSelectedId(null, { explicit: false })
    else if (isDesktop && ends) setDetailContent(<Beside pages={beside} page={besidePage} onPage={setPage} model={model} ends={ends} flightId={id} times={times} onOpen={open} />)
    // No flight, no brief: nothing is there to select a section of.
    else setDetailContent(loading || record || ends ? null : NOTHING_TO_SELECT)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `beside` is `pages` without the brief
  }, [loading, isDesktop, selectedId, record, from, startingPoint, ends, model, id, times, pages, besidePage, setPage, open, setDetailContent, setSelectedId])

  const plane = useAircraftAnswer(aircraft)
  const head: FlightHead | null = b
    ? { number: self?.flightNumber || b.flight.number, dep: b.flight.dep, arr: b.flight.arr, depMs: flightClock(b)?.depMs ?? null, arrMs: flightClock(b)?.arrMs ?? null, registration: plane.registration, type: plane.type, ofp: b.flight.ofpVersion }
    : flight && ends
      ? { number: flight.flightNumber, ...ends, depMs: scheduledOutMs(flight), arrMs: scheduledInMs(flight), registration: plane.registration, type: plane.type }
      : null
  if (head?.depMs != null && expected) head.lateMin = Math.round((expected.depMs - head.depMs) / 60_000)
  if (head) head.expected = expected
  if (head && plane.expected) head.expectedOn = plane.expected
  // With the duty's sectors in the header each is named there.
  const title = sectors.length > 1 || !head ? "Briefing" : `${head.number} ${codes.route(routeRef(head.dep, head.arr))}`

  const { display } = usePreferences().preferences
  // Another crew's, or another day's: the pilot's own on the route is a tap away.
  const ahead = useMemo(() => (briefing && !self && !flightsLoading ? flightAhead(briefing, flights, now) : null), [briefing, self, flightsLoading, flights, now])
  const retimed = b && self && briefing ? otherSchedule(self, briefing) : null

  const notes = (
    <>
      {ahead && (
        <FormSection>
          <NoticeRow
            title={`Yours is ${ahead.flightNumber}, ${formatDay(dateOfBriefingId(flightBriefingId(ahead)), { weekday: false })}`}
            line="This one is not in your logbook"
            onClick={() => router.replace(`/briefing?id=${encodeURIComponent(flightBriefingId(ahead))}`, { scroll: false })}
          />
        </FormSection>
      )}
      {b && briefing && self && otherNumber(self, briefing) && (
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
      {self && retimed && (
        <FormSection>
          <OfpNote action="Use OFP's" locked={self.isLocked} onUse={() => takeSchedule(self.id, retimed.patch, "on the OFP's times")}>
            {scheduleWords(retimed, (ms) => formatInstant(ms, display))}
          </OfpNote>
        </FormSection>
      )}
      {b && (b.revision || (changes && startingPoint)) && (
        <FormSection>
          {b.revision && (
            <NoticeRow
              title={`Revised · OFP ${b.revision.ofpVersion} → OFP ${b.flight.ofpVersion}`}
              line={revisionSummary(b.revision)}
              // Another aeroplane is a caution: its fuel, weights and speeds are all to be keyed again.
              tone={aircraftChange(b.revision) ? "text-status-warning" : undefined}
              onClick={() => open("revision")}
            />
          )}
          {changes && startingPoint && (
            <NoticeRow
              title={`Since ${briefName(startingPoint)}`}
              line={codes.text(changesSummary(changes), changes.filter((c) => c.kind === "alternate").map((c) => c.label.split(" ")[1] ?? ""))}
              onClick={() => open("changes")}
            />
          )}
        </FormSection>
      )}
      {!briefing && flight && (
        <FormSection>
          <button type="button" onClick={pickFile} disabled={busy} className="row-divider flex min-h-14 w-full items-center px-4 py-2.5 text-left transition-colors active:bg-secondary/50 disabled:opacity-60">
            <FileUp className="mr-3 h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-primary">{busy ? "Reading the PDF…" : "Import PDF"}</span>
              {flown && <span className="block truncate text-[13px] text-muted-foreground">Kept 90 days</span>}
            </span>
          </button>
          {!flown && (
            <StartFrom
              options={(routeBriefings ?? []).filter((r) => r.id !== id)}
              offRoute={offRoute && offRouteRecord?.data ? offRouteRecord : null}
              chosen={startingPoint}
              latestId={latest?.id ?? null}
              none={pick === "none"}
              busy={busy}
              onChoose={(r) => setPick(r === "none" ? "none" : r.id === latest?.id ? null : r.id)}
              onImport={pickStart}
              onOpen={(r) => router.push(`/briefing?id=${encodeURIComponent(r.id)}`, { scroll: false })}
            />
          )}
        </FormSection>
      )}
    </>
  )
  return (
    <PageContainer title={title} scrollRestoreKey={null}>
      <input
        ref={input}
        type="file"
        multiple
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          void onFiles([...(e.target.files ?? [])], asStart.current)
          e.target.value = ""
        }}
      />
      {loading ? (
        <PageLoading />
      ) : head && ends ? (
        <div className="space-y-3 px-panel pt-3">
          {isDesktop ? (
            <div className="space-y-4 pt-1">
              <TheBrief key={id} head={head} model={model} aircraft={aircraft} bulletin={bulletin} notes={notes} onOpen={open} />
            </div>
          ) : (
            <>
              <PageTabs pages={pages} value={page} onChange={setPage} />
              <SwipePages key={id} pages={pages} value={page} onChange={setPage}>
                {page === "brief" ? <TheBrief head={head} model={model} aircraft={aircraft} bulletin={bulletin} notes={notes} onOpen={open} /> : <OnePage page={page} model={model} ends={ends} flightId={id} times={times} onOpen={open} />}
              </SwipePages>
            </>
          )}
        </div>
      ) : (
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

/** "The OFP lands 1505Z, not 1446Z". */
function scheduleWords({ dep, arr }: OtherSchedule, clock: (ms: number) => string): ReactNode {
  const time = (ms: number) => <span className="whitespace-nowrap font-semibold">{clock(ms)}</span>
  if (dep && arr)
    return (
      <>
        The OFP is {time(dep.ofp)}–{time(arr.ofp)}, your logbook {clock(dep.logged)}–{clock(arr.logged)}
      </>
    )
  const one = (dep ?? arr)!
  return (
    <>
      The OFP {dep ? "leaves" : "lands"} {time(one.ofp)}, your logbook {clock(one.logged)}
    </>
  )
}

const ALL_PAGES: PageKey[] = ["brief", "departure", "route", "arrival", "mcdu"]

interface PageInput {
  page: PageKey
  /** Null with no brief of any kind: the pages hold the pilot's notes alone. */
  model: BriefInput | null
  ends: { dep: string; arr: string }
  flightId: string | null
  /** When the flight is due out and in, with no brief to say it. */
  times?: Pick<ExpectedTimes, "depMs" | "arrMs"> | null
  onOpen: (key: ReferenceKey) => void
}

/** The brief: the flight, what is new about it, then what is said of it. */
function TheBrief({ head, model, aircraft, bulletin, notes, onOpen }: { head: FlightHead; model: BriefInput | null; aircraft: AircraftQuestion; /** The flight before's, where there is no brief of any kind. */ bulletin: BriefingRecord | null; notes: ReactNode; onOpen: (key: ReferenceKey) => void }) {
  const router = useRouter()
  return model ? (
    <BriefOf head={head} input={model} notes={notes} onOpen={onOpen} />
  ) : (
    <>
      <FlightCard f={head} />
      {notes}
      <AircraftCard question={aircraft} />
      <EndsWeather f={head} />
      {bulletin && <BulletinCard record={bulletin} from={bulletin.flightNumber} />}
      <LookUp
        items={[
          ...(bulletin ? [{ title: `${bulletin.flightNumber}'s Brief`, line: formatDay(bulletin.date, { weekday: false }), onClick: () => router.push(`/briefing?id=${encodeURIComponent(bulletin.id)}`, { scroll: false }) }] : []),
          { title: "Airports", line: "Your notes", onClick: () => onOpen("airports") },
        ]}
      />
    </>
  )
}

function BriefOf({ head, input, notes, onOpen }: { head: FlightHead; input: BriefInput; notes: ReactNode; onOpen: (key: ReferenceKey) => void }) {
  const m = useBriefModel(input)
  return (
    <>
      <FlightCard f={head} progress={m.progress} total={m.profile?.total} />
      {notes}
      <BriefPage m={m} onOpen={onOpen} />
    </>
  )
}

function OnePage(p: PageInput) {
  return p.model ? <PlannedPage {...p} model={p.model} /> : <NotesPage {...p} />
}

function PlannedPage({ page, model, flightId, onOpen }: PageInput & { model: BriefInput }) {
  const m = useBriefModel(model)
  if (page === "route") return <RoutePage m={m} onOpen={onOpen} />
  if (page === "mcdu") return <McduPage m={m} />
  const end = page === "arrival" ? "arr" : "dep"
  return <EndPage key={end} end={end} route={m.route} flightId={flightId} m={m} onOpen={onOpen} />
}

/** With no brief to lay them along: the route's and each end's own notes. */
function NotesPage({ page, ends, flightId, times, onOpen }: PageInput) {
  const route = routeRef(ends.dep, ends.arr)
  const note = useBriefingNote("route", route)
  if (page !== "route") {
    const end = page === "arrival" ? "arr" : "dep"
    return <EndPage key={end} end={end} route={route} flightId={flightId} atMs={end === "arr" ? times?.arrMs : times?.depMs} />
  }
  return (
    <>
      {note !== undefined && <Frequencies key={route} note={note} route={route} />}
      <LookUp items={[{ title: "Airports", line: "Your notes", onClick: () => onOpen("airports") }]} />
    </>
  )
}

const PAGE_TITLE: Record<PageKey, string> = { brief: "Brief", departure: "Departure", route: "Route", arrival: "Arrival", mcdu: "MCDU" }

/** Beside the brief on a tablet: the flight's pages, one at a time. */
function Beside({ pages, onPage, ...p }: Omit<PageInput, "page"> & { page: PageKey; pages: PageKey[]; onPage: (p: PageKey) => void }) {
  return (
    <ReadingPanel title={PAGE_TITLE[p.page]}>
      <div className="space-y-3">
        <PageTabs pages={pages} value={p.page} onChange={onPage} />
        <SwipePages key={p.flightId} pages={pages} value={p.page} onChange={onPage}>
          <OnePage {...p} />
        </SwipePages>
      </div>
    </ReadingPanel>
  )
}

/** Something that changed, and a way to it. */
function NoticeRow({ title, line, tone, onClick }: { title: string; line: string; tone?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="row-divider flex w-full items-center px-4 py-3 text-left transition-colors active:bg-secondary/50">
      <span className="min-w-0 flex-1 tabular-nums">
        <span className={cn("block text-[15px] font-semibold text-foreground", tone)}>{title}</span>
        <span className="block text-[13px] leading-snug text-muted-foreground">{line}</span>
      </span>
      <ChevronRight className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

/**
 * Where a flight with no brief yet starts from: the briefs kept for its
 * route, the last one flown before it ticked by default ("Latest on this route" — it may be another crew's PDF, so not "Last flown"), a
 * PDF of another flight's imported for it, or nothing (the route's and
 * airports' own notes alone). One row
 * says which; a tap opens the rest.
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
  onOpen,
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
  /** The brief itself: its fuel and MCDU pages are that flight's, and not carried over. */
  onOpen: (r: BriefingRecord) => void
}) {
  // The last four on the route, and the chosen one wherever it is.
  const shown = options.slice(0, 4)
  const { route } = useAirportCode()
  const [open, setOpen] = useState(false)
  if (chosen && !shown.some((r) => r.id === chosen.id)) shown.push(chosen)
  if (offRoute && !shown.some((r) => r.id === offRoute.id)) shown.push(offRoute)
  const row = (key: string, active: boolean, label: string, sub: string, onClick: () => void, icon?: ReactNode) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-pressed={active}
      className="row-divider flex w-full items-center px-4 py-4 text-left transition-colors hover:bg-secondary/50 active:bg-secondary/50 disabled:opacity-60"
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
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-14 w-full items-center px-4 py-2.5 text-left transition-colors active:bg-secondary/50">
        <History className="mr-3 h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] text-muted-foreground">{chosen ? "Preparing from" : "Prepare from"}</span>
          <span className="block truncate text-[15px] font-semibold tabular-nums text-foreground">{chosen ? briefName(chosen) : "Your notes only"}</span>
        </span>
        <ChevronDown className={cn("ml-2 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")} aria-hidden />
      </button>
      <Disclosure open={open}>
        {open && (
          <div className="border-t border-border/70">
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
      {chosen && row("open", false, `Open ${chosen.flightNumber}'s Brief`, "Its fuel, weights and MCDU", () => onOpen(chosen), <ChevronRight className="mr-3 h-4 w-4 shrink-0 text-muted-foreground" />)}
      {row(
        "none",
        none || !chosen,
        "Nothing",
        "Your notes only",
        () => onChoose("none"),
        <MapPinned className="mr-3 h-4 w-4 shrink-0 text-muted-foreground" />,
      )}
          </div>
        )}
      </Disclosure>
    </>
  )
}

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <BriefingPage />
    </Suspense>
  )
}
