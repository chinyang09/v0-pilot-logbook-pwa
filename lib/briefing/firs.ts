/**
 * The FIRs a flight goes through. The nav log names one only where the flight
 * ENTERS it, so the FIR it departs in is on no line of the plan — on TR125,
 * out of Changsha, that is the first 57 minutes. It is the aerodrome's own
 * region's (`firOfAirport`), and what the package itself carries for that
 * region: its area NOTAMs and SIGMETs. Pure.
 */

import type { Briefing } from "./types"

/**
 * Regions with one FIR over their aerodromes. Checked against the packages
 * held: each names the FIR it ARRIVES in, and all 20 legs into or out of these
 * agree. Where a region has two (Vietnam), only the aerodromes known. India's
 * VO is Chennai's throughout. Yogyakarta's new airport is WA by its code and
 * Jakarta's by where it is: the two FIRs' SIGMETs are cut along E110°23', and
 * it stands at E110°03'.
 */
const REGION_FIR: Record<string, string> = {
  WS: "WSJC", WM: "WMFC", WB: "WBFC", WI: "WIIF", WA: "WAAF", VT: "VTBB", VD: "VDPF", VL: "VLVT", VY: "VYYF", VH: "VHHK", VM: "VHHK", RP: "RPHI", VO: "VOMF", RC: "RCAA",
  RK: "RKRR", RJ: "RJJJ", RO: "RJJJ", ZB: "ZBPE", ZG: "ZGZU", ZH: "ZHWH", ZJ: "ZJSA", ZL: "ZLHW", ZP: "ZPKM", ZS: "ZSHA", ZU: "ZPKM", ZY: "ZYSH",
}
const AIRPORT_FIR: Record<string, string> = { VVTS: "VVHM", VVDN: "VVHM", VVPQ: "VVHM", VVCR: "VVHM", VVCT: "VVHM", VVNB: "VVHN", WAHI: "WIIF" }

export const firOfAirport = (icao: string): string => AIRPORT_FIR[icao] ?? REGION_FIR[icao.slice(0, 2)] ?? ""

export function firsOf(b: Briefing): Set<string> {
  const firs = new Set(b.navlog.map((p) => p.fir).filter((f): f is string => !!f))
  const region = b.flight.dep.slice(0, 2)
  if (region.length < 2) return firs
  const own = firOfAirport(b.flight.dep)
  if (own) firs.add(own)
  const named = [...b.notams.items.filter((n) => n.category === "").map((n) => n.location), ...(b.sigmets ?? []).map((s) => s.fir)]
  for (const f of named) if (f.length === 4 && f !== b.flight.dep && f.startsWith(region)) firs.add(f)
  return firs
}

/** FIRs by the name a pilot says; the code stands alone for one not here. */
const FIR_NAMES: Record<string, string> = {
  WSJC: "Singapore", WMFC: "Kuala Lumpur", WBFC: "Kota Kinabalu", WIIF: "Jakarta", WAAF: "Ujung Pandang", VTBB: "Bangkok", VDPF: "Phnom Penh", VLVT: "Vientiane",
  VVHM: "Ho Chi Minh", VVHN: "Hanoi", VYYF: "Yangon", RPHI: "Manila", ZJSA: "Sanya", VHHK: "Hong Kong", ZGZU: "Guangzhou", ZHWH: "Wuhan", ZSHA: "Shanghai", ZPKM: "Kunming",
  ZBPE: "Beijing", ZLHW: "Lanzhou", ZYSH: "Shenyang", RCAA: "Taipei", RKRR: "Incheon", RJJJ: "Fukuoka", VOMF: "Chennai", VECF: "Kolkata", VABF: "Mumbai", VIDF: "Delhi",
  VCCF: "Colombo", VRMF: "Male", VGFR: "Dhaka", VNSM: "Kathmandu", YBBB: "Brisbane", YMMM: "Melbourne",
}
export const firName = (fir: string): string => FIR_NAMES[fir] ?? ""
