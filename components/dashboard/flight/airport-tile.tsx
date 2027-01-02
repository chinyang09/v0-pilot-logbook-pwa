"use client"

/**
 * The AIRPORT tile and its card — the airport and its weather in one (the
 * owner, Nov 2026: "combine airport and weather widget … they will synergise
 * well together"). One airport of the duty a PAGE, opening on where the duty
 * goes next and swiped between (dots at the foot), drawn as a station:
 *
 * ```
 * WIII                 220° 15kt G25
 * ✈↓ 25L      · · ◤ · ·
 * ✈↑ 25R    ·   ═══▶   ·
 *           ·  ═══     ·
 *             · · · · ·
 * ☁ BKN011                 🌡 28°/24°
 *               ● ○             Q1012
 * ```
 *
 * The RUNWAY DIAGRAM (`RunwayDiagram`) takes the CENTRE of the tile (the
 * owner, Dec 2026: "I would prefer airport circle to be in the center"), as
 * large as it can be there clear of the text (`centredCircle`), and the text
 * sits in the corners: the code and the runways in use top left; the wind top
 * right; the LOW cloud bottom left (a layer at or below 3,500ft — `skyOf`;
 * the owner: a layer at 30,000ft is no concern on the approach);
 * temperature / dew point bottom right, and the QNH in the row of the
 * pager's dots under it all (the owner, Dec 2026, moving it twice: off the top
 * right so the wind has it alone, then "inline with the dot pagination", so
 * the ring has the bottom right too). The runways in use are shown
 * by the tile's MEASURED height (`RUNWAYS_FROM_PX`), not its rows: a 3 × 2
 * tile on a phone whose status bar takes its share of the screen is shorter
 * than the rows promise. No local time — the card has it. No alert icon: a
 * tile with cause for concern says so with its edge and the reason's colour.
 *
 * The CARD is the same airport, swiped the same way (the page is shared): the
 * airport above (`AirportPanel` — place, time, distance, wind, temperature,
 * QNH, the runway in use, its runways, what is near, last there), its METAR
 * and latest TAF below (`StationWeather`); the code, time, category, QNH and
 * temperature fly from the tile into their places.
 */

import { shownDay } from "@/lib/utils/shown-time"
import * as React from "react"
import { WidgetLabel } from "./widget"
import { PlaneLanding, PlaneTakeoff, Thermometer, Wind } from "lucide-react"
import { metarConditions, metarReadings, type StationBrief } from "@/lib/weather/brief"
import { centredCircle, type Circle } from "@/lib/utils/dashboard/largest-circle"
import { cn } from "@/lib/utils"
import { Pager, PagerDots, useRememberedPage } from "./pager"
import { useCardWidth } from "./card-width"
import { StationWeather, skyOf } from "./weather"
import { NO_RUNWAYS, RunwayDiagram, windWords } from "./runway-diagram"
import { AirportPanel } from "./airport"
import { AirportCardNotes } from "./airport-notes"
import { EnRoute, useDutyAlternates, type AlternateBrief } from "./alternates"
import { fallbackRunway, useAirportRunways, type AirportRunwayState } from "./runway-state"
import { favouredAt, shortDay } from "./leg-facts"
import { FACE_WIDE_COLS } from "@/lib/utils/dashboard/bento"
import type { FlightBrief } from "./model"


/** The duty's airports in the order it meets them, as weather briefs (a brief exists for each, with or without a report). */
export function airportsOf(brief: FlightBrief): StationBrief[] {
  return brief.weather.briefs
}

/** The page tile and card share — remembered per duty and set of airports. */
function useAirportPage(brief: FlightBrief, stations: StationBrief[]) {
  const start = Math.max(0, stations.findIndex((x) => x.station === brief.weatherStation))
  return useRememberedPage(`ap:${brief.duty.atMs}:${stations.map((b) => b.station).join()}`, start, stations.length)
}

/** Further ahead than this, a METAR is no word on the flight. */
const REPORT_IS_NOW_MS = 6 * 3_600_000

/** Whether an airport's weather needs a look: a hazard over the duty (LIFR visibility and ceiling are hazards). */
export function stationPoor(b: StationBrief): boolean {
  return b.hazards.length > 0
}

/**
 * The airport is the tile's cause for concern — its hazards, or a tailwind on
 * a destination's favoured runway — so its DOT is amber too, and the amber
 * edge points to the page that has it (as the flights tile's late leg does;
 * the card opened on WSSS with an amber edge and nothing amber in sight —
 * Dec 2026 audit).
 */
export function stationConcern(brief: FlightBrief, b: StationBrief | undefined): boolean {
  if (!b) return false
  if (stationPoor(b) || brief.shut?.has(b.station)) return true
  return brief.destinations.some((d) => d.icao === b.station) && (favouredAt(brief, b.station)?.headKt ?? 0) < 0
}

/* ── The tile ────────────────────────────────────────────────────────────── */

export function AirportFace({ brief, size }: { brief: FlightBrief; size?: { cols: number; rows: number } }) {
  const stations = airportsOf(brief)
  const [page, setPage] = useAirportPage(brief, stations)
  if (stations.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {/* The other tiles' empty state: the section's name as a label, the reason under it. */}
        <WidgetLabel title>Airport</WidgetLabel>
        <p className="text-[15px] font-semibold text-muted-foreground">No duty ahead</p>
      </div>
    )
  }
  // A WIDE tile (a desktop's full width) shows its airports side by side —
  // each about a phone's station — rather than one station across it.
  const beside = (size?.cols ?? 0) >= FACE_WIDE_COLS ? Math.max(1, Math.min(stations.length, Math.floor((size?.cols ?? 0) / STATION_COLS))) : 1
  // A TALL one (an iPad held upright) puts them one under the other: the ring is as wide as the tile, and left the rest empty.
  const under = beside === 1 ? Math.max(1, Math.min(stations.length, Math.floor((size?.rows ?? 0) / STATION_ROWS))) : 1
  const per = beside * under
  const first = Math.floor(page / per) * per
  // One station at a time, its QNH sits IN the dots' row (the owner, Dec 2026:
  // "QNH to sit inline with the dot pagination") — the bottom right keeps the
  // temperature alone, and the ring has the room. Side by side (a wide tile),
  // each station keeps its QNH in its own corner.
  const foot =
    per === 1
      ? (i: number) => {
          const b = stations[i]
          const qnh = b?.metar ? metarReadings(b.metar.raw).qnhHpa : null
          return qnh && !brief.weather.failed ? (
            <span className="text-[12px] leading-none tabular-nums text-foreground" data-morph={`ap-qnh-${b.station}`}>
              Q{qnh}
            </span>
          ) : null
        }
      : undefined
  // …and the WIND on its left (the owner, Dec 2026: the ring "as big as
  // possible"): out of the corners, the ring takes what they gave up. A
  // narrow tile keeps it in its corner — the dots' row has no room for both.
  const footLeft =
    per === 1 && (size?.cols ?? 3) >= 1.25
      ? (i: number) => {
          const b = stations[i]
          const c = b?.metar && !brief.weather.failed ? metarConditions(b.metar.raw) : null
          return c ? <WindCompact c={c} morph={i === page ? `ap-wind-${b.station}` : undefined} /> : null
        }
      : undefined
  return (
    <Pager count={stations.length} page={page} onPage={setPage} fill morph="ap" perPage={per} stacked={under > 1} foot={foot} footLeft={footLeft} dotTone={(i) => (brief.shut?.get(stations[i]?.station)?.stop ? "fail" : stationConcern(brief, stations[i]) ? "caution" : undefined)}>
      {(i) => (
        <StationFace
          brief={brief}
          b={stations[i]}
          size={per > 1 ? { cols: (size?.cols ?? 0) / beside, rows: (size?.rows ?? 1) / under } : size}
          lead={i >= first && i < first + per}
          qnhInCorner={per > 1}
          windInFoot={!!footLeft}
        />
      )}
    </Pager>
  )
}

/** The width one airport takes side by side on a wide tile, in thirds of a phone's row. */
const STATION_COLS = 2.2
/** The height one takes, one under the other, in the old grid's rows. */
const STATION_ROWS = 1.6

/** The text is kept this far from the ring. */
const RING_GAP = 2
/** Below this the ring says nothing legible and is left out. */
const RING_MIN = 40
/** A station this tall, px, has room for the runways in use under its code and a ring between. */
const RUNWAYS_FROM_PX = 132

/**
 * The largest circle CENTRED in the tile clear of the text in its corners
 * (`centredCircle`), and the tile's height, re-read whenever the tile or any
 * corner's text changes size. Layout values (`offset*`), never rects: the card's morph scales the
 * tile, and a scaled rect is not where anything is laid out.
 *
 * The corners measured are the RESERVED ones (`ReservedCorners`: the widest
 * each corner's text can be at this size) as well as the real ones, so the
 * ring has ONE place and size for every airport (the owner, Nov 2026: "the
 * airport and wind ring … doesn't have a fixed place, it changes airport to
 * airport") — sized by what the text could be, never by this airport's. A
 * real corner wider than its reservation still keeps the ring off it.
 */
function useRingRoom(box: React.RefObject<HTMLDivElement | null>, layoutKey: string): { room: Circle | null; height: number } {
  const [room, setRoom] = React.useState<Circle | null>(null)
  const [height, setHeight] = React.useState(0)
  React.useEffect(() => {
    const el = box.current
    if (!el) return
    const corners = () => [...el.querySelectorAll<HTMLElement>(":scope > [data-corner]")]
    // Each LINE of a corner is kept clear on its own: a corner is ragged — the
    // code wide over the narrow runways in use, the temperature wide over the
    // QNH — and one box round it all kept the centred ring needlessly small.
    const lines = (c: HTMLElement) => {
      const kids = [...c.children].filter((k): k is HTMLElement => k instanceof HTMLElement && k.offsetWidth > 0 && k.offsetHeight > 0)
      return kids.length
        ? kids.map((k) => ({ left: c.offsetLeft + k.offsetLeft, top: c.offsetTop + k.offsetTop, w: k.offsetWidth, h: k.offsetHeight }))
        : [{ left: c.offsetLeft, top: c.offsetTop, w: c.offsetWidth, h: c.offsetHeight }]
    }
    const ro = new ResizeObserver(() => {
      const w = el.offsetWidth
      const h = el.offsetHeight
      if (w === 0 || h === 0) return
      setHeight(h)
      const avoid = corners()
        .filter((c) => c.offsetWidth > 0 && c.offsetHeight > 0)
        .flatMap(lines)
        .map((q) => ({ left: q.left - RING_GAP, top: q.top - RING_GAP, right: q.left + q.w + RING_GAP, bottom: q.top + q.h + RING_GAP }))
      const next = centredCircle(w, h, avoid)
      setRoom((prev) =>
        prev && next && Math.abs(prev.x - next.x) < 0.5 && Math.abs(prev.y - next.y) < 0.5 && Math.abs(prev.r - next.r) < 0.5 ? prev : next,
      )
    })
    ro.observe(el)
    for (const c of corners()) {
      ro.observe(c)
      for (const k of c.children) ro.observe(k)
    }
    return () => ro.disconnect()
  }, [box, layoutKey])
  return { room, height }
}

/**
 * One airport as the tile has it: the runway diagram as large as the tile
 * allows, the text in its four corners. `lead`: the page on show — the
 * shared morph's keys go on it only.
 */
function StationFace({
  brief,
  b,
  size,
  lead,
  qnhInCorner,
  windInFoot,
}: {
  brief: FlightBrief
  b: StationBrief
  size?: { cols: number; rows: number }
  lead: boolean
  /** The QNH under the temperature — a wide tile's stations side by side; one at a time it is in the dots' row. */
  qnhInCorner: boolean
  /** The wind in the dots' row (`footLeft`) — the corners then hold one short line each. */
  windInFoot: boolean
}) {
  const icao = b.station
  const key = (k: string) => (lead ? `ap-${k}-${icao}` : undefined)
  const c = b.metar ? metarConditions(b.metar.raw) : null
  const r = b.metar ? metarReadings(b.metar.raw) : null
  // The sky's own hazard (TS, FG…) — the wind's is on the dial.
  const sky = skyOf(c, b.metar?.hazards.find((h) => !/KT$/.test(h)))
  // A report beside a duty hours away is this minute's weather, not the flight's: it says so.
  const thereMs = b.windows.find((w) => w.toMs >= brief.now)?.atMs
  const asNow = !!b.metar && thereMs !== undefined && thereMs - brief.now > REPORT_IS_NOW_MS
  // Shut when we would be there: that before the sky.
  const field = brief.shut?.get(icao)
  const shutLine = field && <p className={cn("whitespace-nowrap font-semibold leading-none", field.stop ? "text-destructive" : "text-status-warning", windInFoot ? "text-[11px]" : "text-[12px]")}>{field.short}</p>
  const box = React.useRef<HTMLDivElement>(null)
  const rwy = useAirportRunways(brief, icao, b.metar?.raw, lead)
  // A third of a phone's row (two cells): four corners of text do not fit
  // beside each other. The wind takes the foot (compact, "220/15G25"), the
  // temperature goes, and a hazard in the sky is its picture beside the code.
  const narrow = (size?.cols ?? 3) < 1.25
  // The corners' lines are re-observed when what they say changes shape.
  const { room, height } = useRingRoom(box, `${narrow}:${asNow}:${rwy.landing?.ident}:${rwy.departing?.ident}:${rwy.favoured?.ident}`)
  const tall = (size?.rows ?? 1) >= 2 || height >= RUNWAYS_FROM_PX
  const wind = windWords(c?.windDir, c?.windKt)
  const temp = r?.tempC !== null && r?.tempC !== undefined ? `${r.tempC}°${r.dewC !== null ? `/${r.dewC}°` : ""}` : null
  const status = brief.weather.failed
    ? "Unavailable"
    : brief.weather.loading && !brief.weather.checkedAt
      ? "Checking…"
      : !b.metar
        ? "No report"
        : null
  const ring = room && room.r * 2 >= RING_MIN ? Math.floor(room.r * 2) : null
  return (
    <div ref={box} className="relative min-h-0 flex-1 text-[12px] leading-tight tabular-nums">
      <ReservedCorners code={brief.code(icao)} tall={tall} narrow={narrow} qnh={qnhInCorner} footed={windInFoot} />
      {windInFoot ? (
        <>
          {/* The wind and the QNH are in the dots' row, and each corner sits
              with what it goes with (the owner, Dec 2026: "wind to go along
              with runway in use … temperature to go along with QNH, and cloud
              by itself"): top left the airport, top right the low cloud alone,
              bottom left the runways in use over the wind, bottom right the
              temperature over the QNH. One short line a corner, hugging it,
              so the centred ring can be as large as the tile. */}
          <div data-corner className="absolute left-0 top-0">
            <p className="text-[15px] font-bold leading-none tracking-tight text-foreground">
              <span data-morph={key("code")}>{brief.code(icao)}</span>
            </p>
            {asNow && <p className="mt-1 text-[11px] leading-none text-muted-foreground">Now</p>}
          </div>
          <div data-corner className="absolute right-0 top-0 text-right">
            {shutLine ? (
              shutLine
            ) : status ? (
              <p className="leading-none text-muted-foreground">{status}</p>
            ) : sky ? (
              <p className={cn("flex items-center gap-0.5 whitespace-nowrap text-[11px] leading-none", sky.warn ? "font-semibold text-status-warning" : "text-foreground")}>
                <sky.Icon className={cn("h-3 w-3 shrink-0", !sky.warn && "text-muted-foreground")} aria-hidden />
                {sky.text}
              </p>
            ) : null}
          </div>
          <div data-corner className="absolute bottom-0 left-0 flex flex-col items-start gap-0.5 text-[11px]">
            {tall && <RunwaysInUse rwy={rwy} morph={key} small />}
          </div>
          <div data-corner className="absolute bottom-0 right-0 text-right">
            {temp && !status && (
              <p className="whitespace-nowrap text-[11px] leading-none text-foreground" aria-label={`Temperature ${temp}`}>
                <span data-morph={key("temp")}>{temp}</span>
              </p>
            )}
          </div>
        </>
      ) : (
        <>

      {/* Top left: the airport, and the runways in use under it. */}
      <div data-corner className="absolute left-0 top-0 flex flex-col items-start gap-1">
        <p className="flex items-center gap-1 text-[18px] font-bold leading-none tracking-tight text-foreground">
          <span data-morph={key("code")}>{brief.code(icao)}</span>
          {asNow && !narrow && <span className="ml-1 text-[11px] font-medium tracking-normal text-muted-foreground">Now</span>}
          {narrow && sky?.warn && <sky.Icon className="h-3.5 w-3.5 shrink-0 text-status-warning" aria-label={sky.text} />}
        </p>
        {tall && (
          <div className="flex flex-col items-start gap-0.5">
            <RunwaysInUse rwy={rwy} morph={key} />
          </div>
        )}
      </div>
      {/* Top right: the wind. No flight category anywhere (the owner, Nov
          2026: "I don't need any VFR, IFR, MVFR … taggings") — the cloud and
          the hazards say what matters. */}
      <div data-corner className="absolute right-0 top-0 flex flex-col items-end gap-1 text-right">
        {wind && !narrow && (
          <p className="whitespace-nowrap font-semibold leading-none text-foreground">
            <span data-morph={key("wind")}>{wind}</span>
            {c?.gustKt ? <span className="text-status-warning"> G{c.gustKt}</span> : null}
          </p>
        )}
      </div>
      {/* Bottom left: the low cloud, or why there is no report. */}
      <div data-corner className="absolute bottom-0 left-0">
        {shutLine ? (
          shutLine
        ) : status ? (
          <p className="text-muted-foreground">{status}</p>
        ) : narrow ? (
          c?.windKt !== undefined && c?.windKt !== null ? (
            <p className="whitespace-nowrap font-semibold leading-none text-foreground" aria-label={wind ?? undefined}>
              <span data-morph={key("wind")}>{`${c.windDir === null || c.windDir === undefined ? "VRB" : String(c.windDir).padStart(3, "0")}/${c.windKt}`}</span>
              {c.gustKt ? <span className="text-status-warning">G{c.gustKt}</span> : null}
            </p>
          ) : null
        ) : sky ? (
          <p className={cn("flex items-center gap-1 whitespace-nowrap", sky.warn ? "font-semibold text-status-warning" : "text-foreground")}>
            <sky.Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {sky.text}
          </p>
        ) : null}
      </div>
      {/* Bottom right: temperature / dew point over the QNH. */}
      <div data-corner className="absolute bottom-0 right-0 flex flex-col items-end gap-1 text-right">
        {temp && !status && !narrow && (
          <p className="flex items-center gap-0.5 whitespace-nowrap leading-none text-foreground">
            <Thermometer className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span data-morph={key("temp")}>{temp}</span>
          </p>
        )}
        {qnhInCorner && r?.qnhHpa && !status ? (
          <p className="leading-none text-foreground" data-morph={key("qnh")}>
            Q{r.qnhHpa}
          </p>
        ) : null}
      </div>
        </>
      )}
      {/* The runways and the wind, as large as the corners leave room for. */}
      {room && ring && (
        <div className="absolute" style={{ left: room.x - ring / 2, top: room.y - ring / 2 }}>
          <RunwayDiagram
            geometry={rwy.geometry}
            fallback={fallbackRunway(rwy)}
            landing={rwy.landing?.ident ?? null}
            departing={rwy.departing?.ident ?? null}
            favoured={rwy.favoured?.any ?? NO_RUNWAYS}
            windDir={c?.windDir}
            windKt={c?.windKt}
            gust={c?.gustKt}
            size={ring}
            morph={key("rwys")}
          />
        </div>
      )}
    </div>
  )
}

/**
 * The room each corner's text can take at this size, laid out invisibly in
 * the corners' own type — the code in its widest letters, two runways in use,
 * the QNH and a gusting wind, the longest sky the tile says ("Ceiling
 * 100ft"), a temperature below zero — so the ring is placed by the tile's
 * size alone and no airport's text can reach it (`useRingRoom`).
 */
/**
 * The code as the reservation measures it: a wide but real one ("WMKK"), not
 * every letter a W — "WWWW" reserved more than any airport's code takes and
 * kept the ring smaller than it had to be (the owner, Dec 2026: "as big as
 * possible"). A code wider still keeps the ring off it (`useRingRoom`).
 */
const reservedCode = (code: string) => "WMKKW".slice(0, Math.max(3, Math.min(5, code.length)))

function ReservedCorners({ code, tall, narrow, qnh, footed }: { code: string; tall: boolean; narrow: boolean; qnh: boolean; footed: boolean }) {
  const icon = <span className="inline-block h-3.5 w-3.5 shrink-0" />
  const small = <span className="inline-block h-3 w-3 shrink-0" />
  const runway = (
    <p className="flex items-center gap-0.5 leading-none">
      <span className="inline-block h-3 w-3 shrink-0" />
      <span className="font-semibold">88W</span>
    </p>
  )
  const runwaySmall = (
    <p className="flex items-center gap-0.5 leading-none">
      <span className="inline-block h-2.5 w-2.5 shrink-0" />
      <span className="font-semibold">88W</span>
    </p>
  )
  if (footed)
    return (
      <>
        <div data-corner aria-hidden className="invisible absolute left-0 top-0">
          <p className="text-[15px] font-bold leading-none tracking-tight">{reservedCode(code)}</p>
        </div>
        <div data-corner aria-hidden className="invisible absolute right-0 top-0">
          <p className="flex items-center gap-0.5 whitespace-nowrap text-[11px] font-semibold leading-none">
            {small}
            BKN008
          </p>
        </div>
        {tall && (
          <div data-corner aria-hidden className="invisible absolute bottom-0 left-0 flex flex-col items-start gap-0.5 text-[11px]">
            {runwaySmall}
            {runwaySmall}
          </div>
        )}
        <div data-corner aria-hidden className="invisible absolute bottom-0 right-0">
          <p className="whitespace-nowrap text-[11px] leading-none">88°/88°</p>
        </div>
      </>
    )
  return (
    <>
      <div data-corner aria-hidden className="invisible absolute left-0 top-0 flex flex-col items-start gap-1">
        <p className="flex items-center gap-1 text-[18px] font-bold leading-none tracking-tight">
          {code.replace(/[A-Z0-9]/gi, "W")}
          {narrow && icon}
        </p>
        {tall && (
          <div className="flex flex-col items-start gap-0.5">
            {runway}
            {runway}
          </div>
        )}
      </div>
      {!narrow && (
        <div data-corner aria-hidden className="invisible absolute right-0 top-0 flex flex-col items-end gap-1">
          <p className="whitespace-nowrap font-semibold leading-none">888° 88kt G88</p>
        </div>
      )}
      <div data-corner aria-hidden className="invisible absolute bottom-0 left-0">
        {narrow ? (
          <p className="whitespace-nowrap font-semibold leading-none">VRB/88G88</p>
        ) : (
          <p className="flex items-center gap-1 whitespace-nowrap font-semibold">
            {icon}
            Ceiling 100ft
          </p>
        )}
      </div>
      <div data-corner aria-hidden className="invisible absolute bottom-0 right-0 flex flex-col items-end gap-1">
        {!narrow && (
          <p className="flex items-center gap-0.5 whitespace-nowrap leading-none">
            {icon}
            -88°/-88°
          </p>
        )}
        {qnh && <p className="leading-none">Q1013</p>}
      </div>
    </>
  )
}

/** The wind in the dots' row: "250/15" and an amber "G25" — direction and speed, the dial draws where it comes from. */
function WindCompact({ c, morph }: { c: ReturnType<typeof metarConditions>; morph?: string }) {
  if (c.windKt === null || c.windKt === undefined) return null
  const dir = c.windDir === null || c.windDir === undefined ? "VRB" : String(c.windDir).padStart(3, "0")
  return (
    <span className="whitespace-nowrap text-[12px] font-semibold leading-none tabular-nums text-foreground" aria-label={windWords(c.windDir, c.windKt) ?? undefined}>
      <span data-morph={morph}>{`${dir}/${c.windKt}`}</span>
      {c.gustKt ? <span className="text-status-warning">G{c.gustKt}</span> : null}
    </span>
  )
}

/** "✈↓ 20C" over "✈↑ 20R" — the runways the traffic is using; "≋ 02C" by the wind when it has said nothing. A tailwind is amber. */
function RunwaysInUse({ rwy, morph, small = false }: { rwy: AirportRunwayState; morph: (k: string) => string | undefined; small?: boolean }) {
  const tail = (w: { headKt: number } | null | undefined) => !!w && w.headKt < 0
  const item = (Icon: typeof Wind, ident: string, k: string, warn: boolean, label: string) => (
    <p className={cn("flex items-center gap-0.5 leading-none", warn ? "text-status-warning" : "text-foreground")}>
      <Icon className={cn(small ? "h-2.5 w-2.5" : "h-3 w-3", "shrink-0", !warn && "text-muted-foreground")} aria-label={label} />
      <span className="font-semibold" data-morph={morph(k)}>
        {ident}
      </span>
    </p>
  )
  if (!rwy.landing && !rwy.departing && !rwy.favoured) return null
  return (
    <>
      {rwy.landing && item(PlaneLanding, rwy.landing.ident, "land", tail(rwy.landing.wind), "Landing")}
      {rwy.departing && item(PlaneTakeoff, rwy.departing.ident, "dep", tail(rwy.departing.wind), "Departing")}
      {rwy.favoured && item(Wind, rwy.favoured.ident, "fav", false, "Favoured by the wind")}
    </>
  )
}

/* ── The card ────────────────────────────────────────────────────────────── */

/** An airport takes this much of the card's width; those of the duty that fit stand side by side, as on a wide tile. */
const STATION_MIN_PX = 340
function useCardStations(count: number): number {
  const width = useCardWidth()
  return width === null ? 1 : Math.max(1, Math.min(count, Math.floor(width / STATION_MIN_PX)))
}

/** One airport's page in the card: the airport above, its reports below. */
function CardPage({
  brief,
  b,
  lead,
  near,
  nearPending,
  openFlight,
}: {
  brief: FlightBrief
  b: StationBrief
  lead: boolean
  near: AlternateBrief[]
  nearPending: boolean
  openFlight: (id: string) => void
}) {
  const icao = b.station
  const rwy = useAirportRunways(brief, icao, b.metar?.raw, lead)
  const field = brief.shut?.get(icao)
  const d = brief.destinations.find((x) => x.icao === icao)
  const lastLine = d ? [d.last ? `Last there ${shortDay(shownDay(d.last, brief.display?.useZuluTime ?? true))}` : "First time", d.year ? `${d.year}× in 12 months` : null].filter(Boolean).join(" · ") : ""
  return (
    <div className="pr-px">
      <AirportPanel
        icao={icao}
        code={brief.code(icao)}
        airport={brief.airports.get(icao)}
        metar={b.metar}
        arrivalMs={brief.duty.expected.find((t) => t.arrivalIcao === icao)?.arriveMs ?? null}
        thereMs={b.windows.find((w) => w.toMs >= brief.now)?.atMs}
        weatherAsked={brief.weather.asked}
        nearby={near}
        nearPending={nearPending}
        codeOf={brief.code}
        lastLine={lastLine}
        onLast={d?.last ? () => openFlight(d.last!.flightId) : undefined}
        rwy={rwy}
        now={brief.now}
        delays={brief.delays[icao]}
        shut={field && { ...field, text: field.atMs === null ? field.text : `${field.text} ${brief.clock(field.atMs)}` }}
        morph={lead}
        sticky
      >
        {/* No METAR and no TAF: the half above has already said so. */}
        {(b.metar || b.taf) && (
          <div className="border-t border-border/70 pt-2.5">
            <StationWeather b={b} clock={brief.clock} now={brief.now} />
          </div>
        )}
        <AirportCardNotes brief={brief} icao={icao} rwy={rwy} />
      </AirportPanel>
    </div>
  )
}

/**
 * The airport in focus — the page the tile was on, swiped the same way:
 * the airport above, its METAR and TAF below. The duty's en-route aerodromes
 * close the card; when the weather was checked is said in the title bar,
 * beside the re-check (`widgetContent`).
 */
export function AirportBody({ brief, openFlight }: { brief: FlightBrief; openFlight: (id: string) => void }) {
  const stations = airportsOf(brief)
  const [page, setPage] = useAirportPage(brief, stations)
  const alternates = useDutyAlternates(brief, true)
  const per = useCardStations(stations.length)
  const first = Math.floor(page / per) * per
  const ref = React.useRef<HTMLDivElement>(null)
  if (stations.length === 0) return <p className="py-1 text-[13px] text-muted-foreground">No duty ahead</p>
  // Another airport starts at its top, its info open (the owner, Dec 2026:
  // the card "always collapses after a swipe").
  const onPage = (p: number) => {
    setPage(p)
    const scroller = ref.current?.closest<HTMLElement>("[data-card-scroll]")
    if (scroller && scroller.scrollTop > 0) scroller.scrollTo({ top: 0, behavior: "smooth" })
  }
  return (
    <div ref={ref}>
      {/* The dots are at the card's foot (`AirportCardDots`), as the flight card's are (Dec 2026 audit: they sat mid-card, between the TAF and En Route). */}
      <Pager count={stations.length} page={page} onPage={onPage} morph="ap" dots={false} perPage={per}>
        {(i) => <CardPage brief={brief} b={stations[i]} lead={i >= first && i < first + per} near={alternates.near.get(stations[i].station) ?? []} nearPending={alternates.pending.has(stations[i].station)} openFlight={openFlight} />}
      </Pager>
      <EnRoute brief={brief} />
    </div>
  )
}

/** The airport card's dots, held at its foot under what it scrolls — the airport on show, as the tile is swiped. */
export function AirportCardDots({ brief }: { brief: FlightBrief }) {
  const stations = airportsOf(brief)
  const [page] = useAirportPage(brief, stations)
  const per = useCardStations(stations.length)
  return <PagerDots count={Math.ceil(stations.length / per)} page={Math.floor(page / per)} morph="ap" tone={(g) => {
    const here = stations.slice(g * per, (g + 1) * per)
    return here.some((s) => brief.shut?.get(s.station)?.stop) ? "fail" : here.some((s) => stationConcern(brief, s))
  }} />
}
