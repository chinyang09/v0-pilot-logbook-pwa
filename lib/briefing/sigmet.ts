/**
 * The SIGMETs the package prints ahead of its airport list, read against THIS
 * flight: in force while it flies, over a FIR it crosses, and — where the
 * message draws an area ("WI S0355 E11023 - S0558 E11023 - …") — over its
 * track or close to it. The app has no live SIGMETs, so what is shown is always said
 * to be the package's, with its own times. Pure.
 */

import { greatCircleNm } from "@/lib/utils/geo"
import { firsOf } from "./firs"
import type { Briefing } from "./types"

export interface Sigmet {
  /** "WIIF". */
  fir: string
  /** The message as printed, its line breaks joined. */
  text: string
  fromMs: number
  toMs: number
}

const HEAD = /^(?:AIRMETs|SIGMETs|Tropical Cyclone SIGMETs|Volcanic Ash SIGMETs):/i

/** "230620" on the calendar of `nearMs`: this month, or the one a day-of-month a fortnight away belongs to. */
function onCalendar(ddhhmm: string, nearMs: number): number {
  const d = new Date(nearMs)
  const day = Number(ddhhmm.slice(0, 2))
  let month = d.getUTCMonth()
  if (day - d.getUTCDate() > 15) month -= 1
  else if (d.getUTCDate() - day > 15) month += 1
  return Date.UTC(d.getUTCFullYear(), month, day, Number(ddhhmm.slice(2, 4)), Number(ddhhmm.slice(4, 6)))
}

export function readSigmets(lines: readonly string[], nearMs: number): Sigmet[] {
  const out: Sigmet[] = []
  let inside = false
  let fir = ""
  let text = ""
  const flush = () => {
    const m = text.match(/VALID\s+(\d{6})\/(\d{6})/)
    if (m) out.push({ fir: text.match(/\b([A-Z]{4})\s+[A-Z ]*?(?:FIR|UIR)\b/)?.[1] ?? fir, text, fromMs: onCalendar(m[1], nearMs), toMs: onCalendar(m[2], nearMs) })
    text = ""
  }
  for (const raw of lines) {
    const l = raw.trim()
    if (HEAD.test(l)) {
      flush()
      inside = true
      continue
    }
    if (/^[A-Z ()]*AIRPORT[A-Z() ]*:$/.test(l) || /^DESTINATION ALTERNATE/.test(l)) {
      flush()
      break
    }
    if (!inside || !l || /^No Wx data/i.test(l)) continue
    const head = l.match(/^([A-Z]{4})\s{1,}[A-Z /-]+\b(?:FIR|UIR|CTA)$/)
    if (head) {
      flush()
      fir = head[1]
      continue
    }
    if (/^W[SCV]\s/.test(l) || /^WA\s/.test(l)) flush()
    text = `${text} ${l.replace(/\s+/g, " ")}`.trim()
    if (l.endsWith("=")) flush()
  }
  flush()
  return out.map((s) => ({ ...s, text: s.text.replace(/^W[A-Z]\s+/, "").replace(/=$/, "") }))
}

const coord = (h: string, d: string) => {
  const deg = d.length >= 5 ? Number(d.slice(0, 3)) + Number(d.slice(3)) / 60 : d.length === 4 ? Number(d.slice(0, 2)) + Number(d.slice(2)) / 60 : Number(d)
  return h === "S" || h === "W" ? -deg : deg
}

/** The area a message draws, where it draws one. */
export function sigmetArea(text: string): [number, number][] | null {
  const m = text.match(/\bWI\s+((?:[NS]\d{2,4}\s+[EW]\d{3,5}(?:\s*-\s*)?)+)/)
  if (!m) return null
  const pts = [...m[1].matchAll(/([NS])(\d{2,4})\s+([EW])(\d{3,5})/g)].map((p): [number, number] => [coord(p[1], p[2]), coord(p[3], p[4].padStart(5, "0").length === 5 && p[4].length === 3 ? `${p[4]}00` : p[4])])
  return pts.length >= 3 ? pts : null
}

function inside(lat: number, lon: number, area: readonly [number, number][]): boolean {
  let hit = false
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
    const [yi, xi] = area[i]
    const [yj, xj] = area[j]
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

/** What it warns of: "EMBD TS", "SEV TURB", "VA CLD". */
export const phenomenonOf = (text: string): string =>
  text.match(/\b((?:EMBD|OBSC|FRQ|SQL|ISOL)\s+TS(?:GR)?|SEV\s+(?:TURB|ICE|MTW)(?:\s*\(FZRA\))?|HVY\s+(?:DS|SS)|VA\s+(?:ERUPTION|CLD)|TC\s+[A-Z]+|RDOACT\s+CLD|TS)\b/)?.[1] ?? "SIGMET"

export interface RouteSigmet extends Sigmet {
  phenomenon: string
  /** "TOP FL490". */
  top: string
  /** "near DOLOX", "20 NM off DOLOX"; the FIR alone where it draws no area this reads. */
  where: string
  /** Over the track itself, as drawn or drifted by the time the flight is there. */
  onRoute: boolean
}

/** A storm this close to the track is worth knowing of: it is what a deviation goes round, or into. */
const NEAR_NM = 30
/** The track is looked at this often between two points of the plan. */
const STEP_NM = 10

const BEARING: Record<string, number> = Object.fromEntries(
  "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split(" ").map((name, i) => [name, i * 22.5]),
)

/** How the area is moving, in knots along each axis — "MOV SW 10KT", "MOV E 20KMH"; still where it is not said. */
export function sigmetDrift(text: string): { northKt: number; eastKt: number } {
  const m = text.match(/\bMOV\s+([NSEW]{1,3})\s+(\d{1,3})\s?(KT|KMH)\b/)
  if (!m || BEARING[m[1]] === undefined) return { northKt: 0, eastKt: 0 }
  const kt = Number(m[2]) * (m[3] === "KMH" ? 0.54 : 1)
  const rad = (BEARING[m[1]] * Math.PI) / 180
  return { northKt: kt * Math.cos(rad), eastKt: kt * Math.sin(rad) }
}

/** How far a place lies outside an area, NM; 0 inside it. Flat, about the place — an area is a few hundred miles across. */
function milesOff(lat: number, lon: number, area: readonly [number, number][]): number {
  if (inside(lat, lon, area)) return 0
  const k = Math.cos((lat * Math.PI) / 180)
  const xy = area.map(([a, o]) => [(o - lon) * 60 * k, (a - lat) * 60])
  let best = Infinity
  xy.forEach(([x1, y1], i) => {
    const [x2, y2] = xy[(i + 1) % xy.length]
    const dx = x2 - x1
    const dy = y2 - y1
    const len = dx * dx + dy * dy
    const t = len ? Math.min(1, Math.max(0, -(x1 * dx + y1 * dy) / len)) : 0
    best = Math.min(best, Math.hypot(x1 + t * dx, y1 + t * dy))
  })
  return best
}

/** The track as places a few miles apart, each with the plan's nearest point and when it is flown, minutes from take-off. */
function trackOf(b: Briefing): { lat: number; lon: number; name: string; min: number }[] {
  // A FIR boundary is a point of the plan too, named for what it is.
  const nameOf = (p: Briefing["navlog"][number]) => (p.fir ? `the ${p.fir} boundary` : p.name)
  return b.navlog.flatMap((p, i) => {
    const q = b.navlog[i + 1]
    const steps = q ? Math.max(1, Math.floor(greatCircleNm(p, q) / STEP_NM)) : 1
    return Array.from({ length: steps }, (_, s) => {
      const f = s / steps
      return q
        ? { lat: p.lat + (q.lat - p.lat) * f, lon: p.lon + (q.lon - p.lon) * f, name: nameOf(f < 0.5 ? p : q), min: p.elapsedMin + (q.elapsedMin - p.elapsedMin) * f }
        : { lat: p.lat, lon: p.lon, name: nameOf(p), min: p.elapsedMin }
    })
  })
}

/**
 * The package's SIGMETs in force while the flight is up, that it could meet. One that draws its area is measured against the TRACK, not the
 * plan's points alone (two points can be a hundred miles apart), where it was
 * drawn and where it will have drifted to when the flight comes by; one that
 * stays more than `NEAR_NM` off is left out.
 */
export function routeSigmets(b: Briefing, depMs: number, arrMs: number): RouteSigmet[] {
  const firs = firsOf(b)
  const track = trackOf(b)
  const out: RouteSigmet[] = []
  for (const s of b.sigmets ?? []) {
    if (s.toMs <= depMs || s.fromMs >= arrMs) continue
    const area = sigmetArea(s.text)
    // An area says for itself whether the flight meets it; without one, only its FIR does.
    if (!area && !firs.has(s.fir)) continue
    let near: { nm: number; name: string } | null = null
    if (area) {
      const drift = sigmetDrift(s.text)
      for (const p of track) {
        const hours = Math.max(0, (depMs + p.min * 60_000 - s.fromMs) / 3_600_000)
        const k = Math.cos((p.lat * Math.PI) / 180)
        const nm = Math.min(
          milesOff(p.lat, p.lon, area),
          // The area moved on is the place moved back.
          milesOff(p.lat - (drift.northKt * hours) / 60, p.lon - (drift.eastKt * hours) / 60 / k, area),
        )
        if (!near || nm < near.nm) near = { nm, name: p.name }
        if (nm === 0) break
      }
      if (!near || near.nm > NEAR_NM) continue
    }
    out.push({
      ...s,
      phenomenon: phenomenonOf(s.text),
      top: s.text.match(/\b(?:TOP|SFC\/)\s?(?:ABV\s)?FL\d{3}/)?.[0] ?? "",
      where: !near ? `${s.fir} FIR` : near.nm === 0 ? `near ${near.name}` : `${Math.max(1, Math.round(near.nm))} NM off ${near.name}`,
      onRoute: near?.nm === 0,
    })
  }
  return out
}
