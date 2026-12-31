"use client"

/**
 * One destination as a PICTURE (the owner, Nov 2026: "picture tells a
 * thousand words"), after a station weather widget:
 *
 * ```
 * BANGKOK                                   ● MVFR
 * VTBS · 14:05 UTC+7 ☾ · 765nm
 * ─────────────────────────────────────────────
 * ┌──┐  220°/15kt  ≋ 25kt
 * │╲ │  28°/24° · Q1009
 * └──┘  [ 12kt ↓   6kt →     Landing 19L · 3 arr ]
 * Rwys   01R/19L 13,123' · 01L/19R 12,139'
 * Near   VTBD 16nm · VTBU 59nm IFR
 * Last there 30 Oct · 3× in 12 months                 ›
 * ```
 *
 * The airport card's top half (the owner, Nov 2026: wind, temperature and
 * QNH only — visibility, ceiling and the frequencies went; the METAR and TAF
 * under it say the rest). Its code, time, category, wind, QNH and runway fly
 * from the tile (`ap-*` morph keys).
 *
 * Dark cockpit: VFR, no gust, no hazard light nothing; a category below VFR
 * is a coloured dot, a gust or a tailwind amber. The runways are
 * `useRunways`'s, on their TRUE headings, so
 * the wind a METAR gives resolves onto them exactly; the favoured one is the
 * most headwind. Without the data the wind is drawn alone.
 */

import * as React from "react"
import { usePreferences } from "@/components/providers/preferences-provider"
import { formatRunwayLength } from "@/lib/utils/runway-length"
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronRight, Moon, PlaneLanding, PlaneTakeoff, Sun, Wind } from "lucide-react"
import type { FieldShut } from "@/lib/briefing/field-shut"
import { DelayFigures, hasDelays } from "@/components/airport-delays"
import type { Fr24AirportDelays } from "@/lib/fr24/types"
import type { Airport } from "@/types/entities/airport.types"
import { metarConditions, metarReadings, type FlightCategory } from "@/lib/weather/brief"
import { airportRunways } from "@/lib/runways/ends"
import type { WindOnRunway } from "@/lib/weather/runway-wind"
import type { RunwayUse } from "@/lib/weather/runway-in-use"
import { fallbackRunway, type AirportRunwayState } from "./runway-state"
import { NO_RUNWAYS, RunwayDiagram, windWords } from "./runway-diagram"
import { isNight } from "@/lib/utils/night-time"
import { hasCoordinates } from "@/lib/utils/flight-calculations"
import { getAirportTimeInfo } from "@/lib/db/stores/reference/airports.store"
import { useRunwaysShut } from "@/hooks/data/use-briefings"
import { formatInstant } from "@/lib/utils/tz-format"
import { formatTimezoneOffset } from "@/lib/utils/time"
import { cn } from "@/lib/utils"
import { AlternateChip, type AlternateBrief } from "./alternates"

/** The wind's head (tail, amber) and cross components on one runway: "12kt↓ 6kt→". */
function Components({ wind }: { wind: WindOnRunway }) {
  return (
    <>
      <span className={cn("inline-flex items-center gap-0.5", wind.headKt < 0 && "text-status-warning")}>
        {Math.abs(wind.headKt)}kt
        {wind.headKt < 0 ? <ArrowUp className="h-3.5 w-3.5" aria-label="tailwind" /> : <ArrowDown className="h-3.5 w-3.5" aria-label="headwind" />}
      </span>
      {wind.crossKt > 0 && (
        <span className="inline-flex items-center gap-0.5">
          {wind.crossKt}kt
          {wind.crossFrom === "L" ? (
            <ArrowRight className="h-3.5 w-3.5" aria-label="crosswind from the left" />
          ) : (
            <ArrowLeft className="h-3.5 w-3.5" aria-label="crosswind from the right" />
          )}
        </span>
      )}
    </>
  )
}

/** One runway in use: "✈↓ 20C  12kt↓ 6kt→  3 arr". */
function UseRow({ kind, use, morph }: { kind: "arr" | "dep"; use: RunwayUse; morph?: string }) {
  const Icon = kind === "arr" ? PlaneLanding : PlaneTakeoff
  return (
    <p className="flex items-center gap-2.5 rounded-lg bg-muted px-2.5 py-1 text-[13px] font-semibold tabular-nums text-foreground">
      <span className="inline-flex items-center gap-1">
        <Icon className={cn("h-3.5 w-3.5", kind === "arr" ? "text-primary" : "text-foreground")} aria-label={kind === "arr" ? "Landing" : "Departing"} />
        <span data-morph={morph}>{use.ident}</span>
      </span>
      {use.wind && <Components wind={use.wind} />}
      <span className="ml-auto whitespace-nowrap font-normal text-muted-foreground" title="Aeroplanes seen using it over the last 20 minutes">
        {use.count} {kind}
      </span>
    </p>
  )
}

/** A labelled line: "Rwys  01R/19L 13,123' · …". */
function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <p className="flex items-baseline gap-2 text-[13px] tabular-nums">
      <span className="w-9 shrink-0 text-[12px] font-semibold text-muted-foreground">{label}</span>
      <span className="flex min-w-0 flex-wrap gap-x-2.5 gap-y-0.5">{children}</span>
    </p>
  )
}

/**
 * Whether the airport's info has scrolled up UNDER its sticky header — read
 * off the card's scroller as it scrolls (one rAF-throttled listener, state
 * only when the answer changes).
 */
function useInfoUnder(enabled: boolean) {
  const headRef = React.useRef<HTMLDivElement>(null)
  const infoRef = React.useRef<HTMLDivElement>(null)
  const [under, setUnder] = React.useState(false)
  React.useEffect(() => {
    if (!enabled) return
    const head = headRef.current
    const info = infoRef.current
    const scroller = head?.closest<HTMLElement>("[data-card-scroll]")
    if (!head || !info || !scroller) return
    let raf = 0
    const read = () => {
      raf = 0
      // Once the WEATHER picture — the wind, QNH and runways in use the summary
      // repeats — has gone under; the runway list and the last visit follow it.
      const pic = (info.firstElementChild as HTMLElement | null) ?? info
      const u = scroller.scrollTop > 0 && pic.getBoundingClientRect().bottom <= head.getBoundingClientRect().bottom + 1
      setUnder((was) => (was === u ? was : u))
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read)
    }
    scroller.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      scroller.removeEventListener("scroll", onScroll)
      cancelAnimationFrame(raf)
    }
  }, [enabled])
  return { headRef, infoRef, under }
}

export function AirportPanel({
  icao,
  code,
  airport,
  metar,
  arrivalMs,
  thereMs,
  weatherAsked,
  nearby,
  nearPending,
  codeOf,
  lastLine,
  onLast,
  rwy,
  now,
  delays,
  shut: fieldShut,
  morph = true,
  sticky = false,
  children,
}: {
  /** What follows the airport — its METAR and TAF — under the same sticky header. */
  children?: React.ReactNode
  /**
   * In a scrolling card: the header (code, name, the time there) STAYS at the
   * top while the airport's info scrolls up under it, and once the info is
   * under it a one-line summary hangs from it — the accordion driven by
   * scrolling the reports, not by a tap (the owner, Dec 2026). Nothing to
   * scroll — it all fits — nothing folds.
   */
  sticky?: boolean
  /** How late it is running now; undefined while not asked or not answered. */
  delays?: Fr24AirportDelays
  /** Shut when the duty is due there, by its briefing. */
  shut?: Pick<FieldShut, "text" | "stop"> & { flight: string }
  /** The page's minute clock, for the local time there. */
  now: number
  /** Whether this is the airport on show — the shared morph's keys go on it only. */
  morph?: boolean
  /** Its runways and which are in use (`useAirportRunways`, shared with the tile). */
  rwy: AirportRunwayState
  icao: string
  code: string
  airport: Airport | undefined
  /** Runways (and frequencies, no longer shown); undefined while asked, null when the source has none. */
  metar: { raw: string; category: FlightCategory | null } | null
  /** When the duty arrives there, for day or night on arrival. */
  arrivalMs: number | null
  /** When the duty is next there. */
  thereMs?: number
  /** Whether the weather is asked at all — the duty is within a TAF's reach. */
  weatherAsked: boolean
  /** The aerodromes near it, for a diversion. */
  nearby: AlternateBrief[]
  /** Their ask is out and none is known yet: the row holds its place. */
  nearPending?: boolean
  codeOf: (icao: string) => string
  /** "Last there 30 Oct · 3× in 12 months". */
  lastLine: string
  onLast?: () => void
}) {
  const mk = (k: string) => (morph ? `ap-${k}-${icao}` : undefined)
  const mkInfo = mk
  const { headRef, infoRef, under } = useInfoUnder(sticky)
  // Feet or metres, as Settings › Display says.
  const display = usePreferences().preferences?.display
  const unit = display?.runwayLength
  const c = React.useMemo(() => (metar ? metarConditions(metar.raw) : null), [metar])
  const readings = React.useMemo(() => (metar ? metarReadings(metar.raw) : null), [metar])
  const windDir = c?.windDir ?? null
  // The runways the traffic is landing on and departing from, else the one the wind favours.
  const { landing, departing, favoured, geometry } = rwy
  const listed = airportRunways(geometry)
  const { shut, words: shutWords } = useRunwaysShut(icao, thereMs ?? now)
  const night =
    arrivalMs !== null && airport && hasCoordinates(airport) ? isNight(new Date(arrivalMs), airport.latitude, airport.longitude) : null
  const Arrive = night === null ? null : night ? Moon : Sun
  // The time THERE in the pilot's own clock format (12 / 24-hour, colon or
  // not) — never Zulu, it is the local time — and its offset said apart, as
  // what local time IS, so "22:30 UTC+8" cannot be read as 22:30 Zulu plus
  // eight (the owner, Dec 2026).
  const local = airport?.tz
    ? formatInstant(now, { timeFormat: display?.timeFormat, clockSeparator: display?.clockSeparator, useZuluTime: false }, airport.tz)
    : null
  const offset = airport?.tz ? formatTimezoneOffset(getAirportTimeInfo(airport.tz, new Date(now)).offset) : null
  // The airport database's NAME — what the Airports page and the briefing
  // call it (the owner, Nov 2026: one name everywhere, not the city here).
  const place = airport?.name || airport?.city || ""

  const windText = windWords(windDir, c?.windKt)
  const temp =
    readings?.tempC !== null && readings?.tempC !== undefined ? `${readings.tempC}°${readings.dewC !== null ? `/${readings.dewC}°` : ""}` : null

  return (
    // No padding above: the code starts where every card's first line does,
    // under the title bar (the owner, Dec 2026: "white space above icao").
    <div>
      {/* Where and the time there: the CODE large (the tile's, flying in)
          and, on its line at the right, the LOCAL time in the pilot's clock
          format with "LT" beside it and "UTC+8" under it — what local time is,
          said apart (the owner, Dec 2026). The airport's full name under the
          code, wrapping onto a second line rather than cut short. */}
      <div
        ref={headRef}
        className={cn("flex items-start justify-between gap-3", // The scroller's own 12px of padding counts against `top`, hence
          // -top-3: the header (with its padding) meets the scroller's edge.
          sticky && "sticky -top-3 z-[2] -mx-3 -mt-3 bg-card px-3 pt-3")}
      >
        <div className="min-w-0">
          <p className="text-lg font-bold leading-tight tracking-tight text-foreground" data-morph={mk("code")}>
            {code}
          </p>
          {place && (
            <p className="line-clamp-2 text-[13px] font-medium leading-snug text-foreground" data-morph={mk("place")}>
              {place}
            </p>
          )}
        </div>
        {local && (
          <div className="shrink-0 text-right tabular-nums" suppressHydrationWarning>
            <p className="text-lg font-semibold leading-tight text-foreground" suppressHydrationWarning>
              <span data-morph={mk("time")} suppressHydrationWarning>
                {local}
              </span>
              <span className="ml-1 text-[12px] font-medium text-muted-foreground">LT</span>
            </p>
            <p className="flex items-center justify-end gap-1 text-[12px] leading-snug text-muted-foreground" suppressHydrationWarning>
              {Arrive && <Arrive className="h-3.5 w-3.5" aria-label={night ? "Arrive by night" : "Arrive by day"} />}
              <span suppressHydrationWarning>{offset}</span>
            </p>
          </div>
        )}
        {/* Once the info has scrolled under the header: what it held, in one
            line, hanging from the header — the reports scroll on beneath. */}
        {sticky && (
          <div
            aria-hidden={!under || undefined}
            className={cn(
              "pointer-events-none absolute inset-x-0 top-full border-b border-border/70 bg-card px-3 pb-1.5 pt-1 text-[13px] tabular-nums transition-[opacity,translate] duration-200",
              under ? "translate-y-0 opacity-100" : "-translate-y-1 opacity-0",
            )}
          >
            <p className="truncate">
              {[
                windText && `${windText}${c?.gustKt ? ` G${c.gustKt}` : ""}`,
                readings?.qnhHpa ? `Q${readings.qnhHpa}` : null,
                landing && `↓${landing.ident}`,
                departing && `↑${departing.ident}`,
                !landing && !departing && favoured && `${favoured.ident} by wind`,
              ]
                .filter(Boolean)
                .map((t, k) => (
                  <span key={k}>
                    {k > 0 && <span className="text-muted-foreground"> · </span>}
                    <span className="font-semibold text-foreground">{t}</span>
                  </span>
                ))}
              {!c && <span className="text-muted-foreground">{listed.length ? `${listed.length} runways` : "No report yet"}</span>}
            </p>
          </div>
        )}
      </div>

      <div>
        <div ref={infoRef}>
          {fieldShut && (
            <p className={cn("mt-2 text-[14px] font-semibold leading-snug", fieldShut.stop ? "text-destructive" : "text-status-warning")}>
              {fieldShut.text} <span className="font-normal text-muted-foreground">· {fieldShut.flight}</span>
            </p>
          )}
          {/* The weather there, as a picture. */}
          {c ? (
            <div className="mt-2 flex items-center gap-3 border-t border-border/70 pt-2.5">
              <RunwayDiagram
                geometry={geometry}
                fallback={fallbackRunway(rwy)}
                landing={landing?.ident ?? null}
                departing={departing?.ident ?? null}
                favoured={favoured?.any ?? NO_RUNWAYS}
                windDir={windDir}
                windKt={c.windKt}
                gust={c.gustKt}
                size={88}
                morph={mkInfo("rwys")}
              />
              <div className="min-w-0 flex-1 space-y-1">
                {/* Wind • temperature • QNH on one line (the owner, Nov 2026). */}
                <p className="flex flex-wrap items-baseline gap-x-1.5 text-[15px] font-semibold tabular-nums text-foreground">
                  <span data-morph={mkInfo("wind")}>{windText ?? "Wind —"}</span>
                  {c.gustKt ? <span className="text-status-warning">G{c.gustKt}</span> : null}
                  {temp && (
                    <>
                      <span className="font-normal text-muted-foreground">•</span>
                      <span data-morph={mkInfo("temp")}>{temp}</span>
                    </>
                  )}
                  {readings?.qnhHpa ? (
                    <>
                      <span className="font-normal text-muted-foreground">•</span>
                      <span data-morph={mkInfo("qnh")}>Q{readings.qnhHpa}</span>
                    </>
                  ) : null}
                </p>
                {landing && <UseRow kind="arr" use={landing} morph={mkInfo("land")} />}
                {departing && <UseRow kind="dep" use={departing} morph={mkInfo("dep")} />}
                {favoured && (
                  <p className="flex items-center gap-2.5 rounded-lg bg-muted px-2.5 py-1 text-[13px] font-semibold tabular-nums text-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Wind className="h-3.5 w-3.5 text-muted-foreground" aria-label="Favoured by the wind" />
                      <span data-morph={mkInfo("fav")}>{favoured.ident}</span>
                    </span>
                    <Components wind={favoured} />
                    {/* Said in words where they fit; the wind's own icon leads the row. */}
                    <span className="ml-auto hidden whitespace-nowrap font-normal text-muted-foreground @[22rem]/card:inline">by wind</span>
                  </p>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-2 border-t border-border/70 pt-2 text-[13px] text-muted-foreground">
              {weatherAsked ? "No report from here yet" : "Weather from 30 hours before"}
            </p>
          )}

          {/* The airport itself: its runways and what is near. */}
          <div className="mt-2 space-y-1">
            {listed.length > 0 && (
              <Line label="Rwys">
                {listed.map((r) => (
                  <span key={r.id} className="whitespace-nowrap">
                    <span className={cn("font-semibold", shut.has(r.id) ? "text-muted-foreground line-through" : "text-foreground")}>{r.id}</span>
                    <span className="text-muted-foreground"> {shut.has(r.id) ? shutWords(shut.get(r.id)!) : r.lengthFt ? formatRunwayLength(r.lengthFt, unit) : ""}</span>
                  </span>
                ))}
              </Line>
            )}
            {hasDelays(delays) && (
              <Line label="Late">
                <DelayFigures delays={delays} />
              </Line>
            )}
            {nearby.some((a) => a.planned) && (
              <Line label="Altn">
                {nearby
                  .filter((a) => a.planned)
                  .map((a) => (
                    <AlternateChip key={a.alt.icao} a={a} code={codeOf} showWeather={weatherAsked} />
                  ))}
              </Line>
            )}
            {nearPending && nearby.length === 0 && (
              <Line label="Near">
                <span className="text-muted-foreground" aria-label="Looking for nearby aerodromes">…</span>
              </Line>
            )}
            {nearby.some((a) => !a.planned) && (
              <Line label="Near">
                {nearby.filter((a) => !a.planned).map((a) => (
                  <AlternateChip key={a.alt.icao} a={a} code={codeOf} showWeather={weatherAsked} />
                ))}
              </Line>
            )}
          </div>

          {/* When last there — a tap opens that flight. */}
          {onLast ? (
            <button
              type="button"
              onClick={onLast}
              className="mt-2 flex w-full items-center justify-between gap-2 rounded-lg text-left text-[13px] text-muted-foreground active:bg-muted/60"
            >
              <span className="truncate">{lastLine}</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </button>
          ) : lastLine ? (
            <p className="mt-2 truncate text-[13px] text-muted-foreground">{lastLine}</p>
          ) : null}
        </div>
      </div>
      {/* The reports, under the info — inside the same box as the sticky
          header, so it stays over them as they scroll (a sticky element
          sticks only within its parent). */}
      <div className="pt-2">{children}</div>
    </div>
  )
}
