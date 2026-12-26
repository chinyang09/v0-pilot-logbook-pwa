/**
 * The flight as a PICTURE: the level it is at from take-off to landing, the
 * FIRs it goes through, and at each point of the nav log its time, level and
 * fuel. The OFP gives a level only in the cruise ("CLB", "DSC" elsewhere), so
 * the climb and descent are drawn straight between what is known, and a point
 * on them says "Climb" or "Descent", never a level it was not given. Pure.
 */

import { firsOf } from "./firs"
import type { FrequencyPoint } from "./frequencies"
import type { Briefing } from "./types"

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
  firs: ProfileFir[]
  /** Every cruise level and the stretch it is held for. */
  cruise: { fl: number; from: number; to: number }[]
  /** Take-off to landing, minutes. */
  total: number
  topFl: number
}

export function flightProfile(b: Briefing): FlightProfile | null {
  const log = b.navlog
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
    if (fl !== null && p.elapsedMin > 0) known.push({ min: p.elapsedMin, fl })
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
  // The FIR it leaves from is on no line of the plan: named only where the package leaves no doubt.
  // Singapore's own fields are in Singapore's.
  const leaving = b.flight.dep.startsWith("WS") ? "WSJC" : own.size === 1 ? [...own][0] : ""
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
  for (const p of points) {
    if (typeof p.level !== "number" || p.min < from) continue
    const prev = cruise[cruise.length - 1]
    if (prev?.fl === p.level) prev.to = p.min
    else cruise.push({ fl: p.level, from: p.min, to: p.min })
  }
  return { points, firs, cruise, total, topFl: Math.max(...known.map((k) => k.fl)) }
}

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
