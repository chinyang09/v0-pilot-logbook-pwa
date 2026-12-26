/**
 * The taxi — the route a pilot keeps for it, in its steps, and the taxiways the
 * NOTAMs close while this flight is there. `significant.ts` leaves taxiways out
 * of what matters (there are always some); on the page of that end of the
 * flight they stand under the taxi route, where they are looked for. The
 * NOTAM itself is always a tap under what is read off it. Pure.
 */

import { notamTitle } from "./notam-text"
import { applies } from "./significant"
import type { Briefing, Notam } from "./types"

export interface TaxiStep {
  /** "note": what is written after the route in brackets, the stands it is for "(9-15)". */
  kind: "way" | "cross" | "note"
  text: string
}

const WAY = /^(?:EXIT |VIA )?[A-Z]{1,2}\d{0,2}[A-Z]?(?:\/[A-Z]{1,2}\d{0,2}[A-Z]?)*$/
const CROSS = /^((?:CROSS(?:ING)?|X)\s+(?:RWY|R\/W|RUNWAY)?\s*\d{2}[LRC]?)[\s,]*(.*)$/i

/** "C11/C13, C, CROSS R/W 36L B9, B" as its steps; null for anything that is not one route of two taxiways or more. */
export function taxiSteps(text: string): TaxiStep[] | null {
  const out: TaxiStep[] = []
  const tail = /^([^()]*)(\([^()]*\))\s*$/.exec(text)
  for (const raw of (tail ? tail[1] : text).split(/[,\n]+/)) {
    let t = raw.replace(/[\u200b\u2060]/g, "").trim()
    if (!t) continue
    const x = CROSS.exec(t)
    if (x) {
      out.push({ kind: "cross", text: `cross ${x[1].match(/\d{2}[LRC]?/i)![0].toUpperCase()}` })
      t = x[2].trim()
      if (!t) continue
    }
    if (!WAY.test(t.toUpperCase())) return null
    out.push({ kind: "way", text: t })
  }
  if (out.filter((s) => s.kind === "way").length < 2) return null
  return tail ? [...out, { kind: "note", text: tail[2] }] : out
}

export interface TaxiwayClosure {
  notam: Notam
  /** "S2", "W (W5–P)"; empty where the words do not say it simply. */
  ways: string[]
  /** Its schedule could not be read against the flight's time. */
  check: boolean
}

const NAME = "(?:[A-Z]{1,2}\\d{1,2}[A-Z]?|[A-Z]{1,2})\\b"
const PART = new RegExp(
  `\\b(?:TWYS?|TAXIWAYS?|TXLS?)\\s+(${NAME}(?:\\s*(?:,|/|\\bAND\\b|&)\\s*(?!TWY)${NAME})*)(?:\\s+(?:BTN|BETWEEN)\\s+(?:(?:TWYS?|TXLS?)\\s+)?(${NAME})(?:\\s+(?:NB|SB|EB|WB|\\w+BOUND))?\\s+(?:AND|TO)\\s+(?:(?:TWYS?|TXLS?)\\s+)?(${NAME}|RWY\\s*\\d{2}[LRC]?)|(\\s+(?:FM|FROM|BEHIND|ADJ|ABEAM|NEAR)\\b))?`,
  "g",
)
const NOT_A_NAME = /^(?:CL|IS|TO|OF|AT|ON|IN|FM|NB|SB|EB|WB|BY)$/
/** An AIP supplement runs to pages: only what its heading closes is read. */
const SUPPLEMENT = /AIP SUPPL/
const HEADING = /CLOSURE OF (?:RAPID EXIT |EXIT )?((?:TWYS?|TAXIWAYS?|TXLS?)\s.*)$/

/** The taxiways a closure names: "S2", a stretch by its ends "W (W5–P)", "L (part)". Empty where it does not say it simply. */
export function waysClosed(n: Pick<Notam, "text">): string[] {
  const whole = n.text.replace(/\s+/g, " ").toUpperCase()
  const heading = SUPPLEMENT.test(whole) ? (HEADING.exec(whole.slice(0, 320))?.[1] ?? "").split(/\b(?:ACFT|STAND|DUE|\d\.? )/)[0] : null
  const text = (heading ?? whole).split(/\b(?:INCLUDING|INCL|EXCEPT|EXC)\b/)[0]
  const out: string[] = []
  for (const m of text.matchAll(PART)) {
    const names = m[1].split(/\s*(?:,|\/|\bAND\b|&)\s*/).filter((x) => x && !NOT_A_NAME.test(x))
    const portion = m[4] || /PORTION OF\s*$/.test(text.slice(0, m.index))
    // A stretch belongs to the last named: "TWY D BTN D8 AND D9".
    names.forEach((x, i) => out.push(i < names.length - 1 ? x : m[2] && m[3] ? `${x} (${m[2]}–${m[3].replace(/RWY\s*/, "")})` : portion ? `${x} (part)` : x))
    // A heading's first words only; where they are a table under it ("TWY ASSOCIATED WITH RWY02R/20L"), there is more to it.
    if (heading !== null) {
      if (m.index > 0) out.push("…")
      break
    }
  }
  return [...new Set(out)]
}

/** Whether a step of the pilot's route is on a taxiway closed then — a stretch of it closed ("W (W5–P)") counts: it is theirs to look at. */
export function stepClosed(step: TaxiStep, ways: readonly string[]): boolean {
  if (step.kind !== "way" || ways.length === 0) return false
  const shut = new Set(ways.map((w) => w.split(" ")[0]))
  return step.text.toUpperCase().replace(/^(?:EXIT|VIA) /, "").split("/").some((x) => shut.has(x))
}

/** "A1, A2 … A12" as "A1–A12". */
export function waysText(ways: readonly string[]): string {
  const out: string[] = []
  for (let i = 0; i < ways.length; ) {
    const m = /^([A-Z]+)(\d+)$/.exec(ways[i])
    let k = i + 1
    while (m && ways[k] === `${m[1]}${Number(m[2]) + k - i}`) k += 1
    if (k - i >= 3) out.push(`${ways[i]}–${ways[k - 1]}`)
    else out.push(...ways.slice(i, k))
    i = k
  }
  return out.join(", ").replace(", …", "…")
}

const CLOSED = /\b(?:CLSD|CLOSED|CLOSURE)\b/
const ABOUT_TAXIWAY = /\b(?:TWYS?|TAXIWAYS?|TXLS?)\b/

/** A NOTAM that closes a taxiway — not a runway's, nor a supplement that only mentions one. */
function closesTaxiway(n: Notam): boolean {
  const text = n.text.replace(/\s+/g, " ").toUpperCase()
  if (SUPPLEMENT.test(text)) return HEADING.test(text.slice(0, 320))
  const title = notamTitle(n).toUpperCase()
  return ABOUT_TAXIWAY.test(title) && CLOSED.test(text) && !/^(?:[A-Z ]*\s)?R(?:WY|UNWAY)\b/.test(title)
}

/** The taxiways closed at an airport over a window, and how many closures there are at other times. */
export function taxiwayClosures(b: Briefing, icao: string, fromMs: number, toMs: number): { now: TaxiwayClosure[]; later: Notam[] } {
  const now: TaxiwayClosure[] = []
  const later: Notam[] = []
  for (const n of b.notams.items) {
    if (n.location !== icao || n.duplicate) continue
    if (!closesTaxiway(n)) continue
    const when = applies(n, fromMs, toMs)
    if (when === "no") later.push(n)
    else now.push({ notam: n, ways: waysClosed(n), check: when === "check" })
  }
  return { now, later }
}
