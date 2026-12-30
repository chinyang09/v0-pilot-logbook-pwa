/**
 * The pilot's notes by PLACE: where they fly to, with the way out, the way
 * back and the airport itself under it (the owner, 24 Dec 2026, on what was
 * missing: "one place to browse all your route notes … today you can only
 * reach them through a flight"). A route belongs to the end away from home,
 * so WSSS–WADD and WADD–WSSS are one place. Pure.
 */

import { utcMidnightMs } from "@/lib/utils/date"
import type { BriefingNoteRecord } from "@/types/entities/briefing.types"

export interface NotePlace {
  icao: string
  /** The routes flown to and from it that hold notes, or that a flight ahead flies: out first. */
  routes: string[]
  /** What is written: "Out", "Back", "Airport". */
  kept: ("Out" | "Back" | "Airport")[]
  /** When any of it was last edited, ms; 0 for a place with nothing yet. */
  editedAt: number
  /** The first flight ahead that goes there or leaves it. */
  next: { date: string; outTime?: string; scheduledOut?: string; flightNumber: string } | null
  /** All of its words, for the search. */
  words: string
}

export interface AheadFlight {
  date: string
  outTime?: string
  scheduledOut?: string
  flightNumber: string
  departureIcao: string
  arrivalIcao: string
}

const ROWS = ["taxiOut", "sid", "star", "app", "taxiIn"] as const

/** Everything a note says, its rows and frequencies in one string; "" when it holds nothing. */
export function noteWords(n: Pick<BriefingNoteRecord, "procedures" | "frequencies" | "company" | "community">): string {
  return [
    ...ROWS.flatMap((r) => [n.procedures?.[r]?.sector, n.procedures?.[r]?.plan]),
    ...(n.frequencies ?? []).filter((f) => f.freq.trim()).map((f) => `${f.fir} ${f.wp} ${f.freq}`),
    n.company,
    n.community,
  ]
    .filter((t) => t?.trim())
    .join("\n")
}

/**
 * Every place with a note, and every one a flight ahead goes to, noted or not
 * — a blank one is where preparing starts. The next flown first, then A to Z.
 */
export function notePlaces(notes: readonly BriefingNoteRecord[], ahead: readonly AheadFlight[], home: readonly string[]): NotePlace[] {
  const out = new Map<string, NotePlace>()
  const away = (dep: string, arr: string) => (!home.includes(arr) ? arr : !home.includes(dep) ? dep : arr)
  const at = (icao: string) => {
    const held = out.get(icao)
    if (held) return held
    const made: NotePlace = { icao, routes: [], kept: [], editedAt: 0, next: null, words: "" }
    out.set(icao, made)
    return made
  }
  for (const n of notes) {
    const words = noteWords(n)
    if (!words) continue
    const [dep, arr] = n.ref.split("-")
    if (n.scope === "route" ? !dep || !arr : n.scope !== "airport") continue
    const place = at(n.scope === "airport" ? n.ref : away(dep, arr))
    const kind = n.scope === "airport" ? "Airport" : arr === place.icao ? "Out" : "Back"
    if (n.scope === "route") place.routes.push(n.ref)
    if (!place.kept.includes(kind)) place.kept.push(kind)
    place.editedAt = Math.max(place.editedAt, n.updatedAt ?? n.createdAt ?? 0)
    place.words += `${n.ref}\n${words}\n`
  }
  for (const f of [...ahead].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!f.departureIcao || !f.arrivalIcao) continue
    const place = at(away(f.departureIcao, f.arrivalIcao))
    place.next ??= { date: f.date, scheduledOut: f.scheduledOut, outTime: f.outTime, flightNumber: f.flightNumber }
    const route = `${f.departureIcao}-${f.arrivalIcao}`
    if (!place.routes.includes(route)) place.routes.push(route)
  }
  const order = ["Out", "Back", "Airport"]
  for (const p of out.values()) {
    p.kept.sort((a, b) => order.indexOf(a) - order.indexOf(b))
    p.routes.sort((a, b) => Number(!a.endsWith(p.icao)) - Number(!b.endsWith(p.icao)) || a.localeCompare(b))
  }
  return [...out.values()].sort((a, b) => (a.next && b.next ? a.next.date.localeCompare(b.next.date) : Number(!a.next) - Number(!b.next)) || a.icao.localeCompare(b.icao))
}

/** How far ahead a place with nothing written is listed: what a pilot prepares, not the month. */
export const BLANK_AHEAD_DAYS = 14

/**
 * What the page lists unasked: every place with a note, and a blank one only
 * where it is flown within a fortnight. With a month's roster in, sixteen rows
 * of "Nothing written yet" stood over the notes there were. The search still
 * finds the others.
 */
export function listedPlaces<T extends NotePlace>(places: readonly T[], todayUtc: string): T[] {
  const until = new Date(utcMidnightMs(todayUtc) + BLANK_AHEAD_DAYS * 86_400_000).toISOString().slice(0, 10)
  return places.filter((p) => p.kept.length > 0 || (!!p.next && p.next.date <= until))
}

/** The places a search is about: every word of it somewhere in the place's code, name or notes. */
export function searchPlaces<T extends NotePlace>(places: readonly T[], query: string, nameOf: (icao: string) => string): { place: T; line: string }[] {
  const words = query.toUpperCase().split(/\s+/).filter(Boolean)
  if (!words.length) return places.map((place) => ({ place, line: "" }))
  return places.flatMap((place) => {
    const all = `${place.icao} ${nameOf(place.icao)}\n${place.words}`.toUpperCase()
    if (!words.every((w) => all.includes(w))) return []
    // The line that says it, where it is the notes that do.
    const line = place.words.split("\n").find((l) => words.some((w) => l.toUpperCase().includes(w) && !place.icao.includes(w))) ?? ""
    return [{ place, line: line.trim() }]
  })
}
