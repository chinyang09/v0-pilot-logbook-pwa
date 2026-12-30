/**
 * The runways a bulletin has shut at an instant, and when each opens again.
 *
 * Changi's 02R/20L has been closed since October 2026, and every place a
 * runway is picked or listed offered it like the others (30 Dec 2026). The
 * NOTAMs are the register's, so a flight with no brief yet has them too: an
 * old bulletin can warn, never clear — nothing is ever said to be OPEN.
 *
 * Pure.
 */

import { runwayClosures, runwayName } from "./significant"
import type { Notam } from "./types"

export interface RunwayShut {
  /** When it opens again; null where nothing says. */
  untilMs: number | null
  /** Shut for a day and more: said by its date. */
  long: boolean
}

const MIN = 60_000
const DAY = 86_400_000
/** Looked at an hour at a time, then halved to the minute: a bulletin's text is long, and this runs on the Flight Deck. */
const STEP = 60 * MIN

/** Of the register's records for ONE airport, those the last bulletin over it carried: one it dropped has been cancelled. */
export function lastBulletin<T extends { lastSeenAt: number }>(records: readonly T[]): T[] {
  const last = Math.max(...records.map((r) => r.lastSeenAt))
  return records.filter((r) => r.lastSeenAt === last)
}

/** Each runway shut at `atMs`, by its name ("02R/20L"). */
export function runwaysShut(notams: readonly Pick<Notam, "text" | "location" | "schedule" | "fromMs" | "toMs">[], atMs: number): Map<string, RunwayShut> {
  const shut = new Map<string, RunwayShut>()
  const closing = (ms: number, among: readonly (typeof notams)[number][]) => among.map((n) => ({ n, ids: runwayClosures(n as Notam, ms, ms + MIN).flatMap((c) => (c.applies === "yes" ? [c.runway] : [])) })).filter((x) => x.ids.length)
  const now = closing(atMs, notams)
  for (const runway of new Set(now.flatMap((x) => x.ids))) {
    // Another NOTAM may keep it shut once the first is over.
    const about = notams.filter((n) => runwayClosures(n as Notam, atMs, atMs + DAY).some((c) => c.runway === runway && c.applies === "yes"))
    const isShut = (ms: number) => closing(ms, about).some((x) => x.ids.includes(runway))
    let t = atMs + STEP
    while (t <= atMs + DAY && isShut(t)) t += STEP
    if (t > atMs + DAY) {
      const ends = about.map((n) => n.toMs)
      shut.set(runway, { untilMs: ends.includes(null) ? null : Math.max(...(ends as number[])), long: true })
    } else {
      let from = t - STEP
      while (t - from > MIN) {
        const mid = from + Math.round((t - from) / MIN / 2) * MIN
        if (isShut(mid)) from = mid
        else t = mid
      }
      shut.set(runway, { untilMs: t, long: false })
    }
  }
  return shut
}

/** Whether one END ("20L") is on a runway that is shut. */
export const shutEnd = (shut: ReadonlyMap<string, RunwayShut>, ident: string): RunwayShut | undefined => shut.get(runwayName(ident.toUpperCase()))
