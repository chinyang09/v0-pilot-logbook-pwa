/**
 * The NOTAMs and INTAMs that MATTER to this flight, picked out of the seventy
 * the bulletin prints (the owner, Dec 2026: "I still find brief hard to digest.
 * I do not just want a parser only. I want the brief to answer important
 * questions … any significant NOTAMs or INTAMs").
 *
 * A NOTAM is read for WHERE (an airport of the flight and its part in it, a
 * FIR or navaid of the nav log), WHEN (in force, by its validity and its
 * schedule, while the flight is there) and WHAT it takes away — in this order:
 *
 * | | |
 * |---|---|
 * | stop | the aerodrome closed; the runway the OFP plans closed; no runway left |
 * | caution | any of those that begins after the flight is due there, or ends before ("closes 1900Z"); one runway left open (where the airport's own runways are known), the planned runway shortened, its ILS / approach lights / PAPI out, the planned SID or STAR withdrawn, fire cover or fuel or hours cut, a navaid of the route out, a slot (CTOT), a level not available, GNSS unreliable |
 * | note | another runway closed, others still open |
 *
 * Taxiways, stands, cranes, charts and the exercise areas dispatch has routed
 * round are left to the full list. It is a reading AID and says so: nothing is
 * hidden, the whole bulletin is a tap under it, and a schedule it cannot read
 * is said as "check times" — never as clear. Pure.
 */

import { firsOf } from "./firs"
import { procedureNamed } from "./procedure"
import type { Briefing, Intam, Notam } from "./types"
import { greatCircleNm, type LatLon } from "@/lib/utils/geo"
import { notamTitle } from "./notam-text"

/** The printer's line breaks joined, for matching across them. */
const reflowText = (s: string) => s.replace(/\s+/g, " ").trim()

/** `note`: true, and worth a line, but asking for nothing (a third runway closed for months). */
export type Severity = "stop" | "caution" | "note"

export interface SignificantNotam {
  key: string
  id: string
  location: string
  /** What it means in a few words ("Runway 02C/20C closed · planned"). */
  headline: string
  /** Why it is here ("Destination", "On route", "Alternate WIDD"). */
  why: string
  severity: Severity
  /** Its schedule could not be read against the flight's time. */
  checkTimes: boolean
  /** Bears on the fuel: a runway or approach at the destination, a slot, a level. */
  fuel: boolean
  notam: Notam
}

/* ── when it applies ─────────────────────────────────────────────────────── */

const DAY = 86_400_000
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"]
const dayStart = (ms: number) => Math.floor(ms / DAY) * DAY

const at = (day: number, hhmm: string) => day + (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2))) * 60_000

/** "1730","2130" on `day` — past midnight when the end is not after the start. */
function span(day: number, from: string, to: string): [number, number] {
  const a = at(day, from)
  const z = at(day, to)
  return [a, z > a ? z : z + DAY]
}

/**
 * Whether a NOTAM's schedule ("DAILY 1010-1025 2300-2345", "21 23 25
 * 1830-2200", "DEC 02 09 16 1730-2130") touches the window; null when the
 * schedule says something this does not read.
 */
export function scheduleTouches(schedule: string, n: Pick<Notam, "fromMs" | "toMs">, fromMs: number, toMs: number): boolean | null {
  const text = schedule.toUpperCase().replace(/(\d{4})\s*-\s*(\d{4})/g, "$1-$2").replace(/(\b\d{1,2})\s*-\s*(\d{1,2}\b)(?!\d)/g, "$1-$2")
  const tokens = text.split(/[\s,;]+/).filter(Boolean)
  if (!tokens.length) return true
  const start = new Date(n.fromMs ?? fromMs)
  let year = start.getUTCFullYear()
  let month = start.getUTCMonth()
  let lastDay = 0
  let days: number[] = []
  let weekdays: number[] = []
  let every = false
  let timed = false
  let hit = false
  const add = (d: number) => {
    // "28 30 01": the days ran past the month's end.
    if (d < lastDay && days.length) {
      month += 1
      if (month > 11) {
        month = 0
        year += 1
      }
    }
    lastDay = d
    days.push(Date.UTC(year, month, d))
  }
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    let m: RegExpMatchArray | null
    if ((m = t.match(/^(\d{4})-(\d{4})$/))) {
      timed = true
      const first = dayStart(fromMs) - DAY
      for (let d = first; d <= toMs; d += DAY) {
        const applies = days.length ? days.includes(d) : weekdays.length ? weekdays.includes(new Date(d).getUTCDay()) : true
        if (!applies) continue
        const [a, z] = span(d, m[1], m[2])
        if (a < toMs && z > fromMs) hit = true
      }
      continue
    }
    // A date after times opens the next group.
    if (timed) {
      days = []
      weekdays = []
      timed = false
    }
    if (t === "DAILY" || t === "DLY") every = true
    else if (MONTHS.includes(t)) {
      const next = MONTHS.indexOf(t)
      if (next < month && days.length) year += 1
      month = next
      lastDay = 0
    } else if (WEEKDAYS.includes(t)) weekdays.push(WEEKDAYS.indexOf(t))
    else if ((m = t.match(/^(\d{1,2})-(\d{1,2})$/))) {
      const to = Number(m[2])
      for (let d = Number(m[1]); d <= to && d <= 31; d++) add(d)
    } else if (/^\d{1,2}$/.test(t)) add(Number(t))
    else return null
  }
  // Dates with no times are whole days; "DAILY" alone is every day.
  if (!timed && !hit) return every || (days.length ? days.some((d) => d < toMs && d + DAY > fromMs) : true)
  return hit
}

/** In force while the flight is there: yes, no, or its schedule could not be read. */
export function applies(n: Notam, fromMs: number, toMs: number): "yes" | "no" | "check" {
  if (n.fromMs != null && n.fromMs >= toMs) return "no"
  if (n.toMs != null && n.toMs <= fromMs) return "no"
  const s = scheduleTouches(n.schedule, n, fromMs, toMs)
  return s === null ? "check" : s ? "yes" : "no"
}

/* ── runways ─────────────────────────────────────────────────────────────── */

const RWY = /\bR(?:WY|UNWAY)S?\s*(\d{2}[LCR]?)(?:\s*\/\s*(\d{2}[LCR]?))?/g

export const reciprocal = (id: string): string => {
  const m = id.match(/^(\d{2})([LCR]?)$/)
  if (!m) return ""
  const n = ((Number(m[1]) + 17) % 36) + 1
  return `${String(n).padStart(2, "0")}${m[2] === "L" ? "R" : m[2] === "R" ? "L" : m[2]}`
}

/** Both ends as one name, the lower first: "20C" → "02C/20C". */
export const runwayName = (id: string): string => {
  const r = reciprocal(id)
  return !r ? id : id < r ? `${id}/${r}` : `${r}/${id}`
}

/** What a closure can be of besides the runway a title names. */
const BESIDE = /\b(TWY|TAXIWAY|RETIL|LGTS?|LIGHTS?|SHOULDER|STOPWAY|CLEARWAY|ILS|EXIT|STAND)\b/

/** "07L/R" → 07L, 07R; "16/34 AND 17/35" → each. */
function identsOf(list: string): string[] {
  const out: string[] = []
  for (const part of list.match(/\d{2}[LCR]?|\b[LCR]\b/g) ?? []) out.push(/^\d/.test(part) ? part : `${out[out.length - 1]?.slice(0, 2) ?? ""}${part}`)
  return out.filter((x) => /^\d{2}/.test(x))
}

export interface RunwayClosure {
  /** "02L/20R". */
  runway: string
  applies: "yes" | "no" | "check"
}

const DATE = "(\\d{2})\\s?(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\\s?(\\d{2,4})"
const readDate = (d: string, m: string, y: string) => Date.UTC(y.length === 2 ? 2000 + Number(y) : Number(y), MONTHS.indexOf(m), Number(d))
/** "BTN 1730-2130UTC ON EVERY SUN AND WED", "CLSD BTN 1730UTC TO 2130UTC EV TUE AND FRI FM 30SEP25 TO 31MAR27". */
const WEEKLY = new RegExp(
  `BTN\\s+(\\d{4})\\s*(?:UTC)?\\s*(?:-|TO)\\s*(\\d{4})\\s*(?:UTC)?\\s+(?:ON\\s+)?EV(?:ERY)?\\s+((?:${WEEKDAYS.join("|")})(?:(?:\\s*,\\s*|\\s+AND\\s+|\\s+)(?:${WEEKDAYS.join("|")}))*)(?:[^.]{0,20}?FM\\s+${DATE}\\s+TO\\s+${DATE})?`,
  "g",
)

/** The runways a NOTAM closes, each with whether it is closed in the window. */
export function runwayClosures(n: Notam, fromMs: number, toMs: number): RunwayClosure[] {
  const inForce = applies(n, fromMs, toMs)
  const text = reflowText(n.text).toUpperCase()
  if (!/CLSD|CLOSED|CLOSURE|UNAVAILABLE|NOT AV/.test(text) || inForce === "no") return []
  const out = new Map<string, RunwayClosure["applies"]>()
  const put = (id: string, a: RunwayClosure["applies"]) => {
    const name = runwayName(id)
    const was = out.get(name)
    if (a === "yes" || (a === "check" && was !== "yes") || was === undefined) out.set(name, a)
  }
  // A weekly programme: each "BTN … EVERY …" belongs to the runway named last before it.
  const runways = [...text.matchAll(RWY)]
  const weekly = [...text.matchAll(WEEKLY)]
  // A supplement can print an EARLIER programme beside the current one, each
  // annex under its own dates ("ITEM 14 FM 04SEP25, 1700UTC TO 30SEP25").
  const annexes = [...text.matchAll(new RegExp(`ITEM \\d+ FM ${DATE}[^.]{0,12}?TO ${DATE}`, "g"))]
  for (const w of weekly) {
    const id = runways.filter((r) => r.index! < w.index!).pop()?.[1]
    if (!id) continue
    const annex = annexes.filter((x) => x.index! < w.index!).pop()
    if (annex && (readDate(annex[1], annex[2], annex[3]) >= toMs || readDate(annex[4], annex[5], annex[6]) + DAY <= fromMs)) continue
    if (w[4]) {
      const a = readDate(w[4], w[5], w[6])
      const z = readDate(w[7], w[8], w[9]) + DAY
      if (a >= toMs || z <= fromMs) continue
    }
    const days = (w[3].match(/[A-Z]{3}/g) ?? []).filter((d) => WEEKDAYS.includes(d)).map((d) => WEEKDAYS.indexOf(d))
    let hit = false
    for (let d = dayStart(fromMs) - DAY; d <= toMs; d += DAY) {
      if (!days.includes(new Date(d).getUTCDay())) continue
      const [a, z] = span(d, w[1], w[2])
      if (a < toMs && z > fromMs) hit = true
    }
    put(id, hit ? "yes" : "no")
  }
  // Closed outright: "RWY 04/22 CLSD", "RWY 07L/R AND 08 CLSD", "RUNWAY 02R/20L IS
  // CLOSED FOR ALL", "FULL CLOSURE OF RWY 02R/20L" — the runway itself, not
  // its lights, its shoulder or a taxiway beside it.
  for (const m of text.matchAll(/(?<!\b(?:OF|FOR|ON|TO|AND|BTN|FM|VIA|NEAR|ACROSS|WHEN|IF|WHILE)\s)\bR(?:WY|UNWAY)S?\s*(\d{2}[LCR]?(?:\s*(?:\/|,|&|AND(?:\s+R(?:WY|UNWAY))?)\s*(?:\d{2}[LCR]?|[LCR]\b))*)\s+(?:IS\s+|ARE\s+|WILL BE\s+)?(?:TEMPO(?:RARILY)?\s+)?(?:CLSD|CLOSED)(?!\s+(?:BTN|MARKING))/g)) for (const id of identsOf(m[1])) put(id, inForce)
  // "RWY 10R/28L, TWYS S1, S2 … WILL BE UNAVAILABLE", "TEMPO CLSD AREAS: - RWY
  // 17L/35R FOR ACFT TAKING OFF/LDG": Phu Quoc and Danang, each down to one
  // runway as TR536's alternates, and neither said (27 Dec 2026). Not "NOT AVBL
  // FOR TKOF", which leaves the landing.
  for (const m of text.matchAll(/(?<!\b(?:OF|FOR|ON|TO|AND|BTN|FM|VIA|NEAR|ACROSS)\s)\bR(?:WY|UNWAY)S?\s*(\d{2}[LCR]?(?:\s*\/\s*(?:\d{2}[LCR]?|[LCR]\b))?)(?:\s*(?:,|AND)\s*(?:TWYS?|TAXIWAYS?)\s[A-Z0-9 ,&/]{1,80}?)?\s+(?:IS\s+|ARE\s+|WILL BE\s+)?(?:TEMPO(?:RARILY)?\s+)?(?:UNAVAILABLE|NOT AVAILABLE|NOT AVBL)(?!\s+FOR\b(?!\s+(?:ALL|(?:TKOF|LDG|TAKE-?OFF|LANDING)\s*(?:AND|\/|&)))|\s+AS\b)/g)) {
    // "ILS RWY 02L NOT AVBL" is the ILS; "ONLY WHEN RWY 10L/28R IS UNAVAILABLE" a condition, not a closure.
    if (/\b(?:WHEN|IF|WHILE|UNLESS|SHOULD|CASE|ILS|LOC|GP|GS|DME|VOR|RNP|RNAV|IAP|APCH|PAPI|LGTS?|LIGHTS?|LIGHTING|HUD|RVR|EXIT)\b[^.;:]*$/.test(text.slice(Math.max(0, m.index - 60), m.index))) continue
    for (const id of identsOf(m[1])) put(id, inForce)
  }
  for (const m of text.matchAll(/\b(?:CLSD|CLOSED) AREAS?\s*:?\s*-?\s*R(?:WY|UNWAY)S?\s*(\d{2}[LCR]?)/g)) put(m[1], inForce)
  for (const m of text.matchAll(/FULL CLOSURE OF R(?:WY|UNWAY)S?\s*(\d{2}[LCR]?)/g)) put(m[1], inForce)
  // A closure whose runway or times this does not read ("CLOSURE OF RWY AT
  // MACAU"): said, with "check its times" — never passed over.
  const title = notamTitle(n).toUpperCase()
  if (out.size === 0 && !/^(?:TWY|TAXI|TXL|STAND|ACFT STAND|APRON)/.test(title) && /\bR(?:WY|UNWAY)S?\b[^.]{0,40}\b(?:CLOS(?:URE|ED)|CLSD)|CLOS(?:URE|ED)[^.]{0,20}\bR(?:WY|UNWAY)\b/.test(title)) {
    const id = runways[0]?.[1]
    if (id && !BESIDE.test(title)) put(id, "check")
  }
  return [...out].map(([runway, a]) => ({ runway, applies: a }))
}

/* ── the flight's own places and times ───────────────────────────────────── */

const HOUR = 3_600_000
const MINUTE = 60_000

export interface FlightClock {
  depMs: number
  arrMs: number
}

/** The OFP's schedule as instants; null where it gives none. */
export function flightClock(b: Briefing): FlightClock | null {
  const read = (hm: string) => {
    const m = hm.match(/^(\d{2}):?(\d{2})$/)
    return m && b.flight.date ? Date.parse(`${b.flight.date}T${m[1]}:${m[2]}:00Z`) : NaN
  }
  const depMs = read(b.route.schedDep)
  let arrMs = read(b.route.schedArr)
  if (Number.isNaN(depMs) || Number.isNaN(arrMs)) return null
  if (arrMs < depMs) arrMs += DAY
  return { depMs, arrMs }
}

/** The same plan flown at other times (a delay): only its date and its schedule change, to the minute. */
export function atTimes(b: Briefing, at: FlightClock): Briefing {
  const [dep, arr] = [at.depMs, at.arrMs].map((ms) => new Date(ms).toISOString())
  return { ...b, flight: { ...b.flight, date: dep.slice(0, 10) }, route: { ...b.route, schedDep: dep.slice(11, 16), schedArr: arr.slice(11, 16) } }
}

interface Place {
  role: "departure" | "destination" | "alternate" | "enroute"
  why: string
  runway: string
  approach: string
  fromMs: number
  toMs: number
}

/** Each airport's part in the flight and when it could be used. An airport keeps its first part: the departure is often an alternate too. */
function placesOf(b: Briefing, clock: FlightClock): Map<string, Place[]> {
  const out = new Map<string, Place[]>()
  const put = (icao: string, p: Place) => {
    if (icao) out.set(icao, [...(out.get(icao) ?? []), p])
  }
  put(b.flight.dep, { role: "departure", why: "Departure", runway: b.route.depRunway, approach: "", fromMs: clock.depMs - HOUR, toMs: clock.depMs + HOUR })
  put(b.flight.arr, { role: "destination", why: "Destination", runway: b.route.arrRunway, approach: "", fromMs: clock.arrMs - HOUR, toMs: clock.arrMs + HOUR })
  for (const a of b.alternates) {
    const m = a.time?.match(/^(\d+):(\d{2})$/)
    const ms = clock.arrMs + (m ? (Number(m[1]) * 60 + Number(m[2])) * 60_000 : 0)
    put(a.icao, { role: "alternate", why: "Alternate", runway: a.runway, approach: a.approach, fromMs: ms - HOUR, toMs: ms + HOUR })
  }
  return out
}

const OUT = /U\/S|UNSERVICEABLE|OUT OF SERVICE|NOT AVBL|NOT AVAILABLE|UNAVAILABLE|WITHDRAWN|SUSPEN(?:DED|SION)|UNUSABLE|NOT (?:TO BE )?USED?\b/
const APPROACH_AID = /\b(ILS|LOC|GP|GS|RNP|RNAV|VOR|DVOR)\b/
const LIGHTS = /\b(ALS|APPROACH LGT|APCH LGT|APPROACH LIGHT\w*|PAPI|REDL|RWY EDGE LIGHTS?|RUNWAY EDGE LIGHTS?|LGT SYSTEM|HIRL|RCLL|TDZ|HUD)\b/

/** The aerodrome itself, to everyone: not a taxiway of it, nor "CLSD TO VFR". */
const AERODROME_CLOSED = /^(?:[A-Z]{4}\s+)?(?:AD|AERODROME|AIRPORT|AP)\s+(?:IS\s+|WILL BE\s+|TEMPO(?:RARILY)?\s+)*(?:CLSD|CLOSED)\b(?!\s+(?:TO|FOR)\s+(?:VFR|NON|GA\b|TRAINING|GENERAL|HEL|LIGHT|STUDENT))/

/** The runway idents a text names; "RWY 02C/20C" gives both. */
const runwaysIn = (text: string) => new Set([...text.matchAll(RWY)].flatMap((m) => [m[1], m[2]].filter((x): x is string => !!x)))
const namesRunway = (text: string, id: string) => {
  if (!id) return false
  const ids = runwaysIn(text)
  return ids.has(id) || ids.has(id.replace(/[LCR]$/, ""))
}

/**
 * The hours an airport ALONG the way matters: an hour either side of passing
 * it. Read over the whole flight, Kuantan's night closure was news to a crew
 * past it an hour and a half before (TR134, 28 Dec 2026). The whole flight
 * where its position is not known.
 */
export function enrouteWindow(b: Briefing, clock: FlightClock, place: LatLon | undefined): [number, number] {
  let near = { nm: Infinity, min: 0 }
  if (place) for (const p of b.navlog) if (!p.fir) {
    const nm = greatCircleNm(place, p)
    if (nm < near.nm) near = { nm, min: p.elapsedMin }
  }
  if (near.nm === Infinity) return [clock.depMs, clock.arrMs]
  const at = Math.min(clock.depMs + near.min * 60_000, clock.arrMs)
  return [Math.max(clock.depMs, at - HOUR), Math.min(clock.arrMs, at + HOUR)]
}

/** "0705Z". */
const zulu = (ms: number) => `${new Date(ms).toISOString().slice(11, 16).replace(":", "")}Z`

/**
 * Something shut for only PART of the hours an airport is read over: null
 * while it is shut when the flight is due there, else how it reads and that it
 * can still be used ("closes 1900Z", "closed until 1600Z").
 */
export function partly(shut: (ms: number) => boolean, p: Pick<Place, "fromMs" | "toMs">): string | null {
  const due = (p.fromMs + p.toMs) / 2
  if (shut(due)) return null
  // Five minutes at a time, then to the minute.
  const STEP = 5 * MINUTE
  for (let t = due + STEP; t <= p.toMs; t += STEP) {
    if (!shut(t)) continue
    while (t > due && shut(t - MINUTE)) t -= MINUTE
    return `closes ${zulu(t)}`
  }
  for (let t = due - STEP; t >= p.fromMs; t -= STEP) {
    if (!shut(t)) continue
    while (t < due && shut(t)) t += MINUTE
    return `closed until ${zulu(t)}`
  }
  return null
}

/* ── the pick ────────────────────────────────────────────────────────────── */

/**
 * @param runways each airport's own runways ("02C/20C"), where known — with
 *   them, closures are counted against what is left.
 * @param positions where the airports along the way are, for when each is passed.
 */
export function significantNotams(b: Briefing, runways: Readonly<Record<string, readonly string[] | undefined>> = {}, positions: Readonly<Record<string, LatLon | undefined>> = {}): SignificantNotam[] {
  const clock = flightClock(b)
  if (!clock) return []
  const places = placesOf(b, clock)
  const out: SignificantNotam[] = []
  const seen = new Set<string>()
  const routePoints = new Set(b.navlog.filter((p) => !p.fir).map((p) => p.name))
  const firs = firsOf(b)
  const airways = new Set(b.route.text.split(/\s+/).filter((t) => /^[A-Z]{1,2}\d{1,4}$/.test(t)))
  const levels = new Set([b.route.cruiseFl, ...(b.route.levels ?? []).map((l) => l.fl)])
  const closed = new Map<string, { why: string; place: Place; runways: Map<string, RunwayClosure["applies"]>; notams: Notam[]; planned: boolean }>()
  const add = (n: Notam, why: string, headline: string, severity: Severity, check: boolean, fuel = false) => {
    // One line per NOTAM per place, its first (most serious) reason.
    const k = `${n.key}|${why}`
    if (seen.has(k)) return
    seen.add(k)
    out.push({ key: k, id: n.id, location: n.location, headline, why, severity, checkTimes: check, fuel, notam: n })
  }

  for (const n of b.notams.items) {
    const text = reflowText(n.text).toUpperCase()
    const title = notamTitle(n)
    const upperTitle = title.toUpperCase()
    const here = places.get(n.location)
    if (here) {
      for (const p of here) {
        const when = applies(n, p.fromMs, p.toMs)
        if (when === "no") continue
        const check = when === "check"
        const arrival = p.role === "destination" || p.role === "alternate"
        if (AERODROME_CLOSED.test(upperTitle)) {
          const part = check ? null : partly((ms) => applies(n, ms, ms + MINUTE) === "yes", p)
          add(n, p.why, part ? `Aerodrome ${part}` : "Aerodrome closed", part ? "caution" : "stop", check, arrival)
          continue
        }
        const closures = runwayClosures(n, p.fromMs, p.toMs).filter((c) => c.applies !== "no")
        if (closures.length) {
          const planned = p.runway ? runwayName(p.runway) : ""
          const mine = closures.find((c) => c.runway === planned)
          if (mine) {
            const part = mine.applies === "check" ? null : partly((ms) => runwayClosures(n, ms, ms + MINUTE).some((c) => c.runway === planned && c.applies === "yes"), p)
            add(n, p.why, `Runway ${mine.runway} ${part ?? "closed"} · planned`, part ? "caution" : "stop", mine.applies === "check", arrival)
          }
          // The others are one line for the airport, however many NOTAMs say them.
          const place = `${n.location}|${p.why}`
          const group = closed.get(place) ?? closed.set(place, { why: p.why, place: p, runways: new Map(), notams: [], planned: false }).get(place)!
          if (mine) group.planned = true
          const others = closures.filter((c) => c.runway !== planned)
          if (others.some((c) => !group.runways.has(c.runway))) group.notams.push(n)
          for (const c of others) if (group.runways.get(c.runway) !== "yes") group.runways.set(c.runway, c.applies)
          continue
        }
        // A programme that closes nothing at this hour is no news for this flight.
        if (/CLOSURE|CLSD/.test(upperTitle) && /\bR(WY|UNWAY)\b/.test(upperTitle) && runwayClosures(n, p.fromMs, p.toMs).length) continue
        const proc = p.role === "departure" ? procedureNamed(b.sid) : p.role === "destination" ? procedureNamed(b.star) : ""
        if (proc && OUT.test(text) && text.replace(/[\s-]/g, "").includes(proc.toUpperCase())) {
          add(n, p.why, `${proc} not available · planned`, "stop", check)
          continue
        }
        // ("CAT1DME+VOR", "CIRC NDB@36": the OFP writes one aid against another.)
        // Named by its runway, or — naming none — by the aid the OFP plans the alternate on.
        const planned = p.approach.replace(/^CAT\d?/, "ILS ").replace(/DME/, " DME ").split(/[^A-Z0-9]+/).filter((w) => /[A-Z]/.test(w) && w !== "DME" && w !== "GPS")
        const mineNamed = namesRunway(text, p.runway) || (!runwaysIn(text).size && planned.some((w) => new RegExp(`\\b${w}\\b`).test(upperTitle)))
        if (arrival && (APPROACH_AID.test(upperTitle) || (/\bDME\b/.test(upperTitle) && namesRunway(text, p.runway))) && OUT.test(upperTitle) && mineNamed && !/HUD/.test(upperTitle)) {
          // The ILS out costs an approach; its DME alone, a setting.
          add(n, p.why, title, "caution", check, p.role === "destination" && APPROACH_AID.test(upperTitle))
          continue
        }
        // Its approach flown another way ("ILS/DME Y RWY06R … USE LONGZAOCUN DME"): what is set up for it.
        if (p.role === "destination" && n.category === "APPROACH PROCEDURE" && namesRunway(upperTitle, p.runway) && APPROACH_AID.test(upperTitle) && !/HUD|\bCAT[ -]?I/.test(upperTitle)) {
          add(n, p.why, title, "note", check)
          continue
        }
        if (namesRunway(upperTitle, p.runway) && LIGHTS.test(upperTitle) && OUT.test(upperTitle) && !/HUD/.test(upperTitle)) {
          add(n, p.why, title, "caution", check)
          continue
        }
        // Its length or its surface: in a NOTAM about that, not a supplement that mentions it.
        if (namesRunway(text, p.runway) && text.length < 700 && /\b(TORA|LDA|TODA|ASDA)\b|DISPLACED|DECLARED DIST|PAVEMENT DISTRESS|LIMITED DUE/.test(text) && !/OBST|TREES|CRANE|^(?:TWY|TAXIWAY)/.test(upperTitle)) {
          add(n, p.why, title, "caution", check)
          continue
        }
        // Works that say they affect the very runway planned ("CRANE ERECTION AFFECTING OPERATIONS OF RWY 07L THR"): worth a line, asking for nothing.
        if (/AFFECT(?:ING|S)?\b[^.]{0,30}\bR(?:WY|UNWAY)\b/.test(upperTitle) && namesRunway(upperTitle, p.runway)) {
          add(n, p.why, title, "note", check)
          continue
        }
        if (/\bRFF\b|FIRE ?FIGHTING CAT|\bFUEL(?:L?ING)?\b[^.]{0,30}(?:NOT AV|UNAV|SHORT|LTD|LIMITED)|\bCURFEW\b|\bCTOT\b|\bFLOW CONTROL\b/.test(text) || /OPR HR|OPERATI?(?:ONS?|NG) HOURS|HOURS OF OPERATION/.test(upperTitle)) {
          add(n, p.why, /\bCTOT\b/.test(text) ? "CTOT applies" : title, "caution", check, /FUEL|CTOT|FLOW/.test(text))
        }
      }
      continue
    }
    // Along the way: an en-route airport (a divert), or an area, a FIR, a navaid.
    const [from, to] = n.category !== "" ? enrouteWindow(b, clock, positions[n.location]) : [clock.depMs, clock.arrMs]
    const enroute = applies(n, from, to)
    if (enroute === "no") continue
    const check = enroute === "check"
    if (n.category !== "") {
      if (AERODROME_CLOSED.test(upperTitle)) add(n, "En route airport", "Aerodrome closed", "caution", check)
      continue
    }
    const quoted = text.match(/(?:VOR|NDB|DME)[^']{0,8}'([A-Z]{2,3})'/)?.[1]
    const aid = routePoints.has(n.location) ? n.location : quoted && routePoints.has(quoted) ? quoted : ""
    const overhead = firs.has(n.location)
    if (aid && OUT.test(text)) add(n, "On route", title, "caution", check)
    else if (/\b(GPS|GNSS)\b[^.]{0,60}(INTERFER|JAMM|UNRELIABLE|UNUSABLE|SPOOF)/.test(text)) add(n, "On route", title, "caution", check)
    else if (!overhead) continue
    else if (/\bCTOT\b|\bSLOT\b|\bATFM\b|FLOW (?:CONTROL|MANAGEMENT)/.test(text)) add(n, "On route", /\bCTOT\b/.test(text) ? "CTOT applies over this FIR" : title, "caution", check, true)
    // A level this flight plans, not any level.
    else if ([...text.matchAll(/FL\s?(\d{3})[^.]{0,30}(?:NOT AVBL|NOT AVAILABLE)/g)].some((m) => levels.has(Number(m[1])))) add(n, "On route", title, "caution", check, true)
    // An airway of the route, named: TR134 flies B346, whose traffic Bangkok had on another frequency.
    else if ([...text.matchAll(/\b[A-Z]{1,2}\d{1,4}\b/g)].some(([w]) => airways.has(w))) add(n, "On route", title, "caution", check)
    else if (/AIRSPACE[^.]{0,30}(CLSD|CLOSED|PROHIBITED)/.test(text)) add(n, "On route", title, "stop", check, true)
  }

  // The runways closed at each airport, and — where its own are known — what is left.
  for (const [place, g] of closed) {
    const icao = place.split("|")[0]
    const all = [...new Set((runways[icao] ?? []).map((r) => runwayName(r.split("/")[0])))]
    const planned = g.planned ? runwayName(g.place.runway) : ""
    const shut = new Set([...g.runways].filter(([, a]) => a === "yes").map(([r]) => r))
    if (planned) shut.add(planned)
    const left = all.filter((r) => !shut.has(r))
    // Every runway it has, whichever NOTAMs say so: Changsha's two shut at the
    // same hour on two of them, and each alone read as "the other is open".
    if (all.length > 1 && !left.length) {
      const here = b.notams.items.filter((n) => n.location === icao)
      const open = (ms: number) => {
        const now = new Set(here.flatMap((n) => runwayClosures(n, ms, ms + MINUTE).filter((c) => c.applies === "yes").map((c) => c.runway)))
        return all.some((r) => !now.has(r))
      }
      const due = (g.place.fromMs + g.place.toMs) / 2
      const part = partly((ms) => !open(ms), g.place)
      // Shut in turns, never all at once, is each runway's own line.
      const mine = part || !open(due) ? out.findIndex((s) => s.location === icao && s.why === g.why && s.headline.endsWith("· planned")) : -1
      const n = mine >= 0 ? out[mine].notam : (part || !open(due)) ? g.notams[0] : undefined
      if (n) {
        const line: SignificantNotam = { key: `${n.key}|${g.why}`, id: n.id, location: icao, headline: part ? `All runways ${part.replace(/^closes/, "close")}` : "All runways closed", why: g.why, severity: part ? "caution" : "stop", checkTimes: false, fuel: g.why !== "Departure", notam: n }
        if (mine >= 0) out[mine] = line
        else out.push(line)
        continue
      }
    }
    if (!g.runways.size) continue
    const alone = all.length > 1 && left.length === 1
    // The widest NOTAM stands for the line (a supplement over the runway's own closure).
    const n = g.notams[g.notams.length - 1] && [...g.notams].sort((x, y) => y.text.length - x.text.length)[0]
    if (!n) continue
    const names = [...g.runways.keys()].sort().join(", ")
    // Open as the flight is due there, all of them: when that ends.
    const part = [...g.runways.values()].includes("yes") ? partly((ms) => g.notams.some((x) => runwayClosures(x, ms, ms + MINUTE).some((c) => c.applies === "yes" && g.runways.has(c.runway))), g.place) : null
    add(n, g.why, `Runway ${names} ${part && g.runways.size > 1 ? part.replace(/^closes/, "close") : (part ?? "closed")}${alone ? ` · only ${left[0]} open` : ""}`, alone && g.why !== "Alternate" ? "caution" : "note", ![...g.runways.values()].includes("yes"), alone && g.why === "Destination")
  }

  const rank = (s: SignificantNotam) => ({ stop: 0, caution: 10, note: 20 })[s.severity] + ["Departure", "Destination", "Alternate", "On route", "En route airport"].indexOf(s.why)
  return out.sort((x, y) => rank(x) - rank(y))
}

/* ── INTAMs ──────────────────────────────────────────────────────────────── */

/** ICAO prefixes to the country a company bulletin would name. */
const COUNTRY: Record<string, string> = {
  WS: "SINGAPORE", WM: "MALAYSIA", WB: "MALAYSIA|BRUNEI", WI: "INDONESIA", WA: "INDONESIA", VT: "THAILAND|THAI", VV: "VIETNAM", VD: "CAMBODIA", VL: "LAOS",
  VY: "MYANMAR", RP: "PHILIPPINES", RC: "TAIWAN", RJ: "JAPAN", RO: "JAPAN", RK: "KOREA", VH: "HONG KONG", VM: "MACAU|MACAO", Z: "CHINA", VO: "INDIA", VA: "INDIA",
  VE: "INDIA", VI: "INDIA", VC: "SRI LANKA", VR: "MALDIVES", VG: "BANGLADESH", VN: "NEPAL", Y: "AUSTRALIA", OE: "SAUDI", LG: "GREECE", LO: "AUSTRIA",
}
const countryOf = (icao: string) => COUNTRY[icao.slice(0, 2)] ?? COUNTRY[icao.slice(0, 1)] ?? ""

/**
 * The company bulletins that name something of THIS flight — an airport, a FIR
 * or country it goes through, its aeroplane's type, or fuel. The rest are
 * standing reminders. Home is named by half of them, so the home COUNTRY alone
 * says nothing; its airport's code does.
 */
export function relevantIntams(b: Briefing): { intam: Intam; why: string }[] {
  const away = [b.flight.dep, b.flight.arr].filter((x) => !x.startsWith("WS"))
  const type = b.flight.aircraftType.match(/A(3\d\d)/)?.[1] ?? ""
  const firs = [...firsOf(b)]
  const out: { intam: Intam; why: string }[] = []
  for (const i of b.intams) {
    const title = i.title.toUpperCase()
    const text = `${title} ${i.body.toUpperCase()}`
    const has = (re: string, t = text) => !!re && new RegExp(`\\b(?:${re})\\b`).test(t)
    const place = [b.flight.dep, b.flight.arr].find((a) => has(a)) ?? away.find((a) => has(countryOf(a)))
    const fir = firs.find((f) => has(f, title))
    if (place) out.push({ intam: i, why: place })
    else if (fir) out.push({ intam: i, why: `${fir} FIR` })
    else if (type && new RegExp(`\\bA${type}`).test(text) && !/A3\d\d\/3\d\d|\/A?3\d\d/.test(title)) out.push({ intam: i, why: `A${type}` })
    else if (/\bFUEL\b/.test(title)) out.push({ intam: i, why: "Fuel" })
  }
  return out
}
