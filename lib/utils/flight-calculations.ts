/**
 * Flight calculation utilities
 * Handles automatic calculation of derived fields
 */

import { calculateDuration, subtractHHMM, isValidHHMM, hhmmToMinutes, minutesToHHMM } from "./time"
import { TAXI_IN_MIN, TAXI_OUT_MIN } from "@/lib/lookup/taxi"
import { isNight, calculateNightTimeComplete } from "./night-time"
import type { Airport } from "@/types/entities/airport.types"
import type { FlightLog, Approach, PilotRole, ManualOverrides } from "@/types/entities/flight.types"
import { DEFAULT_LOGGING_PREFERENCES, type AutoFillPreferences } from "@/types/db/stores.types"
import { inferPilotFlying, inferPilotRole, isMultiPilotFlight, isSoloFlight, UNSTATED_ROLE } from "./flight-evidence"
import { WHOLE_FLIGHT_FIELDS } from "./logbook-rules"
import { isOperatedFlight, isPositioningEntry, isSimulatorEntry, positioningPatch, simulatorRepairPatch } from "./entry-type"

/**
 * A flight is "flown" once both OOOI gate times are populated.
 * Scheduled/placeholder entries without outTime or inTime are excluded
 * from dashboard totals and FDP current-window calculations.
 */
export function isFlownFlight(flight: Pick<FlightLog, "outTime" | "inTime">): boolean {
  return Boolean(flight.outTime && flight.inTime)
}

/**
 * Is it an entry of the logbook: flown by its OUT and IN, or kept as a total
 * alone (a migrated or back-filled one). Totals, recency, the printed book, the
 * CSV, the cards and the search all ask this; counted by OUT and IN, 1:30 with
 * no times was in the CSV, in no total, and "not logged" on its card (2 Jan
 * 2027). What needs the TIMES (duty, rest, the limits) asks `isFlownFlight`.
 */
export function isLoggedFlight(flight: Pick<FlightLog, "outTime" | "inTime"> & Partial<Pick<FlightLog, "blockTime">>): boolean {
  return isFlownFlight(flight) || (!!flight.blockTime && flight.blockTime !== "00:00" && flight.blockTime !== "0:00")
}

/**
 * Calculate block time from out/in times
 */
export function calculateBlockTime(outTime: string, inTime: string): string {
  return calculateDuration(outTime, inTime)
}

/**
 * Calculate flight time from off/on times
 */
export function calculateFlightTime(offTime: string, onTime: string): string {
  return calculateDuration(offTime, onTime)
}

/**
 * The airborne window to compute from: OFF/ON when the flight records both,
 * otherwise OUT/IN. OFF and ON are the times a pilot most often forgets to
 * note, and OUT/IN — which the company records — are the next best evidence
 * of when the aeroplane flew (the owner's rule). Without the fallback every
 * flight missing them held a flight time of 00:00 and no takeoff or landing,
 * which no recalculation would ever put right. `fromGate` says which it was.
 */
export function airborneTimes(f: {
  outTime?: string | null
  offTime?: string | null
  onTime?: string | null
  inTime?: string | null
  flightNumber?: string | null
  departureIcao?: string | null
  departureIata?: string | null
  arrivalIcao?: string | null
  arrivalIata?: string | null
  blockTime?: string | null
  importSource?: FlightLog["importSource"] | null
}): { off: string; on: string; fromGate: boolean } | null {
  const ok = (t: string | null | undefined): t is string => !!t && isValidHHMM(t)
  if (ok(f.offTime) && ok(f.onTime)) return { off: f.offTime, on: f.onTime, fromGate: false }
  // A return to ramp moved and came back without leaving the ground: its
  // OUT/IN are block time and nothing else.
  if (isReturnToRamp(f)) return null
  if (ok(f.outTime) && ok(f.inTime)) return { off: f.outTime, on: f.inTime, fromGate: true }
  return null
}

/**
 * When the wheels left and met the ground, for the SUN alone: OFF and ON where
 * they are logged, else the gate time and a usual taxi. Off blocks at dusk and
 * airborne a quarter of an hour later is a night takeoff; read at the gate, 5 of
 * the owner's 7 flights at dawn or dusk came out wrong, two of them over a
 * company figure that was right (27 Dec 2026). Never a time shown or stored.
 */
export function wheelsTimes(f: Parameters<typeof airborneTimes>[0]): { off: string; on: string } | null {
  const airborne = airborneTimes(f)
  if (!airborne?.fromGate) return airborne
  const out = hhmmToMinutes(airborne.off)
  const block = (hhmmToMinutes(airborne.on) - out + 1440) % 1440
  const taxis = block > TAXI_OUT_MIN + TAXI_IN_MIN
  const at = (min: number) => minutesToHHMM(((min % 1440) + 1440) % 1440)
  const logged = (t: string | null | undefined) => (t && isValidHHMM(t) ? t : null)
  return {
    off: logged(f.offTime) ?? (taxis ? at(out + TAXI_OUT_MIN) : airborne.off),
    on: logged(f.onTime) ?? (taxis ? at(out + block - TAXI_IN_MIN) : airborne.on),
  }
}

/** Longest block a row of the crew logbook report is read as one for: no airliner takes off, comes round and taxis in inside it. */
const RETURN_TO_RAMP_MAX_MIN = 30

/**
 * A RETURN TO RAMP — the company's "627R": the aeroplane pushed back and came
 * back to the stand before take-off. It is the flight number with an R, from
 * and to the same airport, with no OFF/ON. The company counts its block time
 * (the schedule report's Block Hours include it) but no landing, so it is
 * logged with its block and no flight time, takeoff or landing. The R is
 * required: a circuit flight also starts and ends at one airport, and does fly.
 * The crew logbook report prints no numbers: a row of ITS is told by a block too
 * short to have flown in (never a flight entered by hand, which may be a circuit).
 */
export function isReturnToRamp(f: {
  flightNumber?: string | null
  offTime?: string | null
  onTime?: string | null
  departureIcao?: string | null
  departureIata?: string | null
  arrivalIcao?: string | null
  arrivalIata?: string | null
  blockTime?: string | null
  importSource?: FlightLog["importSource"] | null
}): boolean {
  const number = (f.flightNumber || "").trim()
  const block = hhmmToMinutes(f.blockTime || "00:00")
  if (number ? !/\dR$/i.test(number) : f.importSource !== "logbook" || block <= 0 || block > RETURN_TO_RAMP_MAX_MIN) return false
  if (f.offTime || f.onTime) return false
  const dep = (f.departureIcao || f.departureIata || "").toUpperCase()
  const arr = (f.arrivalIcao || f.arrivalIata || "").toUpperCase()
  return !!dep && dep === arr
}

/**
 * The flight time a stored row SHOULD carry when it records no OFF/ON and
 * holds none — `airborneTimes`' gate fallback, for rows written before it.
 * Empty when there is nothing to fix: a simulator (no flight time at all), a
 * row with OFF/ON (the recalculation owns it), a figure already there.
 */
export function flightTimeRepairPatch(f: Partial<FlightLog>): Partial<FlightLog> {
  if (!isOperatedFlight({ entryType: f.entryType, isSimulator: f.isSimulator })) return {}
  if (hhmmToMinutes(f.flightTime || "00:00") > 0) return {}
  const airborne = airborneTimes(f)
  if (!airborne?.fromGate) return {}
  const flightTime = calculateFlightTime(airborne.off, airborne.on)
  return hhmmToMinutes(flightTime) > 0 ? { flightTime } : {}
}

export const ROLE_TIME_FIELDS = ["picTime", "sicTime", "picusTime", "dualTime", "instructorTime"] as const

/** The hour categories a pilot can set to "the block" — every one but night, which the sun decides. */
export const BLOCK_FOLLOWING_FIELDS = [
  ...ROLE_TIME_FIELDS,
  "soloTime",
  "multiPilotTime",
  "crossCountryTime",
  "ifrTime",
  "actualInstrumentTime",
  "simulatedInstrumentTime",
] as const satisfies ReadonlyArray<keyof FlightLog & keyof ManualOverrides>

export type BlockFollowingField = (typeof BLOCK_FOLLOWING_FIELDS)[number]

export function isBlockFollowingField(field: string | null | undefined): field is BlockFollowingField {
  return !!field && (BLOCK_FOLLOWING_FIELDS as readonly string[]).includes(field)
}

/**
 * Where an hour category stands, from the pilot's point of view:
 *
 * - `auto` — nobody set it; its auto-fill rule decides.
 * - `block` — set, and equal to the block time. That is what tapping
 *   "USE x:xx" means — "this was all of it" — so it FOLLOWS the block when
 *   OUT or IN moves, and is not a lock. A figure that happens to equal the
 *   block reads the same way, which is how a reopened flight still knows.
 * - `pinned` — set to anything else. That figure is the pilot's own, and no
 *   recalculation touches it.
 *
 * The form and every recalculation pass decide with this one function.
 */
export function categoryState(
  flight: Partial<FlightLog>,
  field: BlockFollowingField,
  overrides: ManualOverrides = flight.manualOverrides ?? {}
): "auto" | "block" | "pinned" {
  if (!overrides[field]) return "auto"
  const value = hhmmToMinutes((flight[field] as string | undefined) || "00:00")
  return value === hhmmToMinutes(flight.blockTime || "00:00") ? "block" : "pinned"
}

type AutoCategory = Exclude<BlockFollowingField, (typeof ROLE_TIME_FIELDS)[number]>

/**
 * What the Auto-fill rules make of every hour category but the roles and
 * night; one whose rule is off, or cannot tell, is absent. The form and the
 * store's recalculation both read it here: the form had a copy of its own with
 * no IFR in it, so a flight logged there with IFR on read 0:00 until the pilot
 * put it in (TR536, 27 Dec 2026).
 */
export function autoCategoryTimes(
  flight: Partial<FlightLog>,
  blockTime: string,
  flightTime: string,
  autoFill?: Partial<AutoFillPreferences> | null,
): Partial<Record<AutoCategory, string>> {
  const { departureIcao: dep, arrivalIcao: arr } = flight
  return {
    // Every airport left for another is cross-country.
    ...(autoFill?.xc !== false && dep && arr ? { crossCountryTime: dep !== arr ? blockTime : "00:00" } : {}),
    // The block, when the flight's own record shows a multi-pilot crew.
    ...(autoFill?.multiPilot !== false ? { multiPilotTime: isMultiPilotFlight(flight) ? blockTime : "00:00" } : {}),
    // Opt-in: a record cannot see passengers (`isSoloFlight`).
    ...(autoFill?.solo === true ? { soloTime: isSoloFlight(flight) ? blockTime : "00:00" } : {}),
    // The BLOCK, as every other category of the logbook's hours is.
    ...(autoFill?.ifr === true ? { ifrTime: blockTime } : {}),
    ...(autoFill?.actualInst === true ? { actualInstrumentTime: flightTime } : {}),
    ...(autoFill?.simInst === true ? { simulatedInstrumentTime: flightTime } : {}),
  }
}

const isEmptyFigure = (v: unknown) => !v || v === "00:00"

/**
 * The pins a flight keeps as it BEGINS (its first OUT or IN): one put on an
 * empty figure before then is no figure of the pilot's. A + and a − tapped on
 * Day Takeoffs the night before left it "set by hand" at 0, and the takeoff
 * flown the next morning was never counted (TR536, 27 Dec 2026). The same
 * object when there is nothing to let go.
 */
export function pinsOnceBegun(
  before: Partial<FlightLog>,
  pins: ManualOverrides = before.manualOverrides ?? {},
): ManualOverrides {
  if (before.outTime || before.inTime) return pins
  if (!isOperatedFlight({ entryType: before.entryType, isSimulator: before.isSimulator })) return pins
  const idle = (Object.keys(pins) as (keyof ManualOverrides)[]).filter((k) => pins[k] && isEmptyFigure(before[k as keyof FlightLog]))
  return idle.length === 0 ? pins : { ...pins, ...Object.fromEntries(idle.map((k) => [k, false])) }
}

const COUNT_PAIRS = [["dayTakeoffs", "nightTakeoffs"], ["dayLandings", "nightLandings"]] as const
type CountField = (typeof COUNT_PAIRS)[number][number]

/**
 * The pins after a count is changed by hand: the pilot's, unless that puts its
 * pair (day and night) back to what the app works out by itself (`worked`,
 * null while it cannot).
 */
export function pinsAfterCount(
  pins: ManualOverrides,
  field: CountField,
  counts: Partial<Pick<FlightLog, CountField>>,
  worked: Partial<Pick<FlightLog, CountField>> | null,
): ManualOverrides {
  const pair = COUNT_PAIRS.find((p) => (p as readonly string[]).includes(field))!
  const asWorked = !!worked && pair.every((k) => (counts[k] ?? 0) === (worked[k] ?? 0))
  return asWorked ? { ...pins, [pair[0]]: false, [pair[1]]: false } : { ...pins, [field]: true }
}

/**
 * Calculate day time (Total block time minus night time)
 */
export function calculateDayTime(blockTime: string, nightTime: string): string {
  return subtractHHMM(blockTime, nightTime)
}

/**
 * Whether an airport carries a usable position. A custom airport saved with
 * its coordinates left blank is stored as 0 / 0 (`parseFloat("") || 0`) — a
 * point in the Gulf of Guinea — and a type check alone accepted it, so a
 * Singapore departure at 20:00 local was classified by the sun off West
 * Africa: day, not night. A missing longitude was not checked at all.
 */
export function hasCoordinates(airport: Pick<Airport, "latitude" | "longitude"> | null | undefined): boolean {
  if (!airport) return false
  const { latitude: lat, longitude: lon } = airport
  if (typeof lat !== "number" || typeof lon !== "number") return false
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false
  return !(lat === 0 && lon === 0)
}

/**
 * The UTC instant of a clock time on a flight. A flight is keyed on the UTC
 * date of its OUT, so a time earlier in the day than OUT (an OFF at 00:07
 * after an OUT at 23:52) belongs to the NEXT day — read on `date` it was a
 * whole day early, and the sun a day early is a different sun at twilight.
 */
export function instantOnFlight(date: string, time: string, outTime?: string): Date {
  const [hours, mins] = time.split(":").map(Number)
  const [y, m, d] = date.split("-").map(Number)
  const at = new Date(Date.UTC(y, m - 1, d, hours, mins, 0, 0))
  if (outTime && isValidHHMM(outTime) && hhmmToMinutes(time) < hhmmToMinutes(outTime)) {
    at.setUTCDate(at.getUTCDate() + 1)
  }
  return at
}

/**
 * Check if takeoff is at night
 */
export function isTakeoffAtNight(
  date: string,
  offTime: string,
  airport: Airport | null,
  outTime?: string
): boolean {
  if (!date || !offTime || !airport || !isValidHHMM(offTime) || !hasCoordinates(airport)) return false
  return isNight(instantOnFlight(date, offTime, outTime), airport.latitude as number, airport.longitude as number)
}

/**
 * Check if landing is at night
 */
export function isLandingAtNight(
  date: string,
  offTime: string,
  onTime: string,
  airport: Airport | null,
  outTime?: string
): boolean {
  if (!date || !onTime || !offTime || !airport || !isValidHHMM(onTime) || !hasCoordinates(airport)) return false
  const offDate = instantOnFlight(date, offTime, outTime)
  const onDate = instantOnFlight(date, onTime)
  while (onDate <= offDate) onDate.setUTCDate(onDate.getUTCDate() + 1)
  return isNight(onDate, airport.latitude as number, airport.longitude as number)
}

type ToLdgCounts = Partial<Pick<FlightLog, "dayTakeoffs" | "nightTakeoffs" | "dayLandings" | "nightLandings">>

/**
 * Calculate takeoffs and landings
 *
 * `logged` — the counts the flight holds. At an airport with no position (not
 * on this device yet, or a custom one saved blank) the sun cannot say day or
 * night, so what is logged there stands: worked out against the gap, a
 * landing went to zero and was saved so (Dec 2026).
 */
export function calculateTakeoffsLandings(
  date: string,
  offTime: string,
  onTime: string,
  depAirport: Airport | null,
  arrAirport: Airport | null,
  pilotFlying: boolean,
  outTime?: string,
  logged?: ToLdgCounts
): {
  dayTakeoffs: number
  dayLandings: number
  nightTakeoffs: number
  nightLandings: number
} {
  const result = {
    dayTakeoffs: 0,
    dayLandings: 0,
    nightTakeoffs: 0,
    nightLandings: 0,
  }

  if (!pilotFlying) return result

  if (!hasCoordinates(depAirport) && (logged?.dayTakeoffs || logged?.nightTakeoffs)) {
    result.dayTakeoffs = logged.dayTakeoffs ?? 0
    result.nightTakeoffs = logged.nightTakeoffs ?? 0
  } else if (offTime && isValidHHMM(offTime) && depAirport) {
    const takeoffNight = isTakeoffAtNight(date, offTime, depAirport, outTime)
    if (takeoffNight) {
      result.nightTakeoffs = 1
    } else {
      result.dayTakeoffs = 1
    }
  }

  if (!hasCoordinates(arrAirport) && (logged?.dayLandings || logged?.nightLandings)) {
    result.dayLandings = logged.dayLandings ?? 0
    result.nightLandings = logged.nightLandings ?? 0
  } else if (onTime && isValidHHMM(onTime) && arrAirport) {
    const landingNight = isLandingAtNight(date, offTime, onTime, arrAirport, outTime)
    if (landingNight) {
      result.nightLandings = 1
    } else {
      result.dayLandings = 1
    }
  }

  return result
}

/**
 * Calculate role times based on pilot role
 */
export function calculateRoleTimes(
  blockTime: string,
  pilotRole: PilotRole
): {
  picTime: string
  sicTime: string
  picusTime: string
  dualTime: string
  instructorTime: string
} {
  const result = {
    picTime: "00:00",
    sicTime: "00:00",
    picusTime: "00:00",
    dualTime: "00:00",
    instructorTime: "00:00",
  }

  if (!blockTime || blockTime === "00:00") return result

  switch (pilotRole) {
    case "PIC":
      result.picTime = blockTime
      break
    case "SIC":
      result.sicTime = blockTime
      break
    case "PICUS":
      result.picusTime = blockTime
      break
    case "Dual":
      result.dualTime = blockTime
      break
    case "Instructor":
      result.instructorTime = blockTime
      result.picTime = blockTime
      break
  }

  return result
}

/**
 * Determine if an approach type is precision or non-precision
 */
export function getApproachCategory(type: string): Approach["category"] {
  const precisionApproaches = ["ILS", "GLS", "PAR", "MLS"]
  return precisionApproaches.includes(type.toUpperCase()) ? "precision" : "non-precision"
}

/** How a flight the pilot creates starts — from Settings › Logging. */
export interface NewFlightStart {
  pilotFlying?: boolean
  pilotRole?: PilotRole
}

/**
 * An empty flight log. Who flew it and in what role are the pilot's settings
 * (`start`, from Settings › Logging); with none given, the settings' own
 * defaults apply — never a constant chosen here.
 */
export function createEmptyFlightLog(
  start: NewFlightStart = {}
): Omit<FlightLog, "id" | "createdAt" | "updatedAt" | "syncStatus"> {
  return {
    date: new Date().toISOString().split("T")[0],
    flightNumber: "",
    aircraftReg: "",
    aircraftType: "",
    departureIcao: "",
    departureIata: "",
    arrivalIcao: "",
    arrivalIata: "",
    departureTimezone: 0,
    arrivalTimezone: 0,
    scheduledOut: "",
    scheduledIn: "",
    outTime: "",
    offTime: "",
    onTime: "",
    inTime: "",
    blockTime: "00:00",
    flightTime: "00:00",
    nightTime: "00:00",
    dayTime: "00:00",
    picId: "",
    picName: "",
    sicId: "",
    sicName: "",
    additionalCrew: [],
    pilotFlying: start.pilotFlying ?? DEFAULT_LOGGING_PREFERENCES.newFlightPilotFlying,
    pilotRole: start.pilotRole ?? UNSTATED_ROLE,
    picTime: "00:00",
    sicTime: "00:00",
    picusTime: "00:00",
    dualTime: "00:00",
    instructorTime: "00:00",
    dayTakeoffs: 0,
    dayLandings: 0,
    nightTakeoffs: 0,
    nightLandings: 0,
    autolands: 0,
    remarks: "",
    endorsements: "",
    manualOverrides: {},
    ifrTime: "00:00",
    actualInstrumentTime: "00:00",
    simulatedInstrumentTime: "00:00",
    crossCountryTime: "00:00",
    multiPilotTime: "00:00",
    soloTime: "00:00",
    approaches: [],
    holds: 0,
    ipcIcc: false,
  }
}

/**
 * The categories that follow a change of block time: every one in the `block`
 * state on the row as it was, set to the new block. A category the same edit
 * writes itself is the writer's; this never overrides it. Empty when the block
 * does not change.
 */
export function blockFollowersPatch(existing: Partial<FlightLog>, updates: Partial<FlightLog>): Partial<FlightLog> {
  const next = updates.blockTime
  if (next == null || hhmmToMinutes(next) === hhmmToMinutes(existing.blockTime || "00:00")) return {}
  const overrides = updates.manualOverrides ?? existing.manualOverrides ?? {}
  const patch: Partial<FlightLog> = {}
  for (const field of BLOCK_FOLLOWING_FIELDS) {
    if (field in updates) continue
    const state = categoryState(existing, field, overrides)
    // One an Auto-fill rule wrote as the whole block, whose switch is off now:
    // no recalculation reaches it, and it was left at the old block (01:16
    // IFR on a 01:15 flight, in the owner's logbook).
    const wasBlock = state === "auto" && WHOLE_FLIGHT_FIELDS.has(field) && hhmmToMinutes(existing[field] || "00:00") > 0 && hhmmToMinutes(existing[field] || "00:00") === hhmmToMinutes(existing.blockTime || "00:00")
    if (state === "block" || wasBlock) patch[field] = next
  }
  return patch
}

/**
 * What an edit that takes a time off a flight takes with it. A recalculation
 * only ever works figures OUT, so an IN stamped and undone on the Flight Deck
 * left its block, night and role time in the logbook with no IN, and an ON its
 * flight time and landing. With no OUT and IN any more the block goes, and
 * with nothing left to say when it was airborne the flight time and the counts
 * — none of it where pinned, and not a block or flight time that was never
 * those times' (typed, or migrated).
 */
export function unflownPatch(existing: Partial<FlightLog>, updates: Partial<FlightLog>): Partial<FlightLog> {
  const off = (["outTime", "offTime", "onTime", "inTime"] as const).some((k) => k in updates && !updates[k] && !!existing[k])
  if (!off || !isOperatedFlight({ entryType: existing.entryType, isSimulator: existing.isSimulator })) return {}
  const after = { ...existing, ...updates }
  const pins = after.manualOverrides ?? {}
  const same = (a: string | undefined, b: string) => hhmmToMinutes(a || "00:00") === hhmmToMinutes(b)
  const patch: Partial<FlightLog> = {}

  const had = existing.outTime && existing.inTime ? calculateBlockTime(existing.outTime, existing.inTime) : null
  if (had !== null && same(existing.blockTime, had) && !(after.outTime && after.inTime) && same(updates.blockTime, "00:00")) {
    patch.blockTime = "00:00"
    patch.dayTime = "00:00"
    if (!pins.nightTime) patch.nightTime = "00:00"
    for (const f of BLOCK_FOLLOWING_FIELDS) if (categoryState(existing, f, pins) !== "pinned") patch[f] = "00:00"
  }
  const flew = airborneTimes(existing)
  if (flew && !airborneTimes(after) && same(existing.flightTime, calculateFlightTime(flew.off, flew.on)) && same(updates.flightTime, "00:00")) {
    patch.flightTime = "00:00"
    for (const pair of COUNT_PAIRS) if (!pair.some((k) => pins[k])) for (const k of pair) patch[k] = 0
  }
  return patch
}

/**
 * Recalculate all derived fields for a flight
 * Respects manual overrides and auto-fill preferences
 */
export function recalculateFlightFields(
  flight: Partial<FlightLog>,
  depAirport: Airport | null,
  arrAirport: Airport | null,
  /** The pilot's Auto-fill switches. Left out, every category was filled, the ones turned off included: say `undefined` only where they could not be read. */
  autoFill: AutoFillPreferences | undefined
): Partial<FlightLog> {
  // A simulator has nothing to derive — its duration is its own field, and a
  // block time computed from its OUT/IN would reach every flight-hour total.
  if (isSimulatorEntry({ entryType: flight.entryType, isSimulator: flight.isSimulator })) {
    return simulatorRepairPatch(flight)
  }
  // Nor has a positioning sector: the pilot was carried, not flying.
  if (isPositioningEntry({ entryType: flight.entryType, isSimulator: flight.isSimulator })) {
    return positioningPatch(flight)
  }

  const updates: Partial<FlightLog> = {}
  const overrides = flight.manualOverrides || {}

  // Block time (always recalculate - this is the base)
  if (flight.outTime && flight.inTime) {
    updates.blockTime = calculateBlockTime(flight.outTime, flight.inTime)
  }

  // Flight time — off→on, or out→in when the flight records no OFF/ON
  const airborne = airborneTimes(flight)
  if (airborne) {
    updates.flightTime = calculateFlightTime(airborne.off, airborne.on)
  }

  // Night time — gated by autoFill.night (defaults to true if no prefs)
  const shouldCalcNight = autoFill?.night !== false
  if (
    shouldCalcNight &&
    !overrides.nightTime &&
    flight.date &&
    flight.outTime &&
    flight.inTime &&
    // Without a real position at BOTH ends there is no night time to compute
    // — leave the stored figure alone rather than writing a sun-angle answer
    // for 0°N 0°E, or 00:00 over a value the pilot already has.
    hasCoordinates(depAirport) &&
    hasCoordinates(arrAirport)
  ) {
    const nightResult = calculateNightTimeComplete(
      flight.date,
      flight.outTime,
      flight.offTime || "",
      flight.onTime || "",
      flight.inTime,
      { lat: depAirport!.latitude as number, lon: depAirport!.longitude as number },
      { lat: arrAirport!.latitude as number, lon: arrAirport!.longitude as number }
    )
    updates.nightTime = nightResult.nightTimeHHMM
  }

  const blockTime = updates.blockTime || flight.blockTime || "00:00"
  const flightTime = updates.flightTime || flight.flightTime || "00:00"
  const nightTime = updates.nightTime || flight.nightTime || "00:00"
  updates.dayTime = calculateDayTime(blockTime, nightTime)

  // Takeoffs and landings (only if not manually overridden)
  const shouldCalcTO = !overrides.dayTakeoffs && !overrides.nightTakeoffs
  const shouldCalcLdg = !overrides.dayLandings && !overrides.nightLandings

  const wheels = wheelsTimes(flight)
  if ((shouldCalcTO || shouldCalcLdg) && flight.date && wheels) {
    const toLdg = calculateTakeoffsLandings(
      flight.date,
      wheels.off,
      wheels.on,
      depAirport,
      arrAirport,
      flight.pilotFlying ?? inferPilotFlying(flight),
      flight.outTime,
      flight
    )

    if (shouldCalcTO) {
      updates.dayTakeoffs = toLdg.dayTakeoffs
      updates.nightTakeoffs = toLdg.nightTakeoffs
    }
    if (shouldCalcLdg) {
      updates.dayLandings = toLdg.dayLandings
      updates.nightLandings = toLdg.nightLandings
    }
  }

  // Role times - use BLOCK TIME not flight time
  // Gated by individual auto-fill preferences. The five role times are ONE
  // split of the block: a pilot who pinned any of them owns the split, so
  // none is recomputed. Dual and instructor were left out of this gate, so a
  // pinned Dual (a LogTen training flight, say) was zeroed or replaced by the
  // block time on the next recalculation pass.
  // A role time set to the block ("USE") is not a pin: it follows the block
  // (the pass at the end), and leaves the other four free to recompute.
  if (!ROLE_TIME_FIELDS.some((f) => categoryState(flight, f) === "pinned")) {
    const shouldAutoFillRoles =
      autoFill?.pic !== false ||
      autoFill?.sic !== false ||
      autoFill?.p1us !== false ||
      autoFill?.dualRcvd !== false ||
      autoFill?.dualGiven !== false

    if (shouldAutoFillRoles) {
      const roleTimes = calculateRoleTimes(blockTime, flight.pilotRole || inferPilotRole(flight))

      if (autoFill?.pic !== false) updates.picTime = roleTimes.picTime
      if (autoFill?.sic !== false) updates.sicTime = roleTimes.sicTime
      if (autoFill?.p1us !== false) updates.picusTime = roleTimes.picusTime
      if (autoFill?.dualRcvd !== false) updates.dualTime = roleTimes.dualTime
      if (autoFill?.dualGiven !== false) updates.instructorTime = roleTimes.instructorTime
    }
  }

  const filled = autoCategoryTimes({ ...flight, departureIcao: flight.departureIcao || depAirport?.icao, arrivalIcao: flight.arrivalIcao || arrAirport?.icao }, blockTime, flightTime, autoFill)
  for (const [field, time] of Object.entries(filled) as [keyof typeof filled, string][]) {
    if (categoryState(flight, field) === "auto") updates[field] = time
  }

  // Every category the pilot set to the block follows it, whatever the
  // auto-fill rule for that category would have said.
  for (const field of BLOCK_FOLLOWING_FIELDS) {
    if (categoryState(flight, field) === "block") updates[field] = blockTime
  }

  return updates
}
