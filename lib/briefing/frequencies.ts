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
 * was filed) is kept and listed after, never dropped. Pure.
 */

import type { Briefing } from "./types"
import type { BriefingNoteRecord, FrequencyNote } from "@/types/entities/briefing.types"

export interface FrequencyPoint {
  wp: string
  /** Minutes from take-off. */
  elapsedMin: number
  /** The FIR it lies in, "" before the first boundary. */
  fir: string
  /** The first waypoint past a boundary: a change is expected here. */
  boundary: boolean
  freq: string
}

const key = (s: string) => s.trim().toUpperCase()

export function frequencyPlan(b: Briefing, notes: readonly FrequencyNote[]): { points: FrequencyPoint[]; others: FrequencyNote[] } {
  const points: FrequencyPoint[] = []
  let fir = ""
  let crossed = false
  for (const p of b.navlog) {
    if (p.fir) {
      crossed = crossed || p.fir !== fir
      fir = p.fir
      continue
    }
    if (p.name === "TOC" || p.name === "TOD" || p.name === b.flight.arr) continue
    if (points.some((x) => x.wp === p.name)) continue
    points.push({ wp: p.name, elapsedMin: p.elapsedMin, fir, boundary: crossed, freq: "" })
    crossed = false
  }
  const others: FrequencyNote[] = []
  for (const n of notes) {
    if (!n.freq.trim() && !n.wp.trim()) continue
    // A note from before the plan placed them can name a FIR alone: its boundary.
    const at = n.wp.trim() ? points.find((p) => p.wp === key(n.wp)) : points.find((p) => p.boundary && p.fir === key(n.fir) && !p.freq)
    if (!at) {
      if (n.freq.trim()) others.push(n)
    } else if (!at.freq) at.freq = n.freq.trim()
    // Two for one waypoint: both said, in the order they were written.
    else if (n.freq.trim() && at.freq !== n.freq.trim()) at.freq = `${at.freq} ${n.freq.trim()}`
  }
  return { points, others }
}

/**
 * The route's notes with one waypoint's frequency set, or taken off when it is
 * blank. Everything else is kept as it was written, other routes' waypoints
 * included; a new one goes in where the plan flies it.
 */
export function withFrequency(notes: readonly FrequencyNote[], point: Pick<FrequencyPoint, "wp" | "fir">, freq: string, order: readonly string[]): FrequencyNote[] {
  const wp = key(point.wp)
  const value = freq.trim().toUpperCase()
  const rest = notes.filter((n) => key(n.wp) !== wp && !(!n.wp.trim() && key(n.fir) === key(point.fir)) && (n.freq.trim() || n.wp.trim()))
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

/**
 * A frequency kept at this waypoint for ANOTHER route that crosses it into the
 * same FIR: HOSBA's 134.4 was on WSSS–WADD and blank on two other routes over
 * it. The newest; offered, never filled in.
 */
export function frequencyElsewhere(
  notes: readonly Pick<BriefingNoteRecord, "ref" | "frequencies" | "updatedAt" | "createdAt">[],
  route: string,
  point: Pick<FrequencyPoint, "wp" | "fir">,
): { route: string; freq: string } | null {
  if (!point.fir) return null
  const found = notes
    .filter((n) => n.ref !== route)
    .map((n) => ({ route: n.ref, at: n.updatedAt ?? n.createdAt ?? 0, freq: n.frequencies.find((f) => key(f.wp) === key(point.wp) && key(f.fir) === key(point.fir) && f.freq.trim())?.freq.trim() }))
    .filter((n): n is typeof n & { freq: string } => !!n.freq)
    .sort((a, b) => b.at - a.at)[0]
  return found ? { route: found.route, freq: found.freq } : null
}
