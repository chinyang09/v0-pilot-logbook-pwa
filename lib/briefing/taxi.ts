/**
 * The taxi — the route a pilot keeps for it, in its steps, and the taxiways the
 * NOTAMs close while this flight is there. `significant.ts` leaves taxiways out
 * of what matters (there are always some); on the page of that end of the
 * flight they stand under the taxi route, where they are looked for. The
 * NOTAM itself is always a tap under what is read off it. Pure.
 */

import { notamTitle } from "./notam-text"
import { applies, partly } from "./significant"
import type { Briefing, Notam } from "./types"

export interface TaxiStep {
  /**
   * "words": what is said between the taxiways ("std taxi route"). "note": what
   * is written in brackets that is no route, the stands it is for "(9-15)".
   */
  kind: "way" | "cross" | "words" | "note"
  text: string
}

const TWY = "[A-Z]{1,2}\\d{0,2}[A-Z]?"
const WAY = new RegExp(`^(?:EXIT |VIA )?${TWY}(?:/${TWY})*$`)
/** One of several: "Q or P", "B/H/(G,C)". */
const EITHER = new RegExp(`^(?:EXIT |VIA )?(?:${TWY}(?: OR ${TWY})+|(?:${TWY}|\\(${TWY}(?:, ?${TWY})*\\))(?:/(?:${TWY}|\\(${TWY}(?:, ?${TWY})*\\)))+)$`)
/** A taxiway, then words about it: "A1 intersection T/O". In capitals as typed, or any short word would be one. */
const WAY_THEN = new RegExp(`^((?:(?:[Ee]xit|EXIT|[Vv]ia|VIA) )?${TWY}(?:/${TWY})*)\\s+(.+)$`)
const CROSS = /^((?:CROSS(?:ING)?|X)\s+(?:RWY|R\/W|RUNWAY)?\s*\d{2}[LRC]?)[\s,]*(.*)$/i
/** Lines of a taxi note that are about something else, their letters stands and headings ("Pushback face E/W", "Stand: P1, P3"). */
const NO_ROUTE = /^(?:STANDS?|BAYS?|GATES?|PUSH ?-?BACK|P\/B|BACKTRACK)\b/i

/** Cut at its commas and lines, but not at one inside brackets. */
function commaParts(text: string): string[] {
  const out = [""]
  let depth = 0
  for (const c of text) {
    if (c === "(") depth += 1
    else if (c === ")") depth = Math.max(0, depth - 1)
    if (c === "\n" || (c === "," && depth === 0)) out.push("")
    else out[out.length - 1] += c
  }
  return out.map((x) => x.trim()).filter(Boolean)
}

function stepsOf(part: string): TaxiStep[] {
  const t = part.trim()
  if (!t) return []
  const x = CROSS.exec(t)
  if (x) return [{ kind: "cross", text: `cross ${x[1].match(/\d{2}[LRC]?/i)![0].toUpperCase()}` }, ...stepsOf(x[2])]
  const tight = t.replace(/\s*\/\s*/g, "/")
  if (WAY.test(tight.toUpperCase()) || EITHER.test(tight.toUpperCase())) return [{ kind: "way", text: tight }]
  const tail = /^([^()]*)\(([^()]*)\)$/.exec(t)
  if (tail) {
    // "std taxi route (S8, S, S6, V)": the brackets hold the route itself.
    const inner = commaParts(tail[2])
    const route = inner.length > 1 && inner.every((w) => WAY.test(w.toUpperCase()))
    return [...stepsOf(tail[1]), ...(route ? inner.map((text): TaxiStep => ({ kind: "way", text })) : [{ kind: "note" as const, text: `(${tail[2]})` }])]
  }
  const then = WAY_THEN.exec(t)
  return then ? [{ kind: "way", text: then[1] }, { kind: "words", text: then[2] }] : [{ kind: "words", text: t }]
}

/**
 * "C11/C13, C, CROSS R/W 36L B9, B" as its steps; null for a line that is no
 * route. A route begins with a taxiway or a runway to cross and has `least`
 * taxiways; words among them stay words and the rest is still read — one
 * "std taxi route" in 25R's put the whole of it back to plain text beside
 * 07L's (the owner's video, 27 Dec 2026).
 */
export function taxiSteps(text: string, least = 2): TaxiStep[] | null {
  const clean = text.replace(/[\u200b\u2060]/g, "").trim()
  if (NO_ROUTE.test(clean)) return null
  const out = commaParts(clean).flatMap(stepsOf)
  const ways = out.filter((s) => s.kind === "way").length
  if (ways < least || out.filter((s) => s.kind === "words").length > ways) return null
  return out[0].kind === "way" || out[0].kind === "cross" ? out : null
}

export interface TaxiwayClosure {
  notam: Notam
  /** "S2", "W (W5–P)"; empty where the words do not say it simply. */
  ways: string[]
  /** Its schedule could not be read against the flight's time. */
  check: boolean
  /** Open as the flight is due there: "closes 1700Z". */
  when: string | null
}

const NAME = "(?:[A-Z]{1,2}\\d{1,2}[A-Z]?|[A-Z]{1,2})\\b"
const PART = new RegExp(
  `\\b(?:TWYS?|TAXIWAYS?|TXLS?)\\s+(${NAME}(?:\\s*(?:,|/|\\bAND\\b|&)\\s*(?!TWY)${NAME})*)(?:\\s+(?:BTN|BETWEEN)\\s+(?:(?:TWYS?|TXLS?)\\s+)?(${NAME})(?:\\s+(?:NB|SB|EB|WB|\\w+BOUND))?\\s+(?:AND|TO)\\s+(?:(?:TWYS?|TXLS?)\\s+)?(${NAME}|RWY\\s*\\d{2}[LRC]?)|(\\s+(?:PARTLY|FM|FROM|BEHIND|ADJ|ABEAM|NEAR)\\b))?`,
  "g",
)
/** "TWY A1-A10": every one of them, not A1. Not the two ends of a stretch ("BTN A1-A10"). */
const spelledOut = (text: string) =>
  text.replace(/(?<!(?:BTN|BETWEEN)\s+(?:TWYS?\s+)?)\b([A-Z]{1,2})(\d{1,2})\s?-\s?\1(\d{1,2})\b/g, (all, letter: string, a: string, z: string) =>
    Number(z) > Number(a) && Number(z) - Number(a) < 40 ? Array.from({ length: Number(z) - Number(a) + 1 }, (_, i) => `${letter}${Number(a) + i}`).join(",") : all,
  )
/** "CLSD NORTH OF TWY P1": a part of each, and P1 is where it ends, not one of them. */
const SIDE_OF = new RegExp(`\\s+(?:(?:IS|ARE)\\s+)?(?:CLSD|CLOSED)?\\s*(?:TO THE\\s+)?(?:NORTH|SOUTH|EAST|WEST)(?:ERN)?(?:\\s+(?:SIDE|PART|PORTION))?\\s+OF\\s+(?:(?:TWYS?|TXLS?|RWYS?)\\s*)?(?:${NAME}|\\d{2}[LRC]?(?:/\\d{2}[LRC]?)?)`, "g")
const NOT_A_NAME = /^(?:CL|IS|TO|OF|AT|ON|IN|FM|NB|SB|EB|WB|BY)$/
/** An AIP supplement runs to pages: only what its heading closes is read. */
const SUPPLEMENT = /AIP SUPPL/
const HEADING = /CLOSURE OF (?:RAPID EXIT |EXIT )?((?:TWYS?|TAXIWAYS?|TXLS?)\s.*)$/

/** The taxiways a closure names: "S2", a stretch by its ends "W (W5–P)", "L (part)". Empty where it does not say it simply. */
export function waysClosed(n: Pick<Notam, "text">): string[] {
  const whole = n.text.replace(/\s+/g, " ").toUpperCase()
  const heading = SUPPLEMENT.test(whole) ? (HEADING.exec(whole.slice(0, 320))?.[1] ?? "").split(/\b(?:ACFT|STAND|DUE|\d\.? )/)[0] : null
  const text = spelledOut((heading ?? whole).split(/\b(?:INCLUDING|INCL|EXCEPT|EXC)\b/)[0]).replace(SIDE_OF, " PARTLY")
  const out: string[] = []
  for (const m of text.matchAll(PART)) {
    const names = m[1].split(/\s*(?:,|\/|\bAND\b|&)\s*/).filter((x) => x && !NOT_A_NAME.test(x))
    const portion = m[4] || /PORTION OF\s*$/.test(text.slice(0, m.index))
    // A stretch belongs to the last named: "TWY D BTN D8 AND D9".
    names.forEach((x, i) => out.push(m[4]?.trim() === "PARTLY" ? `${x} (part)` : i < names.length - 1 ? x : m[2] && m[3] ? `${x} (${m[2]}–${m[3].replace(/RWY\s*/, "")})` : portion ? `${x} (part)` : x))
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
  return step.text.toUpperCase().replace(/^(?:EXIT|VIA) /, "").replace(/\bOR\b/g, " ").split(/[^A-Z0-9]+/).some((x) => shut.has(x))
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
    else now.push({ notam: n, ways: waysClosed(n), check: when === "check", when: when === "check" ? null : partly((ms) => applies(n, ms, ms + 60_000) === "yes", { fromMs, toMs }) })
  }
  return { now, later }
}
