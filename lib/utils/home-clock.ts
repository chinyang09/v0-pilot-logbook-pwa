/**
 * HOME BASE's clock: the one local clock the app has.
 *
 * Two clocks, UTC and home base's (the owner, 31 Dec 2026: "I don't need the
 * local phone time. It will be too prone to error for pilot, jumping different
 * time zone"). "Local" used to be the PHONE's zone, which is wherever the
 * pilot last landed: the same duty read 0630 at Changi, 0730 in Seoul and, with
 * no signal to tell the phone, whatever it was before. Nothing a pilot reads
 * asks the device what zone it is in; an airport's own time is said with the
 * airport beside it. Pure.
 */

/** Singapore: WSSS is home (`DEFAULT_HOME_BASE`). */
export const HOME_ZONE = "Asia/Singapore"
/** What that clock is called, beside a time that could be taken for another. */
export const HOME_CLOCK = "SGT"
/** Hours east of UTC. */
export const HOME_OFFSET_HOURS = 8

const HOUR = 3_600_000
/** Singapore moved from UTC+7:30 on 1 January 1982; the timeline and the calendar go back that far. */
const EIGHT_SINCE_MS = Date.UTC(1981, 11, 31, 16)
const offsetMs = (ms: number) => (ms < EIGHT_SINCE_MS ? 7.5 : HOME_OFFSET_HOURS) * HOUR

/** The IANA zone of the pilot's clock, as Settings has it. */
export const zoneOf = (zulu: boolean): string => (zulu ? "UTC" : HOME_ZONE)

/** An instant as a Date whose UTC fields (`getUTC…`) read the pilot's clock. */
export const wall = (ms: number, zulu: boolean): Date => new Date(zulu ? ms : ms + offsetMs(ms))

/** The instant a reading of the pilot's clock names: `Date.UTC(…)` of its fields. */
export const fromWall = (wallMs: number, zulu: boolean): number => (zulu ? wallMs : wallMs - offsetMs(wallMs - HOME_OFFSET_HOURS * HOUR))

/** The midnight that opened the day an instant is in, on the pilot's clock. */
export function midnightOf(ms: number, zulu: boolean): number {
  const d = wall(ms, zulu)
  return fromWall(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), zulu)
}

/** The day an instant is in, "YYYY-MM-DD", on the pilot's clock. */
export function ymdOn(ms: number, zulu: boolean): string {
  if (!Number.isFinite(ms)) return ""
  const d = wall(ms, zulu)
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`
}
