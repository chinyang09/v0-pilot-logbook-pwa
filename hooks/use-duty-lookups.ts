"use client"

/**
 * The gates of every leg of one duty, and where the aeroplane for its next
 * new one is — the two things a pilot wants on the way in — in ONE cached answer
 * that the dashboard's duty band and the duty panel share.
 *
 * It asks only while `active` (the band: on screen, and the duty close
 * enough for either to be published — from 18 hours before its report to
 * while it runs): on arriving, deduplicated to once in five minutes, again
 * every quarter hour while it stays up, and on `refresh`. A hidden page asks
 * nothing, and coming back to it asks about the duty as it now stands rather
 * than showing a stale "nothing yet".
 *
 * The aeroplane asked after is the next one the pilot TAKES OVER
 * (`inboundLeg`), and what each one flies after they leave it (`onward`).
 * Nothing is stored: a gate is published late
 * and moves, and the aeroplane moves by the minute, so the answer lives in
 * SWR's memory only (`lookup:` keys, which a sync refresh does not touch) and
 * `refresh` reads it again.
 */

import { useCallback, useMemo } from "react"
import useSWR from "swr"
import { useHiddenPause, useRevalidateOnReturn } from "@/hooks/use-page-active"
import { useDeckFlights } from "@/hooks/data/use-flights"
import { lookup } from "@/lib/lookup/client"
import { normalizeFlightNumber } from "@/lib/lookup/flight-suggest"
import { fetchDutyLookups } from "@/lib/lookup/duty-lookups"
import { dutyFlights } from "@/lib/utils/dashboard/duty-flights"
import { normalizeRegistration } from "@/lib/utils/string"
import type { FlightLog } from "@/types/entities/flight.types"

export { dutyEstimate } from "@/lib/lookup/duty-lookups"
export type { DutyLookups, GateState } from "@/lib/lookup/duty-lookups"

const NO_FLIGHTS: FlightLog[] = []

export function useDutyLookups(atMs: number | null, opts: { fast?: boolean } = {}) {
  const { flights } = useDeckFlights()
  const legs = useMemo(() => (atMs === null ? NO_FLIGHTS : dutyFlights(flights ?? NO_FLIGHTS, atMs)), [flights, atMs])
  // The key names what is asked, so a leg renumbered, re-tailed or pushed
  // back (the inbound moves to the next leg) asks again. A hidden page asks
  // nothing: the lookup is PAUSED there (`useHiddenPause`), its answer kept.
  const pause = useHiddenPause()
  const key =
    legs.length > 0
      ? `lookup:duty:${legs
          .map(
            (f) =>
              `${normalizeFlightNumber(f.flightNumber || "")}|${f.date}|${f.scheduledOut || ""}|${normalizeRegistration(f.aircraftReg || "")}|${f.outTime ? "off" : ""}`
          )
          .join(",")}`
      : null
  const { data, isValidating, mutate } = useSWR(key, () => fetchDutyLookups(legs, lookup), {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    dedupingInterval: (opts.fast ? 2 : 5) * 60_000,
    // A gate is published late: ask again every quarter hour while on screen —
    // every five minutes within three hours of the duty and on it, where a
    // delay (the estimated IN, `FlightGates.times`) moves by the minute.
    refreshInterval: (opts.fast ? 5 : 15) * 60_000,
    ...pause.swr,
  })
  useRevalidateOnReturn(pause, mutate, (opts.fast ? 5 : 15) * 60_000)
  const refresh = useCallback(() => void mutate(), [mutate])
  return {
    legs,
    lookups: data ?? null,
    loading: isValidating,
    refresh,
  }
}
