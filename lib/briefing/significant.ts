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
 * | note | another runway closed, others still open; how to leave the runway landed on; works beside the one planned |
 *
 * Taxiways, stands, cranes, charts and the exercise areas dispatch has routed
 * round are left to the full list, and so are a navaid's limits by radial; an
 * airport along the way with no runway open as it is passed is `shutEnRoute`'s. It is a reading AID and says so: nothing is
 * hidden, the whole bulletin is a tap under it, and a schedule it cannot read
 * is said as "check times" — never as clear. Pure.
 */

import { firName, firOfAirport, firsOf } from "./firs"
import { procedureNamed } from "./procedure"
import type { Briefing, Intam, Notam } from "./types"
import { greatCircleNm, type LatLon } from "@/lib/utils/geo"
import { notamTitle } from "./notam-text"
import { namesOf, notamAsks, plainWords, type Ask } from "./plain"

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
  /** What it asks of the crew, where that is not the headline already (`plain.ts`). */
  asks?: Ask
  /** A take-off slot: over with once the flight has left. */
  slot?: boolean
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
  // "2230-0830 EXC SAT": the days it is not.
  const but = text.match(/\bEXC(?:EPT)?\s+((?:(?:SUN|MON|TUE|WED|THU|FRI|SAT)\b[\s,]*(?:AND\s+)?)+)$/)
  const except = (but?.[1].match(/[A-Z]{3}/g) ?? []).filter((d) => d !== "AND").map((d) => WEEKDAYS.indexOf(d))
  const tokens = (but ? text.slice(0, but.index) : text).split(/[\s,;]+/).filter(Boolean)
  if (!tokens.length) return but ? null : true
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
    // "28 30 01", "29-31 1600-2200, 01-05 1500-2000": the days ran past the month's end.
    if (d < lastDay && (days.length || n.toMs === null || Date.UTC(year, month + 1, d) <= n.toMs)) {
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
        if (!applies || except.includes(new Date(d).getUTCDay())) continue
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
      // "DEC 31 1300-1700, JAN 01-31 1300-2300": the next year's. Read in the
      // old one, U-Tapao was open on New Year's night (30 Dec 2026).
      if (next < month) year += 1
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
  if (!timed && !hit) return but ? null : every || (days.length ? days.some((d) => d < toMs && d + DAY > fromMs) : true)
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

const RWY = /\bR(?:WY|UNWAY)S?\s*(\d{2}[LCR]?)(?:\s*\/\s*(\d{2}[LCR]?|[LCR]\b))?/g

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
  `(BTN\\s+)?(\\d{4})\\s*(?:UTC)?\\s*(?:-|TO)\\s*(\\d{4})\\s*(?:UTC)?\\s+(?:ON\\s+)?EV(?:ERY)?\\s+((?:${WEEKDAYS.join("|")})(?:(?:\\s*,\\s*|\\s+AND\\s+|\\s+)(?:${WEEKDAYS.join("|")}))*)(?:[^.]{0,20}?FM\\s+${DATE}\\s+TO\\s+${DATE})?`,
  "g",
)

/** "MONDAY 1500 - 2200 TUESDAY 1500 - 2200 …": Chiang Rai's hours, a row a day (29 Dec 2026). */
const DAY_ROW = new RegExp(`\\b(${WEEKDAYS.join("|")})[A-Z]*\\s+(\\d{4})\\s*(?:UTC)?\\s*(?:-|TO)\\s*(\\d{4})`, "g")

/** Whether a table of hours by the day of the week touches the window; null where the text holds none. */
function weekTable(text: string, fromMs: number, toMs: number): boolean | null {
  const rows = [...text.matchAll(DAY_ROW)]
  if (rows.length < 2) return null
  return rows.some(([, day, a, z]) => {
    for (let d = dayStart(fromMs) - DAY; d <= toMs; d += DAY) {
      if (new Date(d).getUTCDay() !== WEEKDAYS.indexOf(day)) continue
      const [from, to] = span(d, a, z)
      if (from < toMs && to > fromMs) return true
    }
    return false
  })
}

/** "1700-2159", "FM 1600UTC TO 2359UTC", "BTN 1700 - 2100 UTC". */
const HOURS = "(?:AT|BTN|FM|FROM)?\\s*(\\d{4})\\s*(?:UTC|Z)?\\s*(?:-|TO)\\s*(\\d{4})(?!\\d)"
/** After a closure: "CLSD DUE TO WIP DAILY 1700-2159", "CLSD NGT FM 1600UTC TO 2359UTC". */
const DAILY_AFTER = new RegExp(`^(?:\\s+DUE(?:\\s+TO)?\\s+[A-Z][A-Z /-]{0,40}?)?\\s+(?:DAILY|DLY|NGT|NIGHTLY)\\s*${HOURS}`)
/** Before it: "EVERY MON TUE WED 1700-2200 RWY12L/30R CLSD". */
const DAYS_BEFORE = new RegExp(`\\b(?:EV(?:ERY)?\\s+((?:(?:${WEEKDAYS.join("|")})\\b[\\s,]*(?:AND\\s+)?)+)|DAILY\\s+|DLY\\s+)(\\d{4})\\s*-\\s*(\\d{4})\\s*(?:UTC)?\\s*$`)
/** A supplement's programme: "RWY 07/25. BTN 1700 - 2100 UTC DLY", "RWY 04/22 A)BTN 1800 - 2130 UTC." */
const PROGRAMME = new RegExp(`\\bR(?:WY|UNWAY)\\s*(\\d{2}[LCR]?)\\s*/\\s*\\d{2}[LCR]?\\s*[.:]?\\s*(?:[A-Z]\\)\\s*)?BTN\\s+(\\d{4})\\s*(?:UTC)?\\s*(?:-|TO)\\s*(\\d{4})\\s*(?:UTC)?\\s*(?:DLY|DAILY)?\\s*(?=[.]|$)`, "g")

/** Whether hours kept every day, or on some days of the week, touch the window. */
function hoursTouch(a: string, z: string, fromMs: number, toMs: number, on: readonly number[] = []): boolean {
  for (let d = dayStart(fromMs) - DAY; d <= toMs; d += DAY) {
    if (on.length && !on.includes(new Date(d).getUTCDay())) continue
    const [from, to] = span(d, a, z)
    if (from < toMs && to > fromMs) return true
  }
  return false
}
const weekdaysIn = (text: string) => (text.match(/[A-Z]{3}/g) ?? []).filter((d) => WEEKDAYS.includes(d)).map((d) => WEEKDAYS.indexOf(d))

/** A NOTAM's text as closures are read from it, "" where it closes nothing: kept, as one is asked about minute by minute. */
const closureTexts = new WeakMap<object, string>()
function closureText(n: Notam): string {
  let text = closureTexts.get(n)
  if (text === undefined) {
    const all = reflowText(n.text).toUpperCase()
    text = /CLSD|CLOSED|CLOSURE|UNAVAILABLE|NOT AV/.test(all) && /\bR(?:WY|UNWAY)/.test(all) ? all : ""
    closureTexts.set(n, text)
  }
  return text
}

/** The runways a NOTAM closes, each with whether it is closed in the window. */
export function runwayClosures(n: Notam, fromMs: number, toMs: number): RunwayClosure[] {
  const text = closureText(n)
  if (!text) return []
  const valid = applies(n, fromMs, toMs)
  if (valid === "no") return []
  // Closed at the hours it lists by the day, not the whole of its three months.
  const inForce = weekTable(text, fromMs, toMs) === false ? "no" : valid
  const out = new Map<string, RunwayClosure["applies"]>()
  const put = (id: string, a: RunwayClosure["applies"]) => {
    const name = runwayName(id)
    const was = out.get(name)
    if (a === "yes" || (a === "check" && was !== "yes") || was === undefined) out.set(name, a)
  }
  // A weekly programme: each "BTN … EVERY …" belongs to the runway named last before it.
  const runways = [...text.matchAll(RWY)]
  // Without "BTN" only where the text is a runway's programme: Hong Kong's
  // "RWY 07C/25C: MAINT 1800-2359 EV SUN AND FRI" read as closed at all hours.
  const programme = /\bR(?:WY|UNWAY) CLOSURE\b/.test(text)
  const weekly = [...text.matchAll(WEEKLY)].filter((w) => w[1] || programme)
  // A supplement can print an EARLIER programme beside the current one, each
  // annex under its own dates ("ITEM 14 FM 04SEP25, 1700UTC TO 30SEP25").
  const annexes = [...text.matchAll(new RegExp(`ITEM \\d+ FM ${DATE}[^.]{0,12}?TO ${DATE}`, "g"))]
  for (const w of weekly) {
    const id = runways.filter((r) => r.index! < w.index!).pop()?.[1]
    if (!id) continue
    const annex = annexes.filter((x) => x.index! < w.index!).pop()
    if (annex && (readDate(annex[1], annex[2], annex[3]) >= toMs || readDate(annex[4], annex[5], annex[6]) + DAY <= fromMs)) continue
    if (w[5]) {
      const a = readDate(w[5], w[6], w[7])
      const z = readDate(w[8], w[9], w[10]) + DAY
      if (a >= toMs || z <= fromMs) continue
    }
    put(id, hoursTouch(w[2], w[3], fromMs, toMs, weekdaysIn(w[4])) ? "yes" : "no")
  }
  if (programme) for (const m of text.matchAll(PROGRAMME)) put(m[1], hoursTouch(m[2], m[3], fromMs, toMs) ? inForce : "no")
  // Closed outright: "RWY 04/22 CLSD", "RWY 07L/R AND 08 CLSD", "RUNWAY 02R/20L IS
  // CLOSED FOR ALL", "FULL CLOSURE OF RWY 02R/20L" — the runway itself, not
  // its lights, its shoulder or a taxiway beside it.
  for (const m of text.matchAll(/(?<!\b(?:OF|FOR|ON|TO|AND|BTN|FM|VIA|NEAR|ACROSS|WHEN|IF|WHILE)\s)\bR(?:WY|UNWAY)S?\s*(\d{2}[LCR]?(?:\s*(?:\/|,|&|AND(?:\s+R(?:WY|UNWAY))?)\s*(?:\d{2}[LCR]?|[LCR]\b))*)\s+(?:IS\s+|ARE\s+|WILL BE\s+)?(?:TEMPO(?:RARILY)?\s+)?(?:CLSD|CLOSED)(?!\s+(?:BTN|MARKING))/g)) {
    // Its own hours, where it gives them beside the closure.
    const after = text.slice(m.index + m[0].length).match(DAILY_AFTER)
    const before = text.slice(0, m.index).match(DAYS_BEFORE)
    const open = (after && !hoursTouch(after[1], after[2], fromMs, toMs)) || (before && !hoursTouch(before[2], before[3], fromMs, toMs, weekdaysIn(before[1] ?? "")))
    for (const id of identsOf(m[1])) put(id, open ? "no" : inForce)
  }
  // "RWY 10R/28L, TWYS S1, S2 … WILL BE UNAVAILABLE", "TEMPO CLSD AREAS: - RWY
  // 17L/35R FOR ACFT TAKING OFF/LDG": Phu Quoc and Danang, each down to one
  // runway as TR536's alternates, and neither said (27 Dec 2026). Not "NOT AVBL
  // FOR TKOF", which leaves the landing.
  for (const m of text.matchAll(/(?<!\b(?:OF|FOR|ON|TO|AND|BTN|FM|VIA|NEAR|ACROSS)\s)\bR(?:WY|UNWAY)S?\s*(\d{2}[LCR]?(?:\s*\/\s*(?:\d{2}[LCR]?|[LCR]\b))?)(?:\s*(?:,|AND)\s*(?:TWYS?|TAXIWAYS?)\s[A-Z0-9 ,&/]{1,80}?)?\s+(?:IS\s+|ARE\s+|WILL BE\s+)?(?:TEMPO(?:RARILY)?\s+)?(?:UNAVAILABLE|NOT AVAILABLE|NOT AVBL)(?!\s+FOR ALL AIR TFC (?:DRG|DURING) THE SPECIFIED\b)(?!\s+FOR\b(?!\s+(?:ALL|(?:TKOF|LDG|TAKE-?OFF|LANDING)\s*(?:AND|\/|&)))|\s+AS\b)/g)) {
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
    // "RWY 04/22 CLOSURE CHG TO 1700-2200": every day.
    const daily = title.match(/\bCLOS(?:URE|ED)\b[^.]{0,24}?\b(\d{4})\s*-\s*(\d{4})\b/)
    if (id && !BESIDE.test(title)) put(id, daily ? (scheduleTouches(`${daily[1]}-${daily[2]}`, n, fromMs, toMs) ? "yes" : "no") : "check")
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

const OUT = /U\/S|UNSERVICEABLE|OUT OF SERVICE|NOT AVBL|NOT AVAILABLE|UNAVAILABLE|WITHDRAWN|SUSPEN(?:DED|SION)|UNUSABLE|NOT (?:TO BE )?USED?\b|AWAITING FL(?:IGH)?T CHECK/
/** The hours an airport of the flight keeps, and whose: "AD OPR 2300 - 1300", "ATS HR SER CHANGED TO 2130-1430", "OPERATIONS HOURS ARE BETWEEN 2200 - 1400". */
const HOURS_THERE = /\b(AERODROME OPERATION|AD OPR|ATS HR(?: SER)?|(?<!\b(?:FUEL(?:L?ING)?|REFUELL?ING|CUSTOMS|IMMIGRATION|QUARANTINE|CIQ|LGTS?|LIGHTING|APRON|APN|CARGO|MET|TERMINAL|TWR|TOWER|RFF|OFFICE|SERVICE|SER|FAC|EQPT)\s)(?:OPS?|OPR|OPERATI(?:ONS?|NG))\s+(?:HRS?|HOURS?))\s*(?::|CHANGED TO|ARE BETWEEN|ARE|FROM)?\s*(\d{4})\s*(?:UTC)?\s*-\s*(\d{4})\b/g
const APPROACH_AID = /\b(ILS|LOC|GP|GS|RNP|RNAV|VOR|DVOR)\b/
const LIGHTS = /\b(ALS|APPROACH LGT|APCH LGT|APPROACH LIGHT\w*|PAPI|REDL|RWY EDGE LIGHTS?|RUNWAY EDGE LIGHTS?|LGT SYSTEM|HIRL|RCLL|TDZ|HUD)\b/

/** The aerodrome itself, to everyone: not a taxiway of it, nor "CLSD TO VFR". */
const AERODROME_CLOSED = /^(?:[A-Z]{4}\s+)?(?:AD|AERODROME|AIRPORT|AP)\s+(?:IS\s+|WILL BE\s+|TEMPO(?:RARILY)?\s+)*(?:CLSD|CLOSED)\b(?!\s+(?:TO|FOR)\s+(?:VFR|NON|GA\b|TRAINING|GENERAL|HEL|LIGHT|STUDENT))/

/** The runway idents a text names; "RWY 02C/20C" gives both, and "RWY 25L/R". */
const runwaysIn = (text: string) => new Set([...text.matchAll(RWY)].flatMap((m) => [m[1], m[2] && (/^\d/.test(m[2]) ? m[2] : m[1].slice(0, 2) + m[2])].filter((x): x is string => !!x)))
const namesRunway = (text: string, id: string) => {
  if (!id) return false
  const ids = runwaysIn(text)
  return ids.has(id) || ids.has(id.replace(/[LCR]$/, ""))
}

/** The minutes into the flight it is nearest a place; null with no nav log. */
function passedAt(b: Briefing, place: LatLon): number | null {
  let near = { nm: Infinity, min: null as number | null }
  for (const p of b.navlog) if (!p.fir) {
    const nm = greatCircleNm(place, p)
    if (nm < near.nm) near = { nm, min: p.elapsedMin }
  }
  return near.min
}

/**
 * The hours an airport ALONG the way matters: an hour either side of passing
 * it. Read over the whole flight, Kuantan's night closure was news to a crew
 * past it an hour and a half before (TR134, 28 Dec 2026). The whole flight
 * where its position is not known.
 */
export function enrouteWindow(b: Briefing, clock: FlightClock, place: LatLon | undefined): [number, number] {
  const min = place ? passedAt(b, place) : null
  if (min === null) return [clock.depMs, clock.arrMs]
  const at = Math.min(clock.depMs + min * 60_000, clock.arrMs)
  return [Math.max(clock.depMs, at - HOUR), Math.min(clock.arrMs, at + HOUR)]
}

/* ── an alternate's approach, as a NOTAM changes it ──────────────────────── */

/** The kind of approach, whichever way it is written: "RNAV GPS" and "RNP" are one, "VORDME" and "VOR/DME". */
const approachKind = (t: string) => (/RNP|RNAV|GPS|GNSS/.test(t) ? "RNP" : /ILS|CAT/.test(t) ? "ILS" : /LOC/.test(t) ? "LOC" : /VOR/.test(t) ? "VOR" : /NDB/.test(t) ? "NDB" : "")

/**
 * What a NOTAM does to the approach planned there: its minima raised, or that
 * kind of approach not allowed. Paya Lebar's trees raise runway 20's decision
 * altitude by 200 ft under a title that begins "TREES EXCEEDING 230FT", and TR135's
 * planned alternate said nothing of it (29 Dec 2026).
 */
function approachChange(text: string, runway: string, approach: string): string | null {
  if (!runway) return null
  const same = (id: string | undefined) => !!id && (id === runway || id === runway.replace(/[LCR]$/, ""))
  const kind = approachKind(approach)
  for (const said of text.split(/\.\s/)) {
    if (!kind || !/NOT ALLOWED|NOT AUTHORI[SZ]ED/.test(said)) continue
    for (const m of said.matchAll(/\bR(?:WY|UNWAY)\s*(\d{2}[LCR]?)\s+([A-Z/ ]{3,14}?)\s*(?:APPROACH|APCH)/g)) if (same(m[1]) && approachKind(m[2]) === kind) return `${kind} approach runway ${runway} not allowed · planned`
  }
  for (const m of text.matchAll(/\b(?:DECISION (?:ALT|HEIGHT|HGT)\w*|M?DA|M?DH|OC[AH]|MINIMA)\b[^;]{0,90}?\bINCREASED BY (\d{2,4})\s*FT/g)) {
    const about = [...text.slice(0, m.index).matchAll(RWY)].pop()
    if (same(about?.[1]) || same(about?.[2])) return `Runway ${runway} minima up ${m[1]} ft · planned`
  }
  return null
}

/**
 * Who to call on an airway of the route, and on what: "ALL ACFT VIA RTE B346 … ADZ
 * CTC BANGKOK ACC PRI FREQ 126.500MHZ AND SRY FREQ 122.000MHZ" was cut on a
 * phone just before the frequency.
 */
function contactOn(text: string, airway: string): string | null {
  const m = text.match(/\b(?:CTC|CONTACT)\s+([A-Z][A-Z ]{2,28}?)\s+(?:ON\s+)?(?:PRI(?:MARY)?\s+)?FREQ(?:UENCY)?\s*(\d{3}\.\d{1,3})(?:\s*MHZ)?(?:\s*(?:AND|,|OR)\s*(?:SRY|SEC(?:ONDARY)?)\s+FREQ(?:UENCY)?\s*(\d{3}\.\d{1,3}))?/)
  if (!m) return null
  const mhz = (f: string) => String(Number(f)).padEnd(5, ".0")
  const who = m[1].split(" ").map((w) => (w.length <= 3 ? w : w[0] + w.slice(1).toLowerCase())).join(" ")
  return `${airway}: ${who} ${mhz(m[2])}${m[3] ? `, secondary ${mhz(m[3])}` : ""}`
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

/** When what is shut as the flight is due opens again: ", opens 2100Z", nothing past half a day. */
function opens(shut: (ms: number) => boolean, due: number): string {
  const STEP = 5 * MINUTE
  for (let t = due + STEP; t <= due + 12 * HOUR; t += STEP) {
    if (shut(t)) continue
    while (t > due && !shut(t - MINUTE)) t -= MINUTE
    return `, opens ${zulu(t)}`
  }
  return ""
}

/** An ILS, or one part of it, out: "ILS 04 glide path out". Null where it is only limited, or it is its CAT II. */
function ilsOut(title: string, runway: string): { text: string; glideOnly: boolean } | null {
  const t = title.toUpperCase()
  if (/\bBEYOND\b|RADIAL|\bBELOW\b|\bBLW\b|PARTIAL|\bCAT[ -]?(?:II|III|2|3)\b|\d\s?DEG|\bPROC/.test(t)) return null
  const part = /\bLOC\b/.test(t) ? "" : /\bG[PS]\b|GLIDE/.test(t) ? " glide path" : /^DME\b/.test(t) ? " DME" : ""
  return { text: `ILS ${runway}${part} out`, glideOnly: part === " glide path" }
}

/** A slot scheme for flights from another FIR: Kuala Lumpur's is for departures from Kota Kinabalu's, and was "CTOT applies" on every flight there (31 Dec 2026). */
function slotForOthers(text: string, dep: string): boolean {
  const from = text.match(/\bDEP(?:ARTURES?|ARTING)?(?:\s+(?:TFC|FLIGHTS?|FLT|ACFT))?\s+(?:FM|FROM)\s+([A-Z() ]{3,60}?)\s*\b(?:FIR|TO)\b/)?.[1]
  const fir = firOfAirport(dep)
  const name = firName(fir).toUpperCase()
  return !!from && !!name && !from.includes(name) && !from.includes(dep) && !from.includes(fir)
}

/** What a caution beside a runway is about. */
const HAZARDS: readonly [RegExp, string][] = [
  [/CRANE/, "Crane"],
  [/OBST/, "Obstacle"],
  [/PAVEMENT|SURFACE|\bDTRT\b/, "Broken pavement"],
  [/\bWIP\b|WORKS?\b|CONSTRUCTION|\bCONST\b/, "Works"],
  [/BIRD/, "Birds"],
  [/LASER/, "Lasers"],
]

/* ── the pick ────────────────────────────────────────────────────────────── */

/**
 * @param runways each airport's own runways ("02C/20C"), where known — with
 *   them, closures are counted against what is left.
 */
export function significantNotams(b: Briefing, runways: Readonly<Record<string, readonly string[] | undefined>> = {}): SignificantNotam[] {
  const clock = flightClock(b)
  if (!clock) return []
  const places = placesOf(b, clock)
  const out: SignificantNotam[] = []
  const seen = new Set<string>()
  const routePoints = new Set(b.navlog.filter((p) => !p.fir).map((p) => p.name))
  const firs = firsOf(b)
  const airways = new Set(b.route.text.split(/\s+/).filter((t) => /^[A-Z]{1,2}\d{1,4}$/.test(t)))
  const levels = new Set([b.route.cruiseFl, ...(b.route.levels ?? []).map((l) => l.fl)])
  const ils = new Map<string, { place: Place; notams: { n: Notam; title: string; check: boolean }[] }>()
  const closed = new Map<string, { why: string; place: Place; runways: Map<string, RunwayClosure["applies"]>; notams: Notam[]; planned: boolean }>()
  const names = namesOf(b)
  const add = (n: Notam, why: string, headline: string, severity: Severity, check: boolean, fuel = false, slot = false) => {
    // One line per NOTAM per place, its first (most serious) reason.
    const k = `${n.key}|${why}`
    if (seen.has(k)) return
    seen.add(k)
    const p = places.get(n.location)?.find((x) => x.why === why)
    // (Which exit to take is the headline itself.)
    const asks = p && !headline.startsWith("Vacate ") ? notamAsks(n, p.runway, names) : null
    const said = asks && !headline.toUpperCase().includes(asks.text.toUpperCase()) ? asks : null
    out.push({ key: k, id: n.id, location: n.location, headline, why, severity, checkTimes: check, fuel, ...(said && { asks: said }), ...(slot && { slot }), notam: n })
  }

  /** A flow restriction on airways this flight is not on ("VIA THE FOLLOWING ROUTE … A461 NOMAN - DOTMI A470", to TR982 on M771). */
  const othersFlow = (text: string) => {
    const said = text.match(/VIA (?:THE )?(?:FLW|FOLLOWING) (?:ATS )?ROUTES?\b(.*?)(?:RMK|$)/)?.[1] ?? ""
    const named = [...said.matchAll(/\b[A-Z]{1,2}\d{1,4}\b/g)].map(([w]) => w)
    return named.length > 0 && !named.some((w) => airways.has(w))
  }

  for (const n of b.notams.items) {
    const text = reflowText(n.text).toUpperCase()
    const title = notamTitle(n)
    const upperTitle = title.toUpperCase()
    // Its frequency and channel are the bulletin's to give.
    const plain = plainWords(title.replace(/\s+(?:FREQ\s*)?\d{3}(?:\.\d+)?\s?MHZ(?:\s?\/\s?CH\s?\d+[XY]?)?/g, ""), names).replace(/\.$/, "")
    const here = places.get(n.location)
    if (here) {
      for (const p of here) {
        const when = applies(n, p.fromMs, p.toMs)
        if (when === "no") continue
        const check = when === "check"
        const arrival = p.role === "destination" || p.role === "alternate"
        if (AERODROME_CLOSED.test(upperTitle)) {
          const shut = (ms: number) => applies(n, ms, ms + MINUTE) === "yes"
          const part = check ? null : partly(shut, p)
          add(n, p.why, `Aerodrome ${part ?? `closed${check ? "" : opens(shut, (p.fromMs + p.toMs) / 2)}`}`, part ? "caution" : "stop", check, arrival)
          continue
        }
        const closures = runwayClosures(n, p.fromMs, p.toMs).filter((c) => c.applies !== "no")
        if (closures.length) {
          const planned = p.runway ? runwayName(p.runway) : ""
          const mine = closures.find((c) => c.runway === planned)
          if (mine) {
            const shut = (ms: number) => runwayClosures(n, ms, ms + MINUTE).some((c) => c.runway === planned && c.applies === "yes")
            const part = mine.applies === "check" ? null : partly(shut, p)
            add(n, p.why, `Runway ${mine.runway} ${part ?? `closed${mine.applies === "check" ? "" : opens(shut, (p.fromMs + p.toMs) / 2)}`} · planned`, part ? "caution" : "stop", mine.applies === "check", arrival)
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
        // Its hours, against the flight's: Subang's jets, 2200 to 1400, were amber at 0230.
        const hours = [...text.matchAll(HOURS_THERE)]
        if (new Set(hours.map((h) => `${h[2]}${h[3]}`)).size === 1) {
          const [, whose, from, to] = hours[0]
          const shut = (ms: number) => scheduleTouches(`${from}-${to}`, n, ms, ms + MINUTE) === false
          const part = partly(shut, p)
          const what = /JET/.test(text) ? "Jet operations" : /^ATS/.test(whose) ? "Tower" : "Aerodrome"
          if (part) add(n, p.why, `${what} ${what === "Jet operations" ? part.replace(/^closes/, "end").replace(/^closed/, "closed") : part}`, "caution", check, arrival)
          else if (shut((p.fromMs + p.toMs) / 2)) add(n, p.why, `${what} closed${opens(shut, (p.fromMs + p.toMs) / 2)}`, "stop", check, arrival)
          continue
        }
        const change = arrival ? approachChange(text, p.runway, p.approach) : null
        if (change) {
          add(n, p.why, change, "caution", check, p.role === "destination")
          continue
        }
        // Which exit to plan on: "ARRIVALS ON RWY 02L SHALL PLAN TO VACATE VIA RAPID EXIT TWY W5".
        const exit = p.role === "destination" ? [...text.matchAll(/ARRIVALS? ON R(?:WY|UNWAY)\s*(\d{2}[LCR]?)\s+(?:SHALL|MUST|SHOULD|ARE TO)\b[^.]{0,40}?\bVACATE\b[^.]{0,40}?\b(?:TWY|TAXIWAY)\s+([A-Z]{1,2}\d{0,2})\b/g)].find((m) => m[1] === p.runway) : undefined
        if (exit) {
          add(n, p.why, `Vacate ${p.runway} via ${exit[2]}`, "note", check)
          continue
        }
        // Works beside or beyond the runway planned, given off its centreline.
        if (/^(?:WIP|WORKS? IN PROGRESS)\b/.test(upperTitle) && namesRunway(text, p.runway) && /\b(?:THR|RCL|CL)\b/.test(text)) {
          add(n, p.why, `Works near runway ${runwayName(p.runway)} · planned`, "note", check)
          continue
        }
        // ("CAT1DME+VOR", "CIRC NDB@36": the OFP writes one aid against another.)
        // Named by its runway, or — naming none — by the aid the OFP plans the alternate on.
        const planned = p.approach.replace(/^CAT\d?/, "ILS ").replace(/DME/, " DME ").split(/[^A-Z0-9]+/).filter((w) => /[A-Z]/.test(w) && w !== "DME" && w !== "GPS")
        const mineNamed = namesRunway(text, p.runway) || (!runwaysIn(text).size && planned.some((w) => new RegExp(`\\b${w}\\b`).test(upperTitle)))
        if (arrival && (APPROACH_AID.test(upperTitle) || (/\bDME\b/.test(upperTitle) && namesRunway(text, p.runway))) && OUT.test(upperTitle) && mineNamed && !/HUD/.test(upperTitle)) {
          // One ILS out on three NOTAMs (its localiser, glide path and DME) is one line, below.
          if (/\bILS\b/.test(upperTitle) && p.runway) {
            const place = `${n.location}|${p.why}`
            ;(ils.get(place) ?? ils.set(place, { place: p, notams: [] }).get(place)!).notams.push({ n, title, check })
            continue
          }
          // The ILS out costs an approach; its DME alone, a setting.
          add(n, p.why, plain, "caution", check, p.role === "destination" && APPROACH_AID.test(upperTitle))
          continue
        }
        // Its approach flown another way ("ILS/DME Y RWY06R … USE LONGZAOCUN DME"): what is set up for it.
        if (p.role === "destination" && n.category === "APPROACH PROCEDURE" && namesRunway(upperTitle, p.runway) && APPROACH_AID.test(upperTitle) && !/HUD|\bCAT[ -]?I|\bSHOULD READ\b|^REF\b/.test(upperTitle)) {
          add(n, p.why, plain, "note", check)
          continue
        }
        if (namesRunway(upperTitle, p.runway) && LIGHTS.test(upperTitle) && OUT.test(upperTitle) && !/HUD/.test(upperTitle)) {
          add(n, p.why, plain, "caution", check)
          continue
        }
        // Its length or its surface: in a NOTAM about that, not a supplement that mentions it.
        if (namesRunway(text, p.runway) && text.length < 700 && /\b(TORA|LDA|TODA|ASDA)\b|DISPLACED|DECLARED DIST|PAVEMENT DISTRESS|LIMITED DUE/.test(text) && !/OBST|TREES|CRANE|^(?:TWY|TAXIWAY)/.test(upperTitle)) {
          // An alternate's worn surface with its length whole asks for care, not for another plan.
          add(n, p.why, plain, p.role === "alternate" && !/\b(TORA|LDA|TODA|ASDA)\b|DISPLACED|DECLARED DIST/.test(text) ? "note" : "caution", check)
          continue
        }
        // A caution given for the runway planned, wherever in the text: Davao's crane, "EXER EXTREME CTN DRG LDG/TKOF RWY 05/23", under a title of coordinates.
        const care = p.role !== "alternate" ? text.match(p.role === "departure" ? /EXER(?:CISE)?\s+(EXTREME\s+)?(?:CTN|CAUTION)\b[^.]{0,40}?\b(?:TKOF|TAKE-?OFF)\b[^.]*/ : /EXER(?:CISE)?\s+(EXTREME\s+)?(?:CTN|CAUTION)\b[^.]{0,40}?\b(?:LDG|LANDING)\b[^.]*/) : null
        if (care && namesRunway(care[0], p.runway)) {
          const what = HAZARDS.find(([re]) => re.test(text))?.[1]
          add(n, p.why, `${what ?? "Caution"} ${what ? "by" : "on"} runway ${runwayName(p.runway)} · planned`, care[1] ? "caution" : "note", check)
          continue
        }
        // Near the climb-out: Ho Chi Minh City's cranes are close-in obstacles for a take-off from the 25s, and the climb gradient is to be worked out.
        if (p.role === "departure" && /\bPDG\b|CLIMB GRADIENT/.test(text) && namesRunway(text, p.runway)) {
          add(n, p.why, `${HAZARDS.find(([re]) => re.test(text))?.[1] ?? "Obstacle"} off runway ${p.runway} · climb gradient`, "note", check)
          continue
        }
        // Works that say they affect the very runway planned ("CRANE ERECTION AFFECTING OPERATIONS OF RWY 07L THR"): worth a line, asking for nothing.
        if (/AFFECT(?:ING|S)?\b[^.]{0,30}\bR(?:WY|UNWAY)\b/.test(upperTitle) && namesRunway(upperTitle, p.runway)) {
          add(n, p.why, plain, "note", check)
          continue
        }
        // A slot is a take-off time, given to those it is for.
        const slot = /\bCTOT\b/.test(text)
        if (slot && (p.role === "alternate" || slotForOthers(text, b.flight.dep))) continue
        if (/\bRFF\b|FIRE ?FIGHTING CAT|\bFUEL(?:L?ING)?\b[^.]{0,30}(?:NOT AV|UNAV|SHORT|LTD|LIMITED)|\bCURFEW\b|\bCTOT\b|\bFLOW CONTROL\b/.test(text) || /OPR HR|OPERATI?(?:ONS?|NG) HOURS|HOURS OF OPERATION/.test(upperTitle)) {
          add(n, p.why, slot ? "CTOT applies" : plain, "caution", check, /FUEL|CTOT|FLOW/.test(text), slot)
        }
      }
      continue
    }
    // Along the way: an area, a FIR, a navaid. (Its airports are `shutEnRoute`'s.)
    if (n.category !== "") continue
    const enroute = applies(n, clock.depMs, clock.arrMs)
    if (enroute === "no") continue
    const check = enroute === "check"
    const quoted = text.match(/(?:VOR|NDB|DME)[^']{0,8}'([A-Z]{2,3})'/)?.[1]
    const aid = routePoints.has(n.location) ? n.location : quoted && routePoints.has(quoted) ? quoted : ""
    const overhead = firs.has(n.location)
    // Out, not limited by radial or distance: a plan on RNAV overflies it all the same.
    if (aid && OUT.test(text)) {
      if (!/LIMITATION/.test(upperTitle)) add(n, "On route", plain, "caution", check)
    }
    else if (/\b(GPS|GNSS)\b[^.]{0,60}(INTERFER|JAMM|UNRELIABLE|UNUSABLE|SPOOF)/.test(text)) add(n, "On route", plain, "caution", check)
    else if (!overhead) continue
    else if (/\bCTOT\b|\bSLOT\b|\bATFM\b|FLOW (?:CONTROL|MANAGEMENT)/.test(text) && othersFlow(text)) continue
    else if (/\bCTOT\b|\bSLOT\b|\bATFM\b|FLOW (?:CONTROL|MANAGEMENT)/.test(text)) add(n, "On route", /\bCTOT\b/.test(text) ? `CTOT applies · ${firName(n.location) || "this FIR"}` : plain, "caution", check, true, true)
    // A level this flight plans, not any level.
    else if ([...text.matchAll(/FL\s?(\d{3})[^.]{0,30}(?:NOT AVBL|NOT AVAILABLE)/g)].some((m) => levels.has(Number(m[1])))) add(n, "On route", plain, "caution", check, true)
    // An airway of the route, named: TR134 flies B346, whose traffic Bangkok had on another frequency.
    else {
      const mine = [...text.matchAll(/\b[A-Z]{1,2}\d{1,4}\b/g)].map(([w]) => w).find((w) => airways.has(w))
      const carry = text.match(/WITHOUT (?:AN )?OPERABLE ([A-Z0-9 -]+?) (?:EQUIPAGE|EQUIPMENT|CAPABILITY)\b.*?\bNOT (?:PERMITTED|ALLOWED)/)?.[1]
      if (mine) add(n, "On route", contactOn(text, mine) ?? plain, "caution", check)
      // What an aeroplane must carry there, a defect away from mattering: Hong Kong's ADS-B, for a day (31 Dec 2026).
      else if (carry) add(n, "On route", `${plainWords(carry, names)} required${firName(n.location) ? ` · ${firName(n.location)}` : ""}`, "note", check)
      else if (/AIRSPACE[^.]{0,30}(CLSD|CLOSED|PROHIBITED)/.test(text)) add(n, "On route", plain, "stop", check, true)
    }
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
        const line: SignificantNotam = { key: `${n.key}|${g.why}`, id: n.id, location: icao, headline: `All runways ${part ? part.replace(/^closes/, "close") : `closed${opens((ms) => !open(ms), due).replace("opens", "open")}`}`, why: g.why, severity: part ? "caution" : "stop", checkTimes: false, fuel: g.why !== "Departure", notam: n }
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

  // An ILS out, however many NOTAMs say so. Where the plan is already on another
  // aid (Macau's RNAV GPS, 31 Dec 2026) it asks for nothing.
  for (const { place: p, notams } of ils.values()) {
    const fuel = p.role === "destination" && notams.some((x) => APPROACH_AID.test(x.title.toUpperCase()))
    // Its localiser is the approach: the others go with it.
    const main = notams.find((x) => /\bLOC\b/.test(x.title.toUpperCase())) ?? notams.find((x) => !/\b(?:GP|GS|DME)\b/.test(x.title.toUpperCase()))
    const lead = main ?? notams[0]
    const one = notams.length === 1 ? ilsOut(lead.title, p.runway) : { text: `ILS ${p.runway} ${main ? "out" : "partly out"}`, glideOnly: false }
    // A localiser approach does without the glide path.
    const kind = approachKind(p.approach)
    const other = ["RNP", "VOR", "NDB"].includes(kind) || (kind === "LOC" && !!one?.glideOnly)
    const text = `${one?.text ?? plainWords(lead.title, names).replace(/\.$/, "")}${other ? ` · ${kind === "LOC" ? "LOC" : p.approach} planned` : ""}`
    add(lead.n, p.why, text, other ? "note" : "caution", notams.every((x) => x.check), fuel)
  }

  const rank = (s: SignificantNotam) => ({ stop: 0, caution: 10, note: 20 })[s.severity] + ["Departure", "Destination", "Alternate", "On route"].indexOf(s.why)
  return out.sort((x, y) => rank(x) - rank(y))
}

/* ── along the way ───────────────────────────────────────────────────────── */

export interface ShutAirport {
  icao: string
  /** "Runway 03/21", "Aerodrome". */
  what: string
  /** When it opens again; null beyond half a day. */
  untilMs: number | null
}

/** "AERODROME OPERATION: 2330 UTC - 1430 UTC", "AD OPS HR CHANGED TO 2300 - 1000 UTC", "OPERATIONS HOURS ARE BETWEEN 2200 - 1400". */
const OPEN_HOURS = /\b(?:AERODROME OPERATION|AD OPR|(?<!\b(?:FUEL(?:L?ING)?|REFUELL?ING|CUSTOMS|IMMIGRATION|QUARANTINE|CIQ|LGTS?|LIGHTING|APRON|APN|CARGO|MET|TERMINAL|TWR|TOWER|RFF|OFFICE|SERVICE|SER|FAC|EQPT)\s)(?:OPS?|OPR|OPERATI(?:ONS?|NG))\s+(?:HRS?|HOURS?))\s*(?::|CHANGED TO|ARE BETWEEN|ARE|FROM)?\s*(\d{4})\s*(?:UTC)?\s*-\s*(\d{4})\b/

/**
 * The airports along the way that could not take the flight as it passes them:
 * the aerodrome closed or outside its hours, or every runway it has. Of the
 * twenty-three on TR135's list at three in the morning five were shut, and the
 * brief said "nothing significant" of them all (29 Dec 2026).
 *
 * @param runways each airport's own runways: without them, whether one closed is the only one is not known, and nothing is said.
 * @param positions where each is, for when it is passed.
 */
export function shutEnRoute(b: Briefing, runways: Readonly<Record<string, readonly string[] | undefined>>, positions: Readonly<Record<string, LatLon | undefined>>): ShutAirport[] {
  const clock = flightClock(b)
  if (!clock) return []
  const main = placesOf(b, clock)
  const by = new Map<string, Notam[]>()
  for (const n of b.notams.items) if (n.category !== "" && !main.has(n.location)) by.set(n.location, [...(by.get(n.location) ?? []), n])
  const out: (ShutAirport & { at: number })[] = []
  for (const [icao, notams] of by) {
    const place = positions[icao]
    if (!place) continue
    const min = passedAt(b, place)
    if (min === null) continue
    const due = Math.min(clock.depMs + min * MINUTE, clock.arrMs)
    const all = [...new Set((runways[icao] ?? []).map((r) => runwayName(r.split("/")[0])))]
    const shut = (list: readonly Notam[], ms: number): { what: string; by: Notam[] } | null => {
      const field = list.find((n) => {
        if (applies(n, ms, ms + MINUTE) !== "yes") return false
        if (AERODROME_CLOSED.test(notamTitle(n).toUpperCase())) return true
        const h = reflowText(n.text).toUpperCase().match(OPEN_HOURS)
        return !!h && !scheduleTouches(`${h[1]}-${h[2]}`, n, ms, ms + MINUTE)
      })
      if (field) return { what: "Aerodrome", by: [field] }
      if (!all.length) return null
      const closing = list.map((n) => ({ n, ids: runwayClosures(n, ms, ms + MINUTE).filter((c) => c.applies === "yes").map((c) => c.runway) })).filter((x) => x.ids.length)
      const closed = new Set(closing.flatMap((x) => x.ids))
      return all.every((r) => closed.has(r)) ? { what: all.length === 1 ? `Runway ${all[0]}` : "All runways", by: closing.map((x) => x.n) } : null
    }
    const now = shut(notams, due)
    if (!now) continue
    // A quarter of an hour at a time, then to the minute.
    const STEP = 15 * MINUTE
    let until: number | null = null
    for (let t = due + STEP; t <= due + 12 * HOUR; t += STEP) {
      if (shut(now.by, t)) continue
      while (!shut(now.by, t - MINUTE)) t -= MINUTE
      until = t
      break
    }
    out.push({ icao, what: now.what, untilMs: until, at: due })
  }
  return out.sort((x, y) => x.at - y.at).map(({ icao, what, untilMs }) => ({ icao, what, untilMs }))
}

/* ── INTAMs ──────────────────────────────────────────────────────────────── */

/**
 * What there is on ONE runway there: the NOTAMs of the runway or of an approach
 * to it, and the company's bulletins that name it. The runway is not known until
 * the ATIS is: with the OFP on 07R and the wind for the other end, three
 * circulars on how the ILS 25R may be flown, and a waypoint the company has
 * changed in the FMS, were ninety rows down the bulletin (30 Dec 2026).
 * Closures are not here: they are said of the runway itself.
 */
export function aboutRunway(b: Briefing, end: "dep" | "arr", runway: string, fromMs: number, toMs: number): { notams: Notam[]; intams: Intam[] } {
  const icao = end === "dep" ? b.flight.dep : b.flight.arr
  const seen = new Set<string>()
  const notams = b.notams.items.filter((n) => {
    if (n.location !== icao || seen.has(n.key) || !(end === "dep" ? /^RUNWAY|SID/ : /^RUNWAY|APPROACH|STAR/).test(n.category)) return false
    const text = reflowText(n.text).toUpperCase()
    if (!runwaysIn(text).has(runway) || /\bSHOULD READ\b/.test(notamTitle(n).toUpperCase())) return false
    if (applies(n, fromMs, toMs) === "no" || runwayClosures(n, fromMs, toMs).length) return false
    seen.add(n.key)
    return true
  })
  const there = relevantIntams(b).filter((x) => x.why === icao).map((x) => x.intam)
  const intams = there.filter((i) => {
    const text = `${i.title} ${i.body}`.toUpperCase()
    return new RegExp(`\\b(?:R(?:WY|UNWAY)S?|ILS|LOC|RNP|RNAV|VOR|APPROACH)\\s*${runway}\\b`).test(text) && !(end === "arr" ? /TAK(?:E|ING)[ -]?OFF/ : /\b(?:APPROACH|LANDING|ILS)\b/).test(text)
  })
  return { notams, intams }
}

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
    // "ILS 25R APPROACH IN HKG": by the other code, where it stands as a place (CAN is a word as well).
    const byIata = ([[b.flight.dep, b.flight.depIata], [b.flight.arr, b.flight.arrIata]] as const).find(([icao, iata]) => !!iata && away.includes(icao) && has(`(?:IN|AT|TO|FROM|INTO|EX)[ -]${iata}`))?.[0]
    const place = [b.flight.dep, b.flight.arr].find((a) => has(a)) ?? byIata ?? away.find((a) => has(countryOf(a)))
    // Only of the other end's work: taking off from Hong Kong's 07L is nothing to a flight arriving there, nor docking in Vietnam to one leaving.
    const leaving = /TAK(?:E|ING)[ -]?OFF|\bDEPART(?:URE|ING)\b|PUSH ?-?BACK/.test(text)
    const arriving = /\bLANDING\b|\bAPPROACH\b|\bARRIV(?:AL|ING)\b|TAXIING IN|DOCKING|PARKING/.test(text)
    if (place && ((place === b.flight.arr && place !== b.flight.dep && leaving && !arriving) || (place === b.flight.dep && arriving && !leaving))) continue
    const fir = firs.find((f) => has(f, title))
    if (place) out.push({ intam: i, why: place })
    else if (fir) out.push({ intam: i, why: `${fir} FIR` })
    else if (type && new RegExp(`\\bA${type}`).test(text) && !/A3\d\d\/3\d\d|\/A?3\d\d/.test(title)) out.push({ intam: i, why: `A${type}` })
    else if (/\bFUEL\b/.test(title)) out.push({ intam: i, why: "Fuel" })
  }
  return out
}
