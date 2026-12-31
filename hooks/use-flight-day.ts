"use client"

import { useCallback } from "react"
import { usePreferences } from "@/components/providers/preferences-provider"
import { shownDay, type DatedRow } from "@/lib/utils/shown-time"

/** The day a flight is on, on the pilot's own clock (`shownDay`): one function until the setting changes. */
export function useFlightDay(): (row: DatedRow) => string {
  const zulu = usePreferences().preferences.display.useZuluTime ?? true
  return useCallback((row) => shownDay(row, zulu), [zulu])
}
