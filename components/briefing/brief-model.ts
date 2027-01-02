"use client"

/**
 * Everything the brief's pages read, worked out once for the page that is on
 * screen: the plan, the answers off the live weather and the NOTAMs, the
 * route's own notes laid along the plan, and where the flight is now.
 */

import * as React from "react"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useMinute } from "@/hooks/use-minute"
import { useBriefingNote } from "@/hooks/data/use-briefings"
import { frequencyPlan, type FrequencyPoint } from "@/lib/briefing/frequencies"
import { routeRef } from "@/lib/briefing/ids"
import { flightProfile, type FlightProfile } from "@/lib/briefing/profile"
import type { ExpectedTimes } from "@/hooks/use-expected-times"
import { flightProgress, type FlightProgress } from "@/lib/briefing/progress"
import { flightClock, type FlightClock } from "@/lib/briefing/flight-clock"
import type { Briefing } from "@/lib/briefing/types"
import { withProvisionalTimes } from "@/lib/utils/tracked-times"
import { formatInstant } from "@/lib/utils/tz-format"
import type { BriefingNoteRecord, BriefingRecord, FrequencyNote } from "@/types/entities/briefing.types"
import type { FlightLog } from "@/types/entities/flight.types"
import { useFlightAnswers, type AircraftQuestion, type FlightAnswers } from "./answers"

export interface BriefInput {
  record: BriefingRecord
  /** The logbook's flight this is for. */
  flight: FlightLog | null
  /** `record` is another flight's, to prepare from ("TR552"): what is borrowed names it. */
  from?: string
  /** Whose bulletin its NOTAMs are, where a newer one than `from`'s is held ("TR134"). */
  bulletin?: string
  /** The flight's own briefing id — what its runway is kept under. */
  flightId: string | null
  /** When it is now expected out and in, where that is not the plan's (`useExpectedTimes`). */
  expected: ExpectedTimes | null
  aircraft: AircraftQuestion
}

export interface BriefModel extends BriefInput {
  b: Briefing
  a: FlightAnswers
  clock: (ms: number) => string
  now: number
  times: FlightClock | null
  profile: FlightProfile | null
  progress: FlightProgress
  /** "WSSS-ZGHA" */
  route: string
  note: BriefingNoteRecord | null | undefined
  points: FrequencyPoint[]
  /** Frequencies kept at waypoints today's plan does not fly. */
  others: FrequencyNote[]
}

export function useBriefModel(input: BriefInput): BriefModel {
  const { record, flight, from, expected } = input
  const b = record.data!
  const { preferences } = usePreferences()
  const display = preferences.display
  const clock = React.useCallback((ms: number) => formatInstant(ms, display), [display])
  const now = useMinute()
  const left = !from && !!(flight?.outTime || expected?.goneMs)
  const a = useFlightAnswers(b, from ? null : record.id, expected, left)
  // Late, everything there is read at the time it will be there.
  const times = React.useMemo(() => expected ?? flightClock(b), [b, expected])
  const profile = React.useMemo(() => flightProfile(b), [b])
  const progress = React.useMemo(() => flightProgress(flight ? withProvisionalTimes([flight])[0] : null, profile, times, now, expected?.goneMs, expected?.airborneMs, expected?.landed), [flight, profile, times, now, expected?.goneMs, expected?.airborneMs, expected?.landed])
  const route = routeRef(b.flight.dep, b.flight.arr)
  const note = useBriefingNote("route", route)
  const { points, others } = React.useMemo(() => frequencyPlan(b, note?.frequencies ?? []), [b, note?.frequencies])
  return { ...input, b, a, clock, now, times, profile, progress, route, note, points, others }
}
