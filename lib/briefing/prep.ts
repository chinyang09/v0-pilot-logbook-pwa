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
 * | what carries | the route and its procedures, the alternates, the NOTAMs still valid at this flight's departure, the INTAMs, the airports (`prepBriefing`). The aeroplane, fuel and weights do NOT — they are this flight's own (Init A, Init B and Perf wait for its brief) |
 * | top up | once this flight's brief is in, what differs from the starting point (`briefingChanges`): the route, runways, SID / STAR, cruise level, alternates, NOTAMs and INTAMs added or gone. NOTAMs the register first saw with this brief already read as NEW in its NOTAM list |
 *
 * Pure: no database, no React.
 */

import type { Briefing, Notam } from "./types"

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
export const validAt = (n: Pick<Notam, "toMs">, atMs: number | null) => atMs === null || n.toMs === null || n.toMs >= atMs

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

/* ── the top up ──────────────────────────────────────────────────────────── */

export type ChangeKind = "route" | "runway" | "procedure" | "level" | "alternate" | "notam" | "intam"

export interface BriefingChange {
  kind: ChangeKind
  /** What it is about ("Route", "SID", "Alternate WADL"). */
  label: string
  /** Then, as the starting point had it ("" for an addition). */
  before: string
  /** Now, as this flight's brief has it ("" for one that is gone). */
  after: string
}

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
  for (const n of added.values()) out.push({ kind: "notam", label: `NOTAM ${n.location} ${n.id}`, before: "", after: firstLine(n.text) })
  for (const n of gone.values()) out.push({ kind: "notam", label: `NOTAM ${n.location} ${n.id}`, before: firstLine(n.text), after: "" })

  const refIntams = new Set(ref.intams.map((i) => i.id))
  const latestIntams = new Set(latest.intams.map((i) => i.id))
  for (const i of latest.intams) if (!refIntams.has(i.id)) out.push({ kind: "intam", label: `INTAM ${i.id}`, before: "", after: i.title })
  for (const i of ref.intams) if (!latestIntams.has(i.id)) out.push({ kind: "intam", label: `INTAM ${i.id}`, before: i.title, after: "" })
  return out
}

const firstLine = (text: string) => text.split("\n").map((l) => l.trim()).find(Boolean) ?? ""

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
