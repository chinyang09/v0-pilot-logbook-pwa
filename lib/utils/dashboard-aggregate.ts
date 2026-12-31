/**
 * What is worked out of the logbook for more than one page: the 90-day
 * recency, and what a flight's aeroplane is (its type, its engine class). PURE.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import type { Aircraft } from "@/types/entities/aircraft.types"
import { isFlownFlight } from "./flight-calculations"
import { normalizeRegistration } from "./string"
import { normalizeAircraftType } from "./parsers/shared/aircraft-type-map"

export interface NinetyDayCurrency {
  takeoffs: number
  landings: number
  current: boolean
  /**
   * The date the count first drops below 3 — i.e. 90 days after the flight
   * that currently supplies the third-newest event, whichever of takeoffs or
   * landings lapses first. `null` when already below 3 (nothing to lapse).
   *
   * This is the half of recency a bare "current / not current" chip cannot
   * say: a pilot sitting on exactly three landings is legal today and illegal
   * next week, and that is the thing worth knowing before it happens.
   */
  lapseIso: string | null
}

/** Days a takeoff/landing counts toward recency. */
const RECENCY_DAYS = 90
/** Takeoffs (and landings) required inside that window. */
const RECENCY_REQUIRED = 3

function isoPlusDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export type EngineClass = "se" | "me" | "jet"

function classifyEngine(engineType: string | undefined): EngineClass | null {
  if (!engineType) return null
  switch (engineType) {
    case "SEP":
    case "SET":
      return "se"
    case "MEP":
    case "MET":
      return "me"
    case "JET":
      return "jet"
    default:
      return null
  }
}

/** The subset of a reference-database record the dashboard joins against. */
export interface ReferenceTypeInfo {
  /** ICAO type designator, e.g. "A20N". */
  typecode?: string
  /** ICAO DOC 8643 description code, e.g. "L2J" — landplane, 2 engines, jet. */
  shortDescription?: string
}

/**
 * Engine class from an ICAO DOC 8643 description code ("L2J" → jet).
 *
 * Deliberately narrow: only the engine LETTER is read, and only a multi-engine
 * jet/turboprop/piston is classified. A single-engine turboprop is "SET" and a
 * twin is "MET", which is the same SEP/MEP/SET/MET/JET vocabulary
 * `classifyEngine` already speaks.
 */
function engineFromDescription(
  desc: string | undefined,
): EngineClass | null {
  if (!desc || desc.length !== 3) return null
  const count = Number.parseInt(desc[1], 10)
  const engine = desc[2]
  if (engine === "J") return "jet"
  if (!Number.isFinite(count) || count < 1) return null
  if (engine === "P" || engine === "T") return count > 1 ? "me" : "se"
  return null
}

/** By the CANONICAL registration: a tail is "9V-NCE" by one source and "9VNCE" by another. */
function byRegistration(aircraft: readonly Aircraft[]): Map<string, Aircraft> {
  const out = new Map<string, Aircraft>()
  for (const a of aircraft) {
    const key = normalizeRegistration(a.registration || "")
    if (key) out.set(key, a)
  }
  return out
}

/** A flight's engine class: the pilot's own aircraft record, else the reference database's description. */
export function engineResolver(
  aircraft: readonly Aircraft[],
  referenceTypes?: Map<string, ReferenceTypeInfo>,
): (flight: Pick<FlightLog, "aircraftReg">) => EngineClass | null {
  const byReg = byRegistration(aircraft)
  return (flight) => {
    const reg = normalizeRegistration(flight.aircraftReg || "")
    return classifyEngine(byReg.get(reg)?.engineType) ?? engineFromDescription(referenceTypes?.get(reg)?.shortDescription)
  }
}

/**
 * 90-day recency — three takeoffs and three landings — over the FULL flown
 * history, and the day it lapses.
 *
 * Its own function because the legal page needs it and nothing else from the
 * period aggregate: computing the whole aggregate over every flight ever
 * logged, a detail row per flight included, to read this one figure was most
 * of the dashboard's aggregate cost on its first open.
 */
export function ninetyDayRecency(
  flights: FlightLog[],
  now: Date = new Date(),
): NinetyDayCurrency {
  const recency: NinetyDayCurrency = { takeoffs: 0, landings: 0, current: false, lapseIso: null }
  // In UTC, because `flight.date` is the UTC date of OUT and `legality.ts`
  // reads the lapse against the UTC date too — a local "90 days ago" moved the
  // window a day either side of the lapse it is compared with. And EXCLUSIVE of
  // the day exactly 90 days back: `lapseIso` (below) is the first day the
  // pilot is NOT current, D + 90, so on that day flight D must already be out
  // of the window. Counting it as well made the window 91 days and left the
  // pilot current on the very day the panel says they lapse.
  const ninetyAgoIso = isoPlusDays(
    `${now.getUTCFullYear()}-${(now.getUTCMonth() + 1).toString().padStart(2, "0")}-${now
      .getUTCDate()
      .toString()
      .padStart(2, "0")}`,
    -RECENCY_DAYS,
  )

  // Newest first, so the walk below meets the third event in recency order.
  const recentEvents: Array<{ date: string; takeoffs: number; landings: number }> = []
  for (const flight of flights) {
    if (!flight.date || flight.date <= ninetyAgoIso) continue
    if (!isFlownFlight(flight)) continue
    const to = (flight.dayTakeoffs || 0) + (flight.nightTakeoffs || 0)
    const ldg = (flight.dayLandings || 0) + (flight.nightLandings || 0)
    if (to === 0 && ldg === 0) continue
    recentEvents.push({ date: flight.date, takeoffs: to, landings: ldg })
    recency.takeoffs += to
    recency.landings += ldg
  }
  recentEvents.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))

  recency.current =
    recency.takeoffs >= RECENCY_REQUIRED &&
    recency.landings >= RECENCY_REQUIRED

  // When the count is met, the flight that supplies the THIRD event is what
  // holds it up — recency lapses 90 days after that flight's date, not after
  // the most recent one. Takeoffs and landings lapse independently; the earlier
  // of the two is when the pilot stops being current.
  if (recency.current) {
    const bindingDate = (pick: (e: (typeof recentEvents)[number]) => number): string | null => {
      let count = 0
      for (const e of recentEvents) {
        count += pick(e)
        if (count >= RECENCY_REQUIRED) return e.date
      }
      return null
    }
    const toDate = bindingDate((e) => e.takeoffs)
    const ldgDate = bindingDate((e) => e.landings)
    const earliest =
      toDate && ldgDate ? (toDate < ldgDate ? toDate : ldgDate) : (toDate ?? ldgDate)
    recency.lapseIso = earliest
      ? isoPlusDays(earliest, RECENCY_DAYS)
      : null
  }

  return recency
}

/**
 * A flight's aircraft TYPE, as one ICAO designator — the one answer for every
 * breakdown by type.
 *
 * ONE vocabulary for the type key. The candidate fields are not written by
 * the same producer: `typeDesignator` and the reference `typecode` are ICAO
 * DOC 8643 designators, but `type` and `flight.aircraftType` can still hold
 * a carrier code from an eCrew export ("32N", "32Q", "320"). Unnormalized,
 * one physical fleet showed up as several rows — "32N" (the carrier's
 * A320neo code) sitting beside "A20N" (the same aeroplane's ICAO
 * designator) with the hours split between them, so the type breakdown
 * didn't reconcile against the total and named a type the pilot has never
 * logged.
 *
 * Order is most-authoritative-first: an ICAO designator, then the reference
 * database's answer for the tail, then the looser free-text fields.
 * `normalizeAircraftType` passes anything it doesn't recognise through
 * unchanged, so an unmapped type is still its own row.
 */
export function aircraftTypeResolver(
  aircraft: readonly Aircraft[],
  referenceTypes?: Map<string, ReferenceTypeInfo>,
): (flight: Pick<FlightLog, "aircraftReg" | "aircraftType">) => string {
  const byReg = byRegistration(aircraft)
  return (flight) => {
    const reg = normalizeRegistration(flight.aircraftReg || "")
    const ac = byReg.get(reg)
    const raw = ac?.typeDesignator || referenceTypes?.get(reg)?.typecode || ac?.type || flight.aircraftType
    return normalizeAircraftType(raw || "")
  }
}
