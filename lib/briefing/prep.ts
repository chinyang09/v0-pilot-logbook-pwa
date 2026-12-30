/**
 * Preparing a flight BEFORE its brief arrives, from an earlier flight's (the
 * owner, Dec 2026: "there are many areas where corporate knowledge is
 * required for preparation before the actual brief is received. likely type
 * of approaches, notams, taxi bays taxi routes … it will be good to be able
 * to reference the last flown flight to the same destination … so
 * preparation could start early and only 'top up' with changes when actual
 * latest is uploaded").
 *
 * | step | rule |
 * |---|---|
 * | starting point | the newest briefing on the SAME ROUTE (departure and destination) dated before this flight (`latestOnRoute`), or one the pilot picks — another flight's PDF imported for it included |
 * | the bulletin | the NEWEST held for the same two airports, either way round, from the two days before (`freshBulletin`): the way up to Xi'an closed 05L/23R until after the way home left, and the way home was read off last month's, or nothing |
 * | what carries | the route and its procedures, the alternates, the NOTAMs still valid at this flight's departure, the INTAMs, the airports (`prepBriefing`). The aeroplane, fuel and weights do NOT — they are this flight's own (Init A, Init B and Perf wait for its brief) |
 * | top up | once this flight's brief is in, what differs from the starting point (`briefingChanges`): the route, runways, SID / STAR, cruise level, alternates, NOTAMs and INTAMs added or gone. NOTAMs the register first saw with this brief already read as NEW in its NOTAM list |
 *
 * Pure: no database, no React.
 */

import { notamTitle } from "./notam-text"
import type { Briefing, BriefingChange, ChangeKind, Notam } from "./types"

export type { BriefingChange, ChangeKind } from "./types"

/** What the page knows of the flight being prepared, from the logbook. */
export interface PrepFlight {
  flightNumber: string
  /** The date the briefing id carries (the scheduled OUT's UTC date). */
  date: string
  dep: string
  arr: string
  /** "HH:MM" UTC, or "". */
  scheduledOut: string
  scheduledIn: string
  aircraftReg: string
  aircraftType: string
}

/** The fields of a briefing record a starting point is chosen by. */
export interface RouteBriefing {
  id: string
  date: string
  dep: string
  arr: string
  importedAt: number
}

/**
 * The newest briefing on the flight's route dated BEFORE it — the last time
 * it was flown with a brief. Never the flight's own (that is not a starting
 * point, it is the brief). A later-dated one (a colleague's for next week)
 * is a starting point only when the pilot picks it.
 */
export function latestOnRoute<T extends RouteBriefing>(candidates: readonly T[], flight: { id: string; date: string; dep: string; arr: string }): T | null {
  const same = candidates.filter(
    (c) => c.id !== flight.id && c.dep.toUpperCase() === flight.dep.toUpperCase() && c.arr.toUpperCase() === flight.arr.toUpperCase() && c.date < flight.date,
  )
  same.sort((a, b) => (a.date === b.date ? b.importedAt - a.importedAt : a.date < b.date ? 1 : -1))
  return same[0] ?? null
}

/** The departure instant a flight's NOTAMs are read at: its scheduled OUT, else the start of its day. */
export function departureMs(f: Pick<PrepFlight, "date" | "scheduledOut">): number | null {
  const day = Date.parse(`${f.date}T00:00:00Z`)
  if (Number.isNaN(day)) return null
  const m = f.scheduledOut.match(/^(\d{1,2}):?(\d{2})$/)
  return m ? day + (Number(m[1]) * 60 + Number(m[2])) * 60_000 : day
}

/** A NOTAM still in force at (or after) the instant — one that ended before it is no help to this flight. */
export const validAt = (n: Pick<Notam, "toMs">, atMs: number | null) => atMs === null || n.toMs == null || n.toMs >= atMs

const hhmm = (s: string) => {
  const m = s.match(/^(\d{1,2}):?(\d{2})$/)
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : ""
}

/**
 * The starting point dressed as THIS flight's: its number, date, schedule
 * and aeroplane from the logbook, so the live weather is read over this
 * flight's times and the NOTAMs that ended before it drop out. Everything
 * else is the earlier brief's, as it was printed.
 */
export function prepBriefing(ref: Briefing, flight: PrepFlight): Briefing {
  const at = departureMs(flight)
  return {
    ...ref,
    // What a revision of THAT flight's plan changed is no news about this one.
    revision: undefined,
    flight: {
      ...ref.flight,
      number: flight.flightNumber || ref.flight.number,
      date: flight.date,
      registration: flight.aircraftReg,
      aircraftType: flight.aircraftType,
    },
    route: {
      ...ref.route,
      schedDep: hhmm(flight.scheduledOut) || ref.route.schedDep,
      schedArr: hhmm(flight.scheduledIn) || ref.route.schedArr,
    },
    notams: { ...ref.notams, items: ref.notams.items.filter((n) => validAt(n, at)) },
  }
}

/** How long a bulletin is worth reading for another flight: a layover, not last week. */
const BULLETIN_DAYS = 2
/** One printed with the other, a minute apart, is the same news: the flight's own stays. */
const NEWER_BY_MS = 3_600_000

/**
 * The newest bulletin held that covers BOTH this flight's airports: the way
 * out's, on a turnaround or a layover whose return has no brief yet. Newer than
 * `than`, the brief it is prepared from; never the flight's own.
 */
export function freshBulletin<T extends RouteBriefing & { data?: Briefing | null }>(candidates: readonly T[], flight: { id: string; date: string; dep: string; arr: string }, than?: Briefing | null): T | null {
  const ends = [flight.dep, flight.arr].map((s) => s.toUpperCase()).sort().join()
  const day = Date.parse(`${flight.date}T00:00:00Z`)
  const issued = (r: T) => r.data?.flight.generatedAtMs ?? 0
  return candidates
    .filter((c) => !!c.data && c.id !== flight.id && [c.dep, c.arr].map((s) => s.toUpperCase()).sort().join() === ends)
    .filter((c) => c.date <= flight.date && day - Date.parse(`${c.date}T00:00:00Z`) <= BULLETIN_DAYS * 86_400_000)
    .filter((c) => issued(c) > (than ? (than.flight.generatedAtMs ?? 0) + NEWER_BY_MS : 0))
    .reduce<T | null>((best, c) => (best && issued(best) >= issued(c) ? best : c), null)
}

/** The brief it is prepared from with a newer bulletin in it: the old one keeps only the places the new one does not cover. */
export function withBulletin(prep: Briefing, fresh: Briefing, flight: PrepFlight): Briefing {
  const at = departureMs(flight)
  const covers = new Set(fresh.notams.items.map((n) => n.location))
  return { ...prep, notams: { ...fresh.notams, items: [...fresh.notams.items.filter((n) => validAt(n, at)), ...prep.notams.items.filter((n) => !covers.has(n.location))] } }
}

/**
 * A bulletin alone, for a flight with nothing else to go by: what it says of the
 * two airports at this flight's times. Its plan is not this flight's, so none of
 * it is here: no runway, procedure, route or alternate is "planned".
 */
export function bulletinFor(ref: Briefing, flight: PrepFlight): Briefing {
  const b = prepBriefing(ref, flight)
  const ends = [flight.dep, flight.arr].map((s) => s.toUpperCase())
  return {
    ...b,
    flight: { ...b.flight, dep: ends[0], arr: ends[1] },
    route: { ...b.route, text: "", depRunway: "", arrRunway: "", levels: [] },
    sid: null,
    star: null,
    alternates: [],
    navlog: [],
    intams: [],
    notams: { ...b.notams, items: b.notams.items.filter((n) => ends.includes(n.location)) },
  }
}

/* ── the top up ──────────────────────────────────────────────────────────── */

const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toUpperCase() === b.replace(/\s+/g, " ").trim().toUpperCase()

/**
 * What this flight's brief says differently from the brief it was prepared
 * from — the "top up". The aeroplane, fuel, weights and winds are left out:
 * they were never carried over.
 */
export function briefingChanges(ref: Briefing, latest: Briefing): BriefingChange[] {
  const out: BriefingChange[] = []
  const field = (kind: ChangeKind, label: string, before: string, after: string) => {
    if (!same(before, after)) out.push({ kind, label, before, after })
  }
  field("route", "Route", ref.route.text, latest.route.text)
  field("runway", "Departure runway", ref.route.depRunway, latest.route.depRunway)
  field("procedure", "SID", ref.sid ? `${ref.sid.name} · RWY ${ref.sid.runway}` : "", latest.sid ? `${latest.sid.name} · RWY ${latest.sid.runway}` : "")
  field("procedure", "STAR", ref.star ? `${ref.star.name} · RWY ${ref.star.runway}` : "", latest.star ? `${latest.star.name} · RWY ${latest.star.runway}` : "")
  field("runway", "Arrival runway", ref.route.arrRunway, latest.route.arrRunway)
  field("level", "Cruise level", ref.route.cruiseFl !== null ? `FL${ref.route.cruiseFl}` : "", latest.route.cruiseFl !== null ? `FL${latest.route.cruiseFl}` : "")

  const altText = (a: Briefing["alternates"][number]) => [a.runway && `RWY ${a.runway}`, a.approach].filter(Boolean).join(" · ") || a.icao
  for (const a of latest.alternates) {
    const was = ref.alternates.find((x) => x.icao === a.icao)
    if (!was) out.push({ kind: "alternate", label: `Alternate ${a.icao}`, before: "", after: altText(a) })
    else field("alternate", `Alternate ${a.icao}`, altText(was), altText(a))
  }
  for (const a of ref.alternates) {
    if (!latest.alternates.some((x) => x.icao === a.icao)) out.push({ kind: "alternate", label: `Alternate ${a.icao}`, before: altText(a), after: "" })
  }

  // NOTAMs by what they SAY where (`Notam.key`) — a re-issue is the same one.
  const refKeys = new Set(ref.notams.items.map((n) => n.key))
  const latestKeys = new Set(latest.notams.items.map((n) => n.key))
  const added = new Map<string, Notam>()
  for (const n of latest.notams.items) if (!refKeys.has(n.key) && !added.has(n.key)) added.set(n.key, n)
  const gone = new Map<string, Notam>()
  for (const n of ref.notams.items) if (!latestKeys.has(n.key) && !gone.has(n.key)) gone.set(n.key, n)
  for (const n of added.values()) out.push({ kind: "notam", label: `NOTAM ${n.location} ${n.id}`, before: "", after: notamTitle(n) })
  for (const n of gone.values()) out.push({ kind: "notam", label: `NOTAM ${n.location} ${n.id}`, before: notamTitle(n), after: "" })

  const refIntams = new Set(ref.intams.map((i) => i.id))
  const latestIntams = new Set(latest.intams.map((i) => i.id))
  for (const i of latest.intams) if (!refIntams.has(i.id)) out.push({ kind: "intam", label: `INTAM ${i.id}`, before: "", after: i.title })
  for (const i of ref.intams) if (!latestIntams.has(i.id)) out.push({ kind: "intam", label: `INTAM ${i.id}`, before: i.title, after: "" })
  return out
}

/** The changes counted for the page's one line ("Route changed • 3 NOTAMs new • 1 gone"). */
export function changesSummary(changes: readonly BriefingChange[]): string {
  if (changes.length === 0) return "Nothing changed"
  const notNotam = changes.filter((c) => c.kind !== "notam" && c.kind !== "intam")
  const notamNew = changes.filter((c) => c.kind === "notam" && !c.before).length
  const notamGone = changes.filter((c) => c.kind === "notam" && !c.after).length
  const intams = changes.filter((c) => c.kind === "intam").length
  const parts = [
    ...notNotam.slice(0, 2).map((c) => `${c.label} ${c.after ? (c.before ? "changed" : "added") : "gone"}`),
    notNotam.length > 2 ? `${notNotam.length - 2} more` : "",
    notamNew ? `${notamNew} NOTAM${notamNew === 1 ? "" : "s"} new` : "",
    notamGone ? `${notamGone} gone` : "",
    intams ? `${intams} INTAM${intams === 1 ? "" : "s"}` : "",
  ]
  return parts.filter(Boolean).join(" • ")
}
