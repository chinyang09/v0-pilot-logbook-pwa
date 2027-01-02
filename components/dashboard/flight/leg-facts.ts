/** What a leg of the chosen duty IS, for the tile and the card alike: its aeroplane, gates, times, delay and the line under it. Nothing is drawn here. */

import { placeName } from "@/lib/airports/place-name"
import type { OtherSchedule } from "@/lib/briefing/leg-brief"
import { retimedTo } from "@/lib/utils/dashboard/live-schedule"
import { runwayEndsAt, plannedRunwaysAt } from "./runway-state"
import type { ProvisionalFlight } from "@/lib/utils/tracked-times"
import { type SectorLeg, formatDutyClock } from "@/lib/utils/dashboard/duty-status"
import { formatYMDShort } from "@/lib/utils/date"
import { dutyCore } from "./duty-clock"
import { metarConditions } from "@/lib/weather/brief"
import { type WindOnRunway, favouredRunway } from "@/lib/weather/runway-wind"
import type { FlightBrief } from "./model"
import { type LogbookAuthority, PILOT_ROLES, roleLabel } from "@/lib/utils/logbook-rules"
import type { PilotRole, FlightLog } from "@/types/entities/flight.types"
import { standingOf, whereaboutsLines, landingMsOf, onwardLines, NEXT_CREW_BEFORE_MS } from "@/lib/lookup/aircraft-whereabouts"
import { isPositioningEntry } from "@/lib/utils/entry-type"
import { sameFlightNumber } from "@/lib/utils/roster/flight-number"
import { DELAY_SAID_MIN, landsAt, unloggedLegIndex } from "@/lib/utils/dashboard/estimated-in"
import { turnAt, MIN_TURN_MIN } from "@/lib/utils/dashboard/turn"
import { otherAircraft, icaoTypeOfOfp } from "@/lib/briefing/aircraft"
import { normalizeRegistration } from "@/lib/utils/string"
import { scheduledOutMs, scheduledInMs } from "@/lib/utils/flight-day"
import { formatClockDisplay } from "@/lib/utils/time"

/** "18 Nov" — a stored day, as a tile has room for it. */
export const shortDay = formatYMDShort

/** "Woon Kok Heng, Benson" → "Woon Kok Heng": the name before the given name. */
export const shortName = (name: string) => name.split(",")[0].trim()

/** The chain's legs: the logbook's own, each with its progress; else the route the duty carries. */
export function chainOf(brief: FlightBrief): { legs: SectorLeg[]; route?: string } {
  const { duty, status, code } = brief
  if (duty.legs.length > 0) {
    return {
      legs: duty.legs.map((f) => ({
        from: code(f.departureIcao, f.departureIata),
        to: code(f.arrivalIcao, f.arrivalIata),
        status: f.inTime ? "complete" : f.outTime ? "active" : "scheduled",
      })),
    }
  }
  if (duty.current && status.duty.active) return { legs: status.duty.active.legs }
  return { legs: [], route: status.duty.next?.route }
}

/** "Now", "Next", "Later", "Flown" — which duty the card is about (a past one is said as what it was, not "Past"). */
export function dutyWord(brief: FlightBrief): string {
  return brief.duty.current ? "Now" : brief.duty.index === 0 ? "Next" : brief.duty.index < 0 ? "Flown" : "Later"
}


/** A crew member's seat as the pilot's logbook rules name it ("PIC", "P2"); a relief pilot is "Relief". */
export function crewRole(role: string, authority: LogbookAuthority): string {
  if ((PILOT_ROLES as readonly string[]).includes(role)) return roleLabel(role as PilotRole, authority)
  return /relief/i.test(role) ? "Relief" : role
}

/** The key a crew member's name, seat and history fly between the tile and the card under. */
export const crewKey = (m: { personId?: string | null; name: string }) => (m.personId ?? m.name).replace(/\s+/g, "_")

/**
 * "Woon Kok Heng" → "Woon" — a name cut to its first word where the room is
 * short. It used to be the initials ("WK"), which the owner found meant
 * nobody at a glance (22 Dec 2026).
 */
export function briefName(name: string): string {
  return shortName(name).split(/\s+/).filter(Boolean)[0] || name
}

/** The leg the duty is on now: the first not yet on blocks, else the last. */
export function legNow(brief: FlightBrief): number {
  const i = brief.duty.legs.findIndex((l) => !l.inTime)
  return i < 0 ? Math.max(0, brief.duty.legs.length - 1) : i
}

/** Leg `i` has gone: the pilot's OUT, or a source that has seen it leave. */
export const legGone = (brief: FlightBrief, i: number) => !!brief.duty.legs[i]?.outTime || !!brief.duty.estimate?.legs[i]?.gone

/**
 * The aeroplane coming in for leg `i`, while it matters: the pilot takes it
 * over there (`inboundLeg`) and has not gone yet. Never their own last sector
 * — on a turn they were in it.
 */
export function inboundOf(brief: FlightBrief, i: number) {
  const { lookups, legs } = brief.duty
  const f = legs[i]
  if (!f || legGone(brief, i) || lookups?.inboundFlightId !== f.id || lookups.inbound?.status !== "done") return null
  const m = lookups.inbound.whereabouts.inbound
  const g = lookups.gates[f.id]
  const standing = m
    ? standingOf(m, {
        dep: { icao: f.departureIcao, iata: f.departureIata },
        depGate: g?.status === "done" ? g.gates.departure.gate : "",
        offMs: brief.duty.expected[i]?.departMs ?? scheduledOutMs(f),
        nowMs: brief.now,
      })
    : "ours"
  const lines = whereaboutsLines(lookups.inbound.whereabouts, brief.now, brief.clock, { code: brief.short, away: standing === "away" })
  const landMs = standing === "ours" ? landingMsOf(m) : null
  return lines && { ...lines, standing, ready: landMs === null ? "" : `ready about ${brief.clock(landMs + turnAt(f.departureIcao).readyMin * 60_000)}` }
}

/**
 * What the aeroplane flies after leg `i`, where the pilot leaves it there: the
 * duty's last leg, or the one before a change of aeroplane (`handsOver`).
 */
export function onwardOf(brief: FlightBrief, i: number): { next: string; flight: string; std: string; nightStop: boolean; gate: string; expected: boolean } | null {
  const { lookups, legs } = brief.duty
  const f = legs[i]
  if (!f) return null
  const w = lookups?.onward[f.id]
  const g = lookups?.gates[f.id]
  const said = g?.status === "done" ? (g.gates.onwardFlight ?? "") : ""
  const ours = legs[i + 1]?.flightNumber
  // The flight's own record names it too — on a turn, it names our next leg.
  const other = said && !(ours && sameFlightNumber(said, ours)) ? said : ""
  if (isPositioningEntry(f) || (i < legs.length - 1 && !w && !other)) return null
  // Its own list, else the flight next off our gate: that one is expected, and says so.
  const listed = w?.status === "done" ? onwardLines(w.whereabouts.next, brief.clock, brief.short) : null
  const at = !listed && other && g?.status === "done" ? g.gates.onwardExpected : undefined
  const o =
    listed ??
    (at && g?.status === "done"
      ? onwardLines({ flightNumber: other, destination: at.to, scheduledDeparture: g.gates.onwardDeparture ?? null, estimatedDeparture: at.estimatedDeparture }, brief.clock, brief.short)
      : null)
  const nightStop = nightStopAfter(brief, i)
  const stdMs = other && g?.status === "done" && g.gates.onwardDeparture ? Date.parse(g.gates.onwardDeparture) : NaN
  const byRecord = Number.isFinite(stdMs) ? { crew: `crew ${brief.clock(stdMs - NEXT_CREW_BEFORE_MS)}`, std: `STD ${brief.clock(stdMs)}` } : null
  const next = [o ? o.flight.split(" ")[0] : other, (o ?? byRecord)?.crew].filter(Boolean).join(" · ")
  return next || nightStop ? { next, flight: o?.flight.split(" ").slice(1).join(" ") ?? "", std: (o ?? byRecord)?.std ?? "", nightStop, gate: at?.gate ?? "", expected: !!at } : null
}

/**
 * The line under a leg's aeroplane (the owner, Nov 2026): on the leg the
 * pilot takes an aeroplane over for, when its inbound LANDED — whether to
 * hold the APU after start; on the leg they leave it after, the flight that
 * takes it over and when that crew reports at the aircraft (its STD less an
 * hour) — whether to secure it, and to init the MCDU for them. Nothing
 * else: not the rest before the duty (the duty card's), not the leg after
 * (the pilot flies it).
 */
export function legLine(brief: FlightBrief, i: number): { kind: "inbound" | "onward"; text: string; late?: boolean } | null {
  const f = brief.duty.legs[i]
  if (!f) return null
  const w = inboundOf(brief, i)
  // The flight number only — where it came from is the card's; the time it
  // landed is what decides the engines' idle and the APU. Its arrival GATE is
  // where our aeroplane is (the owner, Nov 2026: "one glance info that I
  // need") — unless it is the departure gate the tile already says.
  // Here with time to fly out and back first, it is not the one that brings ours: the card's.
  if (w && w.standing !== "maybe") {
    const g = brief.duty.lookups?.gates[f.id]
    const dep = g?.status === "done" ? g.gates.departure.gate : ""
    const arr = w.standing === "away" ? "" : inboundGate(brief)
    return {
      kind: "inbound",
      text: [w.flight.split(" ")[0], arr && arr !== dep && `Arr ${arr}`, w.primary].filter(Boolean).join(" · "),
      late: inboundLate(brief, i),
    }
  }
  // The aeroplane NIGHT-STOPS before its next flight (the owner, Nov 2026) —
  // said first, it decides how the aeroplane is left.
  const o = onwardOf(brief, i)
  return o ? { kind: "onward", text: [o.nightStop && "Night stop", o.next && `Next${o.gate ? ` off ${o.gate}` : ""} ${o.next}`].filter(Boolean).join(" · ") } : null
}

/** On the ground this long before its next flight, the aeroplane is parked for the night. */
export const NIGHT_STOP_GAP_MIN = 6 * 60

/**
 * The aeroplane night-stops after leg `i`: its next flight — the
 * registration's own list (`onward`), else the departure whose record names
 * ours as its inbound (`onwardDeparture`) — leaves `NIGHT_STOP_GAP_MIN` or
 * more after we arrive. It was Changi's terminal "0" (the owner, Nov 2026:
 * "if icargo returns terminal 0, it means it is a night stop"), until that
 * record went in Dec 2026; this reads the same fact at any airport.
 */
export function nightStopAfter(brief: FlightBrief, i: number): boolean {
  const f = brief.duty.legs[i]
  const arrive = brief.duty.times[i]?.arriveMs ?? null
  if (!f || arrive === null) return false
  const w = brief.duty.lookups?.onward[f.id]
  const g = brief.duty.lookups?.gates[f.id]
  const next =
    (w?.status === "done" ? w.whereabouts.next?.scheduledDeparture : null) ??
    (g?.status === "done" ? g.gates.onwardDeparture : null) ??
    null
  const nextMs = next ? Date.parse(next) : NaN
  return Number.isFinite(nextMs) && nextMs - arrive >= NIGHT_STOP_GAP_MIN * 60_000
}

/** The inbound aeroplane's arrival gate — where ours is parked for the turn; "" until published. */
export function inboundGate(brief: FlightBrief): string {
  const w = brief.duty.lookups?.inbound
  return w?.status === "done" ? (w.whereabouts.inbound?.arrivalGate ?? "").trim() : ""
}

/**
 * The inbound aeroplane lands too late for leg `i` to leave on time: its
 * landing and its turn (`turnAt`) ten minutes past the leg's scheduled OUT —
 * the line under the leg turns amber (the owner, Nov 2026: react to
 * real-time changes, grab attention only where it belongs).
 */
export function inboundLate(brief: FlightBrief, i: number): boolean {
  const f = brief.duty.legs[i]
  const w = brief.duty.lookups?.inbound
  if (!f || f.outTime || w?.status !== "done" || brief.duty.lookups?.inboundFlightId !== f.id) return false
  const land = landingMsOf(w.whereabouts.inbound)
  const out = scheduledOutMs(f)
  return land !== null && out !== null && land + turnAt(f.departureIcao).outMin * 60_000 - out >= DELAY_SAID_MIN * 60_000
}

/**
 * How late leg `i` is now expected to leave, in minutes — from the sources'
 * estimate, the inbound's arrival or the leg before (`estimateDutyIn`) — or
 * null when it is on schedule, has left, or nothing live is known.
 */
export function legDelay(brief: FlightBrief, i: number): number | null {
  const f = brief.duty.legs[i]
  const e = brief.duty.estimate?.legs[i]
  if (!f || !e || e.gone || f.outTime || e.outKind === "scheduled" || e.outMs === null || legCancelled(brief, i)) return null
  const sched = scheduledOutMs(f)
  if (sched === null) return null
  const late = Math.round((e.outMs - sched) / 60_000)
  return late >= DELAY_SAID_MIN ? late : null
}

/** How late a leg off blocks and not down yet will be IN, from ten minutes; null where it makes the time up. */
export function legInLate(brief: FlightBrief, i: number): number | null {
  const e = brief.duty.estimate?.legs[i]
  return e?.gone && !e.overdue && e.inKind !== "actual" && e.delayMin !== null && e.delayMin >= DELAY_SAID_MIN ? e.delayMin : null
}

/** Leg `i` is cancelled, by the live sources (`saysCancelled`), and has not been logged as flown. */
export function legCancelled(brief: FlightBrief, i: number): boolean {
  const f = brief.duty.legs[i]
  const g = f ? brief.duty.lookups?.gates[f.id] : null
  return !!f && !f.outTime && g?.status === "done" && g.gates.cancelled === true
}

/** The live schedule of leg `i` where it is not the logbook's (`retimedTo`), else null. */
export function legRetimed(brief: FlightBrief, i: number): OtherSchedule | null {
  const f = brief.duty.legs[i]
  const g = f ? brief.duty.lookups?.gates[f.id] : null
  return f && g?.status === "done" ? retimedTo(f, g.gates) : null
}

/**
 * " · 23:55–01:50Z" — the leg's SCHEDULE, always (the owner, Nov 2026: show
 * the schedule, and the actual with how early or late beside it); a leg with
 * no schedule (entered by hand) shows the times it has.
 */
export function scheduleRange(brief: FlightBrief, i: number): string {
  const f = brief.duty.legs[i]
  const t = brief.duty.times[i]
  // In the pilot's clock (Zulu or local, 12 or 24 hours) — the duty card's.
  const out = (f ? scheduledOutMs(f) : null) ?? t?.departMs ?? null
  const inn = (f ? scheduledInMs(f) : null) ?? t?.arriveMs ?? null
  return out != null && inn != null ? ` · ${brief.clock(out).replace(/Z$/, "")}–${brief.clock(inn)}` : ""
}

/**
 * Leg `i`'s aeroplane: its own (the logbook's, the inbound's on the leg the
 * pilot takes over, the source's), else — a turnaround, leaving where the leg
 * before arrived — the leg before's, marked EXPECTED (the owner, Nov 2026:
 * "Aircraft TBA" beside a known tail read as missing data).
 *
 * `other`: until the leg is flown, the OFP or a live source naming ANOTHER
 * aeroplane than the one shown. The logbook's won and nothing said so (the
 * owner, 23 Dec 26: the logbook on 9V-NCH, the new OFP on 9V-NCA).
 */
export function legAircraft(
  brief: FlightBrief,
  i: number,
): { reg: string; type: string; expected: boolean; from: string; via?: boolean; gate?: string; other?: { reg: string; source: string }; atGate?: string } {
  const { duty } = brief
  const f = duty.legs[i]
  if (!f) return { reg: "", type: "", expected: false, from: "" }
  const g = duty.lookups?.gates[f.id]
  // The inbound lookup's registration is THIS leg's only where it was asked for
  // this leg — and then it came from one of the sources below already.
  const own = f.aircraftReg || (g?.status === "done" ? g.gates.flight.registration : "") || ""
  // As the aircraft database spells and types it (the Aircraft page's name).
  const rec = own ? brief.fleet?.get(normalizeRegistration(own)) : undefined
  // The leg's OFP names the aeroplane it is planned on.
  const plan = brief.planned?.[i]
  // Another aeroplane parked at our gate: the first sign of a change, hours
  // before a source names it. Expected only (`gate-turn.ts`), so said, not lit.
  const parked = g?.status === "done" && !legGone(brief, i) ? g.gates.inboundByGate : undefined
  const atGate = (named: string) =>
    parked?.registration && normalizeRegistration(parked.registration) !== normalizeRegistration(named)
      ? `${g?.status === "done" ? g.gates.inboundFlight : ""}${parked.gate ? ` at ${parked.gate}` : ""} is ${parked.registration}`
      : undefined
  if (own) {
    const live = g?.status === "done" && g.gates.flight.basis === "scheduled" ? g.gates.flight.registration : ""
    const other = isHHMM(f.inTime)
      ? null
      : otherAircraft(own, [plan && { reg: plan.registration, source: `OFP ${plan.ofp}`.trim() }, { reg: live, source: "Live" }])
    const spelled = other ? brief.fleet?.get(normalizeRegistration(other.reg))?.registration : undefined
    return {
      reg: rec?.registration || own,
      type: rec?.typecode || f.aircraftType || "",
      expected: false,
      from: "",
      other: other ? { ...other, reg: spelled || other.reg } : undefined,
      atGate: atGate(own),
    }
  }
  if (plan?.registration) {
    const p = brief.fleet?.get(normalizeRegistration(plan.registration))
    return { reg: p?.registration || plan.registration, type: p?.typecode || f.aircraftType || icaoTypeOfOfp(plan.aircraftType), expected: false, from: "", atGate: atGate(plan.registration) }
  }
  // The flight that brings the aeroplane in, or takes it on, names it
  // (`DutyLookups.viaConnection` — the owner: "we already know the connecting
  // flight TR537, we can do a lookup on TR537 aircraft in use").
  const via = duty.lookups?.viaConnection?.[f.id]
  if (via) {
    const v = brief.fleet?.get(normalizeRegistration(via.registration))
    return { reg: v?.registration || via.registration, type: v?.typecode || f.aircraftType || "", expected: true, from: via.via, via: true, gate: via.gate }
  }
  const prev = duty.legs[i - 1]
  if (prev && prev.arrivalIcao && prev.arrivalIcao === f.departureIcao) {
    const p = legAircraft(brief, i - 1)
    if (p.reg) return { reg: p.reg, type: f.aircraftType || p.type, expected: true, from: prev.flightNumber || "" }
  }
  // No registration anywhere: the type the logbook flies it on (A20N, A21N…).
  return { reg: "", type: f.aircraftType || brief.loggedTypes?.[i]?.type || "", expected: false, from: "" }
}

/** Why the flights tile's edge is amber, per leg: it is cancelled, it leaves late (or, gone, gets in late), its inbound lands too late to turn round, or its aeroplane is in question. */
export function legConcern(brief: FlightBrief, i: number): boolean {
  return legCancelled(brief, i) || legDelay(brief, i) !== null || legInLate(brief, i) !== null || !!legRetimed(brief, i) || inboundLate(brief, i) || !!legAircraft(brief, i).other
}

/**
 * One end of a leg's time as the ticket shows it: what the time IS
 * ("STD" the schedule, "OUT" / "IN" recorded, "TRK" tracked and held back for
 * the pilot to confirm, "LIVE" a source's actual) and
 * how late against the schedule — amber from 10 minutes; an arrival an hour
 * overdue with no IN is "Not logged".
 */
export interface LegEndTime {
  label: string
  time: string
  late?: string
  tone?: "caution"
  /** The instant the time is — a tap in the card takes the timeline there. */
  ms?: number | null
}

/** A time a source gave rather than the logbook or the schedule: its label is shown. */
export const isTold = (e: LegEndTime) => e.label === "Live" || e.label === "Trk" || e.label === "On"

export function legEndTime(brief: FlightBrief, i: number, end: "dep" | "arr"): LegEndTime | null {
  const f = brief.duty.legs[i]
  if (!f) return null
  const t = brief.duty.times[i]
  // Every time in the pilot's clock — Zulu or local, 12 or 24 hours — as the
  // duty card and the timeline write it: a leg written in Zulu beside a duty
  // card in local time read as two different times (Dec 2026 audit).
  const e = brief.duty.estimate?.legs[i]
  const which = end === "dep" ? "OUT" : "IN"
  const lateOf = (d: number | null): Pick<LegEndTime, "late" | "tone"> => {
    const text = offScheduleText(d).replace(/[()]/g, "")
    return text ? { late: text, tone: d !== null && d >= DELAY_SAID_MIN ? "caution" : undefined } : {}
  }
  const recorded = end === "dep" ? f.outTime : f.inTime
  if (isHHMM(recorded)) {
    const at = end === "dep" ? (t?.departMs ?? null) : (t?.arriveMs ?? null)
    const time = at === null ? `${formatClockDisplay(recorded, brief.display?.clockSeparator)}Z` : brief.clock(at)
    // A TRACKED time held back for the pilot to confirm (`withProvisionalTimes`):
    // in force on the deck, said as tracked — "Trk" — not as logged.
    const held = (f as ProvisionalFlight).provisional?.includes(end === "dep" ? "outTime" : "inTime")
    return { label: held ? "Trk" : which, time, ms: at, ...lateOf(offSchedule(f, which, at)) }
  }
  const liveMs = end === "dep" ? (e?.outKind === "actual" ? e.outMs : null) : e?.inKind === "actual" ? e.inMs : null
  if (liveMs != null) return { label: "Live", time: brief.clock(liveMs), ms: liveMs, ...lateOf(offSchedule(f, which, liveMs)) }
  // Down and not on blocks yet, by the source: the landing, said as one.
  if (end === "arr" && e?.onMs !== undefined) return { label: "On", time: brief.clock(e.onMs), ms: e.onMs }
  const ms = end === "dep" ? t?.departMs : t?.arriveMs
  const at = (end === "dep" ? scheduledOutMs(f) : scheduledInMs(f)) ?? ms ?? null
  if (at === null) return null
  const time = brief.clock(at)
  const label = end === "dep" ? "STD" : "STA"
  if (end === "arr" && unloggedAt(brief, i)) return { label, time, ms: at, late: "Not logged", tone: "caution" }
  // Off blocks: what counts now is when it gets in, and a late OUT may still be
  // on time there (the owner, 27 Dec 2026) — said only where it will not be.
  if (end === "arr" && e?.gone && !e.overdue && e.delayMin !== null && Math.abs(e.delayMin) >= DELAY_SAID_MIN) return { label, time, ms: at, ...lateOf(e.delayMin) }
  const delay = end === "dep" ? legDelay(brief, i) : null
  // Gone earlier than the roster says: before the delay a pilot looks for.
  const sooner = end === "dep" ? (legRetimed(brief, i)?.dep ?? null) : null
  if (delay === null && sooner && sooner.ofp < sooner.logged) return { label, time, ms: at, late: `−${formatDutyClock(Math.round((sooner.logged - sooner.ofp) / 60_000))}`, tone: "caution" }
  return delay !== null ? { label, time, ms: at, late: `+${formatDutyClock(delay)}`, tone: "caution" } : { label, time, ms: at }
}

/** The city under a code, once the airport has been read. */
export function cityOf(brief: FlightBrief, icao: string): string {
  const airport = brief.airports.get(icao)
  const place = airport ? placeName(icao, airport.city) : ""
  return place === icao ? "" : place
}

/** "Turn 1:06 · at WIII" — the ground time before leg `i`, amber when short; null on the first leg. */
export function turnText(brief: FlightBrief, i: number): { text: string; short: boolean } | null {
  const min = turnBefore(brief, i)
  const prev = brief.duty.legs[i - 1]
  if (min === null || !prev) return null
  return { text: `Turn ${formatDutyClock(Math.max(0, min))} at ${brief.code(prev.arrivalIcao, prev.arrivalIata)}`, short: min < MIN_TURN_MIN }
}

/**
 * "Report 01:50Z" — when the duty reports, on its FIRST leg (the owner, Dec
 * 2026: a return leg shows its turn, "outbound leg or first leg should show
 * report time"). The duty's start as the duty tile reads it (`dutyCore`).
 */
export function reportOf(brief: FlightBrief, i: number): { ms: number; text: string } | null {
  if (i !== 0) return null
  const c = dutyCore(brief)
  return c ? { ms: c.startMs, text: `Report ${brief.clock(c.startMs)}` } : null
}

/** "Lands 11:54Z" — a leg in the air, once its report and the turn before it are behind the pilot. */
export function landingOf(brief: FlightBrief, i: number): { ms: number; text: string } | null {
  const f = brief.duty.legs[i] as (FlightBrief["duty"]["legs"][number] & { flying?: { inMin: number } }) | undefined
  if (!f || f.onTime || f.inTime || f.diversion) return null
  const at = landsAt(brief.duty.estimate?.legs[i], f.flying?.inMin)
  // An old leg whose IN was never logged is not landing.
  return at && brief.now < at.ms + 30 * 60_000 ? { ms: at.ms, text: `Lands ${at.about ? "about " : ""}${brief.clock(at.ms)}` } : null
}

/**
 * The line at the foot of a leg's page: that it is cancelled; the inbound's landing or the flight
 * after ours where a source has one — except on the first leg before its
 * report, where the REPORT is what the pilot needs first — else the turn
 * before a later leg, else the first leg's report — both give way to the
 * LANDING once it is in the air (31 Dec 2026: "Report 07:00Z" stood there all
 * the way to Hong Kong). Its morph key names what
 * it is, so it flies to the card's row that says the same.
 */
export function legFootLine(brief: FlightBrief, i: number, compact = false, roomy = true): { text: string; warn: boolean; morph: string; late?: string } | null {
  if (legCancelled(brief, i)) return { text: compact ? "Cancelled" : "Live: cancelled", warn: true, morph: `fl-cnx-${i}` }
  const line = legLine(brief, i)
  const report = reportOf(brief, i)
  if (line?.text && !(report && brief.now < report.ms))
    return { text: compact ? compactLegLine(line.text, roomy) : line.text, warn: !!line.late, morph: `fl-next-${i}` }
  const lands = landingOf(brief, i)
  // Short of room the time is what has to stay.
  if (lands) return { text: compact ? lands.text.replace("about ", "~") : lands.text, warn: false, morph: `fl-lands-${i}` }
  const turn = turnText(brief, i)
  if (turn) return { text: turn.text, warn: turn.short, morph: `fl-turn-${i}` }
  // The aircraft too late for the schedule is beside it: the reason for the leg's amber.
  if (report) return { text: report.text, warn: false, morph: "fl-report", late: line?.late ? compactLegLine(line.text, false).replace(/ · in [^·]*$/, "") : undefined }
  return null
}

/**
 * The foot line said in a few words, for the crew row's right: "Turn 1:06",
 * "Report 12:59Z", "TR289 · Landed 19:31Z", "Next TR290".
 */
export function footInBrief(text: string): string {
  if (/^Turn /.test(text)) return text.replace(/ at \S+$/, "")
  return compactLegLine(text, false)
    .split(" · ")
    .filter((p) => !/^crew /.test(p))
    .slice(0, 2)
    .join(" · ")
}

/**
 * The line under the aeroplane as a tile short of room has it: without how
 * long ago ("29m ago" — the time it landed says it), and narrower still
 * without the inbound's gate ("TR289 · Landed 19:31Z").
 */
export function compactLegLine(text: string, roomy: boolean): string {
  return text
    .split(" · ")
    .filter((p) => !/\bago$/.test(p) && (roomy || !/^Arr\b/.test(p)))
    .join(" · ")
}

export const isHHMM = (t?: string | null): t is string => !!t && /^\d{1,2}:\d{2}$/.test(t)

/**
 * Minutes on the ground before leg `i` (round 51: the turnaround is what a
 * pilot plans the walk-round, fuel and the brief into) — the leg before's
 * IN (recorded, else live, else scheduled) to this leg's OUT (the same);
 * null for the first leg, or where either end is unknown.
 */
export function turnBefore(brief: FlightBrief, i: number): number | null {
  if (i <= 0) return null
  const est = brief.duty.estimate
  const a = brief.duty.times[i - 1]
  const b = brief.duty.times[i]
  const inMs = brief.duty.legs[i - 1]?.inTime ? a?.arriveMs : (est?.legs[i - 1]?.inMs ?? a?.arriveMs)
  const outMs = brief.duty.legs[i]?.outTime ? b?.departMs : (est?.legs[i]?.outMs ?? b?.departMs)
  if (inMs == null || outMs == null) return null
  return Math.round((outMs - inMs) / 60_000)
}

/** Leg `i` should have been down over an hour ago and has no IN (`unloggedLegIndex`): a gap in the logbook. */
export const unloggedAt = (brief: FlightBrief, i: number) => {
  const f = brief.duty.legs[i]
  const e = brief.duty.estimate
  const leg = e?.legs[i]
  return !!f && !!e && !!leg && unloggedLegIndex([f], { ...e, legs: [leg] }, brief.now) === 0
}

/** Minutes leg `f`'s recorded OUT or IN is from its schedule (negative early); null without both. */
export function offSchedule(f: FlightLog, end: "OUT" | "IN", actualMs: number | null): number | null {
  // The schedule against the OUT the flight is dated by (`lib/utils/flight-day`).
  // (A diverted leg's scheduled IN was at another airport.)
  const s = end === "OUT" ? scheduledOutMs(f) : f.diversion ? null : scheduledInMs(f)
  return actualMs === null || s === null ? null : Math.round((actualMs - s) / 60_000)
}

/** "(+0:33)", "(−0:05)", "" on time — a recorded time against its schedule. */
export function offScheduleText(min: number | null): string {
  if (min === null || min === 0) return ""
  return min > 0 ? `(+${formatDutyClock(min)})` : `(−${formatDutyClock(-min)})`
}

/**
 * Every airport the duty lands at, in the order it reaches them — the return
 * to base included. Leaving it out (it is where the duty starts) gave a
 * there-and-back duty ONE destination: no dots and nothing to swipe (the
 * owner's report), and no runway or weather card for the landing home.
 */
export function destinationsOf(brief: FlightBrief) {
  return brief.destinations
}

/** The runway the wind favours at a destination — the tile's tone (a tailwind) reads it. */
export function favouredAt(brief: FlightBrief, icao: string): WindOnRunway | null {
  const raw = brief.weather.briefs.find((b) => b.station === icao)?.metar?.raw
  if (!raw) return null
  const c = metarConditions(raw)
  return favouredRunway(runwayEndsAt(brief, icao), c.windDir ?? null, c.windKt, plannedRunwaysAt(brief, icao))
}
