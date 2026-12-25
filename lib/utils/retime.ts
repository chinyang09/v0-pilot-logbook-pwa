/**
 * A flight retimed by hand, and what is still on the old times.
 *
 * Crewing says "two hours later": it is the DUTY that moved, and the logbook
 * holds it as a report, two schedule times and the way back. Only Scheduled
 * Out changed, so the report stood three hours before the departure (and the
 * FDP ran from it), the flight was fifteen minutes long, and the return left
 * before it landed. The form offers the rest (`retime-note.tsx`); nothing is
 * moved by itself.
 *
 * What it was is remembered here for as long as the app is open, as a pick is
 * (`sector-picks.ts`). Nothing is stored.
 */
import type { FlightLog } from "@/types/entities/flight.types"
import { dutySectorsOf } from "@/lib/utils/dashboard/duty-flights"
import { dateForRetime } from "@/lib/utils/flight-day"

export type WasTimed = Pick<FlightLog, "date" | "scheduledOut" | "scheduledIn" | "reportTime"> & {
  /** The later sectors' schedules when this was first offered: one moved since is not moved again. */
  later?: Record<string, string>
}

const DAY_MIN = 1440
const isClock = (t?: string | null): t is string => !!t && /^\d{1,2}:\d{2}$/.test(t)
const minutesOf = (t: string) => Number(t.split(":")[0]) * 60 + Number(t.split(":")[1])
const clockOf = (m: number) => {
  const at = ((m % DAY_MIN) + DAY_MIN) % DAY_MIN
  return `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`
}
const moved = (t: string, by: number) => clockOf(minutesOf(t) + by)

const replaced = new Map<string, WasTimed>()

/** The FIRST times stand: a second change corrects the first. */
export function rememberTimes(before: FlightLog): void {
  if (!before.id || before.outTime || !isClock(before.scheduledOut) || replaced.has(before.id)) return
  const { date, scheduledOut, scheduledIn, reportTime } = before
  replaced.set(before.id, { date, scheduledOut, scheduledIn, reportTime })
}
export const timesBefore = (flightId: string | undefined): WasTimed | null => (flightId && replaced.get(flightId)) || null
export function recallTimes(flightId: string, was: WasTimed): void {
  replaced.set(flightId, was)
}
export function forgetTimes(flightId: string): void {
  replaced.delete(flightId)
}

export interface RetimeOffer {
  /** Minutes the departure moved, the short way round the clock. */
  by: number
  /** This flight's own times still where they were. */
  own: Pick<Partial<FlightLog>, "reportTime" | "scheduledIn">
  /** The duty's later sectors, each with its schedule moved. */
  later: { flight: FlightLog; patch: Pick<FlightLog, "date" | "scheduledOut" | "scheduledIn"> }[]
}

/** Null once nothing is left on the old times, or the flight is off blocks. */
export function retimeOffer(flights: readonly FlightLog[], flight: FlightLog, was: WasTimed): RetimeOffer | null {
  if (flight.outTime || !isClock(flight.scheduledOut) || !isClock(was.scheduledOut)) return null
  const raw = minutesOf(flight.scheduledOut) - minutesOf(was.scheduledOut)
  const by = raw > DAY_MIN / 2 ? raw - DAY_MIN : raw < -DAY_MIN / 2 ? raw + DAY_MIN : raw
  if (by === 0) return null

  const own: RetimeOffer["own"] = {}
  if (isClock(was.reportTime) && flight.reportTime === was.reportTime) own.reportTime = moved(was.reportTime, by)
  if (isClock(was.scheduledIn) && flight.scheduledIn === was.scheduledIn) own.scheduledIn = moved(was.scheduledIn, by)

  // The duty as it was: retimed far enough, this flight leaves after the way back.
  const then = { ...flight, date: was.date, scheduledOut: was.scheduledOut, scheduledIn: was.scheduledIn }
  const sectors = dutySectorsOf(flights, then)
  const later = sectors
    .slice(sectors.findIndex((f) => f.id === flight.id) + 1)
    .filter((f) => !f.outTime && !f.inTime && !f.signature && !f.isLocked && isClock(f.scheduledOut) && (!was.later || was.later[f.id] === f.scheduledOut))
    .map((f) => {
      const scheduledOut = moved(f.scheduledOut, by)
      return { flight: f, patch: { date: dateForRetime(f, scheduledOut), scheduledOut, scheduledIn: isClock(f.scheduledIn) ? moved(f.scheduledIn, by) : f.scheduledIn } }
    })

  return Object.keys(own).length || later.length ? { by, own, later } : null
}

/** "Report, In and TR537" — what a move would take with it. */
export function offerNames(o: RetimeOffer): string {
  const names = [...(o.own.reportTime ? ["Report"] : []), ...(o.own.scheduledIn ? ["Scheduled In"] : []), ...o.later.map((l) => l.flight.flightNumber || "the next sector")]
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]
}

/** "+2:00", "−0:30". */
export const byText = (by: number) => `${by < 0 ? "−" : "+"}${Math.floor(Math.abs(by) / 60)}:${String(Math.abs(by) % 60).padStart(2, "0")}`
