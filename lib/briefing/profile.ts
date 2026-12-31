/**
 * The flight as a PICTURE: the level it is at from take-off to landing, the
 * FIRs it goes through, and at each point of the nav log its time, level and
 * fuel. The OFP gives a level only in the cruise ("CLB", "DSC" elsewhere), so
 * the climb and descent are drawn straight between what is known, and a point
 * on them says "Climb" or "Descent", never a level it was not given. Pure.
 */

import { firOfAirport, firsOf } from "./firs"
import type { FrequencyPoint } from "./frequencies"
import type { Briefing, NavPoint } from "./types"

export interface ProfilePoint {
  name: string
  /** Minutes from take-off. */
  min: number
  /** Where it is drawn, FL. */
  fl: number
  /** What the OFP says: a level, or which way it is going. */
  level: number | "Climb" | "Descent" | "Ground"
  fuelKg: number | null
}

export interface ProfileFir {
  fir: string
  from: number
  to: number
}

export interface FlightProfile {
  points: ProfilePoint[]
  /** What is drawn: every height known, a step its own few minutes. */
  line: { min: number; fl: number }[]
  firs: ProfileFir[]
  /** Every cruise level, the stretch it is held for, and the waypoint it is taken up AT ("" for the first, reached at the top of climb). */
  cruise: { fl: number; at: string; from: number; to: number; /** Where the plan files metres (China): the level as it is cleared. */ metres: number | null }[]
  /** Take-off to landing, minutes. */
  total: number
  topFl: number
}

/** Minutes a step climb takes, a thousand feet. */
const STEP_MIN_PER_1000 = 2

/**
 * The nav log with the levels it has none for. A brief read before 28 Dec 2026
 * has a blank at every point whose MSA is 10,000 ft or more (`readNavlog`), and
 * a step over high ground went with it: it is the level the route FILES there,
 * else the one held before. Only in the cruise; a level that is printed stands.
 */
export function withCruiseLevels(b: Briefing): NavPoint[] {
  const log = b.navlog
  const isLevel = (p: NavPoint) => /^\d{2,3}$/.test(p.level)
  const toc = log.findIndex((p) => p.name === "TOC")
  const first = log.findIndex((p, i) => i > toc && !p.fir && isLevel(p))
  const last = log.findLastIndex((p) => !p.fir && isLevel(p))
  if (first < 0 || !log.some((p, i) => i > first && i < last && !p.level)) return log
  const steps = (b.route.levels ?? []).map((l) => ({ fl: l.fl, from: l.at ? log.findIndex((p) => p.name === l.at) : -1 })).filter((l, i) => i === 0 || l.from >= 0)
  let held = log[first].level
  return log.map((p, i) => {
    if (i < first || i > last) return p
    if (p.level) {
      if (isLevel(p)) held = p.level
      return p
    }
    // Reached AT a point, so taken up at the one before it: the step filed at this point is not this point's.
    const filed = steps.findLast((l) => l.from < i)
    if (filed) held = String(filed.fl)
    return { ...p, level: held }
  })
}

export function flightProfile(b: Briefing): FlightProfile | null {
  const log = withCruiseLevels(b)
  const last = log[log.length - 1]
  if (!last || last.elapsedMin < 10) return null
  const total = last.elapsedMin
  const named = log.filter((p) => !p.fir)
  const isLevel = (p: (typeof named)[number]) => /^\d{2,3}$/.test(p.level)
  // The cruise begins at the top of climb: a level before it is one the climb is held to on the way ("VANBU 090").
  const toc = named.findIndex((p) => p.name === "TOC")
  const first = named.findIndex((p, i) => i > toc && isLevel(p))
  if (first < 0) return null
  const lastCruise = named.findLastIndex(isLevel)
  // Known heights, by time: the ground at each end, the cruise where it is given, the top of climb and descent at the levels beside them.
  const known: { min: number; fl: number }[] = [{ min: 0, fl: 0 }]
  const heightOf = (p: (typeof named)[number], i: number): number | null =>
    isLevel(p) ? Number(p.level) : p.name === "TOC" ? Number(named[first].level) : p.name === "TOD" ? Number(named[lastCruise].level) : i === named.length - 1 ? 0 : null
  named.forEach((p, i) => {
    const fl = heightOf(p, i)
    if (fl === null || p.elapsedMin <= 0) return
    // A step in the cruise is taken up at the point before and is a few minutes' climb, not the
    // whole leg: TR537's thousand feet at ESPOB was drawn as thirty-nine minutes of climbing.
    const prev = known[known.length - 1]
    if (i > first && isLevel(p) && fl !== prev.fl) {
      const done = prev.min + (Math.abs(fl - prev.fl) / 10) * STEP_MIN_PER_1000
      if (done < p.elapsedMin) known.push({ min: done, fl })
    }
    known.push({ min: p.elapsedMin, fl })
  })
  const at = (min: number): number => {
    const k = known.findIndex((x) => x.min >= min)
    if (k < 0) return 0
    if (k === 0 || known[k].min === min) return known[k].fl
    const a = known[k - 1]
    return a.fl + ((known[k].fl - a.fl) * (min - a.min)) / (known[k].min - a.min)
  }
  const points: ProfilePoint[] = [{ name: b.flight.dep, min: 0, fl: 0, level: "Ground", fuelKg: b.fuel.inTanks.kg === null ? null : b.fuel.inTanks.kg - (b.fuel.taxi.kg ?? 0) }]
  named.forEach((p, i) => {
    if (p.elapsedMin <= 0) return
    const fl = heightOf(p, i)
    const end = i === named.length - 1
    points.push({ name: p.name, min: p.elapsedMin, fl: at(p.elapsedMin), level: end ? "Ground" : (fl ?? (p.level === "DSC" ? "Descent" : "Climb")), fuelKg: p.fuelRemainingKg })
  })

  const crossings = log.filter((p) => !!p.fir)
  const own = firsOf(b)
  for (const c of crossings) own.delete(c.fir!)
  // The FIR it leaves from is on no line of the plan.
  const leaving = firOfAirport(b.flight.dep) || (own.size === 1 ? [...own][0] : "")
  const firs: ProfileFir[] = []
  const put = (fir: string, from: number, to: number) => {
    if (to <= from) return
    const prev = firs[firs.length - 1]
    if (prev?.fir === fir) prev.to = to
    else firs.push({ fir, from, to })
  }
  put(leaving, 0, crossings[0]?.elapsedMin ?? total)
  crossings.forEach((c, i) => put(c.fir!, c.elapsedMin, crossings[i + 1]?.elapsedMin ?? total))

  const cruise: FlightProfile["cruise"] = []
  const from = toc >= 0 ? named[toc].elapsedMin : named[first].elapsedMin
  const metres = filedMetres(b.route.atc)
  // The nav log gives the level a point is REACHED at, so a new one was taken up at the point before
  // it: TR125 files NNX/S0980 and prints 311 at NNX, 321 at WYN. Read off the point it is first
  // printed at, every step was one waypoint late, thirteen minutes of it on TR124.
  let held: ProfilePoint | null = null
  for (const p of points) {
    if (typeof p.level !== "number" || p.min < from) continue
    const prev = cruise[cruise.length - 1]
    if (prev?.fl === p.level) prev.to = p.min
    else {
      const at = prev && held ? held.name : ""
      cruise.push({ fl: p.level, at, from: prev && held ? held.min : p.min, to: p.min, metres: metres.get(at) ?? null })
    }
    held = p
  }
  return { points, line: known, firs, cruise, total, topFl: Math.max(...known.map((k) => k.fl)) }
}

/** A step this deep on the way to the top of descent is the descent begun, not a change of level (hundreds of feet). */
const DESCENT_STEP_FL = 40
const DESCENT_WITHIN_MIN = 40

/**
 * Where the way down begins. The plan's own top of descent, unless it files the
 * last of the cruise as steps down to it: into Hong Kong TR982 leaves FL340 at
 * SUKER for FL260 and FL170, and its "TOD" is seventeen minutes later at 17,000
 * ft, which is no time to be setting up the approach (30 Dec 2026).
 */
export function topOfDescent(b: Briefing, p: FlightProfile | null): { min: number; toGoNm: number | null; at: string } | null {
  const tod = b.navlog.find((x) => x.name === "TOD")
  if (!tod) return null
  const steps = p?.cruise ?? []
  let i = steps.length
  while (i > 1 && steps[i - 2].fl - steps[i - 1].fl >= DESCENT_STEP_FL) i--
  const first = steps[i]
  const at = first?.at ? b.navlog.find((x) => x.name === first.at) : undefined
  // Held low for an hour is a level, not the way down.
  return at && tod.elapsedMin - first.from <= DESCENT_WITHIN_MIN ? { min: first.from, toGoNm: at.toGoNm, at: first.at } : { min: tod.elapsedMin, toGoNm: tod.toGoNm, at: "" }
}

/** The cruise's own changes of level, for STEP ALTS: the levels filed on the way down (SUKER FL260, CYBER FL170 into Hong Kong) are the descent's. */
export function cruiseSteps(b: Briefing, p: FlightProfile | null): FlightProfile["cruise"] {
  const down = topOfDescent(b, p)
  return (p?.cruise ?? []).filter((c) => c.at && (!down || c.from < down.min))
}

/**
 * The levels the plan files in METRES, by the waypoint each is taken up at (""
 * for the first): "K0828S0750 … NNX/K0848S0980" is 7,500 m, then 9,800 m at
 * NNX. As filed, never converted.
 */
export function filedMetres(atc: string): Map<string, number> {
  const out = new Map<string, number>()
  const first = atc.match(/^\s*[KNM]\d{3,4}S(\d{4})\b/)
  if (first) out.set("", Number(first[1]) * 10)
  for (const m of atc.matchAll(/\b([A-Z0-9]{2,7})\/[KNM]\d{3,4}S(\d{4})\b/g)) out.set(m[1], Number(m[2]) * 10)
  return out
}

/** The level held at a minute of the flight, in metres where it is filed so. */
export const metresAt = (p: FlightProfile, min: number): number | null => p.cruise.findLast((c) => c.from < min || (c.at === "" && c.from <= min))?.metres ?? null

export const metresText = (m: number): string => `${m.toLocaleString("en-US")} m`

/** Who the flight is talking to by the pilot's own notes, from which minute. */
export function contactsOf(points: readonly FrequencyPoint[]): { min: number; freq: string }[] {
  let min = 0
  return points.flatMap((p) => {
    if (p.elapsedMin !== null) min = p.elapsedMin
    return p.freq ? [{ min, freq: p.freq }] : []
  })
}

/** FIRs by the name a pilot says; the code stands alone for one not here. */
const FIR_NAMES: Record<string, string> = {
  WSJC: "Singapore", WMFC: "Kuala Lumpur", WBFC: "Kota Kinabalu", WIIF: "Jakarta", WAAF: "Ujung Pandang", VTBB: "Bangkok", VDPF: "Phnom Penh", VLVT: "Vientiane",
  VVHM: "Ho Chi Minh", VVHN: "Hanoi", VYYF: "Yangon", RPHI: "Manila", ZJSA: "Sanya", VHHK: "Hong Kong", ZGZU: "Guangzhou", ZHWH: "Wuhan", ZSHA: "Shanghai", ZPKM: "Kunming",
  ZBPE: "Beijing", ZLHW: "Lanzhou", ZYSH: "Shenyang", RCAA: "Taipei", RKRR: "Incheon", RJJJ: "Fukuoka", VOMF: "Chennai", VECF: "Kolkata", VABF: "Mumbai", VIDF: "Delhi",
  VCCF: "Colombo", VRMF: "Male", VGFR: "Dhaka", VNSM: "Kathmandu", YBBB: "Brisbane", YMMM: "Melbourne",
}
export const firName = (fir: string): string => FIR_NAMES[fir] ?? ""
