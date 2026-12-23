/**
 * The aeroplane an OFP is planned on, as the AIRCRAFT IN USE for its logbook
 * flight (the owner, Nov 2026: "flight brief as aircraft in use … can be used
 * to hydrate logbook flight card"). A rostered sector carries no
 * registration until the day it is assigned, so the Flight Deck read
 * "Aircraft TBA" over a flight whose briefing named it.
 *
 * Pure: which fields a briefing writes onto which flight.
 */

import type { FlightLog } from "@/types/entities/flight.types"
import { normalizeRegistration } from "@/lib/utils/string"

/**
 * The ICAO designator for the type an OFP prints ("A320-271N" → "A20N"). Only
 * the families whose model numbers say ceo / neo unambiguously; anything else
 * is "" and the type is left to the aircraft database or the flight.
 */
export function icaoTypeOfOfp(raw: string): string {
  const t = (raw || "").trim().toUpperCase()
  const a32 = t.match(/^A(318|319|320|321)(?:-(\d{3})(N)?X?)?/)
  if (a32) {
    const neo = !!a32[3]
    if (a32[1] === "320") return neo ? "A20N" : "A320"
    if (a32[1] === "321") return neo ? "A21N" : "A321"
    if (a32[1] === "319") return neo ? "A19N" : "A319"
    return "A318"
  }
  const b78 = t.match(/^B?787-(8|9|10)/)
  if (b78) return b78[1] === "10" ? "B78X" : `B78${b78[1]}`
  return ""
}

export interface BriefingAircraft {
  /** As the OFP prints it ("9V-TNG"). */
  registration: string
  /** As the OFP prints it ("A320-271N"). */
  aircraftType: string
}

type AircraftFields = Pick<FlightLog, "aircraftReg" | "aircraftType">
type AircraftFlight = Pick<FlightLog, "aircraftReg" | "aircraftType" | "outTime" | "isLocked" | "signature">
type KnownAircraft = { registration: string; typecode: string } | null

/** The OFP's aeroplane as the logbook writes one: the aircraft database's spelling and type first. */
export function namedAircraft(b: BriefingAircraft, known?: KnownAircraft): AircraftFields {
  return {
    aircraftReg: known?.registration || (b.registration || "").trim().toUpperCase(),
    aircraftType: known?.typecode || icaoTypeOfOfp(b.aircraftType),
  }
}

const sameReg = (a: string | null | undefined, b: string | null | undefined) => normalizeRegistration(a || "") === normalizeRegistration(b || "")

/**
 * What a briefing FILLS on its flight, or null when nothing. Blanks only: an
 * aeroplane the flight already names is never replaced here, whoever put it
 * there (the owner, 23 Dec 26: 9V-NCA chosen in the flight form went back to
 * the held OFP's 9V-NCH at every launch, on every device — "it is important
 * to not silently change info"). A different one is a QUESTION
 * (`briefingAircraftChange`, asked at the import) and is said wherever the
 * flight is shown (`otherAircraft`). A signed or locked entry is never touched.
 */
export function briefingAircraftPatch(flight: AircraftFlight, b: BriefingAircraft, known?: KnownAircraft): Partial<AircraftFields> | null {
  if (!b.registration?.trim() || flight.isLocked || flight.signature) return null
  const ofp = namedAircraft(b, known)
  const haveReg = !!flight.aircraftReg?.trim()
  if (haveReg && !sameReg(flight.aircraftReg, ofp.aircraftReg)) return null
  const patch: Partial<AircraftFields> = {}
  if (!haveReg) patch.aircraftReg = ofp.aircraftReg
  // A registration given here brings its type, over a roster's guess — once off blocks only into a blank.
  if (ofp.aircraftType && flight.aircraftType !== ofp.aircraftType && (!flight.aircraftType?.trim() || (!haveReg && !flight.outTime)))
    patch.aircraftType = ofp.aircraftType
  return Object.keys(patch).length ? patch : null
}

/** The aeroplane a briefing would put in place of the one its flight names; null when there is nothing to ask. */
export function briefingAircraftChange(flight: AircraftFlight, b: BriefingAircraft, known?: KnownAircraft): { from: string; to: AircraftFields } | null {
  if (!b.registration?.trim() || !flight.aircraftReg?.trim() || flight.isLocked || flight.signature) return null
  const to = namedAircraft(b, known)
  return sameReg(flight.aircraftReg, to.aircraftReg) ? null : { from: flight.aircraftReg, to }
}

/**
 * The first source naming ANOTHER aeroplane than `shown`, so a difference is
 * said rather than hidden behind whichever source is drawn.
 */
export function otherAircraft<T extends { reg: string }>(shown: string, sources: readonly (T | null | undefined)[]): T | null {
  if (!shown.trim()) return null
  return sources.find((s): s is T => !!s?.reg.trim() && !sameReg(s.reg, shown)) ?? null
}

/** One flight a briefing names another aeroplane for. */
export interface AircraftChange {
  flightId: string
  flightNumber: string
  /** The plan that names it. */
  ofp: string
  from: string
  to: AircraftFields
}

/** The question an import asks before it changes a logbook aeroplane. Null when nothing differs. */
export function aircraftQuestion(changes: readonly AircraftChange[]): { title: string; message: string; confirmLabel: string; cancelLabel: string } | null {
  if (changes.length === 0) return null
  const lines = changes.map((c) => `${c.flightNumber} OFP ${c.ofp}: ${c.from} → ${c.to.aircraftReg}`)
  const one = changes.length === 1 ? changes[0] : null
  return {
    title: "Change Aircraft in Logbook?",
    message: one ? `${one.flightNumber} is logged on ${one.from}.\nOFP ${one.ofp} is planned on ${one.to.aircraftReg}.` : lines.join("\n"),
    confirmLabel: one ? `Use ${one.to.aircraftReg}` : changes.length === 2 ? "Change Both" : "Change All",
    cancelLabel: one ? `Keep ${one.from}` : "Keep Mine",
  }
}
