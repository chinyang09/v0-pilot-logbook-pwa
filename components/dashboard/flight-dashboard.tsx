"use client"

/**
 * The FLIGHT dashboard — the dashboard's first page, read in the order a
 * pilot's day runs: am I fine (status), where am I in duty and rest (the duty
 * clock), what is this or the next duty (its flights, gates and aeroplane),
 * and what it will be like (weather, crew, when I was last there), then the
 * standing questions (currency, limits).
 *
 * | | A phone | A tablet / desktop |
 * |---|---|---|
 * | layout | ONE SCREEN, NO SCROLL — six columns, the rows counted off the height and stretched to the nav | the WHOLE width (the page holds `useMainPanelFullWidth`), the columns and rows counted off the screen at one cell size (`deckMetrics`), each face given its real width (`faceSizeOn`) so a wide tile lays out more |
 * | a tap on a tile | the tile GROWS into a card over the page (`WidgetSheet`) | the same |
 *
 * The detail panel comes back only for a flight opened from a card.
 *
 * Every figure comes from ONE model (`FlightBrief`) built once a minute, so a
 * tile, its sheet and the panel cannot disagree. Gates, the inbound aeroplane
 * and the weather are asked by themselves, only while the page is on screen
 * and the duty close enough for them to be published (18h for gates, 30h —
 * a TAF's reach — for weather), and never stored.
 */

import * as React from "react"
import { HOME_CLOCK, zoneOf } from "@/lib/utils/home-clock"
import { whenIdle } from "@/lib/utils/idle"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { useAircraftRecords } from "@/hooks/data/use-aircraft-records"
import { useDeckFlights } from "@/hooks/data/use-flights"
import { usePersonnel } from "@/hooks/data/use-crew"
import { useCurrencies } from "@/hooks/data/use-currencies"
import { currencySummary } from "@/lib/utils/dashboard/currency-summary"
import { useFDPData } from "@/hooks/data/use-fdp-data"
import { usePilotStatus } from "@/hooks/data/use-pilot-status"
import { usePageHiddenRef } from "@/hooks/use-page-active"
import { layoutRectOf } from "@/lib/utils/layout-rect"
import { useDayKey } from "@/hooks/use-day-key"
import { flushSync } from "react-dom"
import { dutyEstimate, useDutyLookups } from "@/hooks/use-duty-lookups"
import { LOOKUP_WINDOW_MS } from "@/hooks/use-expected-times"
import { useAirportWeather } from "@/hooks/use-airport-weather"
import { useRunways } from "@/hooks/use-runways"
import { fieldsShut, type FieldShut } from "@/lib/briefing/field-shut"
import { atTimes } from "@/lib/briefing/significant"
import { airportRunways } from "@/lib/runways/ends"
import { useAirportDelays } from "@/hooks/use-airport-delays"
import { usePreferences } from "@/components/providers/preferences-provider"
import { Skeleton } from "@/components/ui/skeleton"
import { ninetyDayRecency } from "@/lib/utils/dashboard-aggregate"
import { dutyFlights } from "@/lib/utils/dashboard/duty-flights"
import { describeDuty } from "@/lib/utils/dashboard/duty-line"
import { dutyWindow } from "@/lib/utils/dashboard/duty-status"
import { fdpMinutesOf } from "@/lib/utils/roster/fdp-calculator"
import { estimateDutyIn, unloggedLegIndex } from "@/lib/utils/dashboard/estimated-in"
import { limitDetails } from "@/lib/utils/dashboard/limit-detail"
import { crewOnDuty, destinationVisits, dutyStations, legTimes } from "@/lib/utils/dashboard/flight-brief"
import { WINDOW_MS, briefStations, stationWindows, type StationWindow } from "@/lib/weather/brief"
import { DEFAULT_HOME_BASE } from "@/lib/utils/roster/days-off"
import { formatInstant, formatZulu } from "@/lib/utils/tz-format"
import { formatDayAt, utcDayOfKey } from "@/lib/utils/date"
import { readAirportsByIcao } from "@/lib/db/stores/reference/airports.store"
import { useAirportsByIcao } from "@/hooks/data/use-airports-by-icao"
import { cn } from "@/lib/utils"
import { usePageTick } from "./flight/instruments"
import { CurrencyFace, currencyRows } from "./flight/currency-face"
import { DutyFace } from "./flight/duty-face"
import { FlightFace } from "./flight/flight-face"
import { LimitsEach, LimitsFace } from "./flight/limits-face"
import { destinationsOf, favouredAt, legAircraft, legConcern } from "./flight/leg-facts"
import { TileRows } from "./flight/tile-rows"
import { dutyTone } from "./flight/duty-clock"
import { useChosenDuty } from "@/hooks/use-dashboard-duty"
import { useDeckPointerMinute, useDeckSettled } from "@/hooks/use-deck-pointer"
import { buildDutyTimeline, restInfoOf, restToNext, withRunningDuties } from "@/lib/utils/roster/duty-timeline"
import { recordLiveLanding, useLiveLandings } from "@/hooks/use-live-landings"
import { recordGates, useSeenGates } from "@/hooks/use-gate-changes"
import { loggedTypeFor } from "@/lib/utils/dashboard/logged-type"
import { gateKey } from "@/lib/utils/dashboard/gate-changes"
import { requestTrackedTimes } from "@/lib/lookup/fill-tracked-times"
import { createRollingIndex } from "@/lib/utils/roster/rolling-at"
import { FLOWN_LINGERS_MS, limitBreaches, limitsAt, limitsTone } from "@/lib/utils/dashboard/deck-timeline"
import { POST_FLIGHT_CHECK_MIN } from "@/lib/utils/roster/regulation-definitions"
import { DeckTimeline } from "./flight/deck-timeline"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { onPushShift } from "@/hooks/use-push-shift"
import { useDetailOverlayCovers, useIsDetailWide } from "@/lib/layout/panel-mode"
import { procedureNamed } from "@/lib/briefing/procedure"
import { displayDayKey } from "@/lib/utils/dashboard/currency-dots"
import { briefAtDay, useBriefAtPointerDay, utcDayOf } from "./flight/at-day"
import { flightBriefingId, noteId, routeRef } from "@/lib/briefing/ids"
import { useBriefingNotesByIds, useBriefingsByIds } from "@/hooks/data/use-briefings"
import { type WeatherState } from "./flight/weather"
import { useDutyAlternates } from "./flight/alternates"
import { AirportFace, airportsOf, stationPoor } from "./flight/airport-tile"
import { WIDGET_TITLE, dutyRows, useWidgetCtx, widgetContent } from "./flight/details"
import { BentoGrid } from "./flight/bento"
import { ArrangeBar } from "./dashboard-actions"
import { setArranging, setCurrentGrid, useArranging, useEnabledTiles, useTileOrder, useTilePositions } from "@/hooks/use-dashboard-layout"
import { daysOffAt, legSun, logbookMonth, ofpBrief, sunEvents } from "@/lib/utils/dashboard/deck-widgets"
import { analyseDaysOff } from "@/lib/utils/roster/days-off"
import { hasCoordinates } from "@/lib/utils/flight-calculations"
import { BriefingFace, DaysOffFace, LogbookFace, SunFace, briefingTone, daysOffTone, logbookTone } from "./flight/extra-widgets"
import { arrangeTiles, fillLayout, columnsOf, faceSizeOn, deckCapacity, deckMetrics, rowsOf, rowsUsed, type DeckMetrics, type TileSize } from "@/lib/utils/dashboard/bento"
import { TILE_HINT_ID, Widget, WidgetSheet, type WidgetAnchor, type WidgetId } from "./flight/widget"
import type { DutyChoice, FlightBrief } from "./flight/model"
import type { DutyPeriod } from "@/types/entities/roster.types"
import type { RequirementState } from "@/lib/utils/dashboard/legality"
import { useAirportCode } from "@/hooks/use-airport-code"
import { useUnheardSince } from "@/lib/sync/last-heard"

/** The tiles a standby or a simulator day has nothing for: no legs, no OFP, no sunrise to fly through. */
const STANDBY_HIDDEN: ReadonlySet<string> = new Set(["flight", "sun", "briefing"])

/** A duty with flying in it — what the flight card can be about. */
const hasFlying = (dp: DutyPeriod) => !dp.dutyKind || dp.dutyKind === "flight" || dp.dutyKind === "positioning"

/** The worst state among some requirements — a card's tint. */
function worstOf(states: RequirementState[]): RequirementState | null {
  if (states.includes("fail")) return "fail"
  if (states.includes("caution") || states.includes("unknown")) return "caution"
  return null
}

/**
 * Each tile's edge — dark cockpit: nothing when all is well, amber for
 * attention, red for action. The reason is lit inside the tile.
 */
function tileTones(brief: FlightBrief): Partial<Record<WidgetId, RequirementState | null>> {
  // The airport tile: an airport of the duty IFR or with a hazard over the
  // duty's times there, or a destination whose favoured runway has a tailwind.
  const airportPoor =
    airportsOf(brief).some(stationPoor) || destinationsOf(brief).some((d) => (favouredAt(brief, d.icao)?.headKt ?? 0) < 0)
  // The flights tile: a leg still to fly that the sources now expect late,
  // whose inbound aeroplane lands too late to turn round in time, which has
  // been retimed, or that the OFP or a live source has on another aeroplane.
  const flightLate = brief.duty.legs.some((_, i) => legConcern(brief, i))
  return {
    duty: dutyTone(brief),
    flight: flightLate ? "caution" : null,
    airport: [...(brief.shut?.values() ?? [])].some((x) => x.stop) ? "fail" : airportPoor || brief.shut?.size ? "caution" : null,
    currency: worstOf(currencyRows(brief).map((r) => r.state)),
    // The limits as the timeline's pointer reads them (`limitsAt`), once it has come to rest.
    limits: limitsTone(limitsAt(brief.rolling, brief.pointerMs ?? brief.now)),
    daysOff: daysOffTone(brief),
    briefing: briefingTone(brief),
    logbook: logbookTone(brief),
  }
}


/** The deck's box as last measured, per screen size and orientation (`screen.*` reads no layout). */
const deckBoxKey = () => (typeof screen === "undefined" ? "" : `ooo:deck-box:${screen.width}x${screen.height}`)
function keptDeckBox(): [number, number] | null {
  try {
    const raw = deckBoxKey() && window.localStorage.getItem(deckBoxKey())
    if (!raw) return null
    const [w, h] = JSON.parse(raw) as [number, number]
    return w > 0 && h > 0 ? [w, h] : null
  } catch {
    return null
  }
}
let lastKeptBox = ""
function keepDeckBox(w: number, h: number) {
  const v = JSON.stringify([w, h])
  if (v === lastKeptBox) return
  lastKeptBox = v
  try {
    if (deckBoxKey()) window.localStorage.setItem(deckBoxKey(), v)
  } catch {
    // Kept for this session only.
  }
}

/** A stacked `TileRows` row, and the gap over the first, px. */
const DUTY_ROW_PX = 43
const DUTY_ROWS_GAP_PX = 9

/** The duty tile with height to spare: its face, then the rows its card adds. */
function WideDuty({ brief, size }: { brief: FlightBrief; size: TileSize }) {
  const rows = dutyRows(brief)
    .filter((r) => !r.morph && !r.pairs && !r.cardOnly)
    // Narrower than a phone's row, the value alone: its words would be cut.
    .map((r) => ({ key: r.label, label: r.label, value: r.value, sub: size.cols >= 2.5 ? r.sub : undefined, tone: r.tone }))
  return (
    <>
      {/* The face keeps the height of its own lines before the rows take any:
          on a phone held sideways the rest was printed over the maxima. */}
      <div className="flex min-h-[86px] flex-1 flex-col">
        <DutyFace brief={brief} size={size} />
      </div>
      <TileRows stacked rows={rows} maxPx={rows.length * DUTY_ROW_PX + DUTY_ROWS_GAP_PX} />
    </>
  )
}

/** A card's header: the face at the card's full width (in face units — thirds of the row). */
const CARD_SIZE: TileSize = { cols: 3, rows: 1 }

/**
 * What a tile shows — the face its card keeps as a header. `size` is where the
 * tile sits on the grid (a face lays itself out for it: the currency's dots
 * look 90 days, six months or a year ahead); `inCard`, the card's header.
 */
function faceOf(id: WidgetId, brief: FlightBrief, size: TileSize, inCard = false, fill = false): React.ReactNode {
  // On the WIDE grid the rows share the page's height, and a tile says more
  // under its face — as many rows as its height holds, the next facts its
  // card holds (`TileRows`).
  const wide = !inCard && fill
  switch (id) {
    case "duty":
      // The duty clock's face; a tile with room says the rest of its card's
      // table under it — in no more height than those rows need: sharing the
      // tile evenly, one row left an empty half and squeezed out the FDP bar.
      if (!wide) return <DutyFace brief={brief} inCard={inCard} size={size} />
      return <WideDuty brief={brief} size={size} />
    case "flight":
      return <FlightFace brief={brief} size={size} inCard={inCard} fill={wide} />
    case "airport":
      return <AirportFace brief={brief} size={size} />
    case "currency":
      return <CurrencyFace brief={brief} size={size} fill={wide} />
    case "limits":
      return (
        <>
          <LimitsFace brief={brief} size={size} fill={wide} />
          {/* Every limit at the pointer, the binding one first. */}
          {wide && size.cols >= 1.25 && <LimitsEach brief={brief} narrow={size.cols < 2.5} />}
        </>
      )
    case "sun":
      return <SunFace brief={brief} size={size} />
    case "daysOff":
      return <DaysOffFace brief={brief} size={size} />
    case "briefing":
      return <BriefingFace brief={brief} />
    case "logbook":
      return <LogbookFace brief={brief} size={size} />
  }
}

/** The tiles read on the POINTER's day (`AT_POINTER_DAY`) — the only ones that re-render as it crosses one. */
const AT_POINTER_DAY: ReadonlySet<WidgetId> = new Set<WidgetId>(["currency", "logbook"])

/**
 * The currency or the logbook tile, as at the pointer's day — its face and
 * its edge — re-rendered as the pointer crosses a day, and nothing else on
 * the deck with it (`useBriefAtPointerDay`).
 */
function PointerDayTile({ id, brief, size, fill, hidden, onOpen }: { id: WidgetId; brief: FlightBrief; size: TileSize; fill: boolean; hidden: boolean; onOpen: React.ComponentProps<typeof Widget>["onOpen"] }) {
  const b = useBriefAtPointerDay(brief)
  const { cols, rows } = size
  const face = React.useMemo(() => faceOf(id, b, { cols, rows }, false, fill), [id, b, cols, rows, fill])
  const tone = id === "currency" ? worstOf(currencyRows(b).map((r) => r.state)) : logbookTone(b)
  return (
    <Widget id={id} label={WIDGET_TITLE[id]} hidden={hidden} onOpen={onOpen} tone={tone} className="flex-1">
      {face}
    </Widget>
  )
}

/**
 * A tile's or card's EDGE read as the pointer moves, not once it rests (the
 * owner, Dec 2026: "card border only updates after timeline scroll stops"):
 * the currency and logbook edges at the pointer's DAY, the limits' at its
 * MINUTE — each re-rendering alone as its key moves. Every other edge is the
 * chosen duty's, which already changes as the pointer crosses one.
 */
function LiveTone({
  id,
  brief,
  fallback,
  children,
}: {
  id: WidgetId
  brief: FlightBrief
  fallback: RequirementState | null
  children: (tone: RequirementState | null) => React.ReactNode
}) {
  if (AT_POINTER_DAY.has(id)) return <DayTone id={id} brief={brief}>{children}</DayTone>
  if (id === "limits") return <LimitsTone brief={brief}>{children}</LimitsTone>
  return <>{children(fallback)}</>
}
function DayTone({ id, brief, children }: { id: WidgetId; brief: FlightBrief; children: (tone: RequirementState | null) => React.ReactNode }) {
  const b = useBriefAtPointerDay(brief)
  return <>{children(id === "currency" ? worstOf(currencyRows(b).map((r) => r.state)) : logbookTone(b))}</>
}
function LimitsTone({ brief, children }: { brief: FlightBrief; children: (tone: RequirementState | null) => React.ReactNode }) {
  const at = useDeckPointerMinute()
  return <>{children(limitsTone(limitsAt(brief.rolling, at ?? brief.now)))}</>
}

/** A card's body as at the pointer's day, re-rendered alone as the pointer crosses one (`useBriefAtPointerDay`). */
function PointerDayBody({ brief, render }: { brief: FlightBrief; render: (b: FlightBrief) => React.ReactNode }) {
  const b = useBriefAtPointerDay(brief)
  return <>{render(b)}</>
}

/** Two boxes the same to half a pixel (a null box only equals a null box). */
function sameBox(a: WidgetAnchor | null, b: WidgetAnchor | null): boolean {
  if (!a || !b) return a === b
  return Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5
}

// Memoised: its page re-renders as the deck hides and comes back (the full
// width, the chips), and nothing it is handed changes then.
export const FlightDashboard = React.memo(function FlightDashboard({ className }: { className?: string }) {
  // The duty under the timeline's pointer (null: the default, in progress or
  // next). Coming back to the page keeps it, and the timeline where it was
  // left (the owner, Nov 2026: "it needs to remember last position") —
  // following now if it was, held where it was scrolled to if not.
  // NOT deferred (the owner, Dec 2026: "currently when scrolling it doesn't
  // change until after scrolling stops"): a deferred render was restarted by
  // every frame of the scroll — the timeline reads the pointer store, and a
  // store that moves under a concurrent render throws it away — so the tiles
  // waited for the scroll to stop. The duty changes only as the pointer
  // crosses into another, so it is one render per duty crossed.
  const chosenId = useChosenDuty()
  // The tiles' EDGES are judged where the pointer comes to rest.
  const pointerMs = useDeckSettled()
  const order = useTileOrder()
  // The tiles ON the deck (the pilot adds and removes them in Arrange).
  const enabledList = useEnabledTiles()
  const enabled = React.useMemo(() => new Set(enabledList), [enabledList])
  // The deck's box decides the grid — six columns or twelve, held landscape
  // or upright — its SQUARE cell (a column's width, and so a row's height),
  // the timeline's height and how many rows of tiles fit under it
  // (`deckMetrics`). Read in a ResizeObserver; the first answer is rendered
  // before the frame paints (flushSync), so a desktop never shows the
  // phone's grid.
  // The FIRST render takes the box last measured on this screen (`keptDeckBox`):
  // a cold start drew the timeline from a typical cell (124px on a phone
  // where the screen gives 120) and the tiles jumped 4px up on the next frame
  // (the flash audit, Dec 2026).
  const [gridBox, setGridBox] = React.useState<DeckMetrics>(() => {
    const kept = keptDeckBox()
    return kept ? deckMetrics(kept[0], kept[1]) : deckMetrics(0, 0)
  })
  const roRef = React.useRef<ResizeObserver | null>(null)
  const deckRef = React.useRef<HTMLDivElement | null>(null)
  // The deck is taller than the screen when its tiles reach the second
  // screen (`deckCapacity`), so its own height is not what decides its cells:
  // ONE SCREEN is the page's scroller less what is not the deck (the bar, the
  // gap over the timeline and the gap over the nav — the probe,
  // `data-deck-probe`). Each size is kept from its own entry (no layout is
  // read off an element the callback was not told about).
  const sizesRef = React.useRef({ width: 0, main: 0, probe: 0 })
  const gridRef = React.useCallback((el: HTMLDivElement | null) => {
    roRef.current?.disconnect()
    roRef.current = null
    deckRef.current = el
    if (!el) return
    const main = el.closest("main")
    const probe = el.querySelector<HTMLElement>("[data-deck-probe]")
    const ro = new ResizeObserver((entries) => {
      const sizes = sizesRef.current
      let ownHeight = 0
      for (const entry of entries) {
        const w = entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width
        const bh = entry.contentBoxSize?.[0]?.blockSize ?? entry.contentRect.height
        if (entry.target === el) {
          sizes.width = Math.round(w)
          ownHeight = bh
        } else if (entry.target === main) sizes.main = bh
        else if (entry.target === probe) sizes.probe = bh
      }
      const px = sizes.width
      const h = main && probe ? Math.round(sizes.main - sizes.probe) : Math.round(ownHeight)
      if (!(px > 0)) return
      const m = deckMetrics(px, h)
      if (px > 0 && h > 0) keepDeckBox(px, h)
      // The store reads the screen's cells (a size's minimum, an added tile's
      // room) — told before the render that uses them.
      if (px > 0) setCurrentGrid(m.grid, { colPx: m.colPx, rowPx: m.cellPx, cols: m.columns, rows: m.rows })
      flushSync(() =>
        setGridBox((b) =>
          b.grid === m.grid && Math.abs(b.widthPx - m.widthPx) < 1 && b.rows === m.rows && b.columns === m.columns && Math.abs(b.cellPx - m.cellPx) < 0.01 && b.timelinePx === m.timelinePx ? b : m,
        ),
      )
    })
    ro.observe(el)
    if (main) ro.observe(main)
    if (probe) ro.observe(probe)
    roRef.current = ro
  }, [])
  const { grid, widthPx: gridPx, cellPx: rowPx, colPx, rows: screenRows, columns: gridColumns, timelinePx } = gridBox
  // Where an added tile looks for room, and what a size's minimum is read against: the grid on screen.
  React.useEffect(
    () => setCurrentGrid(grid, gridPx > 0 ? { colPx, rowPx, cols: gridColumns, rows: screenRows } : undefined),
    [grid, gridPx, colPx, rowPx, gridColumns, screenRows],
  )
  const gridRows = gridPx > 0 ? screenRows : rowsOf(grid)
  // Where a tile may go: more than one screen — the page scrolls under the timeline.
  const capacityRows = deckCapacity(gridRows)
  const columns = gridPx > 0 ? gridColumns : columnsOf(grid)
  const dims = React.useMemo(() => ({ cols: columns, rows: gridRows }), [columns, gridRows])
  const positions = useTilePositions(grid, dims)
  const faceSizeOf = React.useCallback((size: TileSize) => faceSizeOn(size, grid, gridPx > 0 ? colPx : 0, rowPx), [grid, gridPx, colPx, rowPx])
  // A tile with room under its face says the next facts its card holds, as
  // many as fit (`TileRows`): every tile on the wide grid, and on a phone a
  // tile the pilot made tall enough for them — a home screen has spaces, but
  // not inside a tile.
  const fillsRoom = (size: TileSize) => grid !== "narrow" || size.rows >= 1.5
  const arranging = useArranging()
  const now = usePageTick()
  const { preferences } = usePreferences()
  const display = preferences?.display
  const authority = preferences?.logging?.authority ?? "CAAS"
  const { flights, isLoading: flightsLoading } = useDeckFlights()
  const { personnel } = usePersonnel()
  const { currencies } = useCurrencies()
  // Every airport the logbook names, read once at idle (`readAirportsByIcao`
  // remembers them), so a duty the timeline scrolls onto draws its cities,
  // names and local times in the frame it is chosen rather than after a read.
  const logbookAirports = React.useMemo(() => {
    const s = new Set<string>()
    for (const f of flights) {
      if (f.departureIcao) s.add(f.departureIcao.toUpperCase())
      if (f.arrivalIcao) s.add(f.arrivalIcao.toUpperCase())
    }
    return [...s].sort().join(",")
  }, [flights])
  React.useEffect(() => {
    if (!logbookAirports) return
    whenIdle(() => void readAirportsByIcao(logbookAirports.split(",")).catch(() => {}))
  }, [logbookAirports])
  const { allDutyPeriods, pastDuties, heldDates } = useFDPData()
  // The timeline: every duty as blocks (the FDP page's model), and the
  // rolling limits read off them at the pointer.
  const flightsById = React.useMemo(() => new Map(flights.map((f) => [f.id, f])), [flights])
  const blocks = React.useMemo(() => buildDutyTimeline(allDutyPeriods, flightsById), [allDutyPeriods, flightsById])
  const rolling = React.useMemo(() => createRollingIndex(blocks), [blocks])
  const dayKey = useDayKey()
  const breaches = React.useMemo(
    () => limitBreaches(rolling, blocks).map((b) => b.limit.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dayKey is the "now" input
    [rolling, blocks, dayKey],
  )
  const recency = React.useMemo(
    () => ninetyDayRecency(flights),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dayKey is the "now" input
    [flights, dayKey],
  )
  const { status, isLoading: statusLoading } = usePilotStatus(recency, now, breaches, display)

  /* ── The duty the page is about ──────────────────────────────────────── */
  // A flight duty in progress; else a STANDBY in progress or one that comes
  // before the next flight duty (the owner, Nov 2026: on standby the flight
  // tiles are not applicable — the page is about the standby); else the next
  // flight duty.
  const onDuty = status.duty.phase === "on_duty" && status.duty.active !== null
  const sbyNow = status.duty.standby && !status.duty.standby.activated ? status.duty.standby : null
  const searchMinute = Math.floor(now / 60_000)
  const nextReportMs = status.duty.next?.reportMs
  const nextStandby = React.useMemo(() => {
    if (onDuty || sbyNow) return null
    const now = searchMinute * 60_000
    const before = nextReportMs ?? Infinity
    let best: { atMs: number; id: string } | null = null
    for (const dp of allDutyPeriods) {
      if (dp.dutyKind !== "standby") continue
      const w = dutyWindow(dp)
      if (!w || w.startMs <= now || w.startMs >= before) continue
      if (!best || w.startMs < best.atMs) best = { atMs: w.startMs, id: dp.id }
    }
    return best
  }, [allDutyPeriods, onDuty, sbyNow, nextReportMs, searchMinute])
  const defaultAt = onDuty
    ? status.duty.active!.startMs
    : sbyNow
      ? sbyNow.startMs
      : (nextStandby?.atMs ?? status.duty.next?.reportMs ?? null)
  const defaultId = onDuty ? status.duty.active!.id : sbyNow ? sbyNow.id : (nextStandby?.id ?? status.duty.next?.id ?? null)
  // Every duty the timeline can select — flying, a standby or a simulator —
  // past ones included, in time order. The default (in progress or next) is
  // among them; where the pipeline names it otherwise, it is put in where it
  // falls.
  const selectable = React.useMemo(
    () => new Set(allDutyPeriods.filter((dp) => hasFlying(dp) || dp.dutyKind === "standby" || dp.dutyKind === "training" || dp.dutyKind === "ground").map((dp) => dp.id)),
    [allDutyPeriods],
  )
  const choices: DutyChoice[] = React.useMemo(() => {
    const list: DutyChoice[] = allDutyPeriods
      .filter((dp) => selectable.has(dp.id))
      .map((dp) => ({ period: dp, atMs: dutyWindow(dp)?.startMs ?? NaN }))
      .filter((c) => Number.isFinite(c.atMs))
      .sort((a, b) => a.atMs - b.atMs)
    if (defaultAt !== null && !list.some((c) => c.period?.id === defaultId)) {
      const byId = defaultId ? allDutyPeriods.find((dp) => dp.id === defaultId) ?? null : null
      const at = list.findIndex((c) => c.atMs > defaultAt)
      list.splice(at < 0 ? list.length : at, 0, { atMs: defaultAt, period: byId })
    }
    return list
  }, [allDutyPeriods, selectable, defaultAt, defaultId])
  const defaultIndex = defaultAt === null ? choices.length : choices.findIndex((c) => (defaultId && c.period?.id === defaultId) || (!c.period && c.atMs === defaultAt))
  const pickedIndex = chosenId === null ? -1 : choices.findIndex((c) => c.period?.id === chosenId)
  // Just flown, and the rest from it not begun: still what the page is about
  // (`choosableOf` holds the timeline's pointer to it alike).
  const flown = !onDuty && !sbyNow ? status.duty.justFinished : null
  const flownIndex =
    flown && now < Math.max(flown.debriefMs, flown.endMs + POST_FLIGHT_CHECK_MIN * 60_000) + FLOWN_LINGERS_MS
      ? choices.findIndex((c) => c.period?.id === flown.id && hasFlying(c.period))
      : -1
  const at = pickedIndex >= 0 ? pickedIndex : flownIndex >= 0 ? flownIndex : defaultIndex
  const justFlown = flownIndex >= 0 && at === flownIndex
  const choice = choices[at] ?? null
  // Steps from the default: 0 the duty in progress or next, above it a later
  // duty, below it one already flown.
  const index = at - Math.max(0, defaultIndex)
  const current = onDuty && index === 0
  const dutyAtMs = choice?.atMs ?? null
  // The chosen duty is a standby or a simulator day: no flights, no airports —
  // its window only. A simulator was taken for a flight duty: an empty "SIM"
  // tile, an "FDP" it has none of, and "Off Duty" while in it.
  const standby = React.useMemo(() => {
    const dp = choice?.period
    if (!dp || (dp.dutyKind !== "standby" && dp.dutyKind !== "training" && dp.dutyKind !== "ground")) return null
    const w = dutyWindow(dp)
    if (!w) return null
    // A ground duty is read as a simulator day is: a window, and what it was.
    if (dp.dutyKind === "ground") {
      return { startMs: w.startMs, endMs: w.endMs, current: index === 0 && onDuty, code: "Ground Duty", sessions: [], about: dp.groundLabel || dp.groundCode }
    }
    if (dp.dutyKind === "training") {
      return {
        startMs: w.startMs,
        endMs: w.endMs,
        current: index === 0 && onDuty,
        code: "Simulator",
        sessions: (dp.flightIds ?? []).flatMap((id) => flightsById.get(id) ?? []),
      }
    }
    return {
      startMs: w.startMs,
      endMs: w.endMs,
      sessions: null,
      current: index === 0 && !!sbyNow && sbyNow.id === dp.id,
      code: dp.standbyKind === "airport" ? "Airport Standby" : "Standby",
    }
  }, [choice, index, sbyNow, onDuty, flightsById])
  const fdp = React.useMemo(() => {
    if (current || !choice || standby) return null
    if (index === 0 && status.duty.next) {
      const n = status.duty.next
      return n.plannedFdpMinutes > 0 ? { planned: n.plannedFdpMinutes, max: n.maxFdpMinutes } : null
    }
    const dp = choice.period
    return dp && dp.maxFdpMinutes > 0 ? { planned: fdpMinutesOf(dp), max: dp.maxFdpMinutes } : null
  }, [current, choice, index, status.duty.next, standby])
  // The limits in detail, as of the minute: the chosen duty's share when it
  // is not counted yet.
  const nowMinute = Math.floor(now / 60_000)
  const limitDetail = React.useMemo(
    () => limitDetails(pastDuties, allDutyPeriods, nowMinute * 60_000, choice?.period ?? null),
    [pastDuties, allDutyPeriods, nowMinute, choice],
  )
  const legs = React.useMemo(
    () => (dutyAtMs === null || standby ? [] : dutyFlights(flights, dutyAtMs)),
    [flights, dutyAtMs, standby],
  )
  const times = React.useMemo(() => legs.map(legTimes), [legs])
  const lookupsClose = dutyAtMs !== null && !standby && Math.abs(dutyAtMs - now) <= LOOKUP_WINDOW_MS
  // Within three hours of it, or on it, a delay moves by the minute: ask more often.
  const lookupsFast = dutyAtMs !== null && (current || Math.abs(dutyAtMs - now) <= 3 * 3600_000)
  const lookups = useDutyLookups(lookupsClose ? dutyAtMs : null, { fast: lookupsFast })
  // The duty's estimated IN: the logbook's times, then the sources' live ones.
  const estimateNow = current ? nowMinute * 60_000 : null
  // On the duty in progress a leg off blocks and not down cannot land in the
  // past: the estimate is held at now (re-read each minute, `estimateNow`).
  const estimate = React.useMemo(() => dutyEstimate(legs, lookupsClose ? lookups.lookups : null, estimateNow), [legs, lookupsClose, lookups.lookups, estimateNow])
  // When each leg is now EXPECTED: what a forecast, an alternate and the sun
  // are read at. Read at the schedule, a flight three hours late was shown the
  // wrong lines of the TAF.
  const expected = React.useMemo(
    () => times.map((t, i) => ({ ...t, departMs: estimate?.legs[i]?.outMs ?? t.departMs, arriveMs: estimate?.legs[i]?.inMs ?? t.arriveMs })),
    [times, estimate],
  )
  // A leg that should be down with no IN: what is missing is the IN, so the
  // duty says THAT, in amber, never an FDP exceeded that nothing shows.
  const unloggedAt = React.useMemo(() => (estimateNow === null ? -1 : unloggedLegIndex(legs, estimate, estimateNow)), [legs, estimate, estimateNow])
  const unlogged = legs[unloggedAt] ?? null
  // Missing here, it may be logged on the phone: this device has not heard since it was due in.
  const unheardMs = useUnheardSince(unlogged ? (estimate?.legs[unloggedAt]?.dueMs ?? estimate?.legs[unloggedAt]?.inMs ?? null) : null)
  // A leg a live source has down — and the pilot has not logged yet — is
  // remembered by FLIGHT (`recordLiveLanding`), so it ends its duty on the
  // timeline and in the duty status whichever duty is chosen. Keyed on the
  // choice, it flashed: the landing ended the duty, the choice moved on, the
  // landing went with it and the duty ran on again (the owner's report).
  // A new landing also asks for the flight's tracked times at once, so the
  // leg is LOGGED (`fill-tracked-times.ts`) as soon as its IN is recorded.
  React.useEffect(() => {
    if (!estimate) return
    let landed = false
    legs.forEach((f, i) => {
      const e = estimate.legs[i]
      if (!f.inTime && e && (e.inKind === "actual" || e.onMs !== undefined) && e.inMs !== null && e.inMs <= Date.now()) landed = recordLiveLanding(f.id, e.inMs) || landed
    })
    if (landed) requestTrackedTimes()
  }, [estimate, legs])
  const landings = useLiveLandings()
  // A duty still being flown past its planned end runs on along the timeline
  // to now — or to its landing — so the pointer following now stays inside it
  // rather than passing on to the next duty (`withRunningDuties`).
  const deckBlocks = React.useMemo(() => withRunningDuties(blocks, nowMinute * 60_000, landings), [blocks, nowMinute, landings])
  // What that IN leaves of the rest before the NEXT duty: late tonight is
  // short tomorrow, and nothing said so until the duty was over.
  const restAfter = React.useMemo(
    () => ((index === 0 || justFlown) && !standby && !unlogged && estimate && choice?.period ? restToNext(blocks, choice.period.id, estimate.ms) : null),
    [blocks, index, justFlown, standby, unlogged, estimate, choice],
  )
  // A later duty read while one is being flown: its rest as the logbook's OUTs
  // now leave it, not as the roster had it.
  const active = status.duty.phase === "on_duty" ? status.duty.active : null
  const period = React.useMemo(() => {
    const dp = choice?.period ?? null
    const block = dp?.restBefore ? blocks.find((b) => b.id === dp.id) : null
    if (!dp?.restBefore || !block?.restBefore) return dp
    // Its minimum and its shortfall are the timeline's, as on the FDP page.
    const asRostered = { ...dp, restBefore: restInfoOf(dp.restBefore, block.restBefore) }
    if (index <= 0 || !active || block.restBefore.previousId !== active.id) return asRostered
    const flying = dutyFlights(flights, active.startMs)
    const est = estimateDutyIn(flying, {}, null, nowMinute * 60_000)
    if (!est || unloggedLegIndex(flying, est, nowMinute * 60_000) >= 0) return asRostered
    const rest = restToNext(blocks, active.id, est.ms)?.rest
    return rest ? { ...dp, restBefore: restInfoOf(dp.restBefore, rest) } : asRostered
  }, [choice, index, active, blocks, flights, nowMinute])
  // The gates last seen at each leg end stand in where the lookups have none:
  // offline in the air, and on a flown duty the sources no longer answer for.
  const seenGates = useSeenGates()
  const codes = useAirportCode()
  const info = React.useMemo(
    () =>
      lookupsClose && lookups.legs.length > 0
        ? describeDuty(lookups.legs, lookups.lookups, lookups.loading, lookups.refresh, seenGates)
        : legs.length > 0
          ? describeDuty(legs, null, false, lookups.refresh, seenGates)
          : null,
    [lookupsClose, lookups.legs, lookups.lookups, lookups.loading, lookups.refresh, seenGates, legs],
  )
  // Every PUBLISHED gate seen is remembered by leg end, so a later answer
  // naming another gate shows as a change on the ticket ("B14, was B12" —
  // `gate-changes.ts`). An expected gate (across a short turn) is a guess.
  React.useEffect(() => {
    if (!info) return
    const seen: { key: string; gate: string }[] = []
    lookups.legs.forEach((l, i) => {
      const g = info.legGates[i]
      if (!g) return
      if (g.dep && !g.depFrom) seen.push({ key: gateKey(l.id, "dep"), gate: g.dep })
      if (g.arr && !g.arrFrom) seen.push({ key: gateKey(l.id, "arr"), gate: g.arr })
    })
    recordGates(seen)
  }, [info, lookups.legs])

  /* ── Crew and destinations ───────────────────────────────────────────── */
  const crew = React.useMemo(
    () => crewOnDuty(legs, flights, personnel ?? [], utcDayOfKey(dayKey)),
    [legs, flights, personnel, dayKey],
  )
  const legCrew = React.useMemo(
    () => legs.map((l) => crewOnDuty([l], flights, personnel ?? [], utcDayOfKey(dayKey), legs)),
    [legs, flights, personnel, dayKey],
  )
  const firstDepart = times[0]?.departMs ?? dutyAtMs
  const destinations = React.useMemo(
    () => (legs.length ? destinationVisits(legs, flights, firstDepart ?? Infinity) : []),
    [legs, flights, firstDepart],
  )
  // The currencies as they stand on the POINTER's day, as the limits are read
  // at the pointer (the owner, Dec 2026: scrolled to 19 Dec the tile showed
  // today's dots — "it should be updating day to day"); following now, today.
  // A later duty chosen without the pointer there (a jump still travelling)
  // is forecast to its report. And today is worked out from the clock, not the
  // figures stored when the currencies were read: the page is kept alive for days.
  // The pointer's DAY, live as it scrolls — one render per day crossed — on
  // the clock the pilot reads (UTC under Zulu), so the currency tile's day is
  // the limits tile's (the owner, Dec 2026: limits at 18 Dec, currencies at 19).
  // That is done in the two tiles alone (`briefAtDay`, `AtPointerDay`): read
  // here, every tile on the deck re-rendered at each midnight a scroll crossed.
  const zulu = display?.useZuluTime !== false
  const dayKeyOf = React.useCallback((ms: number) => displayDayKey(ms, zulu), [zulu])
  const todayKey = dayKeyOf(now)
  const dutyInMs = expected[expected.length - 1]?.arriveMs ?? null
  const currencyAsOfMs = index !== 0 && !justFlown && dutyAtMs !== null ? dutyAtMs : null
  const currency = React.useMemo(
    () => currencySummary(currencies, dutyAtMs, currencyAsOfMs, now, dutyInMs),
    [currencies, dutyAtMs, currencyAsOfMs, now, dutyInMs],
  )
  // A standby is kept at home base: its airport is the one a call-out flies
  // from (the owner, round 52: a standby left the airport tile's cells empty).
  // With nothing rostered, home base too: its METAR is now whatever the
  // roster holds (the tile read "No duty ahead" over an empty cell — Dec 2026 audit).
  const stations = React.useMemo(() => (standby || legs.length === 0 ? [DEFAULT_HOME_BASE[0]] : dutyStations(legs)), [standby, legs])
  const airports = useAirportsByIcao(stations)
  // How late they are running, once it bears on the duty.
  const delays = useAirportDelays(stations, dutyAtMs !== null && Math.abs(dutyAtMs - now) <= LOOKUP_WINDOW_MS)
  // Their runways, kept on the device: which there are, and the thresholds the one in USE is told by.
  const runways = useRunways(stations, stations.length > 0)

  /* ── Weather ─────────────────────────────────────────────────────────── */
  // Live, whatever the duty's distance (the owner: "pull real time weather
  // instead of waiting"): the METAR is now; a TAF is read over the duty's
  // times once they are within its reach.
  const weatherClose = stations.length > 0
  const wx = useAirportWeather(stations, weatherClose)
  // The airport the weather tile shows: where the duty is going next.
  const weatherStation = React.useMemo(() => {
    if (standby) return stations[0] ?? null
    const next = legs.find((l) => !l.inTime) ?? legs[legs.length - 1]
    return (next?.arrivalIcao || "").toUpperCase() || stations[0] || null
  }, [standby, legs, stations])
  // On a standby, its TAF is read over the window a call-out could fly in:
  // the standby, and an hour past its end.
  const windows = React.useMemo<StationWindow[]>(
    () =>
      standby?.sessions
        ? []
        : standby
        ? [{ station: stations[0], role: "dep", label: "SBY", atMs: standby.startMs, fromMs: standby.startMs, toMs: standby.endMs + WINDOW_MS }]
        : stationWindows(expected),
    [standby, stations, expected],
  )
  const stationBriefs = React.useMemo(() => briefStations(stations, windows, wx.weather), [stations, windows, wx.weather])
  const weather: WeatherState = React.useMemo(
    () => ({
      briefs: stationBriefs,
      asked: weatherClose && stations.length > 0,
      loading: wx.loading,
      refreshing: wx.refreshing,
      failed: wx.failed,
      refreshFailed: wx.refreshFailed,
      checkedAt: wx.weather?.checkedAt ?? null,
      sourceAt: wx.weather ? Math.max(wx.weather.fetchedAt.metar, wx.weather.fetchedAt.taf) || null : null,
      stale: !!wx.weather?.stale,
      saved: wx.saved,
      refresh: wx.refresh,
    }),
    [stationBriefs, weatherClose, stations.length, wx.loading, wx.refreshing, wx.failed, wx.refreshFailed, wx.weather, wx.saved, wx.refresh],
  )

  // Each leg's imported briefing: its OFP names the aeroplane planned for it
  // (the same ids the alternates ask, so one read serves both).
  const planIds = React.useMemo(() => legs.filter((l) => l.flightNumber).map((l) => flightBriefingId(l)), [legs])
  const planRecords = useBriefingsByIds(planIds)
  const planned = React.useMemo(() => {
    return legs.map((l) => {
      const r = l.flightNumber ? planRecords.get(flightBriefingId(l)) : undefined
      return r?.registration ? { registration: r.registration, aircraftType: r.aircraftType, ofp: r.ofpVersion } : null
    })
  }, [legs, planRecords])

  // The runways and procedures each OFP plans, and what the pilot has kept
  // about the duty's routes and airports — for the airport card.
  const plannedRoutes = React.useMemo(() => {
    return legs.map((l) => {
      const d = l.flightNumber ? planRecords.get(flightBriefingId(l))?.data : undefined
      return d ? { depRunway: d.route.depRunway, arrRunway: d.route.arrRunway, sid: procedureNamed(d.sid), star: procedureNamed(d.star) } : null
    })
  }, [legs, planRecords])
  // What those briefings have shut at the hours the legs are now expected, to
  // five minutes: a delay can run a flight into a closure it was planned clear of.
  const dueKey = expected.map((t) => [t.departMs, t.arriveMs].map((ms) => (ms === null ? "" : Math.round(ms / 300_000))).join("/")).join("|")
  const shut = React.useMemo(() => {
    const names = Object.fromEntries(Object.entries(runways).map(([id, geo]) => [id, airportRunways(geo).map((r) => r.id)]))
    const out = new Map<string, FieldShut & { flight: string }>()
    legs.forEach((l, i) => {
      const d = l.flightNumber ? planRecords.get(flightBriefingId(l))?.data : undefined
      const [depMs, arrMs] = (dueKey.split("|")[i] ?? "").split("/").map((v) => (v ? Number(v) * 300_000 : null))
      if (!d || depMs == null || arrMs == null || l.inTime) return
      for (const f of fieldsShut(atTimes(d, { depMs, arrMs }), names, { dep: !!l.outTime, arr: false })) if (!out.get(f.icao)?.stop) out.set(f.icao, { ...f, flight: l.flightNumber })
    })
    return out
  }, [legs, planRecords, dueKey, runways])
  const noteIds = React.useMemo(
    () => [
      ...legs.filter((l) => l.departureIcao && l.arrivalIcao).map((l) => noteId("route", routeRef(l.departureIcao, l.arrivalIcao))),
      ...new Set(legs.flatMap((l) => [l.departureIcao, l.arrivalIcao]).filter(Boolean).map((icao) => noteId("airport", icao))),
    ],
    [legs],
  )
  const notes = useBriefingNotesByIds(noteIds)

  // Every aeroplane the duty names, as the aircraft database spells and types it.
  const fleetRegs = React.useMemo(() => {
    const out = legs.map((l) => l.aircraftReg || "")
    for (const p of planned) if (p) out.push(p.registration)
    const l = lookupsClose ? lookups.lookups : null
    if (l) {
      out.push(l.inboundRegistration)
      for (const g of Object.values(l.gates)) if (g?.status === "done") out.push(g.gates.flight.registration)
    }
    return out.filter(Boolean)
  }, [legs, planned, lookupsClose, lookups.lookups])
  const fleet = useAircraftRecords(fleetRegs)
  // Where no registration is known yet, the TYPE the logbook flies the leg on.
  const loggedTypes = React.useMemo(() => legs.map((l) => loggedTypeFor(l, flights)), [legs, flights])

  /* ── The tiles a pilot adds — each worked out only while it is on the deck ── */
  const sunOn = enabled.has("sun")
  const sun = React.useMemo(() => {
    if (!sunOn) return null
    const at = (icao: string) => {
      const a = airports.get((icao || "").toUpperCase())
      return a && hasCoordinates(a) ? { lat: a.latitude, lon: a.longitude } : null
    }
    const sunLegs = legs.map((l, i) =>
      legSun({ id: l.id, flight: l.flightNumber || "", departMs: expected[i]?.departMs ?? null, arriveMs: expected[i]?.arriveMs ?? null, from: at(l.departureIcao), to: at(l.arrivalIcao) }),
    )
    // The sun at each airport of the duty, from the duty's start (else now).
    const from = times[0]?.departMs ?? dutyAtMs ?? 0
    const places = stations
      .map((icao) => ({ icao, p: at(icao) }))
      .filter((x): x is { icao: string; p: { lat: number; lon: number } } => x.p !== null)
      .map(({ icao, p }) => ({ icao, events: from ? sunEvents(p, from) : [] }))
    return { legs: sunLegs, places }
  }, [sunOn, legs, expected, times, airports, stations, dutyAtMs])
  const daysOffOn = enabled.has("daysOff")
  const daysOffResult = React.useMemo(() => (daysOffOn ? analyseDaysOff(blocks, { held: heldDates }) : null), [daysOffOn, blocks, heldDates])
  // By the home day being read, so it is worked out again when that changes.
  const offFromMs = Math.floor(((pointerMs ?? now) + 288e5) / 864e5) * 864e5 - 288e5
  const daysOff = React.useMemo(() => {
    const w = choice?.period ? dutyWindow(choice.period) : null
    if (!daysOffResult || !w) return null
    return daysOffAt(daysOffResult, blocks, w.startMs, w.endMs, offFromMs)
  }, [daysOffResult, blocks, choice, offFromMs])
  const ofp = React.useMemo(() => {
    return legs.map((l) => {
      const r = l.flightNumber ? planRecords.get(flightBriefingId(l)) : undefined
      return r?.data ? ofpBrief(r.data) : null
    })
  }, [legs, planRecords])
  // The logbook as at the duty; at the timeline's pointer in its own tile (`briefAtDay`).
  const logbook = React.useMemo(() => {
    return logbookMonth(flights, dutyAtMs ?? now, utcDayOfKey(dayKey))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the month moves with the duty, not each minute of `now`
  }, [flights, dutyAtMs, dayKey])
  const extras = React.useMemo(() => ({ sun, daysOff, ofp, logbook }), [sun, daysOff, ofp, logbook])

  /* ── Formatting ──────────────────────────────────────────────────────── */
  // The timeline pointer's second clock (the owner, Dec 2026: "include local
  // base time"): home base beside Zulu, Zulu beside home base — the FDP page's rule.
  const otherClock = React.useCallback(
    (ms: number) =>
      display?.useZuluTime !== false
        ? `${formatInstant(ms, { ...display, useZuluTime: false })} ${HOME_CLOCK}`
        : formatZulu(ms, display),
    [display],
  )
  // Stable while the display settings are: the timeline takes them as props,
  // and made inside `brief` they were new functions every time ANY of its
  // inputs moved — a lookup answering redrew the timeline and its rolling
  // digits along with the tiles.
  const clock = React.useCallback((ms: number) => formatInstant(ms, display), [display])
  const day = React.useCallback(
    (ms: number) => formatDayAt(ms, zoneOf(display?.useZuluTime !== false), { year: false }),
    [display],
  )
  const brief: FlightBrief = React.useMemo(
    () => ({
      status: unlogged ? { ...status, dutyState: "warning" } : status,
      now,
      display,
      authority,
      duty: {
        atMs: dutyAtMs,
        inMs: dutyInMs,
        current,
        choices,
        index,
        period,
        fdp,
        restAfter,
        legs,
        times,
        expected,
        lookups: lookupsClose ? lookups.lookups : null,
        info,
        lookupsLoading: lookups.loading,
        refreshLookups: lookups.refresh,
        estimate,
        unlogged,
        unheardMs,
        standby,
        heldDates,
      },
      limits: limitDetail,
      rolling,
      pointerMs,
      extras,
      sources: { currencies, flights, zulu },
      recencyLapseIso: recency.lapseIso,
      currencyAsOfMs: currencyAsOfMs ?? now,
      currencyDay: currencyAsOfMs === null ? todayKey : dayKeyOf(currencyAsOfMs),
      crew,
      legCrew,
      currency,
      destinations,
      airports,
      fleet,
      loggedTypes,
      planned,
      plannedRoutes,
      shut,
      notes,
      delays,
      runways,
      weather,
      weatherStation,
      code: codes.code,
      short: codes.short,
      clock,
      day,
    }),
    [status, now, display, authority, dutyAtMs, dutyInMs, current, choices, index, period, fdp, restAfter, legs, times, expected, lookupsClose, lookups.lookups, info, lookups.loading, lookups.refresh, estimate, unlogged, unheardMs, standby, heldDates, limitDetail, recency.lapseIso, currencyAsOfMs, todayKey, dayKeyOf, crew, legCrew, currency, destinations, airports, fleet, loggedTypes, planned, plannedRoutes, shut, notes, delays, runways, weather, weatherStation, codes, clock, day, rolling, pointerMs, extras, currencies, flights, zulu],
  )
  // The airport card's alternates, asked while the page is up (the route reads
  // the stored TAF snapshot — no request to the source): asked only when the
  // card opened, they landed after its morph and the card grew at the end.
  useDutyAlternates(brief, legs.length > 0)

  /* ── Opening a widget ────────────────────────────────────────────────── */
  // The tile is hidden for its card's whole life: the card's surface covers
  // it exactly when it opens and when it has gone back. On a desktop too —
  // the page takes the whole width, and the detail panel comes back only
  // for a flight opened from a card.
  const [sheet, setSheet] = React.useState<{ id: WidgetId; anchor: WidgetAnchor; size: TileSize; region: WidgetAnchor | null } | null>(null)
  // A standby has no legs, no OFP and no sunrise to fly through: those tiles
  // step aside (the airport stays — it reads home base). Their cells are not
  // left empty (the owner, round 52: "ugly gaps in the grid"): the duty takes
  // the flights' place and the tiles round a gap grow into it
  // (`fillLayout`), worked out from the pilot's own arrangement and never
  // stored. Arranging shows that arrangement as it is.
  const shown = React.useMemo(
    () => order.filter((id) => enabled.has(id) && !(standby && STANDBY_HIDDEN.has(id))),
    [order, enabled, standby],
  )
  const deckPositions = React.useMemo(() => {
    if (!standby || arranging) return positions
    const all = arrangeTiles(order.filter((id) => enabled.has(id)), positions, columns, capacityRows)
    // The gaps a standby leaves are filled inside the rows the tiles use —
    // never down into the empty room of the second screen.
    const rows = rowsUsed(all, gridRows)
    const out = { ...positions }
    for (const p of fillLayout(all, shown, columns, rows, [["flight", "duty"]])) out[p.id] = { col: p.col, row: p.row, cols: p.cols, rows: p.rows }
    return out
  }, [standby, arranging, positions, columns, gridRows, capacityRows, order, enabled, shown])
  // Where each tile sits — a card opens from its tile at that size.
  const placedSizes = React.useMemo(
    () =>
      new Map<WidgetId, TileSize>(
        arrangeTiles(shown, deckPositions, columns, capacityRows).map((p) => [p.id, faceSizeOf({ cols: p.cols, rows: p.rows })]),
      ),
    [shown, deckPositions, columns, capacityRows, faceSizeOf],
  )
  const nav = useWidgetCtx()
  // A card takes the GRID's place (the owner, Dec 2026: "the card takes over
  // the space of the grid. And the timeline is still accessible. Card can be
  // collapsed anytime, and another widget can be expanded" — after a tiling
  // window manager, where the focused window fills the space and the others
  // wait). Read off the grid's scroller at the tap, and again on a resize.
  // The card takes the part of the grid that is ON SCREEN — down to where
  // the grid's foot rests (the scroller's bottom less the deck's own bottom
  // clearance). (The page has had no large title since Dec 2026.)
  //
  // Every box is read where LAYOUT puts it (`layoutRectOf`), never where it
  // is drawn: the re-reads below run on the way back to the deck and on a
  // resize or a scroll, and Back from a page a card led to (FDP, Currencies,
  // a briefing) slides the deck in from a tenth of the screen to the left
  // (`nav-from-left`). A box read mid-slide was stored, and the card stayed
  // that far out to the left until it was collapsed (the owner's video, Dec
  // 2026).
  const gridBoxNow = React.useCallback((): WidgetAnchor | null => {
    const deck = deckRef.current
    const g = deck?.querySelector("[data-bento-scroll]")
    if (!deck || !g) return null
    const r = layoutRectOf(g)
    if (r.width <= 0 || r.height <= 0) return null
    const scroller = deck.closest("main")
    const pad = deck.parentElement ? parseFloat(getComputedStyle(deck.parentElement).paddingBottom) || 0 : 0
    const foot = scroller ? layoutRectOf(scroller).bottom - pad : r.bottom
    // Under the timeline, which stays at the top as the tiles scroll under it.
    const headEl = deck.querySelector("[data-deck-head]")
    const head = headEl ? layoutRectOf(headEl) : null
    const top = Math.max(r.top, head ? head.bottom : r.top)
    const height = Math.max(0, Math.min(r.bottom, foot) - top)
    return height > 0 ? { left: r.left, top, width: r.width, height } : null
  }, [])
  const open = React.useCallback(
    (id: WidgetId, tile: WidgetAnchor) => {
      // The tile is where it was tapped, and nothing scrolls. (The timeline was
      // brought to where it sticks first, from when the page had a large title;
      // measured down the SCREEN, it threw the deck down by the height of the
      // update banner on every card opened under one: the owner, Dec 2026.)
      setSheet({ id, anchor: tile, size: placedSizes.get(id) ?? CARD_SIZE, region: gridBoxNow() })
      nav.prefetchSection(id)
    },
    [placedSizes, nav, gridBoxNow],
  )

  // A flight opened FROM a card is shown OVER the card, which stays open
  // under it (the owner, Nov 2026: back from the flight, the card should
  // "stay open without contents moving"): the card is set aside, not closed
  // (`WidgetSheet`'s `suspended`), and shown again as it was once the flight
  // has closed. Another flight chosen from the form keeps it set aside; the
  // page left behind closes it.
  const { selectedId } = useDetailPanel()
  const [behind, setBehind] = React.useState<{ flightId: string; seen: boolean } | null>(null)
  // Whether the page is on screen is read WITHOUT rendering it
  // (`usePageHiddenRef`): as `usePageActive` / `useRouteShown` here, the deck
  // rendered once more each time it hid — its root, the grid, every tile and
  // the timeline (60 components) — for answers nothing on screen showed. Only
  // an open card is drawn differently off the page (set aside, its tile
  // drawn), so `away` changes only while one is open.
  const sheetOpenRef = React.useRef(false)
  const [away, setAway] = React.useState(false)
  const pageHiddenRef = usePageHiddenRef((hidden) => {
    if (!hidden) setArranging(false)
    // Leaving the page KEEPS the flight's hold: the deck's flight stays open
    // in its detail panel while the pilot is away (its selection is the
    // deck's own), so on the way back the flight is still over the card. It
    // was dropped here, and a deck shown again drew the card OVER the flight
    // it had opened (the owner's video, Dec 2026). The hold goes when the
    // flight closes (`!selectedId`, below).
    setAway((was) => (sheetOpenRef.current || was ? hidden : was))
  })
  React.useLayoutEffect(() => {
    sheetOpenRef.current = sheet !== null
  }, [sheet])
  // While a card is open the PAGE holds still: the card is placed on the
  // screen (fixed), so a page scrolled under it would slide the tiles it
  // veils out from under it. The timeline inside keeps its own scroll.
  const cardOpen = sheet !== null
  React.useLayoutEffect(() => {
    const scroller = deckRef.current?.closest("main")
    if (!scroller || !cardOpen) return
    scroller.style.overflowY = "hidden"
    return () => {
      scroller.style.overflowY = ""
    }
  }, [cardOpen])
  if (behind && !behind.seen && selectedId === behind.flightId) setBehind({ ...behind, seen: true })
  if (behind?.seen && !selectedId) setBehind(null)
  // On a phone the flight SLIDES IN over the card (`.detail-push`): the card
  // stays until it is covered, or the bare deck showed through the slide.
  const isDesktop = useIsDesktop()
  // ...and under it for the slide in and the slide back out (`under`).
  const flightOver = behind !== null
  const [flightWasOver, setFlightWasOver] = React.useState(flightOver)
  const [popping, setPopping] = React.useState(false)
  if (flightWasOver !== flightOver) {
    setFlightWasOver(flightOver)
    setPopping(!flightOver)
  }
  React.useEffect(() => {
    if (!popping) return
    const id = window.setTimeout(() => setPopping(false), 340)
    return () => window.clearTimeout(id)
  }, [popping])
  const [coveredId, setCoveredId] = React.useState<string | null>(null)
  // Covered once the slide has ENDED (`useDetailOverlayCovers`, set on its
  // `animationend`), never on a timer: a slow phone started the slide late,
  // and the card went before the flight had covered it — the deck showed
  // through with the tile's place empty (the owner, Dec 2026). A safety net
  // in case no animation runs.
  const overlayCovers = useDetailOverlayCovers()
  React.useEffect(() => {
    if (!behind?.seen) return
    const id = window.setTimeout(() => setCoveredId(behind.flightId), isDesktop || overlayCovers ? 0 : 1500)
    return () => window.clearTimeout(id)
  }, [behind, isDesktop, overlayCovers])
  // Set aside, the card is invisible — so its tile is drawn again, or a
  // desktop showed an empty place in the grid beside the flight, and the deck
  // sliding away under a page the card led to showed a hole where the tile
  // was (the card is set aside off the deck's route, `WidgetSheet`'s `active`).
  // Only on a PHONE, where the flight covers the card. Beside a detail
  // panel the flight sits NEXT to the deck, so the card stays where it is,
  // in reach (the owner, Dec 2026, on an iPad: set aside, the card was
  // nowhere to be seen and a tap on another tile opened an invisible one).
  // Expanded over the deck, that flight covers it there too.
  const detailWide = useIsDetailWide()
  const cardAside = detailWide || (!isDesktop && behind?.seen === true && coveredId === behind.flightId)
  const tileUnderCard = !cardAside && !away

  // Each tile's face, built once per model: opening a card sets this page's
  // state, and rebuilding every face then (the flights strip, the airport
  // station, a quarter-year of dots) was a third of the open's first task at
  // 4× (Nov 2026). Unchanged elements are skipped by React; the model changes
  // once a minute and with the data, which is when the faces should.
  const placedFaces = React.useMemo(() => {
    const out = new Map<WidgetId, { key: string; face: React.ReactNode }>()
    for (const [id, size] of placedSizes) {
      const fill = grid !== "narrow" || size.rows >= 1.5
      out.set(id, { key: `${size.cols}x${size.rows}:${fill}`, face: faceOf(id, brief, size, false, fill) })
    }
    return out
  }, [placedSizes, brief, grid])
  // A size the tile is not placed at (being resized in Arrange) is drawn fresh.
  const faceFor = (id: WidgetId, size: TileSize) => {
    const fill = fillsRoom(size)
    const hit = placedFaces.get(id)
    return hit && hit.key === `${size.cols}x${size.rows}:${fill}` ? hit.face : faceOf(id, brief, size, false, fill)
  }
  const sheetOpen = sheet !== null
  // The grid's place, and the tile's, read off the page as it stands NOW —
  // and the card left alone when neither moved (half a pixel), so a re-read
  // never re-renders the card for nothing.
  const remeasure = React.useCallback(() => {
    // Off the page nothing is drawn, and what can be read there (a keyboard
    // open on the page visited, a page still sliding) is not where the deck
    // will be: read it again on the way back, never while away.
    if (pageHiddenRef.current) return
    const region = gridBoxNow()
    setSheet((s) => {
      if (!s) return s
      const tileEl = deckRef.current?.querySelector<HTMLElement>(`[data-widget="${s.id}"]`)
      const tile = tileEl ? layoutRectOf(tileEl) : null
      const anchor = tile && tile.width > 0 ? { left: tile.left, top: tile.top, width: tile.width, height: tile.height } : s.anchor
      // Away from the page the grid has no box to read: keep the last one.
      if (!region) return s
      return sameBox(region, s.region) && sameBox(anchor, s.anchor) ? s : { ...s, region, anchor }
    })
  }, [gridBoxNow, pageHiddenRef])
  React.useEffect(() => {
    if (!sheetOpen) return
    // Read again whenever the DECK changes size — not only the window:
    // beside a desktop's detail panel, a flight opened from the card narrows
    // the main panel with no window resize, and the card kept the full-width
    // grid's box (the owner's iPad, Dec 2026). And whenever the page under
    // it scrolls or the visible viewport moves: the card is placed on the
    // SCREEN, so a grid that moved under it left it offset.
    const onResize = () => remeasure()
    window.addEventListener("resize", onResize)
    const vv = window.visualViewport
    vv?.addEventListener("resize", onResize)
    vv?.addEventListener("scroll", onResize)
    const scroller = deckRef.current?.closest("main")
    scroller?.addEventListener("scroll", onResize, { passive: true })
    window.addEventListener("scroll", onResize, { passive: true })
    // The sidebar's push lays the deck out at its new place as it starts
    // (`usePushShift`) — a move with no change of size, which no observer
    // reports. Read then, the grid's layout box is the new place, and the
    // card rides the slide to it (`WidgetSheet`'s follow).
    const offPush = onPushShift(onResize)
    const deck = deckRef.current
    let first = true
    const ro = deck
      ? new ResizeObserver(() => {
          // Its first callback is the size it opened at.
          if (first) {
            first = false
            return
          }
          // In THIS frame: a frame later the card was seen over the timeline
          // as the update banner came and went.
          flushSync(remeasure)
        })
      : null
    // The page's own box and its clearance too: a banner coming or going above
    // the app MOVES the deck, whether or not its size changes with it.
    const probe = deck?.querySelector("[data-deck-probe]")
    for (const el of [deck, scroller, probe]) if (el) ro?.observe(el)
    return () => {
      window.removeEventListener("resize", onResize)
      vv?.removeEventListener("resize", onResize)
      vv?.removeEventListener("scroll", onResize)
      scroller?.removeEventListener("scroll", onResize)
      window.removeEventListener("scroll", onResize)
      offPush()
      ro?.disconnect()
    }
  }, [sheetOpen, remeasure])
  // BACK on the deck with a card open — from a page a link in the card led
  // to, a tab, the sidebar: the card was placed where the grid was when it
  // opened, and the page it comes back to need not be where it was left (on
  // the owner's Pixel the expanded card came back offset from the grid after
  // a link and Back, Dec 2026). The grid is read again in the LAYOUT phase
  // of the commit that shows the card again — before it paints, while its
  // return fade starts from nothing — so it comes back where it belongs. It
  // was read a frame later, and the card was seen to slide from its old
  // place to the new one (the owner, Dec 2026: "still bounces but fits the
  // screen now"). Once more a frame on, for a layout that lands late; a
  // move then is a jump, not a slide (`WidgetSheet`'s re-placing).
  // Only on a RETURN: on the open itself the card has its place from the tap,
  // and nothing should move the place it is growing to.
  const wasAwayRef = React.useRef(away)
  React.useLayoutEffect(() => {
    const returned = wasAwayRef.current && !away
    wasAwayRef.current = away
    if (!sheetOpen || !returned) return
    remeasure()
    const raf = window.requestAnimationFrame(remeasure)
    return () => window.cancelAnimationFrame(raf)
  }, [sheetOpen, away, remeasure])
  const loading = flightsLoading || statusLoading
  if (loading) {
    // The deck's own shape while it reads (design audit, Dec 2026): the
    // timeline strip, the flight tile, the duty tile and two small ones. It
    // was one grey slab, so the tiles arriving read as a layout change.
    return (
      <div aria-hidden className={cn("flex h-full min-h-[24rem] flex-col gap-3", className)}>
        <Skeleton className="h-14 shrink-0 rounded-2xl" />
        <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-[2fr_1fr_1fr] gap-3 md:grid-cols-4 md:grid-rows-2">
          <Skeleton className="col-span-2 row-span-1 rounded-3xl md:row-span-2" />
          <Skeleton className="col-span-2 rounded-3xl" />
          <Skeleton className="rounded-3xl" />
          <Skeleton className="rounded-3xl" />
        </div>
      </div>
    )
  }

  // Every tile with cause for concern says so with its EDGE (the owner:
  // "instead of just an alert icon, the border … amber or red"), and its
  // reason in the same colour inside it.
  const tint = tileTones(brief)
  // An open card of a tile read on the pointer's day is read on it too —
  // where the pointer came to rest (a card is opened from a still strip).
  const sheetBrief =
    sheet && AT_POINTER_DAY.has(sheet.id) && pointerMs !== null ? briefAtDay(brief, displayDayKey(pointerMs, zulu), utcDayOf(pointerMs)) : brief
  const tile = (id: WidgetId, size: TileSize) =>
    AT_POINTER_DAY.has(id) ? (
      <PointerDayTile id={id} brief={brief} size={faceSizeOf(size)} fill={fillsRoom(faceSizeOf(size))} hidden={sheet?.id === id && tileUnderCard} onOpen={open} />
    ) : (
    id === "limits" ? (
      <LiveTone id={id} brief={brief} fallback={tint[id] ?? null}>
        {(tone) => (
          <Widget id={id} label={WIDGET_TITLE[id]} hidden={sheet?.id === id && tileUnderCard} onOpen={open} tone={tone} className="flex-1">
            {faceFor(id, faceSizeOf(size))}
          </Widget>
        )}
      </LiveTone>
    ) : (
    <Widget
      id={id}
      label={WIDGET_TITLE[id]}
      hidden={sheet?.id === id && tileUnderCard}
      onOpen={open}
      tone={tint[id] ?? null}
      className="flex-1"
    >
      {faceFor(id, faceSizeOf(size))}
    </Widget>
    )
  )
  return (
    <div ref={gridRef} className={cn("@container relative flex flex-1 flex-col", className)}>
      <span id={TILE_HINT_ID} hidden>
        Opens more. Hold to arrange the tiles.
      </span>
      {/* What is NOT the deck on a screen: the bar, the gap over the timeline
          (the page's `pt-4`) and the gap over the nav (`--deck-bottom`). The
          screen's height less this is one screen of cells. */}
      <div
        data-deck-probe
        aria-hidden
        className="pointer-events-none invisible absolute left-0 top-0 w-px"
        style={{ height: "calc(var(--chrome-top) + 1rem + var(--deck-bottom))" }}
      />
      {/* The timeline stays at the TOP and the tiles scroll under it (the
          owner, Dec 2026: "I want the timeline to stay at the top and widgets
          to scroll underneath the timeline"). It sticks where it rests when
          the title is docked, so nothing jumps; the band over it is covered
          once docked (`[data-deck-head]::before`). In Arrange its place holds
          Add Widget and Done (it is not used while arranging, and the chips
          no longer cover a place a tile could go); the timeline stays mounted
          under them, keeping its place. */}
      {/* Arranging, its own gap under it is left open: a top tile's − and frame stand in it. */}
      <div
        data-deck-head
        className={cn("sticky top-[calc(var(--chrome-top)+1rem)] z-[6] -mx-1.5 bg-background px-1.5 pb-2", arranging && "[clip-path:inset(-10rem_0_0.5rem_0)]")}
      >
        <div className={arranging ? "invisible" : undefined} aria-hidden={arranging || undefined}>
      <DeckTimeline
        blocks={deckBlocks}
        selectable={selectable}
        selectedId={choice?.period?.id ?? null}
        now={now}
        zulu={display?.useZuluTime !== false}
        clock={brief.clock}
        day={brief.day}
        otherClock={otherClock}
        height={timelinePx || 112}
      />
        </div>
        {arranging && <ArrangeBar />}
      </div>
      {/* Scrolls only as a LAST RESORT: every tile fits a phone held upright
          (measured: 360×780 and up). Held sideways it is ~390px tall, and the
          tiles scroll rather than being squeezed out of sight. */}
      <BentoGrid
        grid={grid}
        columns={columns}
        rowPx={rowPx}
        rows={gridRows}
        capacity={capacityRows}
        order={shown}
        positions={deckPositions}
        arranging={arranging}
        label={(id) => WIDGET_TITLE[id]}
        tile={tile}
        face={(id, size) => faceFor(id, faceSizeOf(size))}
      />

      {sheet && (
        // The card's edge follows the pointer as the tile's does (`LiveTone`).
        <LiveTone id={sheet.id} brief={brief} fallback={(sheetBrief === brief ? tint : tileTones(sheetBrief))[sheet.id] ?? null}>
        {(liveTone) => (
        <WidgetSheet
          anchor={sheet.anchor}
          title={WIDGET_TITLE[sheet.id]}
          face={sheetBrief === brief ? faceFor(sheet.id, sheet.size) : faceOf(sheet.id, sheetBrief, sheet.size, false, fillsRoom(sheet.size))}
          // The tile opens straight down only where its face IS the card's
          // header: a full-width, one-row tile whose face does not change in
          // the card (the flights face drops its crew panel there; the
          // destination's pages become the card's list).
          // Every card's header is now its title bar over the content (one
          // shell for all five), never the tile's face as it stands — so each
          // crossfades, and what the two share flies.
          seamless={false}
          // The tile's edge, as the card's day reads it.
          tone={liveTone}
          // Anything in the card that goes somewhere closes it first.
          render={() => {
            const sheetCtx = {
              // A flight opens over this page, not on another route.
              openFlight: (id: string) => {
                setBehind({ flightId: id, seen: false })
                nav.openFlight(id)
              },
              // A page the card leads to leaves the card where it is, set
              // aside, there again on the way back (the owner, Dec 2026).
              go: (href: string) => nav.go(href),
            }
            const { body, actions, header, foot } = widgetContent(sheet.id, sheetBrief, sheetCtx)
            const id = sheet.id
            return {
              header: header === "face" ? faceOf(sheet.id, sheetBrief, CARD_SIZE, true) : null,
              // The currency and logbook cards follow the pointer's day AS IT
              // SCROLLS, as their tiles do — read where it came to rest they
              // changed only once the strip stopped (the owner, Dec 2026).
              body: AT_POINTER_DAY.has(id) ? <PointerDayBody brief={brief} render={(b) => widgetContent(id, b, sheetCtx).body} /> : body,
              actions,
              foot,
            }
          }}
          onClose={() => setSheet(null)}
          region={sheet.region}
          // Off the deck's route the card is set aside — in the same frame the
          // next page arrives (the store's commit lands before it paints).
          active={!away}
          // Set aside only once the flight is ON SCREEN: the flight opens in
          // a transition, and hidden on the tap the card left the bare deck
          // showing for the frames before the flight arrived (the owner's
          // "flash", Nov 2026).
          suspended={cardAside}
          under={!isDesktop && (flightOver || popping)}
        />
        )}
        </LiveTone>
      )}
    </div>
  )
})
