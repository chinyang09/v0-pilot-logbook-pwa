"use client"

import { useMemo } from "react"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useFlights } from "@/hooks/data"
import { getAirportDisplayCode } from "@/lib/utils/airport-display"

/**
 * An airport written as Settings › Display › Airport Codes says, for text that
 * holds the ICAO code alone (a duty's stored route, a history row): the IATA
 * comes off the logbook's own flights, which carry both.
 *
 * `code` is one airport, both codes where the pilot asked for both; `route` a
 * stored "WSSS-WIII-WSSS" with en dashes, one code each (both would not fit).
 */
export function useAirportCode(): { code: (icao?: string, iata?: string) => string; route: (route?: string) => string } {
  const { preferences } = usePreferences()
  const pref = preferences.display.airportIdentifier
  const { flights } = useFlights()
  return useMemo(() => {
    const iataOf = new Map<string, string>()
    if (pref !== "icao")
      for (const f of flights) {
        if (f.departureIcao && f.departureIata) iataOf.set(f.departureIcao, f.departureIata)
        if (f.arrivalIcao && f.arrivalIata) iataOf.set(f.arrivalIcao, f.arrivalIata)
      }
    const one = (icao = "", iata = "") => getAirportDisplayCode(icao, iata || iataOf.get(icao), pref)
    return {
      code: one,
      route: (r = "") => r.split(/[-–]/).map((c) => (pref === "iata" ? iataOf.get(c) || c : c)).join("–"),
    }
  }, [flights, pref])
}
