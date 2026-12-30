/**
 * The frequency changes laid along the flight plan (the owner, Dec 2026: "we
 * already have the waypoint from flight plan, can we incorporate that so we can
 * record at which waypoints do we expect freq change and what freq. That can be
 * used for future same flights").
 *
 * The notes are the ROUTE's (`note:route:WSSS-ZGHA`, `frequencies`), as they
 * always were; what is new is that the PLAN places them: each named waypoint of
 * the nav log in the order it is flown, with its time from take-off and the FIR
 * it lies in, carrying the frequency kept for it. The first waypoint past each
 * FIR boundary is where a change is EXPECTED, so it is shown before anything is
 * recorded there. A note whose waypoint is not on today's plan (another route
 * was filed) is kept and listed after, never dropped. One written with no
 * waypoint goes by the ORDER the pilot wrote it in. Pure.
 */

import { firOfAirport } from "./firs"
import type { Briefing } from "./types"
import type { BriefingNoteRecord, FrequencyNote } from "@/types/entities/briefing.types"

export interface FrequencyPoint {
  /** "" for a frequency kept with no waypoint. */
  wp: string
  /** Minutes from take-off; null where the plan gives none. */
  elapsedMin: number | null
  /** The FIR it lies in, "" before the first boundary. */
  fir: string
  /** The first waypoint past a boundary: a change is expected here. */
  boundary: boolean
  freq: string
  /** The note itself, for a row that is no waypoint of the nav log. */
  note?: FrequencyNote
}

const key = (s: string) => s.trim().toUpperCase()
/** The FIR's own code: it is written "WSJC (SG)" and "VHHK (HK)" as well. */
const firOf = (s: string) => key(s).match(/\b[A-Z]{4}\b/)?.[0] ?? key(s)

export function frequencyPlan(b: Briefing, notes: readonly FrequencyNote[]): { points: FrequencyPoint[]; others: FrequencyNote[] } {
  const points: FrequencyPoint[] = []
  let fir = ""
  let crossed = false
  // Home clipped by a neighbour's corner between two waypoints: TR135 comes into
  // Singapore's FIR a minute before Jakarta's and is back in it at Changi, and
  // SANAT was Jakarta's: Singapore was nowhere on the page (29 Dec 2026).
  const home = firOfAirport(b.flight.arr)
  let through: string[] = []
  for (const p of b.navlog) {
    if (p.fir) {
      crossed = crossed || p.fir !== fir
      fir = p.fir
      through.push(fir)
      continue
    }
    if (through.length > 1 && through.includes(home)) fir = home
    through = []
    if (p.name === "TOC" || p.name === "TOD" || p.name === b.flight.arr) continue
    if (points.some((x) => x.wp === p.name)) continue
    points.push({ wp: p.name, elapsedMin: p.elapsedMin, fir, boundary: crossed, freq: "" })
    crossed = false
  }
  const others: FrequencyNote[] = []
  const kept = notes.filter((n) => n.freq.trim() || n.wp.trim())
  // Where each stands on the plan; past the end for the arrival, -1 for none.
  const at = kept.map((n) => (key(n.wp) === b.flight.arr ? points.length : n.wp.trim() ? points.findIndex((p) => p.wp === key(n.wp)) : -1))
  kept.forEach((n, i) => {
    const freq = n.freq.trim()
    if (!freq || !n.wp.trim() || at[i] === points.length) return
    const p = points[at[i]]
    if (!p) others.push(n)
    else if (!p.freq) p.freq = freq
    // Two for one waypoint: both said, in the order they were written.
    else if (p.freq !== freq) p.freq = `${p.freq} ${freq}`
  })
  // With no waypoint, a note is where it was written: after the one before it
  // and before the one after. Its FIR's boundary if that lies between (a note
  // from before the plan placed them), else a row of its own there. WSJC's
  // 133.8, first on the list and before ROBMO, was put at EGOLO, 0:20 out.
  const after = new Map<number, FrequencyPoint[]>()
  kept.forEach((n, i) => {
    const freq = n.freq.trim()
    if (!freq || (n.wp.trim() && at[i] !== points.length)) return
    const own = firOf(n.fir)
    const before = at.slice(0, i).findLast((x) => x >= 0) ?? -1
    const next = at.slice(i + 1).find((x) => x >= 0) ?? points.length
    const until = next > before ? next : points.length
    const enters = points.findIndex((p, k) => p.boundary && own !== "" && p.fir === own && k >= before && k < until)
    // Written first, in the FIR it leaves from: the one after take-off, whether
    // or not the route comes back into that FIR (Singapore's, by way of WMFC).
    const leaving = before < 0 && own !== "" && (own === firOfAirport(b.flight.dep) || own.slice(0, 2) === b.flight.dep.slice(0, 2))
    if (!n.wp.trim() && !leaving && enters >= 0 && !points[enters].freq) {
      points[enters].freq = freq
      return
    }
    const place = n.wp.trim() ? points.length : leaving ? -1 : Math.max(before, enters)
    after.set(place, [...(after.get(place) ?? []), { wp: key(n.wp), elapsedMin: null, fir: own || points[Math.min(place, points.length - 1)]?.fir || "", boundary: false, freq, note: n }])
  })
  const rows = [...(after.get(-1) ?? []), ...points.flatMap((p, i) => [p, ...(after.get(i) ?? [])]), ...(after.get(points.length) ?? [])]
  return { points: rows, others }
}

/**
 * The route's notes with one waypoint's frequency set, or taken off when it is
 * blank. Everything else is kept as it was written, other routes' waypoints
 * included; a new one goes in where the plan flies it. `point.freq` is what the
 * row showed: one kept with no waypoint that was shown there goes with it, and
 * no other does.
 */
export function withFrequency(notes: readonly FrequencyNote[], point: Pick<FrequencyPoint, "wp" | "fir"> & { freq?: string }, freq: string, order: readonly string[]): FrequencyNote[] {
  const wp = key(point.wp)
  const value = freq.trim().toUpperCase()
  const rest = notes.filter((n) => key(n.wp) !== wp && !(!n.wp.trim() && !!point.freq && firOf(n.fir) === firOf(point.fir) && n.freq.trim() === point.freq) && (n.freq.trim() || n.wp.trim()))
  if (!value) return rest
  const rank = (n: FrequencyNote) => order.indexOf(key(n.wp))
  const mine = order.indexOf(wp)
  let i = rest.length
  if (mine >= 0) {
    const after = rest.findIndex((n) => rank(n) > mine)
    if (after >= 0) i = after
  }
  return [...rest.slice(0, i), { fir: point.fir, wp, freq: value }, ...rest.slice(i)]
}

/** The one after take-off, in the FIR it leaves from: no waypoint, and written FIRST, which is what places it there. */
export function withFirstContact(notes: readonly FrequencyNote[], fir: string, freq: string): FrequencyNote[] {
  const value = freq.trim().toUpperCase()
  return value ? [{ fir, wp: "", freq: value }, ...notes] : [...notes]
}

/** Who is called first: on the way up, not the first frequency on the plan (out of VVTS that was ESPOB's, 39 minutes on). */
export const firstContact = (points: readonly FrequencyPoint[]): FrequencyPoint | undefined => points.find((p) => p.freq && (p.elapsedMin ?? 0) <= FIRST_CONTACT_MIN)
const FIRST_CONTACT_MIN = 15

/**
 * The call after take-off off the pilot's other routes out of the SAME airport:
 * Changi's 120.3 was on two of them and TR982's row was blank (30 Dec 2026). The
 * one most of them have, else the newest; offered, never filled in.
 */
export function firstContactElsewhere(notes: readonly Pick<BriefingNoteRecord, "ref" | "frequencies" | "updatedAt" | "createdAt">[], route: string, fir: string): { route: string; freq: string } | null {
  const dep = route.split("-")[0]
  const found = notes.flatMap((n) => {
    const f = n.ref !== route && n.ref.split("-")[0] === dep ? n.frequencies.find((x) => x.wp.trim() || x.freq.trim()) : undefined
    return f && !f.wp.trim() && firOf(f.fir) === firOf(fir) ? [{ route: n.ref, freq: f.freq.trim(), at: n.updatedAt ?? n.createdAt ?? 0 }] : []
  })
  const times = (freq: string) => found.filter((x) => x.freq === freq).length
  const best = found.sort((a, b) => times(b.freq) - times(a.freq) || b.at - a.at)[0]
  return best ? { route: best.route, freq: best.freq } : null
}

/** 1 where the other route is flown the same way as this one, -1 the other way, 0 where its ends do not say. */
function sameWay(route: string, other: string): 1 | -1 | 0 {
  const [dep, arr] = route.split("-")
  const [otherDep, otherArr] = other.split("-")
  if (dep === otherDep || arr === otherArr) return 1
  return dep === otherArr || arr === otherDep ? -1 : 0
}

/**
 * The frequency for this waypoint off ANOTHER route's notes: HOSBA's 134.4 was
 * on WSSS–WADD and blank on two other routes over it. The newest, one flown the
 * same way first; offered, never filled in.
 *
 * A frequency is the one of the sector flown INTO at its waypoint. So on a route
 * flown the OTHER way the waypoint's own is the sector being left, and the one
 * wanted is what was written BEFORE it: up to Xi'an 125.75 at SAGAG and 124.55
 * at SGM, so home again SGM is 125.75. One written with no waypoint is a
 * departure's, and says nothing of the way in.
 */
export function frequencyElsewhere(
  notes: readonly Pick<BriefingNoteRecord, "ref" | "frequencies" | "updatedAt" | "createdAt">[],
  route: string,
  point: Pick<FrequencyPoint, "wp" | "fir">,
): { route: string; freq: string } | null {
  if (!point.fir) return null
  const into = (f: FrequencyNote | undefined) => (f && f.freq.trim() && firOf(f.fir) === firOf(point.fir) ? f.freq.trim() : undefined)
  const found = notes
    .filter((n) => n.ref !== route)
    .map((n) => {
      const way = sameWay(route, n.ref)
      const list = n.frequencies.filter((f) => f.wp.trim() || f.freq.trim())
      const at = list.findIndex((f) => key(f.wp) === key(point.wp))
      const before = way < 0 && at > 0 && list[at - 1].wp.trim() ? list[at - 1] : undefined
      // What was added to it ("(ALT IN METRIC)") was said of the way it was flown.
      const freq = way > 0 ? list.map((f) => (key(f.wp) === key(point.wp) ? into(f) : undefined)).find(Boolean) : into(before)?.match(/^[\d.]+/)?.[0]
      return { route: n.ref, way, at: n.updatedAt ?? n.createdAt ?? 0, freq }
    })
    .filter((n): n is typeof n & { freq: string } => !!n.freq)
    .sort((a, b) => b.way - a.way || b.at - a.at)[0]
  return found ? { route: found.route, freq: found.freq } : null
}
