"use client"

import { useMemo, useSyncExternalStore } from "react"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useFlights } from "@/hooks/data"
import { airportCodes, type AirportCodes } from "@/lib/airports/airport-codes"
import { iataVersion, knownIata, learnIata, subscribeIata } from "@/lib/airports/iata-store"

const none = () => 0

/** Airports as Settings › Display › Airport Codes writes them, on every page (`lib/airports/airport-codes.ts`). */
export function useAirportCode(): AirportCodes {
  const { preferences } = usePreferences()
  const pref = preferences.display.airportIdentifier
  const { flights } = useFlights()
  const version = useSyncExternalStore(subscribeIata, iataVersion, none)
  // Before anything below reads a code: the logbook's own need no read.
  useMemo(() => learnIata(flights), [flights])
  // The same object until the setting changes or more codes are known: rows are memoised on it.
  return useMemo(() => {
    void version
    return airportCodes(pref, knownIata)
  }, [pref, version])
}
