/**
 * Signing by link: the rules, apart from the database (`server.ts`) — what a
 * signer is shown, what counts as a licence number and as a signature, and the
 * message the link goes out in. Everything that comes back from the page is a
 * stranger's until it has been through here. Pure.
 */

import type { FlightLog, FlightSignature, SignatureStroke, SignerRole } from "@/types/entities/flight.types"
import { getEntryType } from "@/lib/utils/entry-type"
import { formatDay, formatDayRange } from "@/lib/utils/date"
import { PILOT_ROLES, roleLabel, roleTimeField, type LogbookAuthority } from "@/lib/utils/logbook-rules"
import { plural } from "@/lib/utils/string"
import type { RoleNames } from "./amend"
import type { CheckKind, SignEntry } from "./types"

/** A fortnight: a captain on leave comes back to it. */
export const LINK_DAYS = 14
/** Wrong staff numbers before a link locks: a guess at four digits gets five goes, and only from whoever holds the link. */
export const MAX_TRIES = 5
export const MAX_FLIGHTS = 60
/** Links one pilot can have out at once. */
export const MAX_OPEN = 60

/** "0-4021 " and "4021" are one staff number. */
export function normalizeCheck(v: string): string {
  return v.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+(?=.)/, "")
}

/** One line of a stranger's typing: no control or invisible characters, single spaces. */
export function cleanLine(v: unknown, max: number): string {
  if (typeof v !== "string") return ""
  return v.replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\u2028\u2029]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max).trim()
}

export function nameProblem(name: string): string | null {
  return /\p{L}.*\p{L}/u.test(name) ? null : "Add your name"
}

/** Every authority's has figures in it; none is a word or two digits. */
export function licenceProblem(licence: string): string | null {
  if (!licence) return "Add your licence number"
  return licence.replace(/[^\p{L}\p{N}]/gu, "").length >= 4 && /\p{N}/u.test(licence) ? null : "Check your licence number"
}

const MAX_STROKES = 80
const MAX_POINTS = 6000
/** What is kept: a signature on nine flights is nine copies of it. */
const KEEP_POINTS = 1200
const round = (n: number) => Math.round(n * 1e4) / 1e4
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)

/**
 * A drawing from the page, read into the shape the logbook keeps, or null for
 * anything that is not a signature: numbers alone, bounded, and more than a
 * dot. Nothing of the sent object is passed on.
 */
export function readSignature(raw: unknown): Pick<FlightSignature, "strokes" | "bounds" | "aspectRatio"> | null {
  const s = raw as Partial<FlightSignature> | null
  if (!s || !Array.isArray(s.strokes) || s.strokes.length === 0 || s.strokes.length > MAX_STROKES) return null
  const all: SignatureStroke[] = []
  let total = 0
  for (const stroke of s.strokes) {
    if (!stroke || !Array.isArray(stroke.points)) return null
    total += stroke.points.length
    if (total > MAX_POINTS) return null
    const points = []
    for (const p of stroke.points) {
      if (!p || !finite(p.x) || !finite(p.y) || p.x < -0.01 || p.x > 1.01 || p.y < -0.01 || p.y > 1.01) return null
      points.push({
        x: round(p.x),
        y: round(p.y),
        ...(finite(p.pressure) ? { pressure: round(Math.min(1, Math.max(0, p.pressure))) } : {}),
        timestamp: finite(p.timestamp) ? Math.round(p.timestamp) : 0,
      })
    }
    if (points.length > 1) all.push({ points, startTime: finite(stroke.startTime) ? Math.round(stroke.startTime) : 0 })
  }
  if (all.reduce((n, x) => n + x.points.length, 0) < 8) return null
  const every = Math.ceil(total / KEEP_POINTS)
  const strokes = every <= 1 ? all : all.map((x) => ({ ...x, points: x.points.filter((_, i) => i % every === 0 || i === x.points.length - 1) }))
  const ratio = finite(s.aspectRatio) && s.aspectRatio > 0 ? Math.min(40, Math.max(0.05, s.aspectRatio)) : 1
  const b = s.bounds
  const bounds =
    b && finite(b.minX) && finite(b.minY) && finite(b.maxX) && finite(b.maxY)
      ? { minX: round(b.minX), minY: round(b.minY), maxX: round(b.maxX), maxY: round(b.maxY) }
      : { minX: 0, minY: 0, maxX: 1, maxY: 1 }
  return { strokes, bounds, aspectRatio: round(ratio) }
}

/** What a flight must be to go out for signature: flown, and nobody's yet. */
export function canBeSent(f: Partial<FlightLog>): boolean {
  if (f.deletedAt != null || f.signature || f.isLocked) return false
  const kind = getEntryType(f)
  if (kind === "simulator") return true
  return kind === "flight" && !!f.outTime && !!f.inTime
}

const hours = (v: string | undefined | null) => {
  const m = /^(\d{1,3}):(\d{2})$/.exec(v ?? "")
  return m && (Number(m[1]) || Number(m[2])) ? `${Number(m[1])}:${m[2]}` : ""
}

/**
 * The flight as the signer is shown it, less its digest. Never the pilot's
 * remarks: those are theirs, and no signature covers them.
 */
export function entryOf(f: Partial<FlightLog>, pilot: string, authority: LogbookAuthority): Omit<SignEntry, "digest"> {
  const person = (name: string | undefined | null) => (name === "Self" ? pilot : (name ?? "").trim())
  const role = f.pilotRole && PILOT_ROLES.includes(f.pilotRole) ? f.pilotRole : null
  const simulator = getEntryType(f) === "simulator"
  return {
    id: String(f.id),
    date: f.date ?? "",
    simulator,
    flightNumber: simulator ? f.simSessionCode || "Simulator" : f.flightNumber || "",
    from: f.departureIcao || f.departureIata || "",
    to: f.arrivalIcao || f.arrivalIata || "",
    reg: f.aircraftReg ?? "",
    type: f.aircraftType ?? "",
    out: f.outTime ?? "",
    off: f.offTime ?? "",
    on: f.onTime ?? "",
    in: f.inTime ?? "",
    block: hours(simulator ? f.simulatedInstrumentTime : f.blockTime),
    flightTime: hours(f.flightTime),
    night: hours(f.nightTime),
    pic: person(f.picName),
    sic: person(f.sicName),
    others: (f.additionalCrew ?? []).map((c) => `${person(c.name)}${c.role ? ` (${c.role})` : ""}`),
    flying: !!f.pilotFlying,
    seat: f.picName === "Self" || (!!pilot && f.picName?.trim() === pilot) ? "pic" : f.sicName === "Self" || (!!pilot && f.sicName?.trim() === pilot) ? "sic" : "",
    role: role ?? "",
    capacity: role ? roleLabel(role, authority) : "",
    capacityTime: role ? hours(f[roleTimeField(role)] as string | undefined) : "",
    dayTakeoffs: f.dayTakeoffs ?? 0,
    nightTakeoffs: f.nightTakeoffs ?? 0,
    dayLandings: f.dayLandings ?? 0,
    nightLandings: f.nightLandings ?? 0,
    approaches: (f.approaches ?? []).map((a) => [a.type, a.runway].filter(Boolean).join(" ")),
  }
}

export const roleNamesOf = (authority: LogbookAuthority): RoleNames => ({ SIC: roleLabel("SIC", authority), PICUS: roleLabel("PICUS", authority) })

/** What the signer puts their name to, in their capacity. */
export function statementOf(role: SignerRole, n: number): string {
  const these = n === 1 ? "this flight" : "these flights"
  const as = role === "instructor" ? "the instructor" : role === "examiner" ? "the examiner" : "the pilot-in-command"
  return `I was ${as} on ${these}, and the details above are correct.`
}

/** The message the link goes out in. It names what the signer will need, so nobody opens it without. */
export function signingMessage(o: { url: string; dates: string[]; pilot: string; check: CheckKind; expiresAt: number }): string {
  const days = [...o.dates].sort()
  const when = days.length === 0 ? "" : days[0] === days[days.length - 1] ? formatDay(days[0]) : formatDayRange(days[0], days[days.length - 1])
  return [
    `Please check and sign ${plural(days.length, "flight")} in my pilot logbook${when ? ` (${when})` : ""}:`,
    o.url,
    "",
    `Open it with ${o.check === "staff" ? "your staff number" : "the code I'll send you separately"}. You will need your licence number, and to sign on the screen.`,
    `The link works until ${formatDay(new Date(o.expiresAt).toISOString().slice(0, 10), { weekday: false })}.`,
    ...(o.pilot ? ["", o.pilot] : []),
  ].join("\n")
}
