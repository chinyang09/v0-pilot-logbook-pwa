/**
 * The OPTIFLIGHT page of the package: the climb speeds worked out for this
 * flight's take-off weight. What is keyed, what is done at each level on the
 * way up, and the weight past which none of it is to be used — against the
 * TOW as it stands now, the pilot's own block and ZFW in it. The wording is
 * the page's own. Pure.
 */

import type { Briefing } from "./types"

export interface OptiClimbPlan {
  /** Keyed in the FMS VERT REV page during preparation. */
  vertRev: string
  /** On the way up, in order. */
  climb: { at: string; what: string }[]
  maxTowKg: number | null
  /** The TOW it stands at now is over that: FMS speeds. */
  over: boolean
  topFl: number | null
}

const fl = (n: number) => `FL${String(n).padStart(3, "0")}`

export function optiClimbPlan(b: Briefing, towKg: number | null): OptiClimbPlan | null {
  const o = b.optiClimb
  const [first, ...rest] = o?.steps ?? []
  if (!o || !first) return null
  const climb: OptiClimbPlan["climb"] = []
  let from = first.fl
  for (const s of rest) {
    climb.push({ at: fl(from), what: `Select IAS ${s.ias} on the FCU` })
    from = s.fl
  }
  climb.push({ at: fl(o.topFl ?? from), what: "SPD/MACH, then CRZ Mach on the FCU" })
  return { vertRev: `IAS ${first.ias} / ${fl(first.fl)}`, climb, maxTowKg: o.maxTowKg, over: o.maxTowKg !== null && towKg !== null && towKg > o.maxTowKg, topFl: o.topFl }
}
