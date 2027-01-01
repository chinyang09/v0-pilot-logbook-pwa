/**
 * An airport of the duty that cannot take the flight at the time it is now
 * EXPECTED there, for the Flight Deck. The brief reads its NOTAMs at that
 * hour, but only while it is open: TR560 was due at Davao five minutes before
 * its one runway opened, and an hour's delay the other way runs a flight into
 * a closure — with nothing said on the page a pilot has up (31 Dec 2026). Pure.
 */

import { runwayName, significantNotams } from "./significant"
import { flightClock } from "./flight-clock"
import type { Briefing } from "./types"

export interface FieldShut {
  icao: string
  end: "dep" | "arr"
  /** For a tile's corner: "05 shut", "AD closing". */
  short: string
  /** "Runway 05/23 closed, opens" — then `atMs` on the reader's own clock; whole where that is null. */
  text: string
  atMs: number | null
  /** Nowhere to use there: the aerodrome, or every runway it has. Another runway open is a caution. */
  stop: boolean
}

const FIELD = /^(?:Aerodrome|All runways|Tower|Jet operations)\b/

/** "…, opens 2100Z" as its words and the next 2100Z after `ms`. */
function timed(headline: string, ms: number): { text: string; atMs: number | null } {
  const m = headline.match(/^(.*) (\d{2})(\d{2})Z$/)
  if (!m) return { text: headline, atMs: null }
  const day = Math.floor(ms / 86_400_000) * 86_400_000
  const at = day + (Number(m[2]) * 60 + Number(m[3])) * 60_000
  return { text: m[1], atMs: at < ms ? at + 86_400_000 : at }
}

/**
 * @param b the plan at the times it is now expected (`atTimes`).
 * @param done an end already behind: off blocks, on blocks.
 */
export function fieldsShut(b: Briefing, runways: Readonly<Record<string, readonly string[] | undefined>>, done: { dep: boolean; arr: boolean }): FieldShut[] {
  const clock = flightClock(b)
  if (!clock) return []
  const out: FieldShut[] = []
  for (const end of ["dep", "arr"] as const) {
    if (done[end]) continue
    const icao = end === "dep" ? b.flight.dep : b.flight.arr
    const said = significantNotams(b, runways).find(
      (n) => n.location === icao && n.why === (end === "dep" ? "Departure" : "Destination") && !n.checkTimes && n.severity !== "note" && (FIELD.test(n.headline) || (/^Runway .* · planned$/.test(n.headline) && / clos(?:ed|es)\b/.test(n.headline))) && !/closed until/.test(n.headline),
    )
    if (!said) continue
    const field = FIELD.test(said.headline)
    const planned = end === "dep" ? b.route.depRunway : b.route.arrRunway
    const all = new Set((runways[icao] ?? []).map((r) => runwayName(r.split("/")[0])))
    out.push({
      icao,
      end,
      short: `${field ? "AD" : planned} ${said.severity === "stop" ? "shut" : "closing"}`,
      ...timed(said.headline.replace(/ · planned$/, ""), end === "dep" ? clock.depMs : clock.arrMs),
      stop: said.severity === "stop" && (field || all.size === 1),
    })
  }
  return out
}
