"use client"

import { usePreferences } from "@/components/providers/preferences-provider"
import { checkTimesOf, type CheckTimesOn } from "@/lib/utils/roster/duty-times"
import type { DutyTimeDefaults } from "@/types/db/stores.types"

/**
 * The pilot's report and debrief minutes by date. ONE function per settings
 * object, app-wide: the FDP result is cached on its identity, and three
 * consumers each making their own would recompute the pipeline for each other.
 */
let last: { from: DutyTimeDefaults; on: CheckTimesOn } | null = null

function shared(d: DutyTimeDefaults): CheckTimesOn {
  if (last?.from !== d) last = { from: d, on: checkTimesOf(d) }
  return last.on
}

export function useCheckTimes(): CheckTimesOn {
  return shared(usePreferences().preferences.dutyTimeDefaults)
}
