import { useCallback } from "react"
import { addFlight } from "@/lib/db"
import { usePreferences } from "@/components/providers/preferences-provider"
import { ymdOn } from "@/lib/utils/home-clock"
import { newFlightOn } from "@/lib/utils/new-flight"

/** Add a flight as this pilot logs one (`newFlightOn`), today unless a day is given. */
export function useCreateFlight() {
  const zulu = usePreferences().preferences.display.useZuluTime
  return useCallback(async (date?: string) => addFlight(await newFlightOn(date || ymdOn(Date.now(), zulu))), [zulu])
}
