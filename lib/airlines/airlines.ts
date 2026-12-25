/**
 * The world's airlines (name, IATA, ICAO), for naming a crew card's company
 * in one standard spelling, for knowing which airline the pilot flies, and for
 * the designators its fleet, its timetable and a flight's tracked times are
 * asked by.
 *
 * Ships with the app (`public/airlines.min.json`, ~50KB, written by
 * `scripts/update-airlines.mjs`) and is fetched the first time something needs
 * it; the service worker keeps it. Over it goes the online list of who flies
 * NOW, kept on the device and asked once a month (`mergeAirlines`): airlines
 * start, and take over a code, between two builds. Without it — offline, or
 * the source gone again, as it was in Dec 2026 — the bundled list stands.
 */

import type { Fr24Airline } from "@/lib/fr24/types"
import { lookup, type AirlineCodes } from "@/lib/lookup/client"

/** Bump with the file, or a cached copy of the last one is what is read. */
export const AIRLINES_VERSION = 1

const ONLINE_KEY = "ooo:airlines:v1"
const ONLINE_MS = 30 * 86_400_000

type Row = [name: string, iata: string, icao: string]
const airlineOf = ([name, iata, icao]: Row): Fr24Airline => ({ name, iata, icao })

let memory: Fr24Airline[] | null = null
let inFlight: Promise<Fr24Airline[]> | null = null

function keptOnline(): { at: number; rows: Row[] } | null {
  try {
    const kept = JSON.parse(localStorage.getItem(ONLINE_KEY) || "null")
    return Array.isArray(kept?.rows) ? kept : null
  } catch {
    return null
  }
}

/** Asks the online list, once a month and never in anyone's way: what it adds is there the next time airlines are read. */
async function refreshOnline(bundled: Fr24Airline[]) {
  const answer = await lookup.airlines()
  if (!answer.ok || answer.data.length < 500) return
  const rows = answer.data.map((a): Row => [a.name, a.iata, a.icao])
  try {
    localStorage.setItem(ONLINE_KEY, JSON.stringify({ at: Date.now(), rows }))
  } catch {
    /* Storage full: this session still has it. */
  }
  memory = mergeAirlines(bundled, answer.data)
}

/** Every airline; nothing (and asked again next time) where the file could not be read. */
export function loadAirlines(): Promise<Fr24Airline[]> {
  if (memory) return Promise.resolve(memory)
  inFlight ??= fetch(`/airlines.min.json?v=${AIRLINES_VERSION}`)
    .then((r) => (r.ok ? r.json() : []))
    .then((rows: Row[]) => {
      const bundled = rows.map(airlineOf)
      if (!bundled.length) return bundled
      const online = keptOnline()
      memory = online ? mergeAirlines(bundled, online.rows.map(airlineOf)) : bundled
      if (!online || Date.now() - online.at > ONLINE_MS) void refreshOnline(bundled)
      return memory
    })
    .catch(() => [])
    .finally(() => {
      inFlight = null
    })
  return inFlight
}

/**
 * The bundled list with the online one over it. An airline is its ICAO
 * designator: one the bundle lacks is added, one it has keeps its name. An
 * IATA code goes to the airline the online list gives it to where that is ONE
 * airline — it lists who is flying, the bundle also who was — and stays as
 * the bundle has it where several share it. One row a name: the row without
 * the code would answer for the one that has it.
 */
export function mergeAirlines(bundled: readonly Fr24Airline[], online: readonly Fr24Airline[]): Fr24Airline[] {
  const holders = new Map<string, string[]>()
  for (const a of online) if (a.iata && a.icao) holders.set(a.iata, [...(holders.get(a.iata) ?? []), a.icao])
  const sole = new Map([...holders].filter(([, icaos]) => icaos.length === 1).map(([iata, [icao]]) => [iata, icao]))
  const codeOf = new Map([...sole].map(([iata, icao]) => [icao, iata]))
  const held = new Set(bundled.map((a) => a.icao))
  const coded = (a: Fr24Airline): Fr24Airline => {
    const given = codeOf.get(a.icao)
    if (given) return given === a.iata ? a : { ...a, iata: given }
    return a.iata && sole.has(a.iata) ? { ...a, iata: "" } : a
  }
  const all = [...bundled.map(coded), ...online.filter((a) => a.icao && !held.has(a.icao)).map((a) => ({ ...a, iata: codeOf.get(a.icao) ?? "" }))]
  const named = new Set(all.filter((a) => a.iata).map((a) => fold(a.name)))
  return all.filter((a) => a.iata || !named.has(fold(a.name)))
}

/** Both designators of the airline a code names, for asking about it; the code alone where it is not known. */
export async function airlineCodes(code: string): Promise<AirlineCodes> {
  const c = code.trim().toUpperCase()
  const airline = resolveAirline(await loadAirlines(), c)
  if (airline) return { iata: airline.iata || undefined, icao: airline.icao || undefined }
  return c.length === 3 ? { icao: c } : { iata: c }
}

const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")

/**
 * The airline a text names, exactly: its IATA or ICAO designator, or its name
 * spelt any way (case and punctuation aside). Null when it names none, or
 * names a designator two airlines share.
 */
export function resolveAirline(rows: readonly Fr24Airline[], text: string | null | undefined): Fr24Airline | null {
  const t = (text || "").trim()
  if (!t) return null
  const upper = t.toUpperCase()
  if (/^[A-Z0-9]{2}$/.test(upper)) {
    const hits = rows.filter((a) => a.iata === upper)
    if (hits.length === 1) return hits[0]
  }
  if (/^[A-Z]{3}$/.test(upper)) {
    const hit = rows.find((a) => a.icao === upper)
    if (hit) return hit
  }
  const key = fold(t)
  return key ? rows.find((a) => fold(a.name) === key) ?? null : null
}

/**
 * The airlines a partial text could be, best first: a designator it is, then
 * names it begins, then names it is inside. Airlines without an IATA code
 * (mostly charter and cargo) rank after those with one at the same level.
 */
export function matchAirlines(rows: readonly Fr24Airline[], text: string, limit = 6): Fr24Airline[] {
  const t = text.trim()
  if (t.length < 2) return []
  const upper = t.toUpperCase()
  const key = fold(t)
  const scored: { a: Fr24Airline; score: number }[] = []
  for (const a of rows) {
    const name = fold(a.name)
    let score = -1
    if (a.iata === upper || a.icao === upper) score = 0
    else if (name.startsWith(key)) score = 1
    else if (key.length >= 3 && name.includes(key)) score = 2
    if (score >= 0) scored.push({ a, score: score * 2 + (a.iata ? 0 : 1) })
  }
  return scored
    .sort((x, y) => x.score - y.score || x.a.name.localeCompare(y.a.name))
    .slice(0, limit)
    .map((s) => s.a)
}
