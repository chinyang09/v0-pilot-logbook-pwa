"use client"

/**
 * The weather parts of the AIRPORT tile and card (`airport-tile.tsx`): the
 * sky in a word, the wind as a dial, and — in the card — one airport's METAR
 * and its latest TAF with every period that covers one of the duty's times
 * there LIT, and which leg it covers.
 *
 * Read by `lib/weather/brief.ts` (`briefStations`): the raw text stays the
 * record, this is the highlighting over it. Category colours are aviation's
 * own (VFR green, MVFR blue, IFR red, LIFR magenta), not the status ramp.
 */

import type * as React from "react"
import { Cloud as CloudIcon, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, PlaneLanding, PlaneTakeoff, Sun, type LucideIcon } from "lucide-react"
import { ageText, cloudLayer } from "@/lib/weather/format"
import { hazardLine, metarConditions, type Cloud, type StationBrief, type StationWindow } from "@/lib/weather/brief"
import { HOME_CLOCK, ymdOn } from "@/lib/utils/home-clock"
import { cn } from "@/lib/utils"

export interface WeatherState {
  briefs: StationBrief[]
  /** Asked at all — the duty is close enough for a TAF to cover it. */
  asked: boolean
  loading: boolean
  refreshing: boolean
  failed: boolean
  refreshFailed: boolean
  checkedAt: number | null
  /** When the snapshot the answer came from was pulled from the source. */
  sourceAt: number | null
  stale: boolean
  /** The copy kept on the device is shown: the ask failed (offline, or no internet). */
  saved?: boolean
  refresh: () => void
}


/** Cloud above this is no concern on the approach, and the tile does not name it. */
export const LOW_CLOUD_FT = 3500

interface SkyLine {
  Icon: LucideIcon
  text: string
  warn: boolean
  /** The lowest layer beneath a CB or TCU, where there is room for it. */
  under?: string
}

/**
 * The sky as one word and an icon, as it matters on the approach: a hazard
 * first; else CAVOK, said as the METAR says it (the owner, Nov 2026); else the
 * lowest ceiling (BKN / OVC / VV) at or below `LOW_CLOUD_FT` (3,500ft — the
 * owner's revision); else the lowest layer there; else poor visibility; else
 * rain. Cloud higher up says nothing on the approach (the owner: "at 30000,
 * it is not of concern"), so a sky with only that is null — dark cockpit:
 * nothing to say.
 */
export function skyOf(c: ReturnType<typeof metarConditions> | null, hazard: string | undefined): SkyLine | null {
  const lowest = (ls: Cloud[]) => ls.reduce((m, l) => (l.baseFt < m.baseFt ? l : m))
  const named = (l: Cloud) => cloudLayer(l.cover, l.baseFt) + l.type
  if (hazard === "CB" || hazard === "TCU") {
    // The layer itself: how high it stands is the question, and "TCU" alone
    // left it to the raw report. What lies under it is said beside it.
    const built = (c?.clouds ?? []).filter((l) => l.type === hazard)
    if (built.length) {
      const l = lowest(built)
      const under = (c?.clouds ?? []).filter((x) => x.baseFt < l.baseFt && x.baseFt <= LOW_CLOUD_FT)
      return { Icon: hazard === "CB" ? CloudLightning : CloudIcon, text: named(l), warn: true, under: under.length ? named(lowest(under)) : undefined }
    }
  }
  if (hazard) {
    const word = hazard.replace(/^(TEMPO|PROB\d+) /, "")
    // The weather's own picture, never an alert icon: the colour says it is a hazard.
    const Icon = /TS|CB/.test(word) ? CloudLightning : /FG|BR|HZ|FU|DU|SA|VA/.test(word) ? CloudFog : /SN|PL|GR|GS|FZ/.test(word) ? CloudSnow : /RA|DZ|SH/.test(word) ? CloudRain : CloudIcon
    return { Icon, text: word, warn: true }
  }
  if (!c) return null
  if (c.cavok) return { Icon: Sun, text: "CAVOK", warn: false }
  const low = (c.clouds ?? []).filter((l) => l.baseFt <= LOW_CLOUD_FT)
  const ceil = low.filter((l) => l.cover === "BKN" || l.cover === "OVC" || l.cover === "VV")
  if (ceil.length) {
    const l = lowest(ceil)
    return { Icon: CloudIcon, text: named(l), warn: false }
  }
  if (low.length) {
    const l = lowest(low)
    return { Icon: CloudSun, text: named(l), warn: false }
  }
  if ((c.visM ?? 9999) < 5000) return { Icon: CloudFog, text: `Vis ${c.visM! >= 1000 ? `${Math.round(c.visM! / 1000)} km` : `${c.visM} m`}`, warn: false }
  if ((c.weather ?? []).some((w) => /RA|DZ|SH/.test(w))) return { Icon: CloudRain, text: "Rain", warn: false }
  // No cloud to report, said as the METAR says it — NSC, NCD, SKC, CLR: a
  // blank corner left the pilot to wonder whether the sky had been read at
  // all (the owner, Nov 2026).
  if (c.noCloud) return { Icon: Sun, text: c.noCloud, warn: false }
  return null
}

/** A hazard as a chip — "TS", "TEMPO CB" — in amber: no flight category is shown anywhere (the owner, Nov 2026). */
function HazardChip({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex h-5 items-center rounded-md bg-status-warning/15 px-1.5 text-[11px] font-semibold tabular-nums text-status-warning">{children}</span>
}

/** A leg as its tag reads it: "TR275" → "275" (the airline is the pilot's own). */
const shortLeg = (label: string) => label.replace(/^[A-Z]{2,3}(?=\d)/, "")

/** A part's caption in the card: "METAR · 06:30Z", "TAF · over this duty". */
const SECTION = "text-[12px] font-medium text-muted-foreground"

/**
 * One airport's reports, as the airport card's lower half: the hazards and the
 * worst category over the duty as chips, the METAR's raw text, and the LATEST
 * TAF whole (the owner: "doesn't have to be in reach of this duty to show the
 * latest"), the periods over the duty's times there lit with the leg they
 * cover. The METAR's wind, temperature and QNH are the half above's.
 */
export function StationWeather({ b, clock, now }: { b: StationBrief; clock: (ms: number) => string; now: number }) {
  const periods = b.taf ? b.taf.periods.map((p, i) => ({ p, i, covers: b.touchedBy.get(i) })) : []
  const hazards = hazardLine(b.hazards).split(" · ").filter(Boolean)
  return (
    <div className="space-y-1.5">
      {hazards.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {hazards.map((h) => (
            <HazardChip key={h}>
              {h}
            </HazardChip>
          ))}
        </div>
      )}
      {b.metar ? (
        <>
          <p className={cn(SECTION, "flex items-baseline justify-between gap-2")} suppressHydrationWarning>
            <span>METAR · {named(clock(b.metar.at))}</span>
            <span className="font-medium normal-case tracking-normal">{ageText(b.metar.at, now)}</span>
          </p>
          <p className="break-words text-[12px] leading-snug text-foreground/80 tabular-nums">{b.metar.raw.replace(/^METAR /, "")}</p>
        </>
      ) : (
        <p className="text-[12px] text-muted-foreground">No METAR</p>
      )}
      {b.taf && (
        <p className={cn(SECTION, "pt-1")} suppressHydrationWarning>
          {/* With its DAYS, as the TAF writes its validity (2106/2212): a 24-hour
              TAF read "0600–0600Z", which looked like no time at all (the audit). */}
          TAF · {tafDay(b.taf.from, clock)}/{clock(b.taf.from).replace(/Z$/, "")}–{tafDay(b.taf.to, clock)}/{named(clock(b.taf.to))}
        </p>
      )}
      <div className="space-y-0.5">
        {periods.map(({ p, i, covers }) => {
          const flagged = b.flagged.has(i)
          return (
            // No indent (the owner, Nov 2026): a lit period's wash reaches past
            // the text, the text stays in line with the METAR's.
            <div
              key={i}
              className={cn("-mx-2 flex items-start gap-2 rounded-md px-2 py-0.5", covers ? (flagged ? "bg-status-warning/15" : "bg-primary/10") : "")}
            >
              <p className={cn("min-w-0 flex-1 break-words text-[12px] leading-snug tabular-nums", covers ? "text-foreground" : "text-muted-foreground")}>
                {p.text.replace(/^TAF (AMD |COR )?/, "")}
              </p>
              {/* The legs it covers, as a TAG beside it — the departure or
                  arrival's glyph and the flight's digits (the owner, Nov 2026:
                  "TR275 DEP 02:35Z" under every lit period cluttered the card). */}
              {covers && (
                <span className={cn("flex shrink-0 flex-col items-end gap-0.5 pt-px", flagged ? "text-status-warning" : "text-primary")}>
                  {covers.map((w: StationWindow) => {
                    const Glyph = w.role === "dep" ? PlaneTakeoff : PlaneLanding
                    return (
                      <span
                        key={`${w.label}-${w.role}`}
                        className="flex items-center gap-0.5 text-[11px] font-semibold leading-none tabular-nums"
                        aria-label={`${w.label} ${w.role === "dep" ? "departure" : "arrival"} ${clock(w.atMs)}`}
                      >
                        <Glyph className="h-3 w-3" aria-hidden />
                        {shortLeg(w.label)}
                      </span>
                    )
                  })}
                </span>
              )}
            </div>
          )
        })}
      </div>
      {!b.taf && <p className="text-[12px] text-muted-foreground">No TAF</p>}
    </div>
  )
}

/** Over the report's own Zulu text, home base's clock says whose it is. */
const named = (text: string): string => (text.endsWith("Z") ? text : `${text} ${HOME_CLOCK}`)

/** The day of the month of `ms`, two digits, on the same clock as `clock` (UTC where it writes "Z"). */
export function tafDay(ms: number, clock: (ms: number) => string): string {
  return ymdOn(ms, clock(ms).endsWith("Z")).slice(8)
}

/** Where the weather stands: updating, failed, or when it was last checked. */
export function weatherStatus(weather: WeatherState, clock: (ms: number) => string): string | null {
  return weather.refreshing
    ? "Updating…"
    : weather.refreshFailed
      ? "Couldn't update"
      : weather.failed
        ? "Unavailable"
        : weather.saved && weather.checkedAt
          ? // Offline: the copy kept on the device, with its age — a time
            // alone reads as today's after a night away.
            `Saved copy · checked ${ageText(weather.checkedAt, Date.now())}`
        : weather.checkedAt
          ? `Checked ${clock(weather.checkedAt)}${weather.stale ? " · source down" : ""}`
          : weather.loading
            ? "Checking…"
            : null
}
