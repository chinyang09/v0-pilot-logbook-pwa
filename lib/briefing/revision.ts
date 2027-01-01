/**
 * A REVISED briefing: the flight's package imported again with a newer plan
 * (the owner, Dec 2026, TR124 OFP 3 → 4: "the PWA does not seem to register
 * changes … so i naturally assumed that everything did not change. that
 * includes an aircraft change which means almost everything changed").
 *
 * | question | rule |
 * |---|---|
 * | what is it compared with | the plan the pilot HELD, as the new PDF itself prints it — a revised package carries every plan before it, so both are read by the same parser. Only when the PDF no longer holds that plan is the stored copy compared |
 * | what is compared | everything a pilot keys or briefs: the aeroplane, schedule, route, levels, runways, SID / STAR, INIT A's and INIT B's figures, the weights, alternates, NOTAMs (new, gone, and new dates), INTAMs |
 * | the same plan again | the changes already found stay: nothing new was issued |
 * | an OLDER plan than the one held | not taken (`older`) — two PDFs of one flight chosen together would otherwise leave whichever was read last |
 *
 * Kept INSIDE the briefing (`Briefing.revision`), so every device that syncs
 * the new plan says what it changed. Pure.
 */

import { flightClock } from "./flight-clock"
import { formatDayAt } from "@/lib/utils/date"
import { parseBriefing, plansOf } from "./parse"
import { briefingChanges } from "./prep"
import type { Briefing, BriefingChange, BriefingRevision, ChangeKind, Notam } from "./types"

const planOf = (b: Briefing) => Number(b.flight.ofpVersion) || 0

export type RevisionOutcome = { kind: "first" | "same" | "revised"; briefing: Briefing } | { kind: "older" }

/** The new package against what this device holds for the flight. */
export function reviseBriefing(held: Briefing | null, latest: Briefing, pages: string[][]): RevisionOutcome {
  if (!held) return { kind: "first", briefing: latest }
  const was = planOf(held)
  const now = planOf(latest)
  if (now && was > now) return { kind: "older" }
  if (was === now) return { kind: "same", briefing: held.revision ? { ...latest, revision: held.revision } : latest }
  const before = plansOf(pages).includes(was) ? parseBriefing(pages, was) : held
  const revision: BriefingRevision = {
    ofpVersion: held.flight.ofpVersion,
    registration: before.flight.registration,
    changes: revisionChanges(before, latest),
  }
  return { kind: "revised", briefing: { ...latest, revision } }
}

const kgText = (n: number | null) => (n === null ? "" : `${n.toLocaleString("en-GB")} kg`)
const FLAPS = "Take-off flaps"
const flText = (n: number | null) => (n === null ? "" : `FL${n}`)
const degText = (n: number | null) => (n === null ? "" : `${n}°C`)

/** Every difference between two plans of ONE flight, in the order it is prepared. */
export function revisionChanges(before: Briefing, after: Briefing): BriefingChange[] {
  const out: BriefingChange[] = []
  // A figure one of the two does not give is a gap in the reading, not a change.
  const field = (kind: ChangeKind, label: string, a: string, b: string) => {
    if (a && b && a !== b) out.push({ kind, label, before: a, after: b })
  }
  const aeroplane = (b: Briefing) => [b.flight.registration, b.flight.aircraftType].filter(Boolean).join(" ")
  field("aircraft", "Aircraft", aeroplane(before), aeroplane(after))
  field("schedule", "Scheduled out", before.route.schedDep && `${before.route.schedDep}Z`, after.route.schedDep && `${after.route.schedDep}Z`)
  field("schedule", "Scheduled in", before.route.schedArr && `${before.route.schedArr}Z`, after.route.schedArr && `${after.route.schedArr}Z`)

  const shared = briefingChanges(before, after)
  const isRoute = (c: BriefingChange) => c.kind === "route" || c.kind === "runway" || c.kind === "procedure" || c.kind === "level"
  out.push(...shared.filter(isRoute))
  const steps = (b: Briefing) => ((b.route.levels?.length ?? 0) > 1 ? b.route.levels!.map((l) => (l.at ? `${l.at} ${l.fl}` : `FL${l.fl}`)).join(" · ") : "")
  field("level", "Level steps", steps(before), steps(after))
  field("level", "Cruise temperature", degText(before.winds.cruiseOat), degText(after.winds.cruiseOat))
  field("level", "Tropopause", flText(before.winds.tropopause), flText(after.winds.tropopause))
  field("level", "Cost index", String(before.route.costIndex ?? ""), String(after.route.costIndex ?? ""))
  field("level", "Ground distance", before.route.groundNm === null ? "" : `${before.route.groundNm}nm`, after.route.groundNm === null ? "" : `${after.route.groundNm}nm`)
  const wind = (n: number | null) => (n === null ? "" : n === 0 ? "0kt" : `${Math.abs(n)}kt ${n < 0 ? "head" : "tail"}`)
  field("level", "Average wind", wind(before.route.avgWindKt), wind(after.route.avgWindKt))
  field("level", "Trip time", before.route.tripTime, after.route.tripTime)

  const f = before.fuel
  const g = after.fuel
  field("fuel", "Block", kgText(f.inTanks.kg), kgText(g.inTanks.kg))
  field("fuel", "Taxi", kgText(f.taxi.kg), kgText(g.taxi.kg))
  field("fuel", "Trip", kgText(f.trip.kg), kgText(g.trip.kg))
  field("fuel", "Route reserve", kgText(f.contingency.kg), kgText(g.contingency.kg))
  field("fuel", "Alternate", kgText(f.alternate.kg), kgText(g.alternate.kg))
  field("fuel", "Final reserve", kgText(f.finalReserve.kg), kgText(g.finalReserve.kg))
  field("fuel", "Additional", kgText(f.additional.kg), kgText(g.additional.kg))
  field("fuel", "60 min top-up", kgText(f.topup60.kg), kgText(g.topup60.kg))
  field("fuel", "Extra", kgText(f.extra.kg ?? 0), kgText(g.extra.kg ?? 0))
  field("fuel", "Min diversion", kgText(f.mdf), kgText(g.mdf))

  for (const [label, key] of [["ZFW", "zfw"], ["TOW", "tow"], ["LW", "lw"]] as const) {
    field("weight", label, kgText(before.weights[key].planned), kgText(after.weights[key].planned))
    field("weight", `Max ${label}`, kgText(before.weights[key].max), kgText(after.weights[key].max))
  }
  field("weight", "RTOW", kgText(before.rtow?.rtowKg ?? null), kgText(after.rtow?.rtowKg ?? null))
  field("weight", FLAPS, before.rtow?.flaps ?? "", after.rtow?.flaps ?? "")

  out.push(...shared.filter((c) => c.kind === "alternate"), ...shared.filter((c) => c.kind === "notam"), ...newDates(before.notams.items, after.notams.items))
  out.push(...shared.filter((c) => c.kind === "intam"))
  return out
}

/** NOTAMs that say the same but now run over other dates or hours — a closure extended is a change to brief. */
function newDates(before: Notam[], after: Notam[]): BriefingChange[] {
  const when = (n: Notam) => `${n.fromMs}|${n.toMs}|${n.toText}|${n.schedule}`
  const group = (items: Notam[]) => {
    const m = new Map<string, Notam[]>()
    for (const n of items) m.set(n.key, [...(m.get(n.key) ?? []), n])
    return m
  }
  const was = group(before)
  const out: BriefingChange[] = []
  for (const [key, now] of group(after)) {
    const then = was.get(key)
    if (!then) continue
    const had = new Set(then.map(when))
    const moved = now.find((n) => !had.has(when(n)))
    if (moved) out.push({ kind: "notam", label: `NOTAM ${moved.location} ${moved.id}`, before: validityText(then[0]), after: validityText(moved) })
  }
  return out
}

const zulu = (ms: number | null) =>
  ms === null ? "" : `${formatDayAt(ms, "UTC", { weekday: false })} ${new Date(ms).toISOString().slice(11, 16).replace(":", "")}Z`
const validityText = (n: Notam) => [`${zulu(n.fromMs)} – ${n.toMs == null ? n.toText || "UFN" : zulu(n.toMs)}`, n.schedule].filter(Boolean).join(" · ")

/** The page's one line: the aeroplane first, then what else moved ("9V-NCA, was 9V-NCH • Route • Fuel • 2 NOTAMs"). */
export function revisionSummary(r: BriefingRevision): string {
  if (r.changes.length === 0) return "Nothing changed"
  const has = (...kinds: ChangeKind[]) => r.changes.some((c) => kinds.includes(c.kind))
  const count = (kind: ChangeKind, one: string) => {
    const n = r.changes.filter((c) => c.kind === kind).length
    return n ? `${n} ${one}${n === 1 ? "" : "s"}` : ""
  }
  return [
    aircraftChange(r),
    has("schedule") && "Schedule",
    has("route", "runway", "procedure") && "Route",
    has("level") && "Levels",
    has("fuel") && "Fuel",
    has("weight") && "Weights",
    r.changes.some((c) => c.label === FLAPS) && "Flaps",
    has("alternate") && "Alternates",
    count("notam", "NOTAM"),
    count("intam", "INTAM"),
  ]
    .filter(Boolean)
    .join(" • ")
}

/** "9V-NCA, was 9V-NCH" when the revision moved the flight to another aeroplane, else "". */
export function aircraftChange(r: BriefingRevision): string {
  const c = r.changes.find((x) => x.kind === "aircraft")
  if (!c) return ""
  const [a] = c.after.split(" ")
  const [b] = c.before.split(" ")
  return a === b ? `Now ${c.after}` : `${a}, was ${b}`
}

export interface ImportOutcome {
  kind: RevisionOutcome["kind"]
  /** The PDF's own plan. */
  plan: string
  record: { flightNumber: string; dep: string; arr: string; ofpVersion: string; data: Briefing | null }
  notams: number
  newNotams: number
}

/**
 * What an import says it did — always the OFP it holds NOW, so a revised PDF
 * that was read as an old plan can never pass for "nothing changed".
 */
export function importMessage(r: ImportOutcome): string {
  const { flightNumber, dep, arr, ofpVersion, data } = r.record
  if (r.kind === "older") return `${flightNumber} OFP ${r.plan} is older · kept OFP ${ofpVersion}`
  if (r.kind === "same") return `${flightNumber} OFP ${ofpVersion} read again · same plan`
  if (r.kind === "revised" && data?.revision) return `${flightNumber} OFP ${data.revision.ofpVersion} → OFP ${ofpVersion} · ${revisionSummary(data.revision)}`
  return `${flightNumber} ${dep}–${arr} OFP ${ofpVersion} saved · ${r.notams} NOTAMs, ${r.newNotams} new`
}

/** Several at once: each by the plan it holds now, and that an aeroplane changed — short, or a phone cuts it off (which one is on the page). */
export function importsMessage(all: readonly ImportOutcome[]): string {
  if (all.length === 1) return importMessage(all[0])
  const moved = all.some((r) => r.kind === "revised" && !!r.record.data?.revision && !!aircraftChange(r.record.data.revision))
  return `${all.map((r) => `${r.record.flightNumber} OFP ${r.record.ofpVersion}`).join(", ")}${moved ? " · aircraft changed" : " saved"}`
}

/** Which of several to open: the sector flown next, not the last one read (a turnaround opened on its return) — else the latest. */
export function nextToFly<T extends { record: { data: Briefing | null } }>(all: readonly T[], nowMs: number): T | null {
  const depOf = (r: T) => (r.record.data ? (flightClock(r.record.data)?.depMs ?? 0) : 0)
  const order = [...all].sort((a, b) => depOf(a) - depOf(b))
  return order.find((r) => depOf(r) > nowMs) ?? order[order.length - 1] ?? null
}
