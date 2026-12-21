"use client"

/**
 * At launch, takes back the blank flight Add left behind when the app was
 * closed with it still open and nothing typed (`lib/utils/blank-flight.ts`).
 * Once, at idle, a few seconds in; any change to the flight keeps it.
 * Renders nothing.
 */

import { useEffect } from "react"
import { mutate } from "swr"
import { CACHE_KEYS } from "@/hooks/data"
import { forgetBlankFlight, readBlankFlight } from "@/lib/utils/blank-flight"
import type { FlightLog } from "@/types/entities/flight.types"

export function BlankFlightJanitor() {
  useEffect(() => {
    const timer = window.setTimeout(async () => {
      const blank = readBlankFlight()
      if (!blank) return
      // Open right now (the logbook restored it on launch): the logbook's own
      // discard on leaving it decides.
      if (new URLSearchParams(window.location.search).get("selected") === blank.id) return
      forgetBlankFlight(blank.id)
      const { discardUntouchedFlight } = await import("@/lib/db")
      const gone = await discardUntouchedFlight(blank).catch(() => false)
      if (!gone) return
      mutate(CACHE_KEYS.flights, (prev: FlightLog[] | undefined) => prev?.filter((f) => f.id !== blank.id), { revalidate: false })
      void mutate(CACHE_KEYS.stats, undefined, { revalidate: true })
    }, 4000)
    return () => window.clearTimeout(timer)
  }, [])
  return null
}
