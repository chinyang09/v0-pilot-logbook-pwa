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
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Building2, Check, ChevronRight, CloudSun, FileText, FileUp, History, MapPinned, ScrollText } from "lucide-react"
import { PageContainer } from "@/components/page-container"
import { HeaderIconButton } from "@/components/ui/header-controls"
import { useRegisterHeaderBack } from "@/lib/layout/header-chrome"
import { useRegisterMainActions } from "@/hooks/use-page-actions"
import { PageLoading } from "@/components/ui/page-loading"
import { EmptyState } from "@/components/ui/empty-state"
import { Button } from "@/components/ui/button"
import { FormSection } from "@/components/ui/form-section"
import {
  BRIEF_KEYS,
  BRIEFING_SECTIONS,
  BriefingSectionPanel,
  FlightAirportsPanel,
  PREP_KEYS,
  RouteNotesPanel,
  concernTone,
  groundTempOf,
  sectionSummary,
  useAlternateConcerns,
  useBriefingWeather,
  type BriefingSectionKey,
} from "@/components/briefing/briefing-view"
import type { Briefing } from "@/lib/briefing/types"
import type { BriefingRecord } from "@/types/entities/briefing.types"
import { briefingChanges, changesSummary, latestOnRoute, prepBriefing, type PrepFlight } from "@/lib/briefing/prep"
import { refreshBriefingCaches, useBriefing, useNotamRegister, useRouteBriefings, useStartingPick } from "@/hooks/data/use-briefings"
import { importBriefingFile } from "@/lib/briefing/import"
import { groupNotams, notamCounts } from "@/lib/briefing/notams"
import { showToast } from "@/lib/utils/undo-toast"
import { appAlert } from "@/lib/utils/app-alert"
import { formatDay } from "@/lib/utils/date"
import { flightBriefingId } from "@/lib/briefing/ids"
import { useFlights } from "@/hooks/data/use-flights"
import { refreshAllData } from "@/hooks/data/use-db"
import type { FlightLog } from "@/types/entities/flight.types"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { goBackToDeck, useDeckReturn } from "@/hooks/use-deck-return"
import { cn } from "@/lib/utils"

const ICONS: Partial<Record<BriefingSectionKey, React.ComponentType<{ className?: string }>>> = {
  notams: ScrollText,
  intams: FileText,
  airports: Building2,
  weather: CloudSun,
  changes: History,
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

/** A starting point as the page names it ("TR438 · 22 Nov"). */
const briefName = (r: Pick<BriefingRecord, "flightNumber" | "date">) => `${r.flightNumber} · ${formatDay(r.date, { weekday: false })}`

function BriefingPage() {
  const router = useRouter()
  const params = useSearchParams()
  const id = params.get("id")
  const { briefing, isLoading } = useBriefing(id)
  const { flights, isLoading: flightsLoading } = useFlights()
  // With no briefing, the flight itself: its airports' notes are the pilot's.
  const flight = useMemo(() => (briefing === null ? flightOfBriefingId(id, flights) : null), [briefing, id, flights])
  const register = useNotamRegister()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const { selectedId, setSelectedId, setDetailContent } = useDetailPanel()
  const isDesktop = useIsDesktop()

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
  const startingPoint: BriefingRecord | null = useMemo(() => {
    if (!id || pick === "none") return null
    const picked = pick ? (routeBriefings?.find((r) => r.id === pick) ?? (offRoute ? offRouteRecord : null)) : null
    if (picked?.data && picked.id !== id) return picked
    return latest?.data ? latest : null
  }, [id, pick, routeBriefings, offRoute, offRouteRecord, latest])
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

  const onFile = async (file: File | undefined, asStart = false) => {
    if (!file) return
    setBusy(true)
    try {
      const { record, notams, newNotams, aircraft } = await importBriefingFile(file)
      await refreshBriefingCaches()
      if (aircraft) void refreshAllData()
      // Another flight's brief, to prepare this one from: kept as that
      // flight's, and this page stays on this flight.
      if (asStart && record.id !== id) {
        setPick(record.id)
        showToast(`${record.flightNumber} ${record.dep}–${record.arr} · ${formatDay(record.date, { weekday: false })} saved · preparing from it`)
        return
      }
      showToast(`${record.flightNumber} ${record.dep}–${record.arr} briefing saved · ${notams} NOTAMs, ${newNotams} new`)
      if (record.id !== id) router.replace(`/briefing?id=${encodeURIComponent(record.id)}`, { scroll: false })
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
  const counts = useMemo(() => (b && briefing ? notamCounts(groupNotams(b.notams.items, register, briefing.id)) : undefined), [b, briefing, register])
  const prepCounts = useMemo(
    () => (prepRecord?.data ? notamCounts(groupNotams(prepRecord.data.notams.items, register, prepRecord.id)) : undefined),
    [prepRecord, register],
  )
  // The top up: what this flight's brief says differently from the one before it.
  const changes = useMemo(() => (b && startingPoint?.data ? briefingChanges(startingPoint.data, b) : null), [b, startingPoint])

  // The detail panel follows the selection, as Settings' does.
  useEffect(() => {
    if (!briefing || !b) {
      if (flight && flight.departureIcao && flight.arrivalIcao) {
        // Prepared from an earlier brief: what carries over, as this flight's.
        if (prepRecord) {
          if (isSection(selectedId) && [...PREP_KEYS, ...BRIEF_KEYS].includes(selectedId))
            setDetailContent(<BriefingSectionPanel record={prepRecord} section={selectedId} from={fromLabel} />)
          else if (isDesktop) setSelectedId("fpln", { explicit: false })
          else setDetailContent(null)
          return
        }
        // Nothing to start from: the route's and the airports' own notes, the pilot's to write.
        const description = `${flight.flightNumber} ${flight.departureIcao}–${flight.arrivalIcao} · ${formatDay(flight.date, { weekday: false })}`
        if (selectedId === "airports") setDetailContent(<FlightAirportsPanel dep={flight.departureIcao} arr={flight.arrivalIcao} description={description} />)
        else if (selectedId === "fpln") setDetailContent(<RouteNotesPanel dep={flight.departureIcao} arr={flight.arrivalIcao} description={description} />)
        else if (isDesktop) setSelectedId("airports", { explicit: false })
        else setDetailContent(null)
        return
      }
      setDetailContent(null)
      return
    }
    if (selectedId === "changes" && startingPoint) setDetailContent(<BriefingSectionPanel record={briefing} section="changes" changesFrom={startingPoint} />)
    else if (isSection(selectedId) && selectedId !== "changes") setDetailContent(<BriefingSectionPanel record={briefing} section={selectedId} />)
    // explicit:false — a programmatic default must not open the phone's overlay.
    else if (isDesktop) setSelectedId("init-a", { explicit: false })
    else setDetailContent(null)
  }, [briefing, b, flight, prepRecord, fromLabel, startingPoint, selectedId, isDesktop, setDetailContent, setSelectedId])

  const title = b
    ? `${b.flight.number} ${b.flight.dep}–${b.flight.arr}`
    : flight?.departureIcao && flight.arrivalIcao
      ? `${flight.flightNumber} ${flight.departureIcao}–${flight.arrivalIcao}`
      : "Briefing"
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
      {isLoading || briefing === undefined || (briefing === null && !!id && flightsLoading) || (!!flight && routeBriefings === undefined) ? (
        <PageLoading />
      ) : briefing && b ? (
        <div className="space-y-4 px-panel pt-4">
          <p className="text-[13px] tabular-nums text-muted-foreground">
            {formatDay(b.flight.date)} · {b.route.schedDep}–{b.route.schedArr}Z · {b.flight.registration} {b.flight.aircraftType} · OFP{" "}
            {b.flight.ofpVersion}
          </p>
          {changes && startingPoint && (
            <SectionList
              title="Top Up"
              keys={["changes"]}
              render={() => `Since ${briefName(startingPoint)} • ${changesSummary(changes)}`}
              selected={isDesktop ? selectedId : null}
              onSelect={(k) => setSelectedId(k)}
              tone={() => (changes.length ? "text-primary" : undefined)}
            />
          )}
          <BriefingSectionLists b={b} counts={counts} selected={isDesktop ? selectedId : null} onSelect={(k) => setSelectedId(k)} />
        </div>
      ) : flight && flight.departureIcao && flight.arrivalIcao ? (
        <div className="space-y-4 px-panel pt-4">
          <p className="text-[13px] tabular-nums text-muted-foreground">
            {[
              formatDay(flight.date),
              flight.scheduledOut && flight.scheduledIn ? `${flight.scheduledOut}–${flight.scheduledIn}Z` : "",
              [flight.aircraftReg, flight.aircraftType].filter(Boolean).join(" "),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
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
                <span className="block truncate text-xs text-muted-foreground">INIT A to PERF, NOTAMs and INTAMs come with it</span>
              </span>
              <ChevronRight className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          </FormSection>
          <StartFrom
            options={(routeBriefings ?? []).filter((r) => r.id !== id)}
            offRoute={offRoute && offRouteRecord?.data ? offRouteRecord : null}
            chosen={startingPoint}
            latestId={latest?.id ?? null}
            none={pick === "none"}
            busy={busy}
            onChoose={(r) => setPick(r === "none" ? "none" : r.id === latest?.id ? null : r.id)}
            onImport={pickStart}
          />
          {prepRecord?.data ? (
            <BriefingSectionLists
              b={prepRecord.data}
              counts={prepCounts}
              prepFrom={fromLabel}
              selected={isDesktop ? selectedId : null}
              onSelect={(k) => setSelectedId(k)}
            />
          ) : (
            <SectionList
              title="Brief"
              keys={["fpln", "airports"]}
              render={(k) => (k === "fpln" ? "Procedures • FIR · WP · Freq" : `${flight.departureIcao} • ${flight.arrivalIcao}`)}
              selected={isDesktop ? selectedId : null}
              onSelect={(k) => setSelectedId(k)}
            />
          )}
        </div>
      ) : (
        // Inside the page's gutter, as every other page's empty state (it ran edge to edge — Dec 2026 audit).
        <div className="px-panel pt-4">
          <EmptyState
            icon={MapPinned}
            title="No Briefing Yet"
            description={id ? "Import the company's briefing PDF for this flight." : "Import a company briefing PDF, or open one by swiping its flight right in the logbook."}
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

/**
 * The two lists — what is keyed (DIFSRIP) and what is read — each row a
 * Settings row: a muted glyph, the section, one line of what it holds. The
 * line takes a tone only where something asks for attention: a flagged
 * NOTAM, a new one, an alternate whose TAF brings weather over the flight's
 * time there.
 */
function BriefingSectionLists({
  b,
  counts,
  prepFrom,
  selected,
  onSelect,
}: {
  b: Briefing
  counts: { flagged: number; new: number } | undefined
  /** Prepared from an earlier brief (named "TR438 · 22 Nov"): only what carries over is listed. */
  prepFrom?: string
  selected: string | null
  onSelect: (key: BriefingSectionKey) => void
}) {
  const wx = useBriefingWeather(b)
  const concerns = useAlternateConcerns(b, wx)
  const ctx = { notams: counts, groundTempC: groundTempOf(b, wx.briefs) }
  const altTone = concernTone(concerns)
  const tone = (key: BriefingSectionKey) => {
    if (key === "notams" && counts) return counts.flagged ? "text-status-warning" : counts.new ? "text-primary" : undefined
    if (key === "sec" && altTone) return altTone === "unsuitable" ? "text-destructive" : "text-status-warning"
    return undefined
  }
  return (
    <>
      <SectionList
        title={prepFrom ? `Prepare · from ${prepFrom}` : "Prepare · DIFSRIP"}
        keys={prepFrom ? PREP_KEYS : BRIEFING_SECTIONS.filter((s) => s.letter).map((s) => s.key)}
        render={(key) => sectionSummary(key, b, ctx)}
        selected={selected}
        onSelect={onSelect}
        tone={tone}
        footnote={prepFrom ? "Init A, Init B and Perf come with this flight's brief: its aeroplane and load are its own." : undefined}
      />
      <SectionList
        title="Brief"
        keys={BRIEF_KEYS}
        render={(key) => sectionSummary(key, b, ctx)}
        selected={selected}
        onSelect={onSelect}
        tone={tone}
      />
    </>
  )
}

function SectionList({
  title,
  keys,
  render,
  selected,
  onSelect,
  tone,
  footnote,
}: {
  title: string
  keys: BriefingSectionKey[]
  render: (key: BriefingSectionKey) => string
  selected: string | null
  onSelect: (key: BriefingSectionKey) => void
  tone?: (key: BriefingSectionKey) => string | undefined
  /** A line under the rows. */
  footnote?: string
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
              "row-divider flex w-full items-center px-4 py-3.5 text-left transition-colors",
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
              <span className={cn("block truncate text-xs tabular-nums text-muted-foreground", tone?.(key))}>{render(key)}</span>
            </span>
            <ChevronRight className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        )
      })}
      {footnote ? <p className="px-4 py-2.5 text-xs text-muted-foreground">{footnote}</p> : null}
    </FormSection>
  )
}

/**
 * Where a flight with no brief yet starts from: the briefs kept for its
 * route, the last one flown before it ticked by default ("Last flown"), a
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
          [r.id === latestId ? "Last flown" : "", `${r.dep}–${r.arr}`, [r.registration, r.aircraftType].filter(Boolean).join(" ")].filter(Boolean).join(" • "),
          () => onChoose(r),
        ),
      )}
      {row(
        "import",
        false,
        busy ? "Reading the PDF…" : "Another Flight's Briefing",
        "Import its PDF to prepare from",
        onImport,
        <FileUp className="mr-3 h-4 w-4 shrink-0 text-muted-foreground" />,
      )}
      {row(
        "none",
        none || !chosen,
        "Nothing",
        "The route's and airports' own notes only",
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
