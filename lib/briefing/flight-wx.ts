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

import { alternateConcerns, parseMinima, type AlternateConcern } from "./alternate-wx"
import { enrouteWindow } from "./significant"
import { flightClock } from "./flight-clock"
import { stationsOf, type Briefing } from "./types"
import type { LatLon } from "@/lib/utils/geo"
import { ceilingFt, freezingOver, metarConditions, metarReadings, type StationBrief } from "@/lib/weather/brief"

export type WxRole = "departure" | "destination" | "alternate" | "enroute"

export interface StationVerdict {
  icao: string
  role: WxRole
  fromMs: number
  toMs: number
  concerns: AlternateConcern[]
  /** `none`: no TAF held. `outside`: the TAF does not cover all of the time. */
  taf: "covers" | "outside" | "none"
  /** `outside`, and still to be written: when the one that reaches it is due (`forecastDue`). */
  tafDueMs?: number | null
  tone: "stop" | "caution" | null
  /** At or below freezing over that time: the TAF's low, and when (ice on the aeroplane, on the ground). */
  freezing: { c: number; at: number } | null
  /** Its latest REPORT below the minima planned there, whatever is forecast. */
  reported: { text: string; at: number; close: boolean } | null
}

const HOUR = 3_600_000

/**
 * A planned alternate whose own report is under its minima. Macau read
 * "Nothing significant" for TR982 with 1800 m reported against 3700 (31 Dec
 * 2026): its forecast for the evening was fine, and written before the mist.
 */
function belowMinima(metar: StationBrief["metar"] | undefined, minima: string, fromMs: number): StationVerdict["reported"] {
  if (!metar || !minima) return null
  const min = parseMinima(minima)
  const c = metarConditions(metar.raw)
  const ceil = ceilingFt(c)
  const text = [
    c.visM !== undefined && min.m !== null && c.visM < min.m ? `${c.visM}m, minima ${min.m}m` : "",
    ceil !== null && min.ft !== null && ceil < min.ft ? `Ceiling ${ceil}ft, minima ${min.ft}ft` : "",
  ].filter(Boolean)
  // Within two hours of being there it is as good as the forecast.
  return text.length ? { text: text.join(" · "), at: metar.at, close: fromMs - metar.at <= 2 * HOUR } : null
}

/**
 * When the forecast that reaches `toMs` is due. Read off the ones in force at
 * the owner's airports (31 Dec 2026), not off a document: 24 or 30 hours long,
 * beginning at 00, 06, 12 or 18 and filed an hour or more before; a short one
 * is taken to come every three. An amended one begins
 * late but keeps its end, so its length is read up to the whole step. An
 * airport that writes more often (Hong Kong, Da Nang and Saigon had one from 03) may have it sooner.
 * Null where it should be out already: that one is late, not due.
 */
export function forecastDue(taf: { from: number; to: number }, toMs: number, now: number): number | null {
  const step = (taf.to - taf.from >= 12 * HOUR ? 6 : 3) * HOUR
  const length = Math.ceil((taf.to - taf.from) / step) * step
  const due = Math.ceil((toMs - length) / step) * step - HOUR
  return length > 0 && due > now ? due : null
}

/** One airport's forecast over the time it matters. */
function verdictOf(briefs: readonly StationBrief[], icao: string, role: WxRole, fromMs: number, toMs: number, now: number, minima = ""): StationVerdict {
  const { taf, metar } = briefs.find((s) => s.station === icao) ?? {}
  const reported = belowMinima(metar, minima, fromMs)
  if (!taf || !taf.periods.length) return { icao, role, fromMs, toMs, concerns: [], taf: "none", tone: reported?.close ? "caution" : null, freezing: null, reported }
  const concerns = alternateConcerns(taf, fromMs, toMs, minima)
  const tempC = metar ? metarReadings(metar.raw).tempC : null
  const covers = taf.from <= fromMs && taf.to >= toMs
  return {
    icao,
    role,
    fromMs,
    toMs,
    concerns,
    taf: covers ? "covers" : "outside",
    tafDueMs: covers ? null : forecastDue(taf, toMs, now),
    tone: concerns.some((c) => c.severity === "unsuitable") ? "stop" : concerns.length || reported?.close ? "caution" : null,
    freezing: role === "departure" || role === "destination" ? freezingOver(taf, fromMs, toMs, metar && tempC !== null ? { c: tempC, at: metar.at } : null) : null,
    reported,
  }
}

/** The two ends alone: all there is to read before the flight's own brief is in. */
export const endsWeather = (f: { dep: string; arr: string; depMs: number; arrMs: number }, briefs: readonly StationBrief[], now: number): StationVerdict[] => [
  verdictOf(briefs, f.dep, "departure", f.depMs - HOUR, f.depMs + HOUR, now),
  verdictOf(briefs, f.arr, "destination", f.arrMs - HOUR, f.arrMs + HOUR, now),
]

export function flightWeather(b: Briefing, briefs: readonly StationBrief[], positions: Readonly<Record<string, LatLon | undefined>> = {}, now = Date.now()): StationVerdict[] {
  const clock = flightClock(b)
  if (!clock) return []
  const { depMs, arrMs } = clock
  const out = endsWeather({ dep: b.flight.dep, arr: b.flight.arr, depMs, arrMs }, briefs, now).filter((v) => v.icao)
  const put = (icao: string, role: WxRole, fromMs: number, toMs: number, minima = "") => {
    if (!icao || out.some((v) => v.icao === icao && (v.role === role || role === "enroute"))) return
    out.push(verdictOf(briefs, icao, role, fromMs, toMs, now, minima))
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
