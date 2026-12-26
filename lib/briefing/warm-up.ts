/**
 * Do the engines need time at idle before take-off (the owner, Dec 2026: "do I
 * need engine idle time after starting")? Off the company manual's "After
 * Start" page (2.8.1.1), which the owner sent on 27 Dec 2026 to have in the
 * app and "editable, in case anything changes":
 *
 * a. after a shutdown of more than 2 h, at idle or near idle for at least
 *    5 min before high power, taxi at idle included;
 * b. for the A320CEO, the last engine started runs for at least 2 min before
 *    the take-off begins (the centre tank pumps' test).
 *
 * The page puts no type on (a); the owner takes it to be the neo's, so which it
 * is for is a setting, for every aircraft until they say. The time and both
 * remarks are settings too. Pure.
 */

import type { DutyTimeDefaults } from "@/types/db/stores.types"
import { spanText } from "./fuel"

export const DEFAULT_WARM_UP_AFTER_MIN = 120
export const DEFAULT_WARM_UP_REMARK = "Idle or near idle at least 5 min before high power. Taxi at idle counts."
export const DEFAULT_WARM_UP_CEO_REMARK = "Last engine started at least 2 min before take-off (centre tank pumps test)."
/** Either side of the line, an estimate (a landing, a scheduled off) cannot settle it. */
const CLOSE_MIN = 15

export interface WarmUpRule {
  /** Engines off longer than this: `remark`. */
  afterMin: number
  remark: string
  /** Whose `remark` is. */
  appliesTo: "all" | "neo"
  /** The A320ceo's, however long they were off. */
  ceoRemark: string
}

export interface WarmUpAnswer {
  /** null where the remark is not this aircraft's. */
  verdict: "long" | "short" | "close" | null
  /** "over 2:00". */
  why: string
  /** What to do about it; "" when nothing. */
  remark: string
  /** The ceo's own; "" for any other. */
  ceoRemark: string
}

/** Cleared is back to the manual's words. */
const words = (v: unknown, standard: string) => (typeof v === "string" && v.trim() ? v.trim() : standard)

export function warmUpRuleOf(d: DutyTimeDefaults | null | undefined): WarmUpRule {
  const after = d?.warmUpAfterMin
  return {
    afterMin: typeof after === "number" && after > 0 ? after : DEFAULT_WARM_UP_AFTER_MIN,
    remark: words(d?.warmUpRemark, DEFAULT_WARM_UP_REMARK),
    appliesTo: d?.warmUpFor === "neo" ? "neo" : "all",
    ceoRemark: words(d?.warmUpCeoRemark, DEFAULT_WARM_UP_CEO_REMARK),
  }
}

const CEO = /^A3(?:18|19|20|21)$/
const NEO = /^A(?:19|20|21)N$/

/** `type` is the ICAO designator; the page is the A320 family's, so another type is answered with its time alone. */
export function warmUpAnswer(type: string, offMin: number | null, rule: WarmUpRule): WarmUpAnswer {
  const t = type.toUpperCase()
  const ceoRemark = CEO.test(t) ? rule.ceoRemark : ""
  const mine = !t || (rule.appliesTo === "neo" ? NEO.test(t) : NEO.test(t) || CEO.test(t))
  if (offMin === null || !mine) return { verdict: null, why: "", remark: "", ceoRemark }
  const line = spanText(rule.afterMin)
  if (Math.abs(offMin - rule.afterMin) <= CLOSE_MIN) return { verdict: "close", why: `close to ${line}`, remark: rule.remark, ceoRemark }
  return offMin > rule.afterMin ? { verdict: "long", why: `over ${line}`, remark: rule.remark, ceoRemark } : { verdict: "short", why: `under ${line}`, remark: "", ceoRemark }
}
