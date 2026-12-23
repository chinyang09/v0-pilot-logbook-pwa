/**
 * The SIGMETs the package prints ahead of its airport list, read against THIS
 * flight: in force while it flies, over a FIR it crosses, and — where the
 * message draws an area ("WI S0355 E11023 - S0558 E11023 - …") — over a point
 * of its nav log. The app has no live SIGMETs, so what is shown is always said
 * to be the package's, with its own times. Pure.
 */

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
  /** Its area holds a point of the nav log ("near DOLOX"), or it draws none this reads and only the FIR is known. */
  where: string
  onRoute: boolean
}

/** The package's SIGMETs in force while the flight is up, over the FIRs it crosses; one whose area misses the route is left out. */
export function routeSigmets(b: Briefing, depMs: number, arrMs: number): RouteSigmet[] {
  const firs = new Set(b.navlog.map((p) => p.fir).filter(Boolean))
  const out: RouteSigmet[] = []
  for (const s of b.sigmets ?? []) {
    if (s.toMs <= depMs || s.fromMs >= arrMs || !firs.has(s.fir)) continue
    const area = sigmetArea(s.text)
    const point = area ? b.navlog.find((p) => inside(p.lat, p.lon, area)) : undefined
    if (area && !point) continue
    out.push({
      ...s,
      phenomenon: phenomenonOf(s.text),
      top: s.text.match(/\b(?:TOP|SFC\/)\s?(?:ABV\s)?FL\d{3}/)?.[0] ?? "",
      where: point && !point.fir ? `near ${point.name}` : `${s.fir} FIR`,
      onRoute: !!point,
    })
  }
  return out
}
