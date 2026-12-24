/**
 * Do the engines need the longer idle after start (the owner, Dec 2026: "do I
 * need engine idle time after starting")? The rule is a time the engines have
 * been off and the minutes to idle either side of it; both are the pilot's
 * own settings, because they are the engine's and the company manual's.
 *
 * The 2 hours is the owner's. It is the line in the engine maker's operating
 * instructions as reported, and in an operator manual as quoted; Airbus's
 * public guidance (Getting to Grips with Fuel Economy, issue 4) says only
 * "from 2 to 5 minutes depending on the engine". The minutes are therefore
 * never filled in for the pilot. Pure.
 */

import type { DutyTimeDefaults } from "@/types/db/stores.types"
import { spanText } from "./fuel"

export const DEFAULT_WARM_UP_AFTER_MIN = 120
/** Either side of the line, an estimate (a landing, a scheduled off) cannot settle it. */
const CLOSE_MIN = 15

export interface WarmUpRule {
  /** Engines off longer than this need the longer idle. */
  afterMin: number
  /** Minutes at idle past it, and short of it; null where the pilot has not said. */
  longMin: number | null
  shortMin: number | null
}

export interface WarmUpAnswer {
  verdict: "long" | "short" | "close"
  /** "Idle 5 min (off over 2:00)". */
  text: string
}

const mins = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null)

export function warmUpRuleOf(d: DutyTimeDefaults | null | undefined): WarmUpRule {
  return { afterMin: mins(d?.warmUpAfterMin) || DEFAULT_WARM_UP_AFTER_MIN, longMin: mins(d?.warmUpLongMin), shortMin: mins(d?.warmUpShortMin) }
}

const idle = (m: number) => (m === 0 ? "No idle needed" : `Idle ${m} min`)

/** With no minutes set (the owner, 24 Dec 2026: "for now just state cater time"). */
const CATER = "Cater time for warm-up"

/** The answer first, then why. */
export function warmUpAnswer(offMin: number | null, rule: WarmUpRule): WarmUpAnswer | null {
  if (offMin === null) return null
  const line = spanText(rule.afterMin)
  const { longMin, shortMin } = rule
  if (Math.abs(offMin - rule.afterMin) <= CLOSE_MIN) return { verdict: "close", text: `${longMin ? `Allow ${longMin} min idle` : CATER} (close to ${line})` }
  if (offMin > rule.afterMin) return { verdict: "long", text: `${longMin === null ? CATER : idle(longMin)} (off over ${line})` }
  return { verdict: "short", text: `${shortMin === null ? "Shorter idle" : idle(shortMin)} (off under ${line})` }
}
