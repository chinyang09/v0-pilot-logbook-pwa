/**
 * What a signer may put right in a flight before signing it (the owner, 30 Dec
 * 2026: "allow direct amendment and sign … it goes back to user to determine if
 * to be accepted"). The figures alone, never free text into a figure; nothing
 * here reaches the logbook but by the pilot's own Accept (`accept.ts`). Pure.
 */

import type { FlightLog, SignedFigures } from "@/types/entities/flight.types"
import { changedSinceSigned, type SignedChange } from "@/lib/utils/signed-figures"
import { hhmmToMinutes, minutesToHHMM } from "@/lib/utils/time"
import type { SignEntry } from "./types"

export type Count = "none" | "day" | "night"
export type SupervisedRole = "SIC" | "PICUS"

/** Only what differs from the flight as it was shown. */
export interface SignChanges {
  flightNumber?: string
  reg?: string
  out?: string
  off?: string
  on?: string
  in?: string
  flying?: boolean
  role?: SupervisedRole
  takeoff?: Count
  landing?: Count
  night?: string
}

export type RoleNames = Record<SupervisedRole, string>

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const TIMES = ["out", "off", "on", "in"] as const
const COUNTS: readonly string[] = ["none", "day", "night"]

/** One takeoff or none is a choice; a morning of circuits is not one, and is not amended here. */
export function countOf(day: number, night: number): Count | null {
  if (day + night > 1) return null
  return day ? "day" : night ? "night" : "none"
}
const isSupervised = (r: string): r is SupervisedRole => r === "SIC" || r === "PICUS"

/**
 * The changes a page sent, each checked, less what is no change; null where
 * one is not a figure of its kind. What cannot stand together goes: a pilot
 * who was not flying has no takeoff, landing or PIC U/S.
 */
export function readChanges(raw: unknown, e: Omit<SignEntry, "digest">): SignChanges | null {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== "object" || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const c: SignChanges = {}
  if (e.simulator) return Object.keys(r).length ? null : {}
  for (const k of TIMES) {
    if (r[k] === undefined) continue
    if (typeof r[k] !== "string" || !TIME.test(r[k] as string)) return null
    if (r[k] !== e[k]) c[k] = r[k] as string
  }
  if (r.night !== undefined) {
    if (typeof r.night !== "string" || !TIME.test(r.night)) return null
    if (hhmmToMinutes(r.night) !== hhmmToMinutes(e.night || "00:00")) c.night = r.night
  }
  for (const [k, shape, was] of [["flightNumber", /^[A-Z0-9]{1,9}$/, e.flightNumber], ["reg", /^[A-Z0-9][A-Z0-9-]{1,9}$/, e.reg]] as const) {
    if (r[k] === undefined) continue
    const v = typeof r[k] === "string" ? (r[k] as string).toUpperCase().replace(/\s+/g, "") : ""
    if (!shape.test(v)) return null
    if (v !== was.toUpperCase()) c[k] = v
  }
  if (r.flying !== undefined) {
    if (typeof r.flying !== "boolean") return null
    if (r.flying !== e.flying) c.flying = r.flying
  }
  const flying = c.flying ?? e.flying
  if (r.role !== undefined) {
    if (typeof r.role !== "string" || !isSupervised(r.role) || !isSupervised(e.role)) return null
    if (r.role !== e.role && (flying || r.role === "SIC")) c.role = r.role
  }
  for (const [k, day, night] of [["takeoff", e.dayTakeoffs, e.nightTakeoffs], ["landing", e.dayLandings, e.nightLandings]] as const) {
    if (r[k] === undefined) continue
    const was = countOf(day, night)
    if (typeof r[k] !== "string" || !COUNTS.includes(r[k] as string) || was === null) return null
    if (r[k] !== was && flying) c[k] = r[k] as Count
  }
  return c
}

export const isAmended = (c: SignChanges | undefined | null): c is SignChanges => !!c && Object.keys(c).length > 0

const span = (from: string, to: string) => (hhmmToMinutes(to) - hhmmToMinutes(from) + 1440) % 1440
const hours = (min: number) => (min > 0 ? minutesToHHMM(min).replace(/^0(?=\d:)/, "") : "")

/** The flight with the changes on it. What follows the times follows them; `follows` names what the pilot's logbook works out again. */
export function amendedEntry(e: SignEntry, c: SignChanges, names: RoleNames): { entry: SignEntry; follows: Set<"night" | "takeoff" | "landing"> } {
  const n: SignEntry = { ...e }
  const follows = new Set<"night" | "takeoff" | "landing">()
  if (!isAmended(c)) return { entry: n, follows }
  for (const k of TIMES) if (c[k]) n[k] = c[k]!
  if (c.flightNumber) n.flightNumber = c.flightNumber
  if (c.reg) Object.assign(n, { reg: c.reg, type: "" })
  if ((c.out || c.in) && n.out && n.in) {
    n.block = hours(span(n.out, n.in))
    if (e.capacityTime === e.block) n.capacityTime = n.block
    if (e.night && e.night === e.block) n.night = n.block
    else if (e.night) follows.add("night")
  }
  if (c.night) {
    n.night = hours(hhmmToMinutes(c.night))
    follows.delete("night")
  }
  if (c.flying !== undefined) {
    n.flying = c.flying
    if (!c.flying) {
      Object.assign(n, { dayTakeoffs: 0, nightTakeoffs: 0, dayLandings: 0, nightLandings: 0 })
      if (n.role === "PICUS") Object.assign(n, { role: "SIC", capacity: names.SIC })
    } else {
      if (!c.takeoff) follows.add("takeoff")
      if (!c.landing) follows.add("landing")
    }
  }
  if (c.role) Object.assign(n, { role: c.role, capacity: names[c.role] })
  if (c.takeoff) Object.assign(n, { dayTakeoffs: c.takeoff === "day" ? 1 : 0, nightTakeoffs: c.takeoff === "night" ? 1 : 0 })
  if (c.landing) Object.assign(n, { dayLandings: c.landing === "day" ? 1 : 0, nightLandings: c.landing === "night" ? 1 : 0 })
  return { entry: n, follows }
}

export interface ChangeLine {
  label: string
  was: string
  now: string
}

/** "Day", "2 day · 1 night"; "None" where there was none. */
export const countWords = (day: number, night: number): string =>
  day + night === 1 ? (day ? "Day" : "Night") : [day && `${day} day`, night && `${night} night`].filter(Boolean).join(" · ") || "None"

/** What the pilot's logbook works out for itself once the times are in. */
export const FOLLOWS = "Follows the times"

/** Each figure that changes, was and now, in the order a flight runs: what the signer put in, and what goes with it. */
export function changeLines(e: Omit<SignEntry, "digest">, c: SignChanges, names: RoleNames, clock: (hhmm: string) => string = (t) => t): ChangeLine[] {
  const { entry: n, follows } = amendedEntry({ ...e, digest: "" }, c, names)
  const lines: ChangeLine[] = []
  const add = (label: string, was: string, now: string) => was !== now && lines.push({ label, was: was || "—", now: now || "—" })
  add("Flight", e.flightNumber, n.flightNumber)
  add("Aircraft", e.reg, n.reg)
  for (const k of TIMES) add(k[0].toUpperCase() + k.slice(1), e[k] && clock(e[k]), n[k] && clock(n[k]))
  add("Block", e.block, n.block)
  add("You Flew As", e.flying ? "PF" : "PM", n.flying ? "PF" : "PM")
  add("Logged As", e.capacity, n.capacity)
  add("Takeoff", countWords(e.dayTakeoffs, e.nightTakeoffs), follows.has("takeoff") ? FOLLOWS : countWords(n.dayTakeoffs, n.nightTakeoffs))
  add("Landing", countWords(e.dayLandings, e.nightLandings), follows.has("landing") ? FOLLOWS : countWords(n.dayLandings, n.nightLandings))
  add("Night", e.night || "0:00", follows.has("night") ? FOLLOWS : n.night || "0:00")
  return lines
}

/** The changes as the pilot's logbook holds them, less what has to be looked up (the type of a registration) or follows (the hours). */
export function amendmentPatch(f: Partial<Pick<FlightLog, "manualOverrides" | "pilotRole">>, c: SignChanges): Partial<FlightLog> {
  const patch: Partial<FlightLog> = {}
  const pins = { ...(f.manualOverrides ?? {}) }
  if (c.out) patch.outTime = c.out
  if (c.off) patch.offTime = c.off
  if (c.on) patch.onTime = c.on
  if (c.in) patch.inTime = c.in
  if (c.flightNumber) patch.flightNumber = c.flightNumber
  if (c.reg) patch.aircraftReg = c.reg
  if (c.flying !== undefined) patch.pilotFlying = c.flying
  if (c.flying === false) {
    Object.assign(patch, { dayTakeoffs: 0, nightTakeoffs: 0, dayLandings: 0, nightLandings: 0 })
    if (f.pilotRole === "PICUS") patch.pilotRole = "SIC"
  }
  // Never promoted for them: PIC U/S is what the signer says it was.
  if (c.role) patch.pilotRole = c.role
  if (c.flying !== undefined || c.role) {
    // The split of the block goes with the role: a pin on the old one would hold it.
    for (const k of ["picTime", "sicTime", "picusTime", "dualTime", "instructorTime"] as const) pins[k] = false
  }
  if (c.flying !== undefined) for (const k of ["dayTakeoffs", "nightTakeoffs", "dayLandings", "nightLandings"] as const) pins[k] = false
  if (c.takeoff) {
    Object.assign(patch, { dayTakeoffs: c.takeoff === "day" ? 1 : 0, nightTakeoffs: c.takeoff === "night" ? 1 : 0 })
    pins.dayTakeoffs = pins.nightTakeoffs = true
  }
  if (c.landing) {
    Object.assign(patch, { dayLandings: c.landing === "day" ? 1 : 0, nightLandings: c.landing === "night" ? 1 : 0 })
    pins.dayLandings = pins.nightLandings = true
  }
  if (c.night) {
    patch.nightTime = c.night
    pins.nightTime = true
  }
  return { ...patch, manualOverrides: pins }
}

/** What the pilot has changed since the flight was signed, other than to what the signer asked for: their signature is not over that. */
export function movedSince(f: Partial<FlightLog>, base: SignedFigures, c: SignChanges): SignedChange[] {
  const asked = amendmentPatch(f, c) as Record<string, unknown>
  const follows = !!c.out || !!c.in || c.flying !== undefined || !!c.role
  return changedSinceSigned({ ...f, signature: { strokes: [], capturedAt: 0, certified: base } }).filter(
    // The hours and the counts follow a time or a seat already put right by hand.
    (m) => m.matters && asked[m.field] !== m.now && !(follows && /^(picusTime|day|night)/.test(m.field)),
  )
}
