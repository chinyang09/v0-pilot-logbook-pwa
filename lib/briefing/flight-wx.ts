/**
 * The weather as ANSWERS: at each airport the flight could use, is anything
 * forecast over the time it would be there (the owner, Dec 2026: "destination,
 * alternates, diverts, on route. Essentially weather for the flight").
 *
 * | part | read over |
 * |---|---|
 * | departure | the scheduled off ± 1h |
 * | destination | the scheduled on ± 1h |
 * | alternate | the arrival plus its diversion ± 1h, against its own minima |
 * | en route (diverts) | an hour either side of passing it (`enrouteWindow`) |
 *
 * A TAF that does not reach that time is said as "not covered" — never as
 * nothing forecast. Pure.
 */

import { alternateConcerns, type AlternateConcern } from "./alternate-wx"
import { enrouteWindow, flightClock } from "./significant"
import { stationsOf, type Briefing } from "./types"
import type { LatLon } from "@/lib/utils/geo"
import { freezingOver, metarReadings, type StationBrief } from "@/lib/weather/brief"

export type WxRole = "departure" | "destination" | "alternate" | "enroute"

export interface StationVerdict {
  icao: string
  role: WxRole
  fromMs: number
  toMs: number
  concerns: AlternateConcern[]
  /** `none`: no TAF held. `outside`: the TAF does not cover all of the time. */
  taf: "covers" | "outside" | "none"
  tone: "stop" | "caution" | null
  /** At or below freezing over that time: the TAF's low, and when (ice on the aeroplane, on the ground). */
  freezing: { c: number; at: number } | null
}

const HOUR = 3_600_000

/** One airport's forecast over the time it matters. */
function verdictOf(briefs: readonly StationBrief[], icao: string, role: WxRole, fromMs: number, toMs: number, minima = ""): StationVerdict {
  const { taf, metar } = briefs.find((s) => s.station === icao) ?? {}
  if (!taf || !taf.periods.length) return { icao, role, fromMs, toMs, concerns: [], taf: "none", tone: null, freezing: null }
  const concerns = alternateConcerns(taf, fromMs, toMs, minima)
  const now = metar ? metarReadings(metar.raw).tempC : null
  return {
    icao,
    role,
    fromMs,
    toMs,
    concerns,
    taf: taf.from <= fromMs && taf.to >= toMs ? "covers" : "outside",
    tone: concerns.some((c) => c.severity === "unsuitable") ? "stop" : concerns.length ? "caution" : null,
    freezing: role === "departure" || role === "destination" ? freezingOver(taf, fromMs, toMs, metar && now !== null ? { c: now, at: metar.at } : null) : null,
  }
}

/** The two ends alone: all there is to read before the flight's own brief is in. */
export const endsWeather = (f: { dep: string; arr: string; depMs: number; arrMs: number }, briefs: readonly StationBrief[]): StationVerdict[] => [
  verdictOf(briefs, f.dep, "departure", f.depMs - HOUR, f.depMs + HOUR),
  verdictOf(briefs, f.arr, "destination", f.arrMs - HOUR, f.arrMs + HOUR),
]

export function flightWeather(b: Briefing, briefs: readonly StationBrief[], positions: Readonly<Record<string, LatLon | undefined>> = {}): StationVerdict[] {
  const clock = flightClock(b)
  if (!clock) return []
  const { depMs, arrMs } = clock
  const out = endsWeather({ dep: b.flight.dep, arr: b.flight.arr, depMs, arrMs }, briefs).filter((v) => v.icao)
  const put = (icao: string, role: WxRole, fromMs: number, toMs: number, minima = "") => {
    if (!icao || out.some((v) => v.icao === icao && (v.role === role || role === "enroute"))) return
    out.push(verdictOf(briefs, icao, role, fromMs, toMs, minima))
  }
  for (const a of b.alternates) {
    const m = a.time?.match(/^(\d+):(\d{2})$/)
    const at = arrMs + (m ? (Number(m[1]) * 60 + Number(m[2])) * 60_000 : 0)
    put(a.icao, "alternate", at - HOUR, at + HOUR, a.minima)
  }
  for (const s of stationsOf(b)) if (s.role === "enroute") put(s.icao, "enroute", ...enrouteWindow(b, clock, positions[s.icao]))
  return out
}

/** "TEMPO TSRA CB" — one concern in the TAF's words. */
export const concernText = (c: AlternateConcern) => [c.tag, ...c.words].filter(Boolean).join(" ")

/** The concern to name first: below minima, then thunderstorms, then the rest. */
export function worstConcern(concerns: readonly AlternateConcern[]): AlternateConcern | null {
  const rank = (c: AlternateConcern) => (c.severity === "unsuitable" ? 0 : c.words.some((w) => /TS/.test(w)) ? 1 : 2)
  return [...concerns].sort((x, y) => rank(x) - rank(y))[0] ?? null
}

/** Whether a destination forecast could HOLD the flight — storms, fog, low visibility or cloud; showers alone do not. */
export const couldHold = (c: AlternateConcern) => c.severity === "unsuitable" || c.words.some((w) => /TS|FG|^CB$|^Vis|^Ceiling|SQ|SN/.test(w))
