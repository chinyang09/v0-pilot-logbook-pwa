/**
 * An airport written the way Settings › Display › Airport Codes says — ONE
 * rule for every page, the brief and the notes included (the owner, 25 Dec
 * 2026: "it should follow settings preferences throughout the PWA").
 *
 * What is left as it is: the MCDU pages (the box takes ICAO), and words that
 * are not the app's — a NOTAM, a METAR, the filed route, a pilot's note.
 */

import { getAirportDisplayCode } from "@/lib/utils/airport-display"

export type AirportCodePref = "icao" | "iata" | "both"

export interface AirportCodes {
  /** One airport: "WSSS", "SIN", or "WSSS/SIN" where the pilot asked for both. */
  code: (icao?: string, iata?: string) => string
  /** One airport where two codes do not fit: a tab, a route, beside a runway. */
  short: (icao?: string, iata?: string) => string
  /** A stored "WSSS-WIII-WSSS", with en dashes, one code each. */
  route: (route?: string) => string
  /**
   * A line the app wrote earlier, or a pure function wrote for it ("Cancelled
   * TR438 WSSS–WADD", "Covers WMKJ"): its routes, and any of `icaos` that
   * stand as words of their own. Never for text the app did not write.
   */
  text: (text: string, icaos?: readonly string[]) => string
}

const ROUTE = /\b[A-Z]{4}(?:[–-][A-Z]{4})+\b/g

export function airportCodes(pref: AirportCodePref = "icao", iataOf: (icao: string) => string | undefined = () => undefined): AirportCodes {
  // The IATA is looked for only where it is shown: a pilot on ICAO asks nothing.
  const known = (icao: string, iata: string) => iata || (pref !== "icao" && icao ? iataOf(icao.toUpperCase()) || "" : "")
  const short = (icao = "", iata = "") => getAirportDisplayCode(icao, known(icao, iata), pref === "iata" ? "iata" : "icao")
  const route = (r = "") => r.split(/[-–]/).map((c) => short(c)).join("–")
  return {
    code: (icao = "", iata = "") => getAirportDisplayCode(icao, known(icao, iata), pref),
    short,
    route,
    text: (text, icaos = []) => {
      if (pref !== "iata") return text
      const out = text.replace(ROUTE, (r) => r.replace(/[A-Z]{4}/g, (c) => short(c)))
      const set = new Set(icaos)
      return set.size ? out.replace(/\b[A-Z]{4}\b/g, (w) => (set.has(w) ? short(w) : w)) : out
    },
  }
}

/** ICAO throughout: what a pure function writes unless it is told otherwise. */
export const ICAO_CODES = airportCodes("icao")
