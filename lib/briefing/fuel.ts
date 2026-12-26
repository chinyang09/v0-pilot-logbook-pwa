/**
 * The fuel as a DECISION, not a table (the owner, Dec 2026: "how much fuel. Is
 * it sufficiently catered by the brief. Need to consider weather and NOTAMs").
 *
 * EXTRA is what the MCDU's INIT B works out, and it is rarely zero:
 *
 *   EXTRA = BLOCK − (TAXI + TRIP + RTE RSV + ALTN + FINAL)
 *
 * — checked on the owner's photo of the page (10.8 − 0.2 − 3.8 − 0.2 − 1.3 −
 * 1.3 = 4.0). The OFP's own "EXTRA FUEL" line is only what the CAPTAIN adds
 * (dots until then), so what the dispatcher added — "ADDITIONAL FUEL", the "60
 * MIN TOPUP" — was shown as 0.0 where the aeroplane shows it as EXTRA.
 *
 * EXTRA's TIME is that fuel at the holding rate the final reserve is planned
 * at (its kilograms over its 30 minutes): 4.0 at 1.3 per half hour is 1:32
 * against the photo's 0131 — the FMS holds the unrounded figures, so the last
 * minute can differ.
 *
 * `fuelPlan` works it out for the OFP's block, or for the block and ZFW the
 * pilot has decided on (a heavier aeroplane burns the OFP's own "BURN ADD per
 * 1000KG" more). Pure.
 */

import type { Briefing } from "./types"

/** What the pilot decided for this flight; null = as the OFP plans. */
export interface FuelChoice {
  blockKg: number | null
  zfwKg: number | null
}

export interface FuelPlan {
  blockKg: number | null
  zfwKg: number | null
  tripKg: number | null
  towKg: number | null
  lwKg: number | null
  extraKg: number | null
  /** EXTRA as holding time, minutes; negative when the block is short. */
  extraMin: number | null
  /** Holding burn, kg a minute, at the final reserve's rate. */
  holdKgPerMin: number | null
  /** Kilograms still to spare under the tightest limit, and which limit it is. */
  spareKg: number | null
  spareLimit: string
  /** The pilot's own block or ZFW is in it. */
  chosen: boolean
}

export const minutesOf = (t: string | null | undefined): number | null => {
  const m = t?.match(/^(\d{1,2}):(\d{2})$/)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** 92 → "1:32"; a shortfall keeps its sign. */
export const spanText = (min: number): string => {
  const a = Math.abs(min)
  return `${min < 0 ? "-" : ""}${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`
}

export function fuelPlan(b: Briefing, choice: FuelChoice = { blockKg: null, zfwKg: null }): FuelPlan {
  const f = b.fuel
  const plannedBlock = f.inTanks.kg
  const plannedZfw = b.weights.zfw.planned
  const blockKg = choice.blockKg ?? plannedBlock
  const zfwKg = choice.zfwKg ?? plannedZfw
  const taxi = f.taxi.kg ?? 0
  // Heavier than the OFP planned: its own "BURN ADD" per tonne, for payload and fuel alike.
  const heavier = (blockKg !== null && plannedBlock !== null ? blockKg - plannedBlock : 0) + (zfwKg !== null && plannedZfw !== null ? zfwKg - plannedZfw : 0)
  const tripKg = f.trip.kg === null ? null : f.trip.kg + Math.round((heavier / 1000) * (f.burnPerTonneZfw ?? 0))
  const known = blockKg !== null && tripKg !== null && f.contingency.kg !== null && f.alternate.kg !== null && f.finalReserve.kg !== null
  const extraKg = known ? blockKg! - taxi - tripKg! - f.contingency.kg! - f.alternate.kg! - f.finalReserve.kg! : null
  const finalMin = minutesOf(f.finalReserve.time) || 30
  const holdKgPerMin = f.finalReserve.kg ? f.finalReserve.kg / finalMin : null
  // Down, never up: time in hand is not to be overstated.
  const extraMin = extraKg !== null && holdKgPerMin ? Math.trunc(extraKg / holdKgPerMin) : null
  const towKg = blockKg !== null && zfwKg !== null ? zfwKg + blockKg - taxi : null
  const lwKg = towKg !== null && tripKg !== null ? towKg - tripKg : null

  const limits: { name: string; kg: number }[] = []
  const under = (name: string, max: number | null | undefined, now: number | null) => {
    if (max !== null && max !== undefined && now !== null) limits.push({ name, kg: max - now })
  }
  under("Max TOW", b.weights.tow.max, towKg)
  under("RTOW", b.rtow?.rtowKg, towKg)
  under("Max LW", b.weights.lw.max, lwKg)
  // The OFP's MAX FUEL AVAIL is without what it has added itself (tankering,
  // company policy): on every package its EXCESS is that much more. Read bare, a
  // tankering flight was thousands of kilograms "over tanks".
  const avail = b.rtow?.maxFuelAvailKg ?? null
  under("Tanks", avail === null ? null : avail + (f.additional.kg ?? 0), blockKg)
  limits.sort((x, y) => x.kg - y.kg)
  return {
    blockKg,
    zfwKg,
    tripKg,
    towKg,
    lwKg,
    extraKg,
    extraMin,
    holdKgPerMin,
    spareKg: limits[0]?.kg ?? null,
    spareLimit: limits[0]?.name ?? "",
    chosen: choice.blockKg !== null || choice.zfwKg !== null,
  }
}

/** Something this flight's weather, NOTAMs or route asks of the fuel. */
export interface FuelReason {
  /** Where it is about ("WSSS"), or "Route". */
  about: string
  text: string
  /** Kilograms over the block as it stands that would answer it, where that is a sum and not a judgement. */
  moreKg?: number
  /** What that sum reaches: the alternate that can be used. */
  reach?: string
  severity: "stop" | "caution"
}

export interface AlternateState {
  icao: string
  /** Its forecast is below its minima, or its runway is closed, over the time it could be needed. */
  unusable: string | null
  /** Thunderstorms, low visibility… over that time. */
  caution: string | null
}

/**
 * What the weather and the NOTAMs ask of the fuel. It never says "enough" as
 * a verdict on the law — it says what the block holds against what was found:
 * storms at the destination against the minutes of holding in hand, a planned
 * alternate that cannot be used against what the next one on the OFP takes.
 */
export function fuelReasons(
  b: Briefing,
  plan: FuelPlan,
  found: {
    /** The destination's forecast over the arrival, in the TAF's words, when it could hold the flight. */
    destination: { text: string; belowMinima: boolean } | null
    alternates: readonly AlternateState[]
    /** NOTAMs, SIGMETs that cost fuel, already in words. */
    others: readonly { about: string; text: string; severity: "stop" | "caution" }[]
  },
): FuelReason[] {
  const out: FuelReason[] = []
  const first = b.alternates[0]?.icao ?? ""
  if (found.destination) {
    const hold = plan.extraMin === null ? "" : ` Extra holds ${spanText(plan.extraMin)} before going to ${first || "the alternate"}.`
    out.push({ about: b.flight.arr, text: `${found.destination.text} at arrival.${hold}`, severity: found.destination.belowMinima ? "stop" : "caution" })
  }
  const state = (icao: string) => found.alternates.find((a) => a.icao === icao)
  const planned = state(first)
  if (planned?.unusable) {
    const next = b.alternates.slice(1).find((a) => !state(a.icao)?.unusable && a.fuelKg !== null)
    const needs = next && b.fuel.alternate.kg !== null ? next.fuelKg! - b.fuel.alternate.kg : null
    const more = needs === null ? null : Math.max(0, needs - Math.max(0, plan.extraKg ?? 0))
    out.push({
      about: first,
      text: next
        ? `${planned.unusable}. ${next.icao} takes ${needs! > 0 ? `${needs!.toLocaleString("en-GB")}kg more` : "no more"}${needs! > 0 && more === 0 ? ", inside the extra" : ""}.`
        : `${planned.unusable}, and no other alternate on the OFP is clear.`,
      moreKg: more || undefined,
      reach: next?.icao,
      // Another alternate the block already reaches is a change of plan, not a shortfall.
      severity: next && more === 0 ? "caution" : "stop",
    })
  } else if (planned?.caution) {
    out.push({ about: first, text: `${planned.caution} over the time the alternate could be needed.`, severity: "caution" })
  }
  for (const o of found.others) out.push(o)
  // Short of the plan's own reserves comes before anything else.
  if (plan.extraKg !== null && plan.extraKg < 0) {
    out.unshift({ about: "Block", text: `${Math.abs(plan.extraKg).toLocaleString("en-GB")}kg short of the OFP's reserves.`, moreKg: -plan.extraKg, severity: "stop" })
  }
  return out
}

export interface FuelVerdict {
  /** "Covers WSAP with 0:09 of holding". */
  text: string
  /** False when something found asks for more than the block, or leaves no alternate. */
  covered: boolean
}

/**
 * The answer in one line: what the block does for this flight once the
 * alternate it can really use is taken into account. A statement of what it
 * reaches, never of what the law or the company requires.
 */
export function fuelVerdict(b: Briefing, plan: FuelPlan, alternates: readonly AlternateState[], reasons: readonly FuelReason[]): FuelVerdict {
  if (plan.extraKg === null || plan.holdKgPerMin === null) return { text: "The OFP's fuel could not be read", covered: false }
  const short = reasons.filter((r) => r.moreKg).sort((x, y) => y.moreKg! - x.moreKg!)[0]
  if (short) return { text: `${short.moreKg!.toLocaleString("en-GB")}kg short of ${short.reach ?? "the reserves"}`, covered: false }
  if (b.alternates.length === 0) return { text: `Covers the reserves with ${spanText(plan.extraMin ?? 0)} of holding`, covered: true }
  const usable = b.alternates.find((a) => !alternates.find((x) => x.icao === a.icao)?.unusable)
  if (!usable) return { text: "No alternate on the OFP is clear", covered: false }
  const over = usable.fuelKg !== null && b.fuel.alternate.kg !== null ? Math.max(0, usable.fuelKg - b.fuel.alternate.kg) : 0
  const min = Math.trunc((plan.extraKg - over) / plan.holdKgPerMin)
  return { text: `Covers ${usable.icao}${min > 0 ? ` with ${spanText(min)} of holding first` : ", no holding on top"}`, covered: true }
}
