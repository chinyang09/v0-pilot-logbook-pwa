/**
 * Entering a time by hand (the owner, 25 Dec 2026: "audit … from a pilot
 * perspective, ease of use"). On about half the flights in the logbook OUT,
 * OFF, ON and IN went in one at a time, and each cost a row to open, two
 * wheels to wind from 00:00 and a Save — with OUT 0753 already on the page, a
 * blank OFF still started at midnight. PURE: where a blank time starts, which
 * one comes next, and what four typed digits mean.
 */
import type { FlightLog } from "@/types/entities/flight.types"
import { expectedIn } from "./flight-day"
import { OOOI_FIELDS, type OooiField } from "./oooi-now"
import { isValidHHMM } from "./time"

type Times = Partial<Pick<FlightLog, OooiField | "scheduledOut" | "scheduledIn">>

/** Taxi out and in as they usually run: a start for the wheels, never a value written. */
const TAXI_OUT_MIN = 15
const TAXI_IN_MIN = 5

const shift = (hhmm: string | undefined | null, by: number): string => {
  if (!hhmm || !isValidHHMM(hhmm)) return ""
  const [h, m] = hhmm.split(":").map(Number)
  const at = (h * 60 + m + by + 1440) % 1440
  return `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`
}

/**
 * Where the wheels start for a time not entered yet: beside the times that are
 * (OFF a taxi after OUT, IN just after ON), else the schedule moved by how late
 * the flight left. "" when nothing on the flight says.
 */
export function startOf(f: Times, field: string): string {
  switch (field) {
    case "scheduledOut":
      return shift(f.outTime, 0)
    case "scheduledIn":
      return shift(f.inTime, 0) || shift(f.scheduledOut, 0)
    case "outTime":
      return shift(f.offTime, -TAXI_OUT_MIN) || shift(f.scheduledOut, 0)
    case "offTime":
      return shift(f.outTime, TAXI_OUT_MIN) || shift(f.scheduledOut, TAXI_OUT_MIN)
    case "onTime":
      return shift(f.inTime, -TAXI_IN_MIN) || shift(expectedIn(f), -TAXI_IN_MIN) || shift(f.offTime, 0) || shift(f.outTime, 0)
    case "inTime":
      return shift(f.onTime, TAXI_IN_MIN) || shift(expectedIn(f), 0) || shift(f.offTime, 0) || shift(f.outTime, 0)
    default:
      return ""
  }
}

/**
 * The time to move on to once `field` is in: the next of OUT, OFF, ON, IN
 * still blank, and Scheduled In after Scheduled Out. Null at the end, and
 * where the next ones are already in — a correction is one time, not a tour.
 * `wheels` false for a passenger or a simulator, which have no OFF and ON.
 */
export function nextTimeField(f: Times, field: string, wheels = true): "scheduledIn" | OooiField | null {
  if (field === "scheduledOut") return f.scheduledIn ? null : "scheduledIn"
  const at = OOOI_FIELDS.indexOf(field as OooiField)
  if (at < 0) return null
  return OOOI_FIELDS.slice(at + 1).find((k) => !f[k] && (wheels || k === "inTime")) ?? null
}

/**
 * The digits after one more is typed, or null where it cannot follow: "2" then
 * "5" is no hour, and a 6 no tens of minutes. A first digit over 2 is an hour
 * by itself ("7" is "07"), so 745 is typed as it is said.
 */
export function typeDigit(digits: string, d: string): string | null {
  if (!/^\d$/.test(d) || digits.length >= 4) return null
  if (digits.length === 0) return d > "2" ? `0${d}` : d
  if (digits.length === 1) return digits === "2" && d > "3" ? null : digits + d
  if (digits.length === 2) return d > "5" ? null : digits + d
  return digits + d
}

/** The digits less the last one typed; a zero the app put in goes with its hour. */
export function untypeDigit(digits: string): string {
  return digits.length === 2 && digits[0] === "0" && digits[1] > "2" ? "" : digits.slice(0, -1)
}

/** Four digits as a stored time, else null. */
export function typedTime(digits: string): string | null {
  return digits.length === 4 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : null
}
