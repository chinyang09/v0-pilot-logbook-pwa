/**
 * How long an aeroplane needs between landing and going again (31 Dec 2026;
 * the owner: "do a rough estimate … to see if 45 mins is a good estimation").
 * Measured on the airline's own aeroplanes over a week at the end of Dec 2026,
 * a take-off taken as an OUT and a usual taxi:
 *
 * | | turns | landing to OUT, the quickest twentieth | the median |
 * |---|---|---|---|
 * | at home, another crew taking over | 244 | 84 min | 124 |
 * | away, mostly the same crew | 314 | 52 min | 60 |
 *
 * So `outMin` is what a quick turn takes, not the usual one: with 85 at home,
 * a landing later than that before the STD left late every time but a few.
 *
 * `readyMin` is an ESTIMATE of the taxi in, the passengers off and the cabin
 * done: 6 minutes in (the median of the owner's 88 landings at Changi), about
 * 15 to empty 180 to 236 seats through one door and about 25 to clean them; no
 * published figure was found for the last two. Away it is done on the turn.
 */

import { DEFAULT_HOME_BASE } from "@/lib/utils/roster/days-off"

export interface Turn {
  /** Landing to a cabin the next crew can take. */
  readyMin: number
  /** Landing to off blocks, on a quick turn. */
  outMin: number
}

const HOME: Turn = { readyMin: 45, outMin: 85 }
const AWAY: Turn = { readyMin: 30, outMin: 55 }

export const isHome = (icao: string | null | undefined): boolean => !!icao && DEFAULT_HOME_BASE.includes(icao)

export const turnAt = (icao: string | null | undefined): Turn => (isHome(icao) ? HOME : AWAY)

/** On blocks to off again with the crew staying aboard: the quickest twentieth of the owner's 182 turns. Less is a short turn. */
export const MIN_TURN_MIN = 40
