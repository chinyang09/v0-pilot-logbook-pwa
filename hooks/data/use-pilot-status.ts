"use client"

import { useWholeLogbook } from "@/hooks/use-whole-logbook"
import { useLiveLandings } from "@/hooks/use-live-landings"
import { useMemo } from "react"

import { useFDPData } from "./use-fdp-data"
import { useCurrencies } from "./use-currencies"
import { useFlights } from "./use-flights"
import { withProvisionalTimes } from "@/lib/utils/tracked-times"
import { hhmmToMinutes } from "@/lib/utils/time"
import { isUnloggedPast } from "@/lib/utils/logbook-now"
import { scheduledInMs } from "@/lib/utils/flight-day"
import { useUnheardSince } from "@/lib/sync/last-heard"
import { buildLegalityModel } from "@/lib/utils/dashboard/legality"
import { deriveDutyStatus } from "@/lib/utils/dashboard/duty-status"
import { buildPilotStatus, type PilotStatus } from "@/lib/utils/dashboard/pilot-status"
import { POST_FLIGHT_CHECK_MIN } from "@/lib/utils/roster/regulation-definitions"
import { calculateRestUntilLegal } from "@/lib/utils/roster/fdp-calculator"
import { formatInstant } from "@/lib/utils/tz-format"
import { shownDay } from "@/lib/utils/shown-time"
import type { NinetyDayCurrency } from "@/lib/utils/dashboard-aggregate"
import type { DisplayPreferences } from "@/types/db/stores.types"

/**
 * The legal dashboard's single derived model.
 *
 * Everything the panel renders comes from here, so the panel itself queries
 * nothing and calculates nothing — Dexie stays the source of truth and the
 * dashboard is a projection of it.
 *
 * `now` is a PARAMETER rather than being read inside: the panel already owns a
 * 1Hz clock for the duty countdown, and a second, unsynchronised `Date.now()`
 * in here would let the elapsed figure and the countdown disagree by a second.
 * Recency likewise comes in from the dashboard aggregate the page has already
 * computed, rather than costing a second walk of the whole flight history.
 */
export function usePilotStatus(
  recency: NinetyDayCurrency,
  now: number,
  /**
   * The app's display settings. The action line names clock times, and they go
   * through the same `formatInstant` the panel formats its own with — so the
   * annunciator cannot disagree with the band beneath it about what time it is.
   */
  display?: DisplayPreferences,
): { status: PilotStatus; isLoading: boolean } {
  const {
    capacity,
    forecast,
    allDutyPeriods,
    scheduleDutyPeriods,
    plannedDutyPeriods,
    failed: fdpFailed,
    isLoading: fdpLoading,
  } = useFDPData()
  const { currencies, isLoading: currenciesLoading } = useCurrencies()
  const { whole } = useWholeLogbook()
  const { flights, isLoading: flightsLoading, error: flightsError } = useFlights()
  // Only once the read has landed: an empty array while loading is not an
  // empty logbook, and treating it as one would flash "No flights yet" at a
  // pilot with thousands. Nor is a FAILED read — that comes back as an empty
  // array too, and called a lapsed pilot "NO FLIGHTS YET".
  const logbookEmpty = whole !== false && !flightsLoading && !flightsError && flights.length === 0
  const unavailable = useMemo(
    () => [
      ...(fdpFailed ? (["duty"] as const) : []),
      ...(flightsError ? (["logbook"] as const) : []),
      ...(whole === false ? (["download"] as const) : []),
    ],
    [fdpFailed, flightsError, whole],
  )

  /**
   * Flight id → on-blocks instant, so the sector chain can mark which legs of
   * the current duty are already flown. Built from the flights already in
   * cache; the in-time wraps to the next day when it is earlier than the out
   * time, the same rule the duty windows use.
   */
  const liveLandings = useLiveLandings()
  const flightArrivals = useMemo(() => {
    const map = new Map<string, number>()
    // A flight whose tracked times are held back for the pilot to confirm has
    // LANDED all the same: its tracked IN ends the duty, as it does on the
    // Flight Deck's timeline and the FDP (`withProvisionalTimes`). Read off the
    // record alone, a duty flown and tracked hours ago ran on as "on duty,
    // FDP over" (the owner's recording, 22 Dec 2026).
    for (const f of withProvisionalTimes(flights)) {
      // Not logged yet, but a live source has it down: that ends the duty
      // too (`useLiveLandings`), or the duty status ran on while the timeline
      // had ended it.
      const live = !f.inTime ? liveLandings.get(f.id) : undefined
      if (live !== undefined) {
        map.set(f.id, live)
        continue
      }
      if (!f.date || !f.inTime) continue
      const base = Date.parse(`${f.date}T${f.inTime.slice(0, 5)}:00Z`)
      if (!Number.isFinite(base)) continue
      const wraps = f.outTime ? hhmmToMinutes(f.inTime) < hhmmToMinutes(f.outTime) : false
      map.set(f.id, wraps ? base + 86_400_000 : base)
    }
    return map
  }, [flights, liveLandings])

  /**
   * Every source of a plan for the day, in one list: the roster's duty periods
   * and the duty periods projected from still-scheduled flight rows. A pilot
   * may have either, both, or (mid-trip, with the roster not imported) only the
   * second.
   */
  const planDuties = useMemo(
    () => [...scheduleDutyPeriods, ...plannedDutyPeriods],
    [scheduleDutyPeriods, plannedDutyPeriods],
  )

  // Past sectors in the recency window still without times, oldest first —
  // keyed on the UTC DAY, so it is recomputed once a day, not every minute.
  const todayUtc = new Date(Math.floor(now / 86_400_000) * 86_400_000).toISOString().slice(0, 10)
  const zulu = display?.useZuluTime ?? true
  const unlogged = useMemo(() => {
    const [y, m, d] = todayUtc.split("-").map(Number)
    const from = new Date(Date.UTC(y, m - 1, d - 90)).toISOString().slice(0, 10)
    return flights
      .filter((f) => f.date >= from && isUnloggedPast(f, todayUtc))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
      .map((f) => ({
        id: f.id,
        date: shownDay(f, zulu),
        label:
          f.flightNumber?.trim() ||
          [f.departureIcao, f.arrivalIcao].filter(Boolean).join("–") ||
          "Flight",
        dueMs: scheduledInMs(f),
      }))
  }, [flights, todayUtc, zulu])
  // The oldest's: heard from since then, one of them is this device's to say.
  const unloggedUnheard = useUnheardSince(unlogged[0]?.dueMs ?? null) !== null

  const forecastBreaches = useMemo(
    () => forecast.exceedances.map((e) => e.limitName),
    [forecast],
  )

  // Bucketed to the MINUTE. The model underneath changes state on minute
  // boundaries (elapsed duty, days remaining), so rebuilding it 60 times a
  // minute would recompute an identical answer 59 times — while the seconds
  // ticking in the countdown are read straight off `now` by the component.
  const nowMinute = Math.floor(now / 60_000)

  const zone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])
  const formatClock = useMemo(
    () => (ms: number) => formatInstant(ms, display, zone),
    [display, zone],
  )

  // Rest belongs to the DUTY state, not the currency grid — it is a property
  // of the duty just flown rather than a standing qualification.
  //
  // Worked out at THIS clock, not taken from the pipeline's result. That
  // result is cached until the logbook changes, and its rest was computed at
  // whatever minute it ran: a pilot who stamped IN at 08:34 (debrief 09:04)
  // had it computed before the debrief, so for the rest of the day the panel
  // counted rest from the duty BEFORE — the owner's report, 18 Nov 26, and
  // the FDP page (which reads the duties themselves) disagreed with it.
  //
  // A duty still in the logbook as SCHEDULED whose every leg a live source
  // has down (`useLiveLandings`) is the one rested from: it ended at the last
  // landing and its debrief its post-flight checks later. Without it the deck read
  // "Duty complete" over rest counted from the duty BEFORE (90 hours on a
  // turnaround just flown) until the pilot logged the IN.
  const restDuties = useMemo(() => {
    if (liveLandings.size === 0) return allDutyPeriods
    const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16)
    let changed = false
    const out = allDutyPeriods.map((dp) => {
      if (!dp.isFuture || !dp.flightIds?.length) return dp
      let last = -Infinity
      for (const id of dp.flightIds) {
        const at = liveLandings.get(id)
        if (at === undefined) return dp
        last = Math.max(last, at)
      }
      changed = true
      return { ...dp, isFuture: false, partFlown: false, fdpEndTime: hhmm(last), debriefTime: hhmm(last + (dp.postFlightMin ?? POST_FLIGHT_CHECK_MIN) * 60_000) }
    })
    return changed ? out : allDutyPeriods
  }, [allDutyPeriods, liveLandings])
  const rest = useMemo(() => {
    const r = calculateRestUntilLegal(restDuties, new Date(nowMinute * 60_000))
    return r
      ? {
          isLegalNow: r.isLegalNow,
          elapsedMinutes: r.restElapsedMinutes,
          requiredMinutes: r.requiredRestMinutes,
          minimumMinutes: r.minimumMinutes,
          withNight: r.withNight,
          legalAtUtc: r.legalAtUtc,
        }
      : null
  }, [restDuties, nowMinute])

  // The two halves are memoised SEPARATELY. They share only the clock, and
  // the duty half is the expensive one (a pass over every duty window): as one
  // memo, each input landing on the first open — currencies, then the
  // reference data — rebuilt the duty model for an input it never reads.
  const duty = useMemo(
    () => deriveDutyStatus(allDutyPeriods, new Date(nowMinute * 60_000), rest, flightArrivals, planDuties),
    [nowMinute, allDutyPeriods, rest, flightArrivals, planDuties],
  )

  const legality = useMemo(
    () =>
      buildLegalityModel({
        recency,
        capacity,
        forecastBreaches,
        currencies,
        logbookEmpty,
        unavailable,
        unlogged,
        unloggedUnheard,
        now: new Date(nowMinute * 60_000),
      }),
    [nowMinute, recency, capacity, forecastBreaches, currencies, logbookEmpty, unavailable, unlogged, unloggedUnheard],
  )

  const status = useMemo(
    () =>
      buildPilotStatus({
        legality,
        duty,
        formatClock,
        logbookEmpty,
        now: new Date(nowMinute * 60_000),
      }),
    [nowMinute, legality, duty, formatClock, logbookEmpty],
  )

  return { status, isLoading: fdpLoading || currenciesLoading }
}
