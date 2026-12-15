"use client"

import { useCallback } from "react"
import useSWR from "swr"
import { getAllFlights, type FlightLog } from "@/lib/db"
import { useDBReady, CACHE_KEYS, checkDBReady, keepUnchangedRows } from "./use-db"
import { useHeldWhileHidden } from "@/hooks/use-page-active"

/** One empty list, so "no data yet" is the same reference every render. */
const NONE: never[] = []

/**
 * Fetch flights from IndexedDB, already in list order — `getAllFlights` owns
 * the ordering so every surface agrees (`lib/utils/flight-sort.ts`). This used
 * to re-sort here with a weaker comparator that read `outTime` only, so a
 * scheduled-but-not-yet-flown sector counted as 00:00 and sank below the
 * completed flights on the same day.
 */
async function fetchFlights(): Promise<FlightLog[]> {
  const ready = await checkDBReady()
  if (!ready) return []
  const flights = await getAllFlights()
  console.log("[Flights] Fetched from IndexedDB:", flights.length)
  return keepUnchangedRows(CACHE_KEYS.flights, flights)
}

/**
 * Hook for flights data
 */
export function useFlights() {
  const { isReady } = useDBReady()

  const {
    data,
    error,
    isLoading,
    mutate: mutateFlights,
  } = useSWR(isReady ? CACHE_KEYS.flights : null, fetchFlights, {
    revalidateOnFocus: false,
    revalidateOnMount: true,
    dedupingInterval: 0,
  })

  const refresh = useCallback(() => {
    console.log("[Flights] Refreshing...")
    // Revalidate WITHOUT clearing data — passing `undefined` would wipe the cache
    // and flip isLoading true, flashing the skeleton on every switch back to the page.
    return mutateFlights()
  }, [mutateFlights])

  // Held while this page is behind another tab — see `useHeldWhileHidden`.
  const live = useHeldWhileHidden(data)

  return {
    flights: live ?? NONE,
    // isLoading (no data yet) shows skeleton; isValidating (revalidating with existing data)
    // is excluded so revalidations keep the list visible instead of flashing a skeleton.
    isLoading: isLoading,
    error,
    refresh,
  }
}
