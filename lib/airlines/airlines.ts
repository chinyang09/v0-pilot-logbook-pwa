/**
 * The world's airlines (name, IATA, ICAO), for naming a crew card's company
 * in one standard spelling, for knowing which airline the pilot flies, and for
 * the designator a flight's tracked times are asked by.
 *
 * Ships with the app (`public/airlines.min.json`, ~50KB, written by
 * `scripts/update-airlines.mjs`) and is fetched the first time something needs
 * it; the service worker keeps it. It was read live from the flight tracker,
 * whose list went away without a word (Dec 2026).
 */

import type { Fr24Airline } from "@/lib/fr24/types"

/** Bump with the file, or a cached copy of the last one is what is read. */
export const AIRLINES_VERSION = 1

let memory: Fr24Airline[] | null = null
let inFlight: Promise<Fr24Airline[]> | null = null

/** Every airline; nothing (and asked again next time) where the file could not be read. */
export function loadAirlines(): Promise<Fr24Airline[]> {
  if (memory) return Promise.resolve(memory)
  inFlight ??= fetch(`/airlines.min.json?v=${AIRLINES_VERSION}`)
    .then((r) => (r.ok ? r.json() : []))
    .then((rows: [string, string, string][]) => {
      const list = rows.map(([name, iata, icao]) => ({ name, iata, icao }))
      if (list.length) memory = list
      return list
    })
    .catch(() => [])
    .finally(() => {
      inFlight = null
    })
  return inFlight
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
