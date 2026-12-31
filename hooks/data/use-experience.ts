"use client"

import { useCallback, useMemo } from "react"
import useSWR from "swr"
import { useDayKey } from "@/hooks/use-day-key"
import { useFlightDay } from "@/hooks/use-flight-day"
import { getUserPreferences, saveUserPreferences } from "@/lib/db"
import { getAircraftTypeIndex } from "@/lib/db/stores/reference/aircraft.store"
import { aircraftTypeResolver, engineResolver } from "@/lib/utils/dashboard-aggregate"
import { utcDayOfKey } from "@/lib/utils/date"
import { experienceOf, readBroughtForward, type BroughtForward } from "@/lib/utils/experience"
import { useAircraft } from "./use-aircraft"
import { useDBReady } from "./use-db"
import { useFlights } from "./use-flights"

const NONE: BroughtForward[] = []

/**
 * What was flown (`lib/utils/experience.ts`): in the period, the last twelve
 * months unless one is given, and in all, with the hours brought into this logbook.
 */
export function useExperience(from?: string, to?: string) {
  const { flights, isLoading: flightsLoading } = useFlights()
  const { aircraft, isLoading: aircraftLoading } = useAircraft()
  const { isReady } = useDBReady()
  // Fills what the pilot's own aircraft list leaves: not waited for.
  const { data: referenceTypes } = useSWR(isReady ? "idb:aircraft-reference:type-index" : null, getAircraftTypeIndex, { revalidateOnFocus: false })
  const { data, mutate, isLoading: beforeLoading } = useSWR(
    isReady ? "idb:experience-before" : null,
    async () => readBroughtForward((await getUserPreferences())?.experienceBefore),
    { revalidateOnFocus: false },
  )
  const before = data ?? NONE
  const today = utcDayOfKey(useDayKey())
  const dayOf = useFlightDay()
  const typeOf = useMemo(() => aircraftTypeResolver(aircraft, referenceTypes), [aircraft, referenceTypes])
  const engineOf = useMemo(() => engineResolver(aircraft, referenceTypes), [aircraft, referenceTypes])
  const experience = useMemo(() => experienceOf(flights, before, today, typeOf, { dayOf, engineOf, from, to }), [flights, before, today, typeOf, dayOf, engineOf, from, to])

  /** Written over what is stored NOW, not the list this render holds: another device may have added one. */
  const saveBefore = useCallback(
    async (change: (entries: BroughtForward[]) => BroughtForward[]) => {
      const stored = readBroughtForward((await getUserPreferences())?.experienceBefore)
      const next = change(stored)
      await saveUserPreferences({ experienceBefore: next })
      await mutate(next, { revalidate: false })
    },
    [mutate],
  )

  return { experience, flights, before, today, typeOf, saveBefore, isLoading: flightsLoading || aircraftLoading || (beforeLoading && !data) }
}
