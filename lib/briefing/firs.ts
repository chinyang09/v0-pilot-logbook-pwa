/**
 * The FIRs a flight goes through. The nav log names one only where the flight
 * ENTERS it, so the FIR it departs in is on no line of the plan — on TR125,
 * out of Changsha, that is the first 57 minutes. It is taken from what the
 * package itself carries for the departure's own region ("ZGHA" → "ZGZU"):
 * the area NOTAMs and the SIGMETs name it. Pure.
 */

import type { Briefing } from "./types"

export function firsOf(b: Briefing): Set<string> {
  const firs = new Set(b.navlog.map((p) => p.fir).filter((f): f is string => !!f))
  const region = b.flight.dep.slice(0, 2)
  if (region.length < 2) return firs
  const named = [...b.notams.items.filter((n) => n.category === "").map((n) => n.location), ...(b.sigmets ?? []).map((s) => s.fir)]
  for (const f of named) if (f.length === 4 && f !== b.flight.dep && f.startsWith(region)) firs.add(f)
  return firs
}
