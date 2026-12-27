/**
 * Which runways an airport HAS, from two sources that are each right about a
 * different thing (the owner, 27 Dec 2026: "find reliable runway source").
 *
 * | | right about | wrong about |
 * |---|---|---|
 * | the live flight source's airport record | names and lengths: 23 airports looked at, none found wrong (Bangkok to the figure in Thailand's AIP; Pudong's 15/33 is on OurAirports alone, with no thresholds) | gives no positions |
 * | OurAirports (`parse.ts`) | where each threshold is, to read the runway in use off the traffic | lengths years old (Coimbatore 8,480 ft, now 9,810), a runway still being built (Xi'an's fourth), Clark's 02/20 as 02R/20L |
 *
 * So the first says which runways there are and how long; the second places
 * them. No national AIP is open to a program everywhere (Thailand's is;
 * Hong Kong's, India's and the Philippines' are not), and the datasets kept
 * to the AIRAC cycle are sold.
 */

import type { RunwayEndGeo, RunwayGeo } from "./parse"

/** One runway END as the live source lists it. */
export interface ListedEnd {
  ident: string
  lengthFt: number | null
}

const END = /^(0[1-9]|[12]\d|3[0-6])([LCR]?)$/

/** The live source's list, read by name; anything that is not a runway end is left out. */
export function listedEnds(raw: unknown): ListedEnd[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((r) => {
    const row = r as { name?: unknown; length?: { ft?: unknown } } | null
    const name = typeof row?.name === "string" ? row.name.trim().toUpperCase().padStart(2, "0") : ""
    const ft = row?.length?.ft
    return END.test(name) ? [{ ident: name, lengthFt: typeof ft === "number" && ft > 0 ? Math.round(ft) : null }] : []
  })
}

const number = (ident: string) => parseInt(ident, 10)
const side = (ident: string) => ident.slice(2)
const SIDE_BACK: Record<string, string> = { L: "R", R: "L", C: "C", "": "" }

/** "02L" → "20R". */
export function reciprocal(ident: string): string {
  return `${String(((number(ident) + 17) % 36) + 1).padStart(2, "0")}${SIDE_BACK[side(ident)] ?? ""}`
}

interface Pair {
  low: string
  high: string | null
  lengthFt: number | null
}

function pairsOf(ends: readonly ListedEnd[]): Pair[] {
  const by = new Map(ends.map((e) => [e.ident, e]))
  const out: Pair[] = []
  for (const e of by.values()) {
    const back = by.get(reciprocal(e.ident))
    if (back && number(back.ident) < number(e.ident)) continue
    out.push({ low: e.ident, high: back?.ident ?? null, lengthFt: e.lengthFt ?? back?.lengthFt ?? null })
  }
  return out
}

const magneticOf = (ident: string) => (number(ident) * 10) % 360
const unplaced = (ident: string): RunwayEndGeo => ({ ident, lat: null, lon: null, headingDeg: magneticOf(ident), approx: true })
const isEndPlaced = (r: RunwayGeo) => r.ends.some((e) => e && e.lat !== null)

/** The same strip under the listed name: each end renamed, the end nearest in number to it. */
function renamed(r: RunwayGeo, p: Pair): RunwayGeo {
  const [a, b] = r.ends
  const turn = (x: string, y: string) => Math.abs(((number(x) - number(y) + 54) % 36) - 18)
  const straight = turn(a.ident, p.low) <= 9
  const low = straight ? a : b
  const high = straight ? b : a
  const ends: RunwayGeo["ends"] = [
    low ? { ...low, ident: p.low } : unplaced(p.low),
    p.high ? (high ? { ...high, ident: p.high } : unplaced(p.high)) : null,
  ]
  return { ...r, id: p.high ? `${p.low}/${p.high}` : p.low, lengthFt: p.lengthFt ?? r.lengthFt, ends }
}

/**
 * The airport's runways: the listed ones, each on the strip OurAirports has
 * for it — by its name; else by its number alone where one side calls it
 * "02R" and the other "02"; else one number along, where a runway was
 * renumbered and the file has not followed. A listed runway with no strip is
 * kept without a position.
 *
 * A strip that is not on the list stays only if it is PLACED: a new runway
 * the list lacks is surveyed; one with no thresholds yet is one being built.
 * With nothing listed (the list is not in yet), the same goes for the
 * geometry: what is not placed is left out where the airport has others.
 */
export function settleRunways(
  geometry: readonly RunwayGeo[] | null | undefined,
  listed: readonly ListedEnd[] | null | undefined,
): RunwayGeo[] | null {
  const pairs = pairsOf(listed ?? [])
  if (!pairs.length) {
    const placed = (geometry ?? []).filter(isEndPlaced)
    return placed.length ? placed : geometry ? [...geometry] : null
  }
  const free = new Set(geometry ?? [])
  const strips = new Map<Pair, RunwayGeo>()
  const claim = (fits: (r: RunwayGeo, p: Pair) => boolean) => {
    for (const p of pairs) {
      if (strips.has(p)) continue
      const found = [...free].filter((r) => fits(r, p))
      if (found.length !== 1) continue
      strips.set(p, found[0])
      free.delete(found[0])
    }
  }
  const named = (r: RunwayGeo, ident: string) => r.ends.some((e) => e?.ident === ident)
  claim((r, p) => named(r, p.low) || (!!p.high && named(r, p.high)))
  claim((r, p) => r.ends.some((e) => e && number(e.ident) === number(p.low) && (!side(p.low) || !side(e.ident))))
  // Not where the old number is still in use: Xi'an's 05R became 06L, beside a new 06R.
  const inUse = new Set(pairs.map((p) => number(p.low)))
  claim((r, p) => r.ends.some((e) => e && !inUse.has(number(e.ident)) && side(e.ident) === side(p.low) && [1, 35].includes(Math.abs(number(e.ident) - number(p.low)))))
  const out = pairs.map((p): RunwayGeo => {
    const strip = strips.get(p)
    if (strip) return renamed(strip, p)
    return {
      id: p.high ? `${p.low}/${p.high}` : p.low,
      lengthFt: p.lengthFt,
      widthFt: null,
      surface: "",
      lighted: false,
      ends: [unplaced(p.low), p.high ? unplaced(p.high) : null],
    }
  })
  out.push(...[...free].filter(isEndPlaced))
  return out.sort((x, y) => (y.lengthFt ?? 0) - (x.lengthFt ?? 0) || x.id.localeCompare(y.id))
}
