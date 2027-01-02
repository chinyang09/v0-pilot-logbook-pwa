/**
 * The logbook's search — what a typed term matches.
 *
 * It was `field.toLowerCase().includes(term.toLowerCase())`: "9VNCA" found
 * nothing on a flight flown on 9V-NCA, "TR 288" nothing on TR288, and a route
 * typed the way a pilot says it ("WSSS-WICA", "SIN CGK") nothing at all,
 * because no single field held both ends. The owner: the search has to be
 * smarter than exact match.
 *
 * Both sides are SQUASHED — lowercase, letters and digits only — so spacing,
 * dashes and case stop mattering. Each flight carries a few derived fields
 * besides its own: the route both ways of naming it, the flight number with
 * its digits alone, the date in the forms a pilot writes one. A term matches
 * when its squashed whole is inside one field, or — for a term of several
 * words — when every word is inside some field ("wsss wica", "tan sim").
 *
 * A pilot also asks by PLACE ("Bali", "Kuala Lumpur"), by APPROACH ("ILS 20R")
 * and by what is still to do ("unsigned"), Dec 2026. None of those is inside a
 * field of the flight: the place's name is the airport's, given by the caller,
 * and only a word of four letters or more is looked for in one, or every "Tan"
 * would also be Tan Son Nhat. The rest are TAGS, matched whole: "signed" is
 * inside "unsigned".
 *
 * Pure, and the haystack is built ONCE per flights array (`flightSearchFields`)
 * so a keystroke costs only the comparisons.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import { isLoggedFlight } from "@/lib/utils/flight-calculations"
import { isUnloggedPast } from "@/lib/utils/logbook-now"
import { getEntryType } from "@/lib/utils/entry-type"
import { pilotRemarks } from "@/lib/utils/remarks"
import { hhmmToMinutes } from "@/lib/utils/time"

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

/** Lowercase, letters and digits only. */
export function squash(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
}

/** "tr0288" → "tr288": a flight number's leading zeros say nothing. */
function dropFlightZeros(value: string): string {
  return value.replace(/^([a-z]{1,3})0+(?=\d)/, "$1")
}

/** The forms a pilot writes a date in, squashed: "7nov", "07nov", "nov7", "7nov26", "2026-11-07"… */
function dateForms(iso: string): string[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return iso ? [squash(iso)] : []
  const [, yyyy, mm, dd] = m
  const mon = MONTHS[Number(mm) - 1] ?? ""
  const d = String(Number(dd))
  const yy = yyyy.slice(2)
  return [
    `${yyyy}${mm}${dd}`,
    `${d}${mon}${yy}`,
    `${dd}${mon}${yy}`,
    `${d}${mon}${yyyy}`,
    `${mon}${d}`,
    `${mon}${yyyy}`,
    `${mon}${yy}`,
  ]
}

/** What one flight can be found by. */
export interface SearchFields {
  /** Its own fields: a term inside one matches. */
  own: string[]
  /** Its airports' names, cities, states and countries: a word of `PLACE_MIN` letters or more. */
  places: string[]
  /** What it is, matched whole: "unsigned", "pf", "ils20r". */
  tags: string[]
}

/** What the caller knows and the flight does not hold. */
export interface SearchKnowledge {
  /** An airport's names, by ICAO. */
  placesOf?: (icao: string) => readonly (string | null | undefined)[]
  /** The crew card a seat names, as the card spells it (a report cuts a name to 20 letters). */
  cardNameOf?: (id: string | undefined, name: string | undefined) => string | null
  /** The day a flight is shown on, where the pilot's clock is not UTC: "31 Dec" finds it as well as the date it is kept under. */
  dayOf?: (f: FlightLog) => string
  /** Today (UTC): a past sector with no times is found by "not logged". */
  todayUtc?: string
}

/** Under this a word is not looked for in a place's name. */
const PLACE_MIN = 4

/** Every squashed field one flight can be found by. */
export function flightSearchFields(f: FlightLog, known: SearchKnowledge = {}): SearchFields {
  const own = new Set<string>()
  const places = new Set<string>()
  const tags = new Set<string>()
  const into = (set: Set<string>) => (v?: string | null) => {
    if (!v) return
    const s = squash(v)
    if (s) set.add(s)
  }
  const add = into(own)
  const place = into(places)
  const tag = into(tags)
  if (f.flightNumber) {
    const fn = dropFlightZeros(squash(f.flightNumber))
    if (fn) own.add(fn)
    const digits = fn.replace(/^[a-z]+/, "")
    if (digits) own.add(digits)
  }
  add(f.aircraftReg)
  add(f.aircraftType)
  add(f.departureIcao)
  add(f.arrivalIcao)
  add(f.departureIata)
  add(f.arrivalIata)
  // The route, as one field, in both codes — so "WSSS-WICA" and "SIN CGK"
  // match as a whole.
  add(`${f.departureIcao ?? ""}${f.arrivalIcao ?? ""}`)
  add(`${f.departureIata ?? ""}${f.arrivalIata ?? ""}`)
  for (const c of [{ id: f.picId, name: f.picName }, { id: f.sicId, name: f.sicName }, ...(f.additionalCrew ?? [])]) {
    add(c.name)
    add(known.cardNameOf?.(c.id || undefined, c.name || undefined))
  }
  for (const c of f.cabinCrew ?? []) add(c.name)
  add(pilotRemarks(f.remarks))
  add(f.entryType)
  add(f.simSessionCode)
  if (f.entryType === "simulator" || f.isSimulator) own.add("sim")
  for (const d of dateForms(known.dayOf?.(f) ?? f.date ?? "")) own.add(d)

  for (const icao of [f.departureIcao, f.arrivalIcao]) {
    if (icao) for (const name of known.placesOf?.(icao) ?? []) place(name)
  }

  for (const a of f.approaches ?? []) {
    tag(a.type)
    tag(a.runway)
    if (a.type && a.runway) tag(`${a.type}${a.runway}`)
  }
  if (f.isLocked) tags.add("locked")
  if (known.todayUtc && isUnloggedPast(f, known.todayUtc)) for (const t of ["notlogged", "unlogged"]) tags.add(t)
  // Who flew and who signed are asked of a flight that was flown.
  if (getEntryType(f) === "flight" && isLoggedFlight(f)) {
    tags.add(f.signature ? "signed" : "unsigned")
    tags.add(f.pilotFlying ? "pf" : "pm")
    tag(f.pilotRole)
    if ((f.autolands ?? 0) > 0) tags.add("autoland")
    if ((f.nightLandings ?? 0) > 0) tags.add("nightlanding")
  }
  return { own: [...own], places: [...places], tags: [...tags] }
}

/**
 * The hours the entries found come to: block for flights; for a search that
 * found nothing but simulator sessions, theirs. A flight still to fly has none.
 */
export function searchMinutes(found: readonly FlightLog[]): number {
  const flights = found.filter((f) => getEntryType(f) === "flight" && isLoggedFlight(f))
  if (flights.length) return flights.reduce((n, f) => n + hhmmToMinutes(f.blockTime), 0)
  return found.every((f) => getEntryType(f) === "simulator")
    ? found.reduce((n, f) => n + hhmmToMinutes(f.simulatedInstrumentTime), 0)
    : 0
}

/** A duty's fields, squashed the same way. */
export function squashFields(values: Array<string | null | undefined>): string[] {
  return values.map((v) => (v ? squash(v) : "")).filter(Boolean)
}

export interface SearchTerm {
  whole: string
  words: string[]
}

/** A typed term, ready to compare. */
export function prepareTerm(raw: string): SearchTerm {
  const words = raw
    .split(/[\s\-–—>→/,.]+/)
    .map((w) => dropFlightZeros(squash(w)))
    .filter(Boolean)
  return { whole: dropFlightZeros(squash(raw)), words }
}

/** A day and a month ("7nov", "07nov26"): "7nov" is inside "27nov26" too. */
const DAY_FIRST = new RegExp(`^\\d{1,2}(${MONTHS.join("|")})`)

function wordMatches({ own, places, tags }: SearchFields, word: string): boolean {
  const day = DAY_FIRST.test(word)
  return (
    own.some((f) => (day ? f.startsWith(word) : f.includes(word))) ||
    tags.includes(word) ||
    (word.length >= PLACE_MIN && places.some((p) => p.includes(word)))
  )
}

function termMatches(fields: SearchFields, term: SearchTerm): boolean {
  if (!term.whole) return true
  if (wordMatches(fields, term.whole)) return true
  // Word by word, for a term naming two things ("wsss wica", "ming tan").
  // Not when a word is a bare day number: "8 nov" split into "8" and "nov"
  // found TR288 in November — a date has to match as a date.
  if (term.words.length < 2 || term.words.some((w) => /^\d{1,2}$/.test(w))) return false
  return term.words.every((w) => wordMatches(fields, w))
}

/** Every term must match (they AND together). A plain list is an entry's own fields alone. */
export function matchesTerms(fields: SearchFields | string[], terms: SearchTerm[]): boolean {
  const f = Array.isArray(fields) ? { own: fields, places: [], tags: [] } : fields
  return terms.every((t) => termMatches(f, t))
}

/**
 * The entries a search finds. Where the text IS some entry's whole field — a
 * captain called Ng, flight 288, the type A320 — those entries are the
 * answer, and the ones that merely contain it (Teng, 2880) are not.
 */
export function findEntries<T>(entries: readonly T[], fields: readonly SearchFields[], terms: SearchTerm[]): T[] {
  const exact = entries.filter((_, i) =>
    terms.every(({ whole }) => fields[i].own.includes(whole) || fields[i].tags.includes(whole) || fields[i].places.includes(whole)),
  )
  return exact.length ? exact : entries.filter((_, i) => matchesTerms(fields[i], terms))
}
