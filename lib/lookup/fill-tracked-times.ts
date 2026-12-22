/**
 * The pass that closes flights from their tracked times (`lib/utils/tracked-times.ts`
 * says which and what). Run by the sync provider at launch, again every few
 * minutes while the app is on screen, and at once when the Flight Deck sees a
 * leg of its duty land (`requestTrackedTimes`).
 *
 * Each flight is asked at most once per `ASK_EVERY_MS`; a page that says it
 * no longer reaches the date, or has no such flight, is not asked again for
 * `GIVE_UP_MS`. What it finds goes into the flight's `trackedTimes` only
 * (`updateFlight`, an ordinary field patch every device pulls) — HELD BACK
 * from its OUT / OFF / ON / IN until the pilot confirms them, so nothing is
 * recalculated: the Flight Deck and the FDP lay them in for themselves
 * (`withProvisionalTimes`).
 */

import { getAirportByIata, getAirportByIcao, getUserPreferences, updateFlight, userDb } from "@/lib/db"
import { isLiveFlight } from "@/lib/db/stores/user/flights.store"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { recalculateFlightFields } from "@/lib/utils/flight-calculations"
import { trackedTimesPatch, trackedTimesQuery, wantsTrackedTimes } from "@/lib/utils/tracked-times"
import type { FlightLog } from "@/types/entities/flight.types"
import { loadAirlines, resolveAirline } from "@/lib/airlines/airlines"
import { splitFlightNumber } from "./flightstats"
import { lookup } from "./client"

const ASK_EVERY_MS = 5 * 60_000
const GIVE_UP_MS = 6 * 3600_000
/** At most this many flights asked in one pass — a duty's legs and a few days' gaps. */
const MAX_PER_PASS = 8

const askedAt = new Map<string, number>()
const gaveUpAt = new Map<string, number>()
let running: Promise<number> | null = null

async function airportOf(icao?: string, iata?: string, at?: number | null) {
  const byIcao = icao ? await getAirportByIcao(icao) : undefined
  if (byIcao) return byIcao
  return iata ? getAirportByIata(iata, at ?? undefined) : undefined
}

/**
 * A stored flight's derived fields (block, flight and night time, the role
 * times) worked out again after a time was written outside the form — here,
 * and by the Flight Deck's NOW buttons (`hooks/use-stamp-now.ts`).
 */
export async function recalculateStoredFlight(id: string): Promise<void> {
  const flight = await userDb.flights.get(id)
  if (!flight) return
  const out = flight.outTime || flight.scheduledOut
  const [dep, arr] = await Promise.all([
    airportOf(flight.departureIcao, flight.departureIata, flightInstantMs(flight.date, out)),
    airportOf(flight.arrivalIcao, flight.arrivalIata, flightInstantMs(flight.date, flight.inTime || flight.scheduledIn || out, out)),
  ])
  const autoFill = (await getUserPreferences().catch(() => null))?.autoFill
  const updates = recalculateFlightFields(flight, dep ?? null, arr ?? null, autoFill)
  if (Object.keys(updates).length > 0) await updateFlight(id, updates)
}

async function pass(nowMs: number, force: boolean): Promise<number> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return 0
  const due = (await userDb.flights.filter((f: FlightLog) => isLiveFlight(f) && wantsTrackedTimes(f, nowMs)).toArray())
    .filter((f) => (gaveUpAt.get(f.id) ?? -Infinity) < nowMs - GIVE_UP_MS)
    .filter((f) => force || (askedAt.get(f.id) ?? -Infinity) < nowMs - ASK_EVERY_MS)
    .slice(0, MAX_PER_PASS)

  // The tracking page knows a flight by its ICAO callsign (TGW561, not TR561).
  const airlines = due.length ? await loadAirlines().catch(() => []) : []
  const icaoOf = (number: string) => {
    const carrier = splitFlightNumber(number)?.[0]
    return carrier ? resolveAirline(airlines, carrier)?.icao || "" : ""
  }

  let written = 0
  for (const f of due) {
    const q = trackedTimesQuery(f, icaoOf(f.flightNumber))
    if (!q) continue
    askedAt.set(f.id, nowMs)
    const answer = await lookup.flightTimes(q)
    if (!answer.ok) {
      if (answer.status === 404 || answer.status === 400) gaveUpAt.set(f.id, nowMs)
      continue
    }
    // Read again: the pilot may have logged it while the page was asked.
    const current = await userDb.flights.get(f.id)
    if (!current || !wantsTrackedTimes(current, nowMs)) continue
    const patch = trackedTimesPatch(current, answer.data, Date.now())
    if (!patch) continue
    if (await updateFlight(current.id, patch)) {
      written++
      // A registration filled in changes nothing derived; the times are held back.
    }
  }
  return written
}

/**
 * One pass over the flights waiting for their times. Concurrent callers
 * share the pass in flight. Resolves to how many flights were written.
 * `force` asks again a flight asked within the last few minutes (a leg the
 * Flight Deck has just seen land).
 */
export function fillTrackedTimes(nowMs = Date.now(), force = false): Promise<number> {
  running ??= pass(nowMs, force)
    .catch((err) => {
      console.error("[Tracked] pass failed:", err)
      return 0
    })
    .finally(() => {
      running = null
    })
  return running
}

type Listener = () => void
const requests = new Set<Listener>()

/** Ask for a pass now — the Flight Deck, on a leg of its duty landing. */
export function requestTrackedTimes(): void {
  requests.forEach((l) => l())
}

/** The sync provider's half: run `l` whenever a pass is requested. */
export function onTrackedTimesRequest(l: Listener): () => void {
  requests.add(l)
  return () => requests.delete(l)
}
