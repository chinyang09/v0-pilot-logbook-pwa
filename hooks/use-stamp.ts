"use client"

import { useCallback } from "react"
import { usePreferences } from "@/components/providers/preferences-provider"
import { formatDayAt } from "@/lib/utils/date"
import { zoneOf } from "@/lib/utils/home-clock"
import { formatInstant } from "@/lib/utils/tz-format"

/** When something HAPPENED (deleted, noted, written): "Fri, 27 Nov 26 0605Z", its day and its clock as Settings has them. */
export function useStamp(): (at: number | string | Date) => string {
  const { display } = usePreferences().preferences
  return useCallback(
    (at) => {
      const ms = new Date(at).getTime()
      return Number.isFinite(ms) ? `${formatDayAt(ms, zoneOf(display.useZuluTime))} ${formatInstant(ms, display)}` : ""
    },
    [display],
  )
}
