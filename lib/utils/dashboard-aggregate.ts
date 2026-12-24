/**
 * Pure aggregation utilities for the dashboard.
 *
 * Computes period-bounded totals from FlightLog + Aircraft arrays.
 * Decoupled from React for predictability and easy testing.
 *
 * Only flown flights (both outTime + inTime set) are counted — scheduled
 * placeholders in the logbook are excluded so the dashboard reflects
 * actually-flown activity.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import type { Aircraft } from "@/types/entities/aircraft.types"
import type { AutoFillPreferences } from "@/types/db/stores.types"
import { hhmmToMinutes } from "./time"
import { isFlownFlight } from "./flight-calculations"
import { isPositioningEntry } from "./entry-type"
import { sortFlights } from "./flight-sort"
import { normalizeRegistration } from "./string"
import { normalizeAircraftType } from "./parsers/shared/aircraft-type-map"
import { TIME_CATEGORIES } from "./logbook-rules"

export type AutoFillKey = keyof AutoFillPreferences

/**
 * Maps each AutoFill key to the FlightLog field that stores its time — read
 * off the one category table (`lib/utils/logbook-rules.ts`), so a category
 * added there is totalled here too.
 */
const AUTO_FILL_FIELD_MAP: Partial<Record<AutoFillKey, keyof FlightLog>> = Object.fromEntries(
  TIME_CATEGORIES.map((c) => [c.autoFill, c.field]),
)

export type AutoFillMinutes = Record<AutoFillKey, number>

function emptyAutoFillMinutes(): AutoFillMinutes {
  return {
    night: 0, pic: 0, sic: 0, p1us: 0,
    dualRcvd: 0, dualGiven: 0, xc: 0, ifr: 0,
    actualInst: 0, simInst: 0, multiPilot: 0, solo: 0,
  }
}

export interface DashboardAggregates {
  totals: {
    flightMinutes: number
    simMinutes: number
    blockMinutes: number
    flightCount: number
  }
  dayMinutes: number
  nightMinutes: number
  xcMinutes: number
  actualIRMinutes: number
  simIRMinutes: number
  dualMinutes: number
  instructorMinutes: number
  picMinutes: number
  sicMinutes: number
  takeoffs: number
  landings: number
  byCategory: {
    airplane: number
    rotorcraft: number
    glider: number
    other: number
  }
  byEngine: {
    se: number
    me: number
    jet: number
  }
  byAutoFillField: AutoFillMinutes
  topTypes: Array<{ type: string; minutes: number }>
  /** Rolling 90-day takeoff + landing recency (3 of each).
   *  Always computed against the full flight history, NOT the period filter. */
  ninetyDayCurrency: NinetyDayCurrency
  /** Flown flights inside the period filter, newest first. */
  periodFlights: PeriodFlight[]
}

/**
 * A flight in the period, carrying enough to answer "what was this flight?"
 * without leaving the dashboard.
 *
 * The dashboard row shows date / number / route / block; expanding it shows the
 * rest. Everything here is already in hand while the aggregator walks the
 * flights, so the detail costs a few field copies rather than a second pass or
 * a per-row read when a row opens.
 */
export interface PeriodFlight {
  id: string
  date: string
  flightNumber: string
  departureIcao: string
  arrivalIcao: string
  departureIata: string
  arrivalIata: string
  blockMinutes: number
  /** OOOI, verbatim — formatted by the consumer through `formatClockDisplay`
   *  so the user's `clockSeparator` governs them. */
  outTime: string
  offTime: string
  onTime: string
  inTime: string
  flightMinutes: number
  nightMinutes: number
  aircraftReg: string
  aircraftType: string
  pilotRole: string
  pilotFlying: boolean
  takeoffs: number
  landings: number
}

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

/** Every total at zero — a fresh object each time, since the aggregate fills it in place. */
function emptyAggregates(): DashboardAggregates {
  return {
    totals: { flightMinutes: 0, simMinutes: 0, blockMinutes: 0, flightCount: 0 },
    dayMinutes: 0,
    nightMinutes: 0,
    xcMinutes: 0,
    actualIRMinutes: 0,
    simIRMinutes: 0,
    dualMinutes: 0,
    instructorMinutes: 0,
    picMinutes: 0,
    sicMinutes: 0,
    takeoffs: 0,
    landings: 0,
    byCategory: { airplane: 0, rotorcraft: 0, glider: 0, other: 0 },
    byEngine: { se: 0, me: 0, jet: 0 },
    byAutoFillField: emptyAutoFillMinutes(),
    topTypes: [],
    ninetyDayCurrency: { takeoffs: 0, landings: 0, current: false, lapseIso: null },
    periodFlights: [],
  }
}
const EMPTY = emptyAggregates()

/** Days a takeoff/landing counts toward recency. */
const RECENCY_DAYS = 90
/** Takeoffs (and landings) required inside that window. */
const RECENCY_REQUIRED = 3

function isoPlusDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function classifyCategory(category: string | undefined): keyof DashboardAggregates["byCategory"] {
  if (!category) return "other"
  const c = category.toLowerCase()
  if (c.includes("airplane") || c.includes("aeroplane") || c.includes("fixed")) return "airplane"
  if (c.includes("rotor") || c.includes("helicopter")) return "rotorcraft"
  if (c.includes("glider") || c.includes("sailplane")) return "glider"
  return "other"
}

function classifyEngine(engineType: string | undefined): keyof DashboardAggregates["byEngine"] | null {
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

export interface AggregateInput {
  flights: FlightLog[]
  aircraft: Aircraft[]
  /**
   * The reference fleet, keyed on the CANONICAL registration.
   *
   * `aircraft` above is only what the pilot has created by hand in their own
   * aircraft list; the reference database tags every registration the app has
   * ever resolved with its ICAO type. Without this second lookup a flight on a
   * tail that was never added by hand produced no type row at all, so the type
   * breakdown silently came up short against the total beside it.
   */
  referenceTypes?: Map<string, ReferenceTypeInfo>
  fromIso: string
  toIso: string
  now?: Date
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
): keyof DashboardAggregates["byEngine"] | null {
  if (!desc || desc.length !== 3) return null
  const count = Number.parseInt(desc[1], 10)
  const engine = desc[2]
  if (engine === "J") return "jet"
  if (!Number.isFinite(count) || count < 1) return null
  if (engine === "P" || engine === "T") return count > 1 ? "me" : "se"
  return null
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
 * breakdown by type (the Summary's, Experience's).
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
  const byReg = new Map<string, Aircraft>()
  for (const a of aircraft) {
    const key = normalizeRegistration(a.registration || "")
    if (key) byReg.set(key, a)
  }
  return (flight) => {
    const reg = normalizeRegistration(flight.aircraftReg || "")
    const ac = byReg.get(reg)
    const raw = ac?.typeDesignator || referenceTypes?.get(reg)?.typecode || ac?.type || flight.aircraftType
    return normalizeAircraftType(raw || "")
  }
}

export function aggregateDashboard({
  flights,
  aircraft,
  referenceTypes,
  fromIso,
  toIso,
  now = new Date(),
}: AggregateInput): DashboardAggregates {
  if (!flights.length) return EMPTY

  // Keyed on the CANONICAL registration (`normalizeRegistration`: uppercase,
  // all non-alphanumerics stripped), not a bare `.toUpperCase()`. A tail is
  // spelled "9V-NCE" by one source and "9VNCE" by another — an eCrew import, a
  // LogTen migration, OCR, a manual entry — and an exact-string map silently
  // missed every flight whose spelling differed from its aircraft record's.
  // A miss costs the flight its engine class (so the SE/ME/Jet split under-counts
  // against the flight total) AND its type row.
  const regToAircraft = new Map<string, Aircraft>()
  for (const a of aircraft) {
    const key = normalizeRegistration(a.registration || "")
    if (key) regToAircraft.set(key, a)
  }

  const typeOf = aircraftTypeResolver(aircraft, referenceTypes)

  const result = emptyAggregates()

  // Recency is computed against the full flown history, independent of the
  // period filter — a 7-day period does not make a pilot un-current.
  result.ninetyDayCurrency = ninetyDayRecency(flights, now)

  const typeMinutes = new Map<string, number>()

  for (const flight of flights) {
    if (!flight.date) continue

    // Simulator sessions are logged as flight entries but must NOT count as
    // flown flights (no flight/block hours, no landings). They contribute
    // only their simulator-instrument time to the sim totals.
    if (flight.isSimulator) {
      if (flight.date >= fromIso && flight.date <= toIso) {
        const simM = hhmmToMinutes(flight.simulatedInstrumentTime)
        result.totals.simMinutes += simM
        result.simIRMinutes += simM
        result.byAutoFillField.simInst += simM
      }
      continue
    }

    // A positioning sector is duty, not flying: no hours, no landings, and not
    // one of the period's flights.
    if (isPositioningEntry(flight)) continue

    // Exclude scheduled / not-yet-flown placeholders.
    if (!isFlownFlight(flight)) continue

    const inRange = flight.date >= fromIso && flight.date <= toIso
    if (!inRange) continue

    const blockM = hhmmToMinutes(flight.blockTime)
    const flightM = hhmmToMinutes(flight.flightTime) || blockM
    const simM = hhmmToMinutes(flight.simulatedInstrumentTime)

    result.totals.flightMinutes += flightM
    result.totals.simMinutes += simM
    result.totals.blockMinutes += blockM
    result.totals.flightCount += 1

    // Day IS the block less the night (`calculateDayTime`), worked out here
    // rather than read off the stored figure: an entry that never had it
    // written (an import, a night figure typed in) drew the bar all night.
    const nightM = hhmmToMinutes(flight.nightTime)
    result.dayMinutes += Math.max(0, blockM - nightM)
    result.nightMinutes += nightM
    result.xcMinutes += hhmmToMinutes(flight.crossCountryTime)
    result.actualIRMinutes += hhmmToMinutes(flight.actualInstrumentTime)
    result.simIRMinutes += simM
    result.dualMinutes += hhmmToMinutes(flight.dualTime)
    result.instructorMinutes += hhmmToMinutes(flight.instructorTime)
    result.picMinutes += hhmmToMinutes(flight.picTime)
    result.sicMinutes += hhmmToMinutes(flight.sicTime)
    result.takeoffs += (flight.dayTakeoffs || 0) + (flight.nightTakeoffs || 0)
    result.landings += (flight.dayLandings || 0) + (flight.nightLandings || 0)

    result.periodFlights.push({
      id: flight.id,
      date: flight.date,
      flightNumber: flight.flightNumber || "",
      departureIcao: flight.departureIcao || "",
      arrivalIcao: flight.arrivalIcao || "",
      departureIata: flight.departureIata || "",
      arrivalIata: flight.arrivalIata || "",
      blockMinutes: blockM,
      outTime: flight.outTime || "",
      offTime: flight.offTime || "",
      onTime: flight.onTime || "",
      inTime: flight.inTime || "",
      flightMinutes: flightM,
      nightMinutes: hhmmToMinutes(flight.nightTime),
      aircraftReg: flight.aircraftReg || "",
      aircraftType: flight.aircraftType || "",
      pilotRole: flight.pilotRole || "",
      pilotFlying: Boolean(flight.pilotFlying),
      takeoffs: (flight.dayTakeoffs || 0) + (flight.nightTakeoffs || 0),
      landings: (flight.dayLandings || 0) + (flight.nightLandings || 0),
    })

    for (const key of Object.keys(AUTO_FILL_FIELD_MAP) as AutoFillKey[]) {
      const field = AUTO_FILL_FIELD_MAP[key]
      if (!field) continue
      const value = flight[field]
      if (typeof value === "string") {
        result.byAutoFillField[key] += hhmmToMinutes(value)
      }
    }

    // Everything attributed to an aircraft is attributed in BLOCK minutes.
    //
    // This widget's headline ring, the day/night tiles beside it and the
    // per-flight list are all block time — chocks-off to chocks-on, which is
    // what an airline logbook records — but the category, engine and type
    // breakdowns used to accumulate FLIGHT time (off→on, i.e. block minus
    // taxi). Two clocks under one heading: the engine split read ~8 hours
    // lower than the total directly above it, and the type rows could never
    // sum to it however well the join worked.
    const attributedM = blockM

    const reg = normalizeRegistration(flight.aircraftReg || "")
    const ac = regToAircraft.get(reg)
    // The reference database is consulted whenever the pilot's own aircraft
    // list has no answer — see `referenceTypes` above.
    const ref = referenceTypes?.get(reg)

    const cat = classifyCategory(ac?.category)
    result.byCategory[cat] += attributedM

    const eng = classifyEngine(ac?.engineType) ?? engineFromDescription(ref?.shortDescription)
    if (eng) result.byEngine[eng] += attributedM

    const typeKey = typeOf(flight)
    if (typeKey) {
      typeMinutes.set(typeKey, (typeMinutes.get(typeKey) ?? 0) + attributedM)
    }
  }

  result.topTypes = Array.from(typeMinutes.entries())
    .map(([type, minutes]) => ({ type, minutes }))
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 3)

  // The ONE list order (date, out time, departure, id) — the same comparator the
  // logbook uses. Sorting on the date alone left same-day sectors in whatever
  // order the table returned them, so a day's legs could swap places between
  // renders and read in a different order here than in the logbook.
  result.periodFlights = sortFlights(result.periodFlights)

  return result
}

