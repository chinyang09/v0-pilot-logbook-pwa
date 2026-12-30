/**
 * How a flight's four times sit against each other (Muse audit, Dec 2026).
 *
 * The logbook stores OUT / OFF / ON / IN as UTC clock times on the flight's
 * date, and every calculation rolls a time that is EARLIER than the one
 * before it into the next day — right for a leg over midnight, and silent for
 * a slip: In 00:00 under Out 01:00 gave a 23-hour block with nothing on
 * screen to say why. This says three things about the times as typed, and
 * changes none of them:
 *
 * - which times fall on the NEXT UTC day ("+1" beside the clock),
 * - the first time that is out of order (On before Off),
 * - a block over 20 hours, which no airliner sector is.
 *
 * Nothing here stops a save — a pilot can be mid-entry, and the record is theirs.
 */

import { HOME_OFFSET_HOURS } from "@/lib/utils/home-clock"

export type OooiField = "outTime" | "offTime" | "onTime" | "inTime"

export const OOOI_FIELDS: readonly OooiField[] = ["outTime", "offTime", "onTime", "inTime"]

const LABEL: Record<OooiField, string> = { outTime: "Out", offTime: "Off", onTime: "On", inTime: "In" }

const DAY = 1440
/** Longer than any sector flown: the 20 hours the photo reader already holds a block to. */
export const LONG_BLOCK_MIN = 20 * 60

const clock = (t?: string | null): number | null => {
  const m = t?.match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  return h < 24 && min < 60 ? h * 60 + min : null
}

export interface OooiCheck {
  /** Times that fall on the day AFTER the first time entered (OUT, as a rule). */
  nextDay: Partial<Record<OooiField, true>>
  /** The same at home base, whose midnight is another. */
  nextDayHome: Partial<Record<OooiField, true>>
  /** The first time out of order, and the time it should follow. */
  outOfOrder: { field: OooiField; after: OooiField; message: string } | null
  /** OUT to IN, in minutes, when both are in. */
  blockMinutes: number | null
  /** The block is over `LONG_BLOCK_MIN`. */
  longBlock: boolean
}

/**
 * Read against the first time entered (OUT when there is one): each later
 * time is placed in the 24 hours after it, which is how the block and flight
 * times are worked out. A time is then out of order when it lands before one
 * that should precede it.
 */
export function checkOooi(times: Partial<Record<OooiField, string | null | undefined>>): OooiCheck {
  const present = OOOI_FIELDS.map((f) => ({ f, m: clock(times[f]) })).filter(
    (x): x is { f: OooiField; m: number } => x.m !== null,
  )
  const result: OooiCheck = { nextDay: {}, nextDayHome: {}, outOfOrder: null, blockMinutes: null, longBlock: false }
  if (present.length === 0) return result
  const anchor = present[0].m
  let prev: { f: OooiField; rel: number } | null = null
  const rel: Partial<Record<OooiField, number>> = {}
  for (const { f, m } of present) {
    const r = (m - anchor + DAY) % DAY
    rel[f] = r
    if (anchor + r >= DAY) result.nextDay[f] = true
    if (((anchor + HOME_OFFSET_HOURS * 60) % DAY) + r >= DAY) result.nextDayHome[f] = true
    if (prev && r < prev.rel && !result.outOfOrder) {
      result.outOfOrder = { field: f, after: prev.f, message: `Before ${LABEL[prev.f]} · check` }
    }
    if (!prev || r >= prev.rel) prev = { f, rel: r }
  }
  if (rel.outTime !== undefined && rel.inTime !== undefined) {
    result.blockMinutes = rel.inTime - rel.outTime
    result.longBlock = result.blockMinutes > LONG_BLOCK_MIN
  }
  return result
}
