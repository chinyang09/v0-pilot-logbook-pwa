import { useCallback } from "react"
import { addFlight } from "@/lib/db"
import { newFlightOn } from "@/lib/utils/new-flight"

/** Add a flight as this pilot logs one (`newFlightOn`), today unless a day is given. */
export function useCreateFlight() {
  return useCallback(async (date?: string) => addFlight(await newFlightOn(date || new Date().toISOString().split("T")[0])), [])
}
