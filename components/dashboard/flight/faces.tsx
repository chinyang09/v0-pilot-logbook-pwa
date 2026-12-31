"use client"

/**
 * What each widget shows on the page — the glance. Everything here is ONE
 * line per fact, truncated rather than wrapped, so a tile is the same height
 * whatever it says (the page is laid out to a phone's height and must not
 * move as the answers land). The detail behind each is in `details.tsx`.
 */

import { shownDay } from "@/lib/utils/shown-time"
import { placeName } from "@/lib/airports/place-name"
import { OfpNote } from "@/components/ofp-note"
import type { OtherSchedule } from "@/lib/briefing/leg-brief"
import { retimedTo } from "@/lib/utils/dashboard/live-schedule"
import { takeSchedule } from "@/lib/utils/take-schedule"
import { SegmentedTabs, type SegmentedTab } from "@/components/ui/segmented-tabs"
import { canSetPilotFlying, useSetPilotFlying } from "@/hooks/use-set-pilot-flying"
import { plannedRunwaysAt, runwayEndsAt } from "./runway-state"
import type { ProvisionalFlight } from "@/lib/utils/tracked-times"
import type { Requirement } from "@/lib/utils/dashboard/legality"
import type { SectorLeg } from "@/lib/utils/dashboard/duty-status"
import { formatDayAt, formatYMDShort, parseYMDLocal } from "@/lib/utils/date"
import { limitsAt, nextLimitChange, tightestLimit, type LimitAt, type LimitChange } from "@/lib/utils/dashboard/deck-timeline"
import { useDeckPointerMinute } from "@/hooks/use-deck-pointer"
import { cn } from "@/lib/utils"
import { canDivert, isAirborneLeg } from "@/lib/utils/diversion"
import { cancelKey, divertKey } from "@/lib/utils/divert-key"
import { canCancel } from "@/lib/utils/cancelled-duty"
import { HeadroomSpark } from "./headroom-spark"
import { formatDutyClock } from "@/lib/utils/dashboard/duty-status"
import { REQ_TONE, TONE } from "./instruments"
import { DutyClockFace, dutyCore } from "./duty-clock"
import { WidgetLabel } from "./widget"
import { useSeenGates } from "@/hooks/use-gate-changes"
import { gateKey, gateWas } from "@/lib/utils/dashboard/gate-changes"
import { metarConditions } from "@/lib/weather/brief"
import { favouredRunway, type WindOnRunway } from "@/lib/weather/runway-wind"
import type { FlightBrief } from "./model"
import { arrivalLocal, reportLocal } from "./report-local"
import type { CrewMate } from "@/lib/utils/dashboard/flight-brief"
import { FACE_WIDE_COLS, type TileSize } from "@/lib/utils/dashboard/bento"
import { TileRows } from "./tile-rows"
import { PILOT_ROLES, roleLabel, type LogbookAuthority } from "@/lib/utils/logbook-rules"
import type { FlightLog, PilotRole } from "@/types/entities/flight.types"
import { addDays, displayDayKey, currencyFacePlan, DOT_ROW_PX, lookAheadFor, weeksFor, type LookAhead } from "@/lib/utils/dashboard/currency-dots"
import { daysLeftAt } from "@/lib/utils/dashboard/currency-summary"
import { RECENCY_CAUTION_DAYS } from "@/lib/utils/dashboard/legality"
import { CurrencyDots } from "./currency-dots"
import { Pager, PagerDots, useRememberedPage } from "./pager"
import { landingMsOf, NEXT_CREW_BEFORE_MS, onwardLines, standingOf, whereaboutsLines } from "@/lib/lookup/aircraft-whereabouts"
import { isPositioningEntry } from "@/lib/utils/entry-type"
import { sameFlightNumber } from "@/lib/utils/roster/flight-number"
import { DELAY_SAID_MIN, landsAt, unloggedLegIndex } from "@/lib/utils/dashboard/estimated-in"
import { MIN_TURN_MIN, turnAt } from "@/lib/utils/dashboard/turn"
import * as React from "react"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { ClockText } from "@/components/ui/clock-text"
import { icaoTypeOfOfp, otherAircraft } from "@/lib/briefing/aircraft"
import { normalizeRegistration } from "@/lib/utils/string"
import { scheduledInMs, scheduledOutMs } from "@/lib/utils/flight-day"
import { ChevronRight, Plane } from "lucide-react"
import { formatClockDisplay, formatHHMMDisplay } from "@/lib/utils/time"
import { formatScheduledDuration } from "@/components/flight-card-body"
import { TimeTap } from "./time-tap"
import { useStampNow } from "@/hooks/use-stamp-now"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { useCardWidth } from "./card-width"
import { nextOooi, OOOI_LABEL, canStampNow, oooiFieldsFor, type OooiField } from "@/lib/utils/oooi-now"

/** "18 Nov" — a stored day, as a tile has room for it. */
export const shortDay = formatYMDShort

/** "Woon Kok Heng, Benson" → "Woon Kok Heng": the name before the given name. */
export const shortName = (name: string) => name.split(",")[0].trim()

/* ── Duty clock ──────────────────────────────────────────────────────────── */

/**
 * Duty and rest, one card: where the pilot stands now and what it asks of
 * them, in the tone of that answer alone. A lapsed currency is the currency
 * card's to say — it used to lead this one ("Tightest 90-Day Recency") and
 * then said it again two cards down.
 */
export function DutyFace({ brief, inCard = false, size }: { brief: FlightBrief; inCard?: boolean; size?: TileSize }) {
  return (
    <>
      <div
        aria-hidden
        className={cn("pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b to-transparent", TONE[brief.status.dutyState].glow)}
      />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <DutyClockFace brief={brief} inCard={inCard} size={size} />
      </div>
    </>
  )
}

/* ── This / next duty ────────────────────────────────────────────────────── */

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
const legGone = (brief: FlightBrief, i: number) => !!brief.duty.legs[i]?.outTime || !!brief.duty.estimate?.legs[i]?.gone

/**
 * The aeroplane coming in for leg `i`, while it matters: the pilot takes it
 * over there (`inboundLeg`) and has not gone yet. Never their own last sector
 * — on a turn they were in it.
 */
function inboundOf(brief: FlightBrief, i: number) {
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
function onwardOf(brief: FlightBrief, i: number): { next: string; flight: string; std: string; nightStop: boolean; gate: string; expected: boolean } | null {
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
 * Beside the tile's schedule, what has happened against it: once off blocks
 * the recorded OUT's "OUT +0:33", once on blocks the IN's; before, a LIVE
 * delay the sources report ("OUT +0:40", from 10 minutes). Amber from 10 late.
 */
function LegChip({ brief, i }: { brief: FlightBrief; i: number }) {
  const f = brief.duty.legs[i]
  const t = brief.duty.times[i]
  if (!f) return null
  const end = isHHMM(f.inTime) ? ("IN" as const) : isHHMM(f.outTime) ? ("OUT" as const) : null
  if (end) {
    // How early or late, said against what it is ("OUT +0:33"); the recorded
    // time itself is the card's OUT / IN row — on a narrow tile it pushed the
    // schedule out of the line.
    const d = offSchedule(f, end, end === "IN" ? (t?.arriveMs ?? null) : (t?.departMs ?? null))
    const off = offScheduleText(d).replace(/[()]/g, "")
    if (!off) return null
    return (
      <span className={cn("shrink-0 whitespace-pre", d !== null && d >= DELAY_SAID_MIN ? "font-semibold text-status-warning" : "text-muted-foreground")} suppressHydrationWarning>
        {` · ${end} ${off}`}
      </span>
    )
  }
  const minutes = legDelay(brief, i)
  if (minutes === null) return null
  return <span className="shrink-0 whitespace-pre font-semibold text-status-warning"> · OUT +{formatDutyClock(minutes)}</span>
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

/** Beside a leg's aeroplane, the one its OFP or a live source names instead: " · OFP 4 9V-NCA", amber. */
function OtherAircraft({ other }: { other?: { reg: string; source: string } }) {
  if (!other) return null
  return <span className="font-semibold text-status-warning">{` · ${other.source} ${other.reg}`}</span>
}

/** Why the flights tile's edge is amber, per leg: it is cancelled, it leaves late (or, gone, gets in late), its inbound lands too late to turn round, or its aeroplane is in question. */
export function legConcern(brief: FlightBrief, i: number): boolean {
  return legCancelled(brief, i) || legDelay(brief, i) !== null || legInLate(brief, i) !== null || !!legRetimed(brief, i) || inboundLate(brief, i) || !!legAircraft(brief, i).other
}

/**
 * A gate beside its airport: the number; the number in a DASHED outline where
 * it is taken across a short turn (`acrossTurns` — the other leg's gate,
 * expected, not published); nothing while it is awaited.
 */
function GateChip({
  gate,
  from,
  asked,
  side,
  legId,
  now = 0,
}: {
  gate?: string
  from?: string
  asked: boolean
  side: "Departure" | "Arrival"
  /** The leg, so a gate that CHANGED can say what it was (`gateWas`). */
  legId?: string
  /** The page's minute clock (`brief.now`) — a change is shown for hours, not forever. */
  now?: number
}) {
  const seen = useSeenGates()
  // A published gate that replaced another: it lifts on a plate with the
  // gate it replaced struck through beside it (the owner, Dec 2026, after a
  // boarding-pass experiment) — "B14 ~~B12~~", never a quiet swap.
  const was = gate && !from && legId ? gateWas(seen, gateKey(legId, side === "Departure" ? "dep" : "arr"), gate, now) : null
  if (!gate && !asked) return null
  if (gate && was) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1" aria-label={`${side} gate ${gate}, changed from ${was}`}>
        <span aria-hidden className="text-[11px] font-medium leading-none tracking-normal text-muted-foreground line-through decoration-[1.5px]">
          {was}
        </span>
        <span aria-hidden className="gate-plate rounded-md bg-status-warning px-1.5 py-0.5 text-[11px] font-bold leading-none tracking-normal text-background shadow-sm">
          {gate}
        </span>
      </span>
    )
  }
  // No gate yet: nothing. The dashed "–" slot it used to draw read as a button
  // that set a gate, and did nothing (the audit, 21 Dec 2026).
  return gate ? (
    <span
      className={cn(
        "shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-none tracking-normal @max-[13rem]/route:px-1",
        from ? "border border-dashed border-muted-foreground/60 text-muted-foreground" : "bg-muted text-foreground",
      )}
      aria-label={from ? `${side} gate ${gate}, expected — ${from}'s gate` : `${side} gate ${gate}`}
    >
      {gate}
    </span>
  ) : null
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
const isTold = (e: LegEndTime) => e.label === "Live" || e.label === "Trk" || e.label === "On"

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

/** "STD 15:12Z +0:40" — the label small, the time, how late beside it. */
function EndTime({ t, align, morph }: { t: LegEndTime | null; align: "left" | "right"; morph: string }) {
  if (!t) return <span />
  return (
    <span className={cn("flex min-w-0 items-baseline gap-1 whitespace-nowrap", align === "right" && "justify-end")} suppressHydrationWarning>
      <span className="text-[12px] font-semibold text-muted-foreground">{t.label}</span>
      <span className="font-semibold text-foreground" data-morph={morph}>
        {t.time}
      </span>
      {t.late && <span className={cn("text-[11px]", t.tone === "caution" ? "font-semibold text-status-warning" : "text-muted-foreground")}>{t.late}</span>}
    </span>
  )
}

/** The city under a code, once the airport has been read. */
function cityOf(brief: FlightBrief, icao: string): string {
  const airport = brief.airports.get(icao)
  const place = airport ? placeName(icao, airport.city) : ""
  return place === icao ? "" : place
}

/**
 * The leg as a TICKET (the owner, Dec 2026: the tile is taller now — "relook
 * at display of information to declutter + display important info"): each
 * end under its own airport — the code large, the city under it, then its
 * time and its gate — joined by a line with the aeroplane on it, rather than
 * a route and a line of times to be matched up by eye.
 *
 * ```
 * WIII [B4] ──✈── [–] WSSS
 * Jakarta          Singapore
 * STD 15:12Z    STA 17:12Z
 * ```
 */
function LegTicket({ brief, i, gates: showGates = true }: { brief: FlightBrief; i: number; gates?: boolean }) {
  const { duty, code } = brief
  const f = duty.legs[i]
  const gates = duty.info?.legGates[i]
  const asked = !!duty.lookups
  const city = (icao: string) => cityOf(brief, icao)
  const from = city(f.departureIcao)
  const to = city(f.arrivalIcao)
  // The block under the aeroplane: as flown, else as scheduled.
  const t = duty.times[i]
  const block = t?.departMs != null && t?.arriveMs != null && t.arriveMs > t.departMs ? formatDutyClock(Math.round((t.arriveMs - t.departMs) / 60_000)) : ""
  return (
    <div className="flex min-w-0 flex-col">
      <p className="flex min-w-0 items-center gap-1.5 text-[19px] font-bold leading-tight tracking-tight text-foreground @[15rem]:text-[21px]">
        <span className="shrink-0" data-morph={`fl-dep-${i}`}>
          {code(f.departureIcao, f.departureIata)}
        </span>
        {showGates && <GateChip gate={gates?.dep} from={gates?.depFrom} asked={asked} side="Departure" legId={f.id} now={brief.now} />}
        <span aria-hidden className="relative mx-0.5 flex h-3 min-w-4 flex-1 items-center">
          <span className="h-px w-full bg-border" />
          <Plane className="absolute left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 fill-muted-foreground text-muted-foreground" />
        </span>
        <span className="sr-only">to</span>
        {showGates && <GateChip gate={gates?.arr} from={gates?.arrFrom} asked={asked} side="Arrival" legId={f.id} now={brief.now} />}
        <span className="shrink-0" data-morph={`fl-arr-${i}`}>
          {code(f.arrivalIcao, f.arrivalIata)}
        </span>
      </p>
      {(from || to || block) && (
        <p className="flex min-w-0 items-baseline gap-2 text-[11px] leading-tight text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">{from}</span>
          {block && (
            <span className="shrink-0 tabular-nums" aria-label={`Block ${block}`} suppressHydrationWarning>
              {block}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate text-right">{to}</span>
        </p>
      )}
      <p className="mt-1 flex min-w-0 items-baseline justify-between gap-2 text-[12px] leading-tight tabular-nums">
        <EndTime t={legEndTime(brief, i, "dep")} align="left" morph={`fl-std-${i}`} />
        <EndTime t={legEndTime(brief, i, "arr")} align="right" morph={`fl-sta-${i}`} />
      </p>
    </div>
  )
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
 * One leg as the flights tile has it (the owner, Nov 2026: "show aircraft in
 * use, gate, essentially flight info"): the route large; the flight number
 * and its times; the AEROPLANE (registration and type) and the GATE on a line
 * of their own; then the inbound's landing, or the flight after ours.
 */
function LegPage({ brief, i, more = false, lines = 3, gates: showGates = true, compactLine = false, ticket = false }: { brief: FlightBrief; i: number; more?: boolean; lines?: 1 | 2 | 3; gates?: boolean; compactLine?: boolean; ticket?: boolean }) {
  const { duty, code } = brief
  const f = duty.legs[i]
  const gates = duty.info?.legGates[i]
  const { reg, type, expected, other } = legAircraft(brief, i)
  const foot = legFootLine(brief, i, compactLine, showGates)
  // The gates BESIDE their airports (the owner, Nov 2026: the departure gate
  // left of the departure, the arrival gate right of the arrival), a dashed
  // placeholder while a gate is still to be published — once the duty is
  // close enough for one to be asked.
  const asked = !!duty.lookups
  const moreRows = more && (
    <TileRows
      rows={legRows(brief, i)
        .filter((r) => !r.morph)
        .map((r) => ({ key: r.label, label: r.label, value: r.value, sub: r.sub, tone: r.tone }))}
    />
  )
  if (ticket) {
    // The line under it: the inbound's landing or the flight after ours, else
    // the turn before this leg, else the first leg's report (`legFootLine`).
    // The ticket with the flight and its aeroplane under it; the line about
    // the turn at the page's foot, over the dots.
    return (
      <>
        <LegTicket brief={brief} i={i} gates={showGates} />
        <p className="mt-1.5 flex min-w-0 items-baseline text-[12px] leading-tight tabular-nums">
          <span className="shrink-0 font-semibold text-foreground" data-morph={`fl-num-${i}`}>
            {f.flightNumber || "Flight"}
          </span>
          <span className="min-w-0 truncate text-muted-foreground">
            {"\u00a0·\u00a0"}
            <span data-morph={`fl-ac-${i}`}>
              <span className={cn("font-semibold", reg ? "text-foreground" : "text-muted-foreground")}>{reg || type || "Aircraft TBA"}</span>
              {reg && type && !other && ` ${type}`}
              {expected && " · expected"}
              <OtherAircraft other={other} />
            </span>
          </span>
        </p>
        <p
          className={cn("mt-auto truncate pt-1 text-[11px] leading-tight", foot?.warn ? "font-semibold text-status-warning" : "text-muted-foreground")}
          suppressHydrationWarning
          data-morph={foot?.morph}
        >
          {foot?.text || "\u00a0"}
        </p>
        {moreRows}
      </>
    )
  }
  return (
    <>
      <p className="flex min-w-0 items-center gap-1.5 text-[17px] font-bold leading-tight tracking-tight text-foreground @[15rem]:text-[21px]">
        {showGates && <GateChip gate={gates?.dep} from={gates?.depFrom} asked={asked} side="Departure" legId={f.id} now={brief.now} />}
        <span className="min-w-0 truncate">
          <span data-morph={`fl-dep-${i}`}>{code(f.departureIcao, f.departureIata)}</span> – <span data-morph={`fl-arr-${i}`}>{code(f.arrivalIcao, f.arrivalIata)}</span>
        </span>
        {showGates && <GateChip gate={gates?.arr} from={gates?.arrFrom} asked={asked} side="Arrival" legId={f.id} now={brief.now} />}
      </p>
      {/* The delay keeps its place when the line is short of room: the times give way first. */}
      <p className="mt-0.5 flex min-w-0 items-baseline text-[12px] leading-tight tabular-nums text-foreground">
        <span className="min-w-0 truncate" suppressHydrationWarning>
          <span className="font-semibold" data-morph={`fl-num-${i}`}>{f.flightNumber || "Flight"}</span>
          {scheduleRange(brief, i)}
        </span>
        <LegChip brief={brief} i={i} />
      </p>
      {lines >= 2 && (
        <p className="truncate text-[12px] leading-tight tabular-nums" data-morph={`fl-ac-${i}`}>
          <span className={cn("font-semibold", reg ? "text-foreground" : "text-muted-foreground")}>{reg || type || "Aircraft TBA"}</span>
          {reg && type && !other && <span className="text-muted-foreground"> {type}</span>}
          {expected && <span className="text-muted-foreground"> · expected</span>}
          <OtherAircraft other={other} />
        </p>
      )}
      {lines >= 3 && (
        <p
          className={cn("truncate text-[11px] leading-tight", foot?.warn ? "font-semibold text-status-warning" : "text-muted-foreground")}
          suppressHydrationWarning
          data-morph={foot?.morph}
        >
          {foot?.text || "\u00a0"}
        </p>
      )}
      {/* A tall wide tile: the leg's own rows the face has not said. */}
      {moreRows}
    </>
  )
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]

/**
 * How the logbook-card leg is laid out (`LegCardBody`):
 *
 * | | |
 * |---|---|
 * | `short` | the times, the route, the aeroplane and the number — a tile under a phone's 6 × 2 |
 * | `crew` | + the crew's names, the turn / report / inbound beside them — the 6 × 2 the template was taken from |
 * | `foot` | + the turn / report / inbound in full; the crew is the strip under it (`CrewStrip`) |
 * | `card` | + the cities and Open; the rest is the card's table |
 */
export type LegCardVariant = "short" | "crew" | "foot" | "card"
/** The card's day column: large, small, or none (`FlightFaceFit.date`). */
export type CardDate = "full" | "small" | "none"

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
 * One leg as the LOGBOOK draws a flight (the owner, Dec 2026: the Flight &
 * Crew tile at 6 × 2 "is almost the same as logbook flight card. Let's use
 * that as a template"): the day large at the left; OUT — the block — IN; the
 * route large with each gate beside its airport; the aeroplane and the
 * flight number; the crew. A leg still to fly is drawn in the accent, as the
 * logbook and the timeline draw it; one an hour overdue with no IN, amber —
 * "not logged". Each value carries its morph key, so the tile's flies into
 * the card's.
 */
export function LegCardBody({
  brief,
  i,
  variant,
  crew = [],
  gates: showGates = true,
  cities: showCities,
  date: dateCol = "full",
  openFlight,
}: {
  brief: FlightBrief
  i: number
  variant: LegCardVariant
  /** The day column: large, small (a phone's four columns), none (three). */
  date?: CardDate
  /** Each airport's city under its code (default: where the variant has the room — `foot` and `card`). */
  cities?: boolean
  /** The leg's flight crew, for the `crew` row. */
  crew?: readonly CrewMate[]
  gates?: boolean
  openFlight?: (id: string) => void
}) {
  const { duty, code } = brief
  const f = duty.legs[i]
  if (!f) return null
  const display = brief.display
  const dep = legEndTime(brief, i, "dep")
  const arr = legEndTime(brief, i, "arr")
  const unlogged = arr?.late === "Not logged"
  const flown = isHHMM(f.inTime)
  const planned = !flown && !unlogged
  // The block: as flown, else as scheduled ("sch"), else what the times say.
  const t = duty.times[i]
  // Narrowed (no large day), the block drops its "hrs" / "sch": the colour
  // says flown or planned, and the times keep their room.
  const narrow = dateCol !== "full"
  // Beside two 12-hour clocks on the narrowest phone it was cut to "1:10 sc".
  const withUnit = (time: string, u: string) => (
    <>
      {time}
      {!narrow && <span className="hidden @[13rem]/times:inline"> {u}</span>}
    </>
  )
  // An IN with no OUT (a tracked arrival, a half-typed leg) holds no block:
  // its "0:00 hrs" beside a schedule read as a zero-hour flight (the
  // re-audit, 22 Dec 2026) — the schedule stands until there is one.
  const hasBlock = flown && isHHMM(f.blockTime) && !/^0?0:00$/.test(f.blockTime)
  const block = hasBlock
    ? withUnit(formatHHMMDisplay(f.blockTime, display?.timeFormat), "hrs")
    : isHHMM(f.scheduledOut) && isHHMM(f.scheduledIn)
      ? withUnit(formatScheduledDuration(f.scheduledOut, f.scheduledIn), "sch")
      : t?.departMs != null && t?.arriveMs != null && t.arriveMs > t.departMs
        ? withUnit(formatDutyClock(Math.round((t.arriveMs - t.departMs) / 60_000)), "sch")
        : ""
  // The day on the clock its times are written in: 2250Z on the 26th is 06:50
  // on the 27th at Changi, and "26 DEC" over "06:50 AM" sent a pilot on local
  // time to work a day early (the audit, 25 Dec 2026).
  const date = parseYMDLocal(dep?.ms != null ? displayDayKey(dep.ms, !!display?.useZuluTime) : f.date)
  const day = String(date.getDate()).padStart(2, "0")
  const month = `${MONTHS[date.getMonth()]} ${String(date.getFullYear()).slice(2)}`
  const gates = duty.info?.legGates[i]
  const asked = !!duty.lookups
  const { reg, type, expected, other } = legAircraft(brief, i)
  const foot = legFootLine(brief, i, variant !== "foot", false)
  const depCode = code(f.departureIcao, f.departureIata)
  const arrCode = code(f.arrivalIcao, f.arrivalIata)
  const long = Math.max(depCode.length, arrCode.length) > 4
  const short = variant === "short"
  const muted = planned ? "text-primary-muted" : "text-muted-foreground"
  const city = (icao: string) => cityOf(brief, icao)
  const cities = showCities ?? (variant === "foot" || variant === "card")
  const flightCrew = crew.filter((m) => !m.cabin)
  const time = (e: LegEndTime | null, end: "dep" | "arr") =>
    e ? (
      <span className="inline-flex shrink-0 items-baseline gap-1 whitespace-nowrap" suppressHydrationWarning>
        {/* On the narrowest row the label goes last of all, after the figures late. */}
        {isTold(e) && (
          <span className="hidden text-[12px] font-semibold text-muted-foreground @[13rem]/times:inline" title={e.label === "Trk" ? "Tracked, not yet confirmed" : undefined}>
            {e.label}
          </span>
        )}
        {/* In the card a time takes the timeline there (the owner, Dec 2026). */}
        <TimeTap at={variant === "card" ? e.ms : null} label={`${e.label} ${f.flightNumber || ""}`.trim()}>
          <span className={cn("font-semibold", planned && (end === "dep" ? isHHMM(f.outTime) : flown) && "text-foreground")} data-morph={`fl-${end === "dep" ? "std" : "sta"}-${i}`}>
            <ClockText text={e.time} />
          </span>
        </TimeTap>
        {/* Too narrow for both ends with their figures, a figure within the
            schedule gives way; one in amber is why the tile's edge is, and
            the block gives way to it. */}
        {e.late && e.late !== "Not logged" && (
          <span className={cn(
              "hidden text-[11px]",
              e.tone !== "caution" ? cn("@[17rem]/times:inline", muted) : cn("font-semibold text-status-warning", labelled ? "@[16rem]/times:inline" : crowd >= 2 ? "@[13.5rem]/times:inline" : "@[11rem]/times:inline"),
            )}>{e.late}</span>
        )}
      </span>
    ) : (
      <span />
    )
  // How much the two ends carry beyond their clocks: each "Live" and each
  // figure late or early takes the room the block between them would use.
  const said = (e: LegEndTime | null) => (e ? (isTold(e) ? 1 : 0) + (e.late && e.late !== "Not logged" ? 1 : 0) : 0)
  const crowd = said(dep) + said(arr)
  // Under 17rem a figure that is no caution has given way (above), so with no
  // "Live" at either end the block has its room back — without this a leg
  // that ran six minutes early lost its "1:48 hrs" to nothing at all.
  const labelled = [dep, arr].some((e) => !!e && isTold(e))
  return (
    <div className={cn("flex min-w-0 items-start gap-2", planned && "text-primary dark:text-primary/85")}>
      {/* The day, large — the leg's own (a red-eye's second leg is the next
          day); smaller on a narrower tile, none on the narrowest. */}
      {dateCol !== "none" && (
        <div className={cn("flex shrink-0 flex-col items-center", dateCol === "small" ? "w-11" : "w-[4.75rem]")}>
          <span
            className={cn(
              "font-bold leading-none tracking-tight",
              dateCol === "small" ? "text-[2rem]" : short ? "text-5xl" : "text-6xl",
              unlogged && "text-status-warning",
            )}
            data-morph={`fl-day-${i}`}
          >
            {day}
          </span>
          <span className={cn("mt-0.5 tracking-wide", dateCol === "small" ? "text-[11px]" : short ? "text-[13px]" : "text-base", muted)} data-morph={`fl-mon-${i}`}>
            {month}
          </span>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* OUT — block — IN, the schedule until recorded. The two ends never
            give way; the block between them does, before they could meet —
            "LIVE 0455Z +0:20" at both ends left a 412px phone no room for
            "1:42 sch", which was drawn over the arrival (the owner, 22 Dec
            2026). Hidden below the width it needs, by how much the ends say. */}
        <div className={cn("@container/times flex h-6 items-center justify-between gap-1 overflow-hidden leading-tight tabular-nums", narrow ? "text-[14px]" : "text-[15px]")}>
          {time(dep, "dep")}
          {/* Its two rules meet as ONE where the block gives way ("— —" read as
              something missing, the owner's recording). */}
          <span className="flex min-w-0 flex-1 items-center overflow-hidden">
            <span className="h-px min-w-2 flex-1 rounded-full bg-current opacity-60" />
            <span
              className={cn(
                "whitespace-nowrap px-1.5 text-[13px] font-medium",
                crowd >= 3 ? "hidden @[23rem]/times:inline" : crowd === 2 ? "hidden @[20rem]/times:inline" : crowd === 1 ? "hidden @[16rem]/times:inline" : undefined,
                crowd > 0 && !labelled && dep?.tone !== "caution" && arr?.tone !== "caution" && "@max-[17rem]/times:inline",
              )}
              data-morph={`fl-blk-${i}`}
              suppressHydrationWarning
            >
              {unlogged ? <span className="text-status-warning">{brief.duty.unheardMs !== null ? "not logged here" : "not logged"}</span> : block}
            </span>
            <span className="h-px min-w-2 flex-1 rounded-full bg-current opacity-60" />
          </span>
          {time(arr, "arr")}
        </div>
        {/* The route, each gate beside its airport and each CITY under it
            (the owner, Dec 2026: "Singapore" below WSSS, "Penang" below WMKP). */}
        <div className="@container/route -mt-0.5 flex min-w-0 items-start justify-between gap-1.5">
          {(["dep", "arr"] as const).map((end) => {
            const isDep = end === "dep"
            const icao = isDep ? f.departureIcao : f.arrivalIcao
            const gate = showGates && (
              <GateChip
                gate={isDep ? gates?.dep : gates?.arr}
                from={isDep ? gates?.depFrom : gates?.arrFrom}
                asked={asked}
                side={isDep ? "Departure" : "Arrival"}
                legId={f.id}
                now={brief.now}
              />
            )
            return (
              <span key={end} className={cn("flex min-w-0 flex-col", isDep ? "items-start" : "items-end")}>
                {!isDep && <span className="sr-only">to</span>}
                <span className={cn("flex min-w-0 items-center gap-1.5 font-bold leading-tight tracking-tight", long ? "h-7 text-[1.1rem]" : narrow ? "h-[calc(1.3rem*1.25)] text-[1.3rem]" : "h-[calc(1.65rem*1.25)] text-[1.65rem] @max-[13rem]/route:text-[1.3rem]")}>
                  {!isDep && gate}
                  <span className="min-w-0 truncate" data-morph={`fl-${end}-${i}`}>
                    {isDep ? depCode : arrCode}
                  </span>
                  {isDep && gate}
                </span>
                {cities && (
                  <span className={cn("-mt-0.5 max-w-full truncate text-[12px] leading-tight", muted)} data-morph={`fl-${end}c-${i}`}>
                    {city(icao) || "\u00a0"}
                  </span>
                )}
              </span>
            )
          })}
        </div>
        {/* The aeroplane and the flight number. */}
        <div className={cn("flex min-w-0 items-center gap-2 text-[13px] leading-tight", variant === "card" ? "@container/ac mt-1.5" : "mt-0.5 h-[1.25em]", muted)}>
          <span className="min-w-0 truncate" data-morph={`fl-ac-${i}`}>
            {reg ? (
              <>
                <span className={cn(!planned && "text-foreground")}>{reg}</span>
                {/* Four legs across a tablet: the registration is what tells their aeroplanes apart. */}
                {type && (!other || variant === "card") && <span className={cn(variant === "card" && "@max-[13rem]/ac:hidden")}>{`, ${type}`}</span>}
                {/* The card's Aircraft row says why it is expected; beside Open the word was cut. */}
                {expected && variant !== "card" && " · expected"}
                {variant !== "card" && <OtherAircraft other={other} />}
              </>
            ) : (
              // The type the logbook flies it on, until a registration is named.
              type || "Aircraft TBA"
            )}
          </span>
          {/* The row's gap is the space before it: an 8px pad on top of it cut the
              aeroplane ("9V-NCA, A3…") beside Open on a 360px card (Dec 2026 audit). */}
          <span className="ml-auto shrink-0 font-medium" data-morph={`fl-num-${i}`}>
            {f.flightNumber || "Flight"}
          </span>
          {variant === "card" && openFlight && <OpenFlight brief={brief} i={i} openFlight={openFlight} />}
        </div>
        {/* The crew, and beside them the turn, the report or the inbound. */}
        {variant === "crew" && (
          <div className="mt-0.5 flex h-[1.25em] min-w-0 items-center gap-2 text-[13px] leading-tight">
            {/* Narrowed, the crew are their first names: the foot line keeps its room. */}
            <span className={cn("min-w-0 flex-1 truncate", muted)}>{flightCrew.map((m) => (narrow ? briefName(m.name) : shortName(m.name))).join(", ")}</span>
            {foot && (
              <span
                className={cn("max-w-[60%] shrink-0 truncate", foot.warn ? "font-semibold text-status-warning" : "text-foreground/80")}
                suppressHydrationWarning
                data-morph={foot.morph}
              >
                {footInBrief(foot.text)}
              </span>
            )}
          </div>
        )}
        {variant === "foot" && (
          <p
            className={cn("mt-0.5 truncate text-[13px] leading-tight", foot?.warn ? "font-semibold text-status-warning" : "text-foreground/80")}
            suppressHydrationWarning
            data-morph={foot?.morph}
          >
            {foot?.text || " "}
            {foot?.late && <span className="font-semibold text-status-warning"> · {foot.late}</span>}
          </p>
        )}
      </div>
    </div>
  )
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

/**
 * The leg's FLIGHT CREW as a STRIP across the tile's foot (the owner, Dec
 * 2026: the panel at the right "wasted too much space yet names get [cut]" —
 * a column 40% wide, mostly empty, beside a leg squeezed into the rest).
 * Across the full width each member has room for the whole name:
 *
 * | | |
 * |---|---|
 * | `names` | a chip each — the name with the seat right after it as the pilot's logbook rules name it, and (where the tile is tall) how often they have flown together — as many as the width gives ~150px, "+N" for the rest |
 * | `initials` | the surname alone, a row of them, "+N" (the initials it once showed meant nothing at a glance — the owner, 22 Dec 2026) |
 *
 * The cabin is the card's.
 */
function CrewStrip({
  brief,
  crew,
  mode,
  tall,
  cols,
  rows = 1,
}: {
  brief: FlightBrief
  crew: CrewMate[]
  mode: "names" | "initials" | "list"
  tall: boolean
  cols: number
  /** `list`: how many lines the tile has room for. */
  rows?: number
}) {
  const flightCrew = crew.filter((m) => !m.cabin)
  if (flightCrew.length === 0) return null
  if (mode === "list") return <CrewList brief={brief} crew={flightCrew} rows={rows} narrow={cols < 2.5} narrowest={cols < 2} />
  // A phone's third is ~120px: a chip wants ~150, a short name alone ~70.
  const fits = mode === "names" ? Math.max(1, Math.floor((cols * 120) / 150)) : Math.max(1, Math.floor((cols * 120) / 70) - 1)
  const n = flightCrew.length > fits ? Math.max(1, fits - (mode === "names" ? 0 : 1)) : flightCrew.length
  const shown = flightCrew.slice(0, n)
  const more = flightCrew.length - shown.length
  const role = (r: string) => crewRole(r, brief.authority)
  return (
    <div
      className="-mx-3 -mb-3 mt-1.5 flex min-w-0 shrink-0 items-center gap-3 border-t border-border/60 bg-muted/40 px-3 py-1.5"
      aria-label={mode === "names" ? undefined : `Crew: ${shown.map((m) => shortName(m.name)).join(", ")}`}
    >
      {shown.map((m) => (
        // The name with its seat right after it (the owner, 22 Dec 2026) —
        // no initials badge: two letters "doesn't correlate to anyone".
        <div key={m.personId ?? m.name} className={cn("flex min-w-0 items-baseline gap-1.5 leading-tight", mode === "names" && "flex-1")}>
          {/* The NAME keeps its room; the seat gives way first. */}
          <span className="min-w-0 truncate text-[12px] font-medium text-foreground" data-morph={`crew-name-${crewKey(m)}`}>
            {mode === "names" ? shortName(m.name) : briefName(m.name)}
          </span>
          {/* The role and the history fly into the card's row. */}
          {mode === "names" && (
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
              <span data-morph={`crew-role-${crewKey(m)}`}>{role(m.role)}</span>
              {tall && (
                <>
                  {" · "}
                  <span data-morph={`crew-last-${crewKey(m)}`}>{m.last ? `${m.count}×` : "New"}</span>
                </>
              )}
            </span>
          )}
        </div>
      ))}
      {more > 0 && <span className="shrink-0 text-[11px] font-medium text-muted-foreground">+{more}</span>}
    </div>
  )
}

/**
 * The flight crew a LINE each, one column (the owner, Dec 2026: "each a line
 * one column will do … show how many and last flown with crew"): the
 * name, the seat right after it as the pilot's logbook rules name it, and at
 * the right how often flown together and when last — "New" never before. As
 * many lines as the tile has room for, the last saying "+N more" for the rest.
 */
function CrewList({ brief, crew, rows, narrow = false, narrowest = false }: { brief: FlightBrief; crew: CrewMate[]; rows: number; narrow?: boolean; narrowest?: boolean }) {
  const fit = Math.max(1, rows)
  // Room for ONE line: that line is the first name with "+1" at its end —
  // a lone "+2 more" under an empty band named nobody (Dec 2026 audit).
  const shown = crew.length > fit ? crew.slice(0, Math.max(1, fit - 1)) : crew
  const more = crew.length - shown.length
  const inline = more > 0 && shown.length === fit
  return (
    <div className="-mx-3 -mb-3 mt-1.5 flex min-w-0 shrink-0 flex-col border-t border-border/60 bg-muted/40 px-3 py-1">
      {shown.map((m) => (
        <div key={m.personId ?? m.name} className="flex h-[22px] min-w-0 items-center gap-2 text-[12px] leading-tight">
          <span className="min-w-0 truncate font-medium text-foreground" data-morph={`crew-name-${crewKey(m)}`}>
            {shortName(m.name)}
          </span>
          {/* Narrow, the seat goes (the card says it): the name and how often flown together keep the line. */}
          {!narrow && (
            <span className="shrink-0 text-[11px] text-muted-foreground" data-morph={`crew-role-${crewKey(m)}`}>
              {crewRole(m.role, brief.authority)}
            </span>
          )}
          <span className="ml-auto shrink-0 pl-1 text-[11px] tabular-nums text-muted-foreground" suppressHydrationWarning data-morph={`crew-last-${crewKey(m)}`}>
            {/* Half a phone's row: the count alone, so the name is not cut to "Tan Wei …". */}
            {/* "2× · last 1 Jun": the date was a bare "1 Jun" beside the count,
                which read as cryptic on the closed card (the audit, 21 Dec 2026). */}
            {m.last ? (narrowest ? `${m.count}×` : `${m.count}× · last ${shortDay(shownDay(m.last, brief.display?.useZuluTime ?? true))}`) : "New"}
          </span>
          {inline && m === shown[shown.length - 1] && <span className="shrink-0 text-[11px] font-medium text-muted-foreground">+{more}</span>}
        </div>
      ))}
      {more > 0 && !inline && <p className="h-[22px] text-[11px] font-medium leading-[22px] text-muted-foreground">+{more} more</p>}
    </div>
  )
}

/**
 * FLIGHT & CREW — the chosen duty's legs (the owner, round 50: the duty is a
 * tile of its own again, and the crew back on the right). Its eyebrow (Now /
 * Next / Later / Flown · the day, "Leg 1/2"), then a leg a page — route with
 * its gates, number and times, the aeroplane, the inbound or the flight after
 * — and the leg's flight crew on a panel at the right (`CrewPanel`).
 *
 * It fits its size (`FlightFaceSize`): one row tall it is the route and the
 * number line, the crew as initials; narrower than a phone's half, no panel.
 */
export function FlightFace({
  brief,
  size,
  inCard = false,
  fill = false,
}: {
  brief: FlightBrief
  size: TileSize
  inCard?: boolean
  fill?: boolean
}) {
  const { duty, day } = brief
  const count = duty.legs.length
  const [page, setPage] = useRememberedPage(`flight:${duty.atMs}`, legNow(brief), count)
  // The logbook card's lines by the tile's MEASURED height: a 6 × 2 is 126px
  // on a 412px phone and 109px on a 360px one, the same size in face units.
  const [boxRef, box] = useBox<HTMLDivElement>()
  if (duty.atMs === null || duty.standby)
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <WidgetLabel title>Flight</WidgetLabel>
        <p className="text-[15px] font-semibold text-muted-foreground">{duty.standby ? duty.standby.code : "Nothing rostered"}</p>
        {!duty.standby && <p className="mt-0.5 truncate text-[12px] text-muted-foreground">Import your next roster</p>}
      </div>
    )
  const sized = flightFaceSize(size, inCard, fill)
  const fit = sized.card && sized.card !== "card" && box ? { ...sized, ...cardFitFor(box.h) } : sized
  // A WIDE tile (a desktop's full width) lays its legs side by side — each
  // about a phone third and a half (a phone's row, as the logbook's card) —
  // over the crew.
  const room = size.cols
  const per = fit.wide ? Math.max(1, Math.min(count, Math.floor(room / (fit.card ? 3 : LEG_COLS)))) : 1
  // The crew of the leg on show — of the first leg on show, side by side.
  const first = per > 1 ? Math.floor(page / per) * per : page
  const crew = count ? (brief.legCrew[first] ?? brief.crew) : brief.crew
  const { legs, route } = chainOf(brief)
  const stops = legs.length ? [legs[0].from, ...legs.map((l) => l.to)] : (route ?? "").split("-").filter(Boolean)
  const shownTo = Math.min(count, first + per)
  const legLabel = per > 1 ? (count > per ? `Legs ${first + 1}–${shownTo}/${count}` : null) : `Leg ${page + 1}/${count}`
  return (
    <div ref={boxRef} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {fit.eyebrow && (
          <WidgetLabel
            right={
              count > 1 && legLabel ? (
                <span className="shrink-0 text-[11px] font-semibold tabular-nums text-muted-foreground" data-morph="fl-legn">
                  {fit.gates ? legLabel : legLabel.replace(/^Legs? /, "")}
                </span>
              ) : undefined
            }
          >
            <span suppressHydrationWarning>
              {dutyWord(brief)} · {fit.gates ? day(duty.atMs) : day(duty.atMs).replace(/^\w+,?\s*/, "")}
            </span>
          </WidgetLabel>
        )}
        {/* A container: beside the crew the leg has ~200px of a phone, and a
            three-stop route at 21px does not fit it (measured at 360). */}
        <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
          {count === 0 ? (
            <p className="truncate text-[17px] font-bold leading-tight tracking-tight text-foreground @[15rem]:text-[21px]" data-morph="fl-route">
              {stops.join(stops.length > 2 ? "–" : " – ") || "—"}
            </p>
          ) : (
            // The dots at the tile's FOOT whatever the leg says (the owner, Dec
            // 2026: "pagination dot should be at bottom of widget and card").
            fit.card ? (
              // The logbook's card, a leg a page; the dots under the day, where
              // the card has room beside its lines (the owner's 6 × 2 has none under them).
              <div className="relative flex min-h-0 flex-1 flex-col">
                <Pager count={count} page={page} onPage={setPage} morph="fl" perPage={per} fill dots={per > 1} dotTone={(i) => (legConcern(brief, i) ? "caution" : undefined)}>
                  {(i) => (
                    <>
                      <LegCardBody brief={brief} i={i} variant={fit.card!} cities={fit.cities} date={fit.date} crew={brief.legCrew[i] ?? brief.crew} />
                      {/* A tall wide tile: the leg's own rows the card has not said. */}
                      {fill && (
                        <TileRows
                          rows={legRows(brief, i)
                            // Not what the card's lines already say: its foot line, the aeroplane.
                            .filter((r) => r.morph !== legFootLine(brief, i)?.morph && !(r.label === "Aircraft" && (!r.sub || legAircraft(brief, i).other)))
                            // The late inbound's landing is said beside the report: the row keeps the rest.
                            .map((r) => (r.label === "Inbound" && r.sub && legFootLine(brief, i)?.late ? { key: r.label, label: r.label, value: r.sub } : { key: r.label, label: r.label, value: r.value, sub: r.sub, tone: r.tone }))}
                        />
                      )}
                    </>
                  )}
                </Pager>
                {per === 1 && (
                  <span
                    className={cn(
                      "pointer-events-none absolute flex justify-center",
                      // With no day, at the tile's top right, over the times' line.
                      fit.date === "none" ? "-top-1 right-0" : fit.date === "small" ? "left-0 w-11" : "left-0 w-[4.75rem]",
                    )}
                    // Right under the day and month (their height in each variant), not at the tile's foot.
                    style={fit.date === "none" ? undefined : { top: fit.date === "small" ? 66 : fit.card === "short" ? 70 : 86 }}
                  >
                    <PagerDots count={count} page={page} morph="fl" tone={(i) => legConcern(brief, i)} />
                  </span>
                )}
              </div>
            ) : (
              <Pager count={count} page={page} onPage={setPage} morph="fl" perPage={per} fill dots={fit.dots} dotTone={(i) => (legConcern(brief, i) ? "caution" : undefined)}>
                {(i) => <LegPage brief={brief} i={i} more={fill} lines={fit.lines} gates={fit.gates} compactLine={!fit.wide} ticket={fit.ticket} />}
              </Pager>
            )
          )}
        </div>
      </div>
      {fit.crew && (
        <CrewStrip
          brief={brief}
          crew={crew}
          mode={fit.crew}
          tall={fit.crewTall}
          cols={size.cols}
          rows={box ? Math.floor((box.h - CARD_FOOT_BODY_PX - 8) / CREW_LINE_PX) : 2}
        />
      )}
    </div>
  )
}

/**
 * What the flights face has room for at a size (a face's size: columns in
 * thirds of a phone's row, rows in the old grid's ~164px rows). Each step
 * drops what matters least first: the eyebrow (the timeline names the duty),
 * then the line under the aeroplane, then the aeroplane; the crew from names
 * to initials to none.
 */
export interface FlightFaceFit {
  eyebrow: boolean
  /** Lines of the leg below the route: 1 the number, 2 + the aeroplane, 3 + the inbound / onward. */
  lines: 1 | 2 | 3
  /** The crew at the foot: a line each (`list`), chips with names (with the seat), initials, or none. */
  crew: "list" | "names" | "initials" | null
  /** Each name over its seat and how often flown together; else name and seat on one line. */
  crewTall: boolean
  dots: boolean
  wide: boolean
  /** The gates beside the route: only where the route keeps its room (half a phone's row and wider has none to spare). */
  gates: boolean
  /** Tall enough for the leg as a ticket (`LegTicket`): each end under its airport. */
  ticket: boolean
  /**
   * A phone's full width (or most of it): the leg as the LOGBOOK draws a
   * flight (`LegCardBody`), in the variant the height allows; null narrower.
   */
  card: LegCardVariant | null
  /** The card's leg: each airport's city under its code. */
  cities: boolean
  /**
   * The card's DAY at the left: large from a phone's five columns, smaller at
   * four, none at three — the same card, narrowed (the owner, Dec 2026: "4x2
   * we can exclude date on the left or make it smaller, but not make it
   * totally different").
   */
  date?: CardDate
}

export function flightFaceSize(size: TileSize, inCard = false, fill = false): FlightFaceFit {
  if (inCard) return { eyebrow: true, lines: 3, crew: null, crewTall: false, dots: true, wide: false, gates: true, ticket: true, card: "card", cities: true, date: "full" }
  const short = size.rows < 0.75
  const low = size.rows < 1.1
  // Three square cells tall on the narrowest phone read as one old row (164px): room for the ticket.
  const ticket = size.rows >= 1 && size.cols >= 2
  // The logbook's card from HALF a phone's row: its day large from five of
  // six columns (~290px), smaller at four, gone at three — one template at
  // every width. The crew is its fourth line at 6 × 2, the list under it from
  // three rows tall.
  if (size.cols >= 1.5) {
    const card: LegCardVariant = short ? "short" : low ? "crew" : "foot"
    return {
      eyebrow: false,
      lines: 3,
      crew: card === "foot" ? "list" : null,
      crewTall: size.rows >= 1.4,
      dots: true,
      wide: size.cols >= FACE_WIDE_COLS,
      gates: true,
      ticket: false,
      card,
      cities: card === "foot",
      date: size.cols >= 2.5 ? "full" : size.cols >= 2 ? "small" : "none",
    }
  }
  return {
    card: null,
    cities: false,
    eyebrow: !low || fill || ticket,
    lines: short ? 1 : low ? 2 : 3,
    // Across the foot: names from a phone's full width (two to a row), the
    // initials from half of it; none on a short tile narrower than that.
    crew: size.cols >= 2.5 ? (short ? "initials" : "names") : size.cols >= 1.5 ? "initials" : null,
    crewTall: size.rows >= 1.4,
    dots: !short,
    wide: size.cols >= FACE_WIDE_COLS,
    gates: size.cols >= 2.5,
    ticket,
  }
}

/**
 * The logbook card's variant by the face's height in px: its three lines need
 * ~76px, the crew's fourth ~92, the cities and the foot line with the crew
 * strip under them ~150 (measured at 360 and 412).
 */
export function cardFitFor(h: number): Pick<FlightFaceFit, "card" | "crew" | "cities"> {
  const card: LegCardVariant = h >= CARD_FOOT_PX ? "foot" : h >= CARD_CREW_PX ? "crew" : "short"
  return { card, crew: card === "foot" ? "list" : null, cities: card === "foot" || h >= CARD_CITIES_PX }
}
const CARD_CREW_PX = 92
/** The crew line and each city under its code (a 6 × 2 from a 360px phone's 109px). */
const CARD_CITIES_PX = 106
const CARD_FOOT_PX = 150
/** The `foot` card's lines over the crew list, and a line of the list (measured). */
const CARD_FOOT_BODY_PX = 108
const CREW_LINE_PX = 22

/** The width one leg takes side by side on a wide tile, in thirds of a phone's row. */
const LEG_COLS = 1.5

/** A row of a card's table: what it is on the left, the value on the right. */
export interface CardRow {
  label: string
  value: React.ReactNode
  sub?: string
  tone?: "caution" | "fail"
  /** The tile's element this value is — it flies there from the face. */
  morph?: string
  /** The instant the value is — a tap takes the timeline there (`TimeTap`). */
  at?: number | null
}

/**
 * The rows as a two-column table — the duty card's shape, shared.
 * `inlineSub`: each row's helper sits on the value's line, before it ("Today
 * +2:59"), not under it — a row a line shorter where a card has to fit.
 */
export function CardTable({ rows, inlineSub = false }: { rows: CardRow[]; inlineSub?: boolean }) {
  if (rows.length === 0) return null
  return (
    // Two columns, read down and then across, wherever it has the room — off
    // its OWN width (CSS columns), so a table beside another stays one.
    <dl className="[column-gap:2.5rem] [columns:20rem_2]">
      {rows.map((r, i) => (
        <div key={r.label} className={cn("flex break-inside-avoid items-baseline justify-between gap-4 py-1.5", i < rows.length - 1 && "border-b border-border/50")}>
          <dt className="shrink-0 text-[13px] text-muted-foreground">{r.label}</dt>
          <dd className={cn("min-w-0 text-right", inlineSub && "flex items-baseline justify-end gap-2")}>
            {inlineSub && r.sub && <span className="truncate text-[11px] text-muted-foreground" suppressHydrationWarning>{r.sub}</span>}
            <TimeTap at={r.at} label={r.label} className={cn(inlineSub && "shrink-0")}>
              <span
                className={cn(
                  "text-[15px] font-semibold tabular-nums",
                  inlineSub && "shrink-0",
                  r.tone === "fail" ? "text-destructive" : r.tone === "caution" ? "text-status-warning" : "text-foreground",
                )}
                suppressHydrationWarning
                data-morph={r.morph}
              >
                {r.value}
              </span>
            </TimeTap>
            {!inlineSub && r.sub && <span className="block text-[11px] text-muted-foreground" suppressHydrationWarning>{r.sub}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * Leg `i` in the flights CARD, in the order it runs (the owner, Nov 2026:
 * "a revamp on the contents between the timeline and crew. No repetition.
 * Content from widget move to position"): the route and number as the tile
 * has them, then a table — the inbound aeroplane, our aeroplane, the
 * departure gate, the OUT and IN where they are not the schedule (actual, or
 * the live estimate), the arrival gate, the block, the flight after ours —
 * each of the tile's lines flying into its row. Nothing the number line says
 * is said again.
 */
/**
 * Leg `i` in the flights CARD, in the order it runs: the inbound aeroplane,
 * our aeroplane, the departure gate, OUT and IN (the schedule until recorded,
 * then the recorded time with its "(+0:33)"), the arrival gate, the flight
 * after ours. No estimates, no block, no terminals (the owner, Nov 2026).
 */
export function legRows(brief: FlightBrief, i: number): CardRow[] {
  const { duty } = brief
  const f = duty.legs[i]
  const t = duty.times[i]
  const flown = !!f.inTime
  const g = duty.lookups?.gates[f.id]
  const gates = g?.status === "done" ? g.gates : null
  const line = legLine(brief, i)
  const ac = legAircraft(brief, i)
  const rows: CardRow[] = []
  // The duty's REPORT, on its first leg — first, as the day runs: when, and
  // how long before the STD.
  // In the air, the landing: on the clock and day there, as the cabin is told.
  const lands = landingOf(brief, i)
  if (lands) {
    rows.push({ label: "Landing", value: brief.clock(lands.ms), sub: arrivalLocal(brief, i, lands.ms) ?? undefined, morph: `fl-lands-${i}`, at: lands.ms })
  }
  const report = reportOf(brief, i)
  if (report && !lands) {
    const std = scheduledOutMs(f) ?? t?.departMs ?? null
    const before = std !== null ? Math.round((std - report.ms) / 60_000) : null
    rows.push({
      label: "Report",
      value: brief.clock(report.ms),
      // Where the pilot's clock is not the station's, its clock and day: the
      // alarm is set by those, and the STD two lines up says how long before.
      sub: reportLocal(brief, report.ms) ?? (before !== null && before > 0 ? `${formatDutyClock(before)} before STD` : undefined),
      morph: "fl-report",
      at: report.ms,
    })
  }
  // The aeroplane coming in, on the leg the pilot takes it over for. Its
  // arrival gate rides in the line (`legLine`) unless it is our departure gate.
  const w = inboundOf(brief, i)
  const prev = duty.legs[i - 1]
  if (w) {
    const maybe = w.standing === "maybe"
    rows.push({
      label: maybe ? "Last Flight" : "Inbound",
      value: line?.kind === "inbound" ? line.text : `${w.flight.split(" ")[0]} · ${w.primary}`,
      sub: [w.flight.split(" ").slice(1).join(" "), w.std, maybe && "may fly again before yours", w.ready, gates?.inboundByGate?.gate === "" && "Expected, the outbound"].filter(Boolean).join(" · ") || undefined,
      tone: line?.late ? "caution" : undefined,
      morph: maybe ? undefined : `fl-next-${i}`,
    })
  } else if (gates?.inboundFlight && !flown && !legGone(brief, i) && !(prev?.flightNumber && sameFlightNumber(gates.inboundFlight, prev.flightNumber))) {
    rows.push({ label: "Inbound", value: gates.inboundFlight })
  }
  // The flight that takes the aeroplane over after ours — at the TOP with the
  // inbound (the owner, Nov 2026: "so users know where to look for
  // connecting flight").
  const o = onwardOf(brief, i)
  if (o) {
    rows.push({
      label: "Next Flight",
      value: o.next || "Night stop",
      sub: [o.next && o.nightStop && "Night stop", o.flight, o.std, o.expected && (o.gate ? `Expected, next off ${o.gate}` : "Expected, the return")].filter(Boolean).join(" · ") || undefined,
      morph: line?.kind === "onward" ? `fl-next-${i}` : undefined,
    })
  }
  // Where it was going, on a leg that landed somewhere else.
  if (f.diversion) rows.push({ label: "Diverted", value: `Was going to ${brief.code(f.diversion.icao, f.diversion.iata)}` })
  // None named yet: the type beside the flight number has said all there is.
  if (ac.reg || ac.other) rows.push({
    label: "Aircraft",
    value: ac.reg ? `${ac.reg}${ac.type ? ` ${ac.type}` : ""}` : ac.type || "TBA",
    // The card's say of another aeroplane: on the leg's line, Open cut it short.
    tone: ac.other ? "caution" : undefined,
    sub: ac.other
      ? `${ac.other.source} names ${ac.other.reg}`
      : ac.via
      ? ac.gate
        ? `Expected · ${ac.from} is at ${ac.gate}`
        : `Expected · as ${ac.from}, the connecting flight`
      : ac.expected
        ? `Expected · after ${ac.from || "the leg before"}, not yet confirmed`
        : ac.atGate,
    morph: `fl-ac-${i}`,
  })
  // The TURN before this leg: the time on the ground since the leg before
  // landed (recorded IN, else its schedule), against this leg's OUT —
  // what the turnaround allows for the walk-round, fuel and the brief.
  const turnMin = turnBefore(brief, i)
  if (turnMin !== null && prev) {
    rows.push({
      label: "Turn",
      value: formatDutyClock(Math.max(0, turnMin)),
      sub: `At ${brief.code(prev.arrivalIcao, prev.arrivalIata)}${turnMin < MIN_TURN_MIN ? " · short" : ""}`,
      tone: turnMin < MIN_TURN_MIN ? "caution" : undefined,
      morph: `fl-turn-${i}`,
      // The turn starts as the leg before reaches the stand.
      at: duty.times[i - 1]?.arriveMs ?? null,
    })
  }
  // The gates and the times are the ticket's, beside their airports
  // (`LegTicket`) — said once. A row is left only for what a chip cannot say:
  // why a gate is EXPECTED (the one across a short turn, `acrossTurns`).
  const turn = duty.info?.legGates[i]
  if (!gates?.departure.gate && turn?.depFrom && turn.dep) rows.push({ label: "Departure", value: `Gate ${turn.dep}`, sub: `Expected · ${turn.depFrom} arrives there` })
  if (!gates?.arrival.gate && turn?.arrFrom && turn.arr) rows.push({ label: "Arrival", value: `Gate ${turn.arr}`, sub: `Expected · ${turn.arrFrom} leaves from it` })
  return rows
}

const isHHMM = (t?: string | null): t is string => !!t && /^\d{1,2}:\d{2}$/.test(t)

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
const unloggedAt = (brief: FlightBrief, i: number) => {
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

function CardLeg({ brief, i, openFlight }: { brief: FlightBrief; i: number; openFlight: (id: string) => void }) {
  // The aeroplane is on the leg's own line, as the tile has it; its row stays
  // only to say WHY it is expected.
  const rows = legRows(brief, i).flatMap((r) => (r.label !== "Aircraft" ? [r] : r.sub ? [{ ...r, morph: undefined }] : []))
  return (
    <>
      {/* The leg as the tile draws it — the logbook's card — with the cities and Open under it. */}
      <LegCardBody brief={brief} i={i} variant="card" openFlight={openFlight} />
      {/* On the duty in progress, the leg being flown takes its times here. */}
      {brief.duty.current && i === legNow(brief) && brief.duty.legs[i] && !unloggedAt(brief, i) && <OooiNow brief={brief} i={i} />}
      <RetimedLeg brief={brief} i={i} />
      {brief.duty.legs[i] && <WhoFlies f={brief.duty.legs[i]} />}
      {brief.duty.current && brief.duty.legs[i] && <DivertLeg brief={brief} i={i} openFlight={openFlight} />}
      <CancelledLeg brief={brief} i={i} openFlight={openFlight} />
      {rows.length > 0 && (
        <div className="mt-1.5">
          <CardTable rows={rows} />
        </div>
      )}
    </>
  )
}

/**
 * OUT, OFF, ON and IN, each a NOW tap, on the current leg of the duty in
 * progress (the owner, Dec 2026, from the first-time-pilot audit: on the day
 * the deck is where the pilot is when the doors close, and a time meant the
 * full form). A time already in reads in the pilot's clock, as the leg over it
 * does ("0458Z" sat under "12:58 PM"), and is corrected in the form; the blank one a tap most likely means is lit. A
 * written time comes with an Undo (`useStampNow`). A signed or locked flight
 * or a simulator shows no strip, nor a leg an hour past its landing with no
 * IN (`unloggedAt`): NOW is not when any of it happened, and the card led with
 * "OUT Now" twelve hours after the aeroplane had left. A time a source already
 * has is shown muted in its place and takes no tap: it is not now, and it is
 * held for the pilot to confirm once the flight is in. A positioning sector
 * has OUT and IN only.
 */
function OooiNow({ brief, i }: { brief: FlightBrief; i: number }) {
  const f = brief.duty.legs[i]
  const stamp = useStampNow()
  const [busy, setBusy] = React.useState<OooiField | null>(null)
  if (!canStampNow(f)) return null
  const fields = oooiFieldsFor(f)
  const g = brief.duty.lookups?.gates[f.id]
  const live = g?.status === "done" ? g.gates.times : undefined
  const told: Record<OooiField, string | null | undefined> = { outTime: live?.actualDeparture, offTime: live?.takeOff, onTime: live?.landing, inTime: live?.actualArrival }
  // Gone by a source that has not its OUT: still not now.
  const past = (k: OooiField) => !!told[k] || (k === "outTime" && !!live?.takeOff) || (k === "onTime" && !!live?.actualArrival)
  const next = nextOooi(f, past)
  return (
    <div role="group" aria-label="Log times now, UTC" className={cn("mt-2 grid gap-1.5", fields.length === 4 ? "grid-cols-4" : "grid-cols-2")}>
      {fields.map((k) => {
        const v = (f[k] || "").trim()
        const label = <span className="text-[11px] font-semibold leading-none text-muted-foreground">{OOOI_LABEL[k]}</span>
        if (v) {
          const at = flightInstantMs(f.date, v, f.outTime)
          return (
            <div key={k} className="flex h-11 flex-col items-center justify-center gap-1 rounded-xl bg-muted/50" aria-label={`${OOOI_LABEL[k]} ${v} UTC`}>
              {label}
              <span className="text-[13px] font-semibold leading-none tabular-nums text-foreground">
                <ClockText text={at !== null ? brief.clock(at) : v} />
              </span>
            </div>
          )
        }
        if (past(k)) {
          const at = told[k] ? Date.parse(told[k] as string) : NaN
          return (
            <div key={k} className="flex h-11 flex-col items-center justify-center gap-1 rounded-xl bg-muted/50">
              {label}
              <span className="text-[13px] leading-none tabular-nums text-muted-foreground">{Number.isFinite(at) ? <ClockText text={brief.clock(at)} /> : "–"}</span>
            </div>
          )
        }
        return (
          <button
            key={k}
            type="button"
            disabled={busy !== null}
            aria-label={`${OOOI_LABEL[k]} now`}
            onClick={async () => {
              setBusy(k)
              try {
                await stamp(f.id, k)
              } finally {
                setBusy(null)
              }
            }}
            className={cn(
              "control-surface flex h-11 flex-col items-center justify-center gap-1 rounded-xl transition-opacity disabled:opacity-60",
              k === next && "ring-1 ring-inset ring-primary/60",
            )}
          >
            {label}
            <span className={cn("text-[13px] font-semibold leading-none", k === next ? "text-primary" : "text-foreground")}>Now</span>
          </button>
        )
      })}
    </div>
  )
}

const PF_PM: SegmentedTab<"pf" | "pm">[] = [
  { value: "pf", label: "PF" },
  { value: "pm", label: "PM" },
]

/** The company has retimed the leg since the roster was read: said, and taken on the pilot's tap. */
function RetimedLeg({ brief, i }: { brief: FlightBrief; i: number }) {
  const f = brief.duty.legs[i]
  const to = legRetimed(brief, i)
  if (!f || !to) return null
  const end = (e: "dep" | "arr") => brief.clock(to[e]?.ofp ?? (e === "dep" ? scheduledOutMs(f) : scheduledInMs(f)) ?? 0)
  return (
    <OfpNote className="mt-2 px-0 py-0" action="Use" locked={f.isLocked} onUse={() => takeSchedule(f.id, to.patch, "retimed")}>
      Retimed <span className="whitespace-nowrap font-semibold">{end("dep").replace(/Z$/, "")}–{end("arr")}</span>
    </OfpNote>
  )
}

/**
 * This pilot flying or monitoring the leg, set where it is agreed
 * (`useSetPilotFlying`). It answers the tap at once and follows the record.
 */
function WhoFlies({ f }: { f: FlightLog }) {
  const set = useSetPilotFlying()
  const [asked, setAsked] = React.useState<boolean | null>(null)
  if (!canSetPilotFlying(f)) return null
  const flying = asked ?? f.pilotFlying ?? false
  return (
    <div className="mt-2 flex items-center justify-between gap-4">
      <span className="text-[13px] text-muted-foreground">Pilot flying</span>
      <div className="w-28 shrink-0">
        <SegmentedTabs
          tabs={PF_PM}
          value={flying ? "pf" : "pm"}
          onChange={(v) => {
            setAsked(v === "pf")
            void set(f.id, v === "pf").finally(() => setAsked(null))
          }}
          dense
        />
      </div>
    </div>
  )
}

/** An ACTION, not a row of the table: a small capsule on the control surface, on the leg's own line (it was a full-width button, a row of the card to itself). */
/**
 * A leg in the air on the duty in progress may be going somewhere else
 * (`lib/utils/diversion.ts`): said on the leg itself, and only while it is.
 */
function DivertLeg({ brief, i, openFlight }: { brief: FlightBrief; i: number; openFlight: (id: string) => void }) {
  const f = brief.duty.legs[i]
  const e = brief.duty.estimate?.legs[i]
  // In the air by its OUT, or by a source for a pilot who logs after landing.
  const flying = isAirborneLeg(f) || (!!e?.gone && !f.inTime && e.inKind !== "actual" && e.onMs === undefined)
  if (!flying || unloggedAt(brief, i) || !canDivert(f) || f.diversion) return null
  return (
    <LegQuestion
      ask={`Not landing at ${brief.code(f.arrivalIcao, f.arrivalIata)}?`}
      action="Divert"
      label={`Record a diversion of ${f.flightNumber || "this flight"}`}
      onClick={() => openFlight(divertKey(f.id))}
    />
  )
}

/**
 * A leg past its STD and still on blocks may not be going at all: the crew have
 * reported, so it is recorded as cancelled and the duty kept
 * (`lib/utils/cancelled-duty.ts`). Before the STD the flight itself offers it.
 * One the live sources have cancelled says so whenever it is; it is recorded
 * here once the duty has begun — before that it is the next roster's to say.
 */
function CancelledLeg({ brief, i, openFlight }: { brief: FlightBrief; i: number; openFlight: (id: string) => void }) {
  const f = brief.duty.legs[i]
  const out = f ? scheduledOutMs(f) : null
  if (!f || out === null) return null
  const said = legCancelled(brief, i)
  const mayRecord = brief.duty.current && canCancel(f) && (said || (i === legNow(brief) && brief.now >= out && !brief.duty.estimate?.legs[i]?.gone && !unloggedAt(brief, i)))
  const ask = said ? "Live: cancelled" : `${f.flightNumber || "Flight"} not going?`
  if (!mayRecord) return said ? <p className="mt-2 text-[13px] text-status-warning">{ask}</p> : null
  return (
    <LegQuestion
      ask={ask}
      warn={said}
      action={said ? "Record" : "Cancelled"}
      label={`Record ${f.flightNumber || "this flight"} as cancelled`}
      onClick={() => openFlight(cancelKey(f.id))}
    />
  )
}

/** What may have happened to a leg, and the capsule that records it. */
export function LegQuestion({ ask, action, label, onClick, warn }: { ask: string; action: string; label: string; onClick: () => void; warn?: boolean }) {
  return (
    <div className="mt-2 flex items-center justify-between gap-4">
      <span className={cn("min-w-0 truncate text-[13px]", warn ? "text-status-warning" : "text-muted-foreground")}>{ask}</span>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className="control-surface flex h-8 shrink-0 items-center gap-1 rounded-full pl-3 pr-2 text-[13px] font-medium text-foreground transition-colors"
      >
        {action}
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </button>
    </div>
  )
}

function OpenFlight({ brief, i, openFlight }: { brief: FlightBrief; i: number; openFlight: (id: string) => void }) {
  const f = brief.duty.legs[i]
  if (!f) return null
  return (
    <button
      type="button"
      onClick={() => openFlight(f.id)}
      aria-label={`Open ${f.flightNumber || "flight"}`}
      className="control-surface flex h-8 shrink-0 items-center gap-1 rounded-full pl-3 pr-2 text-[13px] font-medium text-foreground transition-colors max-[350px]:pl-2 @max-[13rem]/ac:pl-2"
    >
      <span className="max-[350px]:hidden @max-[13rem]/ac:hidden">Open</span>
      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
    </button>
  )
}

/**
 * The flight & duty CARD above its crew: the duty on its day and its
 * timeline, then a leg a page — swiped as the tile is — the leg on show's
 * Open under the pages and the dots under it, then the duty's own table
 * (`duty`, the Duty & FDP rows), apart from the legs (the owner).
 */
/**
 * Legs side by side in the open card: two beside the list (iPad, desktop),
 * where the card has the room — the closed tile showed the turnaround's two
 * legs together and the open card one at a time with dots (the audit, 21 Dec
 * 2026). A phone keeps a leg a page.
 */
/**
 * Two legs side by side only where the CARD is wide enough for both — it was
 * the screen's width (`useIsDesktop`), so narrowing the deck's side of the
 * iPad split squeezed two legs into a column with room for one, their codes,
 * gates and times drawn over each other (the owner's recording, 22 Dec 2026).
 * The card measures itself (`card-width.ts`); the dots at its foot read
 * the same width. Until it has been measured, the screen decides, as before.
 */
const TWO_LEGS_MIN_PX = 480
/** Every leg at once where each still has this much: a four-sector day across an iPad held sideways. */
const LEG_MIN_PX = 270
function useCardLegsPerPage(count: number): number {
  const screen = useIsDesktop()
  const width = useCardWidth()
  if (count < 2) return 1
  if (width === null) return screen ? 2 : 1
  return width < TWO_LEGS_MIN_PX ? 1 : width >= count * LEG_MIN_PX ? count : 2
}

export function FlightCardLegs({ brief, openFlight, duty: dutyNode }: { brief: FlightBrief; openFlight: (id: string) => void; duty?: React.ReactNode }) {
  const { duty } = brief
  const count = duty.legs.length
  const per = useCardLegsPerPage(count)
  const [page, setPage] = useRememberedPage(`flight:${duty.atMs}`, legNow(brief), count)
  if (duty.atMs === null) return <p className="py-1 text-[13px] text-muted-foreground">Nothing rostered</p>
  // The leg's Open goes with the LEG, its dots under it (not swiped); the
  // duty's table follows the pager, apart from it (the owner, Nov 2026: Open
  // "should not be in duty & FDP area").
  return (
    <div>
      {/* No eyebrow: the leg's day is the card's own, large; which leg, its dots at the foot. */}
      {count === 0 ? (
        <>
          <p className="truncate text-[21px] font-bold leading-tight tracking-tight text-foreground" data-morph="fl-route">
            {(chainOf(brief).route ?? "").split("-").filter(Boolean).map((c) => brief.code(c)).join(" – ") || "—"}
          </p>
        </>
      ) : (
        <Pager
          count={count}
          page={page}
          onPage={setPage}
          morph="fl"
          perPage={per}
          dotTone={(i) => (legConcern(brief, i) ? "caution" : undefined)}
          // The dots are at the card's foot (`FlightCardDots`), as the tile's are at its own.
          dots={false}
        >
          {(i) => <CardLeg brief={brief} i={i} openFlight={openFlight} />}
        </Pager>
      )}
      {dutyNode}
    </div>
  )
}

/** The flights card's dots, held at its foot under whatever it scrolls — the leg on show, as the tile is swiped. */
export function FlightCardDots({ brief }: { brief: FlightBrief }) {
  const { duty } = brief
  const count = duty.legs.length
  const per = useCardLegsPerPage(count)
  const [page] = useRememberedPage(`flight:${duty.atMs}`, legNow(brief), count)
  // In PAGES, as the pager counts them with legs side by side.
  return (
    <PagerDots
      count={Math.ceil(count / per)}
      page={Math.floor(page / per)}
      morph="fl"
      tone={(g) => Array.from({ length: Math.min(per, count - g * per) }, (_, j) => legConcern(brief, g * per + j)).some(Boolean)}
    />
  )
}

/* ── Destinations ────────────────────────────────────────────────────────── */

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

/* ── Currency and limits ─────────────────────────────────────────────────── */

/**
 * What is flagged past the rows a tile names, as a word in the colour of the
 * worst of it: "+2" — no icon (the owner, Nov 2026: "no need for alert icon …
 * just highlight area of concern with color change"). Nothing when nothing is.
 */
function MoreFlagged({ rows }: { rows: Array<{ state: Requirement["state"] }> }) {
  const flagged = rows.filter((r) => r.state !== "ok")
  if (flagged.length === 0) return null
  const fail = flagged.some((r) => r.state === "fail")
  return (
    <span
      className={cn("shrink-0 text-[11px] font-semibold tabular-nums", fail ? "text-destructive" : "text-status-warning")}
      aria-label={`${flagged.length} more flagged`}
    >
      +{flagged.length}
    </span>
  )
}

/** One line of the currency tile: a logbook requirement (recency, sectors not logged) or a document. */
export interface CurrencyRow {
  key: string
  name: string
  /** Shorter, for a figure too narrow for the name: a document's code. */
  short?: string
  state: Requirement["state"]
  figure: string
  /** The last valid day — the dot it lights — or null for what has no expiry (sectors not logged). */
  ymd: string | null
}

/** A 10px name's width per character, about — whether it fits its figure's column. */
const NAME_CHAR_PX = 5.4

const SEVERITY: Record<Requirement["state"], number> = { fail: 0, unknown: 1, caution: 1, ok: 2 }

/**
 * Everything the currency tile summarises, most pressing first: the logbook's
 * own requirements (90-day recency, sectors not logged, a read that failed)
 * and every document on the Currencies page, by the NAME that page gives it.
 * Within a state, the order is the page's — soonest first.
 */
export function currencyRows(brief: FlightBrief): CurrencyRow[] {
  // 90-day recency is the one that usually binds (the rest are a year long
  // and renewed on the ground), so it leads — and it is judged against the
  // DUTY, not today: recency that lapses before the report does not cover it.
  const lapseMs = brief.recencyLapseIso ? Date.parse(`${brief.recencyLapseIso}T00:00:00Z`) : NaN
  // Forecast to a later duty: the days recency has left ON that day. Flights
  // rostered before it are not counted — they are not flown yet.
  const forecast = brief.currencyAsOfMs !== brief.now
  const lastDay = brief.recencyLapseIso ? addDays(brief.recencyLapseIso, -1) : null
  const daysAt = forecast && lastDay ? daysLeftAt(lastDay, brief.currencyAsOfMs) : null
  const logbook = brief.status.legality.requirements
    .filter((r) => r.group === "currency" && !r.id.startsWith("doc-"))
    .map((r) => {
      const beforeDuty =
        r.id === "recency" && r.state !== "fail" && brief.duty.atMs !== null && Number.isFinite(lapseMs) && lapseMs <= brief.duty.atMs
      const ahead = r.id === "recency" && r.state !== "fail" ? daysAt : null
      // Lapsed by that day is red, as a lapse today is; inside its last
      // fortnight, or lapsing before the duty, amber.
      const state: Requirement["state"] =
        ahead !== null && ahead < 0
          ? "fail"
          : beforeDuty || (ahead !== null && ahead <= RECENCY_CAUTION_DAYS)
            ? "caution"
            : ahead !== null
              ? "ok"
              : r.state
      const value = ahead === null ? r.value : ahead < 0 ? "Lapsed" : `${ahead}d`
      return {
        key: r.id,
        name: r.id === "recency" ? "Recency 90d" : r.label,
        state,
        figure: beforeDuty ? `${value} · before duty` : value,
        // Recency's last current day; lapsed (or never current), it is today's.
        ymd: r.id === "recency" ? (brief.recencyLapseIso && r.state !== "fail" ? addDays(brief.recencyLapseIso, -1) : "0000-01-01") : null,
      }
    })
  const docs = [...brief.currency.attention, ...brief.currency.current].map((l) => ({
    key: `doc-${l.id}`,
    name: l.name,
    short: l.code && l.code.length < l.name.length ? l.code : undefined,
    state: l.state,
    figure: l.lapsesBeforeDuty ? `${l.figure} · before duty` : l.lapsesInDuty ? `${l.figure} · in duty` : l.figure,
    ymd: l.expiryDate || null,
  }))
  // Recency first whatever its state; then the documents, most pressing first.
  const [recency, others] = [logbook.filter((r) => r.key === "recency"), logbook.filter((r) => r.key !== "recency")]
  return [...recency, ...[...others, ...docs].sort((a, b) => SEVERITY[a.state] - SEVERITY[b.state])]
}

/**
 * The currencies in the order they run out: what has already GONE first, then
 * what is wrong now with no date (sectors not logged), then by expiry, the
 * more pressing first on a tie. The first is the CLOSEST, the dot ringed. A
 * tile with room for one used to lead with "Not Logged" in amber under a red
 * edge, the expired document that made it red behind the "+3" (Dec 2026).
 */
export function currenciesBySoonest(rows: CurrencyRow[]): CurrencyRow[] {
  const at = (r: CurrencyRow) => (r.state === "fail" ? `0${r.ymd ?? ""}` : r.ymd === null ? (r.state === "ok" ? "9999" : "1") : r.ymd)
  return [...rows].sort((a, b) => at(a).localeCompare(at(b)) || SEVERITY[a.state] - SEVERITY[b.state])
}

/** "90d", "6m", "1y" — how far the dots look, said beside the tile's label. */
const AHEAD_SHORT: Record<LookAhead, string> = { "90d": "90d", "6m": "6m", "1y": "1y" }

/** A box's size, from a ResizeObserver (after layout, never in a commit) — layout px, which a card's scaling morph does not move. */
function useBox<T extends HTMLElement>() {
  const ref = React.useRef<T>(null)
  const [box, setBox] = React.useState<{ w: number; h: number } | null>(null)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth
      const h = el.clientHeight
      setBox((p) => (p && p.w === w && p.h === h ? p : { w, h }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, box] as const
}

/** One currency on a line: its name, and its figure in its state's colour (no icon). */
/** The name's px per character in the 12px line (Inter, measured on the currency names). */
const LINE_CHAR_PX = 6.6

function CurrencyLine({ r, wrap = false, room }: { r: CurrencyRow; wrap?: boolean; room?: number }) {
  const figure = r.figure.split(" · ")[0]
  // Too long for the room left beside its figure ("Dangerous G…"), its code — as the figures variant does (Dec 2026 audit).
  const cut = !!r.short && room !== undefined && r.name.length * LINE_CHAR_PX > room - figure.length * 7.5 - 4
  return (
    <div className={cn("flex min-w-0 items-center gap-1 text-xs leading-tight", wrap && "flex-wrap")} style={{ height: DOT_ROW_PX }}>
      <span className="min-w-0 flex-1 truncate text-foreground" data-morph={`cur-name-${r.key}`}>
        {cut ? r.short : r.name}
      </span>
      <span className={cn("shrink-0 font-semibold tabular-nums", r.state === "ok" ? "text-foreground" : REQ_TONE[r.state].icon)} data-morph={`cur-fig-${r.key}`}>
        {figure}
      </span>
    </div>
  )
}

/**
 * The currencies on a DOT CALENDAR (the owner, Nov 2026): a dot a day, each
 * expiry a dot lit in its state's colour and the closest ringed, and the
 * closest currencies by name. The tile MEASURES its room and lays itself out
 * from it (`currencyFacePlan`; the owner, Dec 2026: "rework on widget from
 * 2x2 to bigger") — six months of dots wherever they fit, 90 days where they
 * do not, the names under them or beside them, and only where not even one
 * name fits with the dots, the closest as figures. The tally counts what is
 * flagged past the names shown. On the wide grid (`fill`) the dots and the
 * list share the page's height (`TileRows`).
 */
export function CurrencyFace({ brief, size, fill = false }: { brief: FlightBrief; size: TileSize; fill?: boolean }) {
  const all = currenciesBySoonest(currencyRows(brief))
  const [bodyRef, box] = useBox<HTMLDivElement>()
  const marks = all.filter((r) => r.ymd !== null).map((r) => ({ key: r.key, name: r.name, state: r.state, ymd: r.ymd! }))
  const forecast = brief.currencyAsOfMs !== brief.now
  // The WIDE grid's own layout; a phone's tall tile keeps the measured one —
  // its lines in the same type as every other size (a 6 × 4 read as another
  // tile in divided rows, Dec 2026 audit).
  if (fill && size.cols >= FACE_WIDE_COLS) return <CurrencyFill brief={brief} size={size} all={all} marks={marks} />
  const plan = box ? currencyFacePlan(box.w, box.h, all.length) : null
  const shown = plan ? (plan.mode === "dots" ? plan.rows : plan.n) : all.length
  const narrow = !box || box.w < 140
  return (
    <>
      <WidgetLabel title right={<MoreFlagged rows={all.slice(shown)} />}>
        Currency
        {/* A later duty: the day it is judged on; else how far the dots look. */}
        {!narrow && plan && (forecast || plan.mode === "dots") && (
          <span className="font-medium normal-case tracking-normal" suppressHydrationWarning>
            {" · "}
            {forecast ? `at ${shortDay(brief.currencyDay)}` : plan.mode === "dots" ? AHEAD_SHORT[plan.ahead] : ""}
          </span>
        )}
      </WidgetLabel>
      <div ref={bodyRef} className="relative min-h-0 flex-1">
        {all.length === 0 ? (
          <p className="text-xs leading-snug text-muted-foreground">None tracked</p>
        ) : !plan ? null : plan.mode === "figures" ? (
          // No room for the dots and a name: the closest as figures over
          // their names, the figure in its state's colour.
          <div className="absolute inset-0 flex items-end gap-2">
            {all.slice(0, plan.n).map((r) => (
              <div key={r.key} className="min-w-0 flex-1">
                <span
                  className={cn("block truncate text-[20px] font-semibold leading-tight tabular-nums", r.state === "ok" ? "text-foreground" : REQ_TONE[r.state].icon)}
                  data-morph={`cur-fig-${r.key}`}
                >
                  {r.figure.split(" · ")[0]}
                </span>
                {/* One line, so the figures side by side share a baseline ("Dangerous Goods" on two lifted its "Expired"). */}
                <span className="block truncate text-[11px] leading-tight text-muted-foreground" data-morph={`cur-name-${r.key}`}>
                  {/* Too narrow for the name ("Dangerous Go…"), its code (Dec 2026 audit). */}
                  {r.short && box && r.name.length * NAME_CHAR_PX > (box.w - 8 * (plan.n - 1)) / plan.n ? r.short : r.name}
                </span>
              </div>
            ))}
          </div>
        ) : (
          // The dots and the list are centred in the room, under or beside: at the foot, a tall tile's dots sat under an empty band.
          <div className={cn("absolute inset-0 flex", plan.list === "below" ? "flex-col justify-center gap-1" : "items-center gap-3")}>
            <div data-morph="cur-dots" className="shrink-0">
              <CurrencyDots today={brief.currencyDay} ahead={plan.ahead} marks={marks} closest={marks[0]?.key ?? null} pitch={plan.pitch} />
            </div>
            <div className={cn("min-w-0", plan.list === "beside" && "flex flex-1 flex-col justify-center self-stretch")}>
              {all.slice(0, plan.rows).map((r) => (
                <CurrencyLine key={r.key} r={r} room={plan.list === "below" ? box!.w : box!.w - 12 - weeksFor(plan.ahead) * plan.pitch} />
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  )
}

/** The wide grid's currency tile: six months of dots and the list, beside them when wide, under them when not, as long as the tile holds. */
function CurrencyFill({ brief, size, all, marks }: { brief: FlightBrief; size: TileSize; all: CurrencyRow[]; marks: Array<{ key: string; name: string; state: Requirement["state"]; ymd: string }> }) {
  const ahead = lookAheadFor(size.cols)
  const third = size.cols < 1.5
  const wide = size.cols >= FACE_WIDE_COLS
  return (
    <>
      <WidgetLabel title>
        Currency
        {!third && (
          <span className="font-medium normal-case tracking-normal" suppressHydrationWarning>
            {" · "}
            {brief.currencyAsOfMs !== brief.now ? `at ${shortDay(brief.currencyDay)}` : AHEAD_SHORT[ahead]}
          </span>
        )}
      </WidgetLabel>
      {all.length === 0 ? (
        <p className="text-xs leading-snug text-muted-foreground">None tracked</p>
      ) : (
        <div className={cn("flex min-h-0 min-w-0 flex-1", wide ? "gap-4" : "flex-col")}>
          <div data-morph="cur-dots" className={cn("min-w-0", wide && "flex-[3]")}>
            <CurrencyDots today={brief.currencyDay} ahead={ahead} marks={marks} closest={marks[0]?.key ?? null} />
          </div>
          <div className={cn("flex min-h-0 min-w-0 flex-col", wide ? "-mt-2 flex-[2]" : "flex-1")}>
            <TileRows
              names
              stacked={third}
              rows={all.map((r) => ({
                key: r.key,
                label: r.name,
                value: r.figure.split(" · ")[0],
                tone: r.state === "fail" ? "fail" : r.state === "ok" ? undefined : "caution",
                labelMorph: `cur-name-${r.key}`,
                valueMorph: `cur-fig-${r.key}`,
              }))}
            />
          </div>
        </div>
      )}
    </>
  )
}

const LIMIT_ORDER = ["duty-14", "duty-28", "flight-28", "flight-365"]

export function limitsOf(brief: FlightBrief): Requirement[] {
  const byId = new Map(brief.status.legality.requirements.filter((r) => r.group === "limits").map((r) => [r.id, r]))
  return LIMIT_ORDER.map((id) => byId.get(id)).filter((r): r is Requirement => !!r)
}

/**
 * The four rolling limits as bars with the hours LEFT (the owner, Nov 2026:
 * the limits tile tracks the four limits; the FDP is the duty tile's) — the
 * TIGHTEST FIRST (the least headroom for its size leads; the owner: "show
 * whichever window has the lowest remaining buffer"), the basis beside the
 * label ("to 23 Nov": logged duties to the last one off), and in plain words
 * where one is near or at its limit.
 */
/**
 * The four limits at the TIMELINE's pointer (the owner, Nov 2026: "limits also
 * change as we scroll the timeline"): continuous windows read at its instant
 * (`limitsAt`), now while it follows the clock — re-read each minute the
 * pointer moves through, and only this tile re-renders for it.
 */
export function useLimitsAtPointer(brief: FlightBrief): { rows: LimitAt[]; atMs: number | null } {
  // To the minute: a scroll crossing no minute re-renders nothing here.
  const pointer = useDeckPointerMinute()
  const minute = Math.floor((pointer ?? brief.now) / 60_000)
  const rows = React.useMemo(() => limitsAt(brief.rolling, minute * 60_000), [brief.rolling, minute])
  return { rows, atMs: pointer }
}

/** A span of a limit: "50:12" under 100 hours, "983h" past it (rounded down — headroom is never overstated). */
export const limitSpan = (min: number) => (Math.abs(min) >= 100 * 60 ? `${Math.trunc(min / 60)}h` : formatDutyClock(Math.max(0, Math.round(min))))

/** "54:35 left", or "0:20 over" past the limit. */
export const leftText = (remaining: number) => (remaining < 0 ? `${limitSpan(-remaining)} over` : `${limitSpan(remaining)} left`)

const LIMIT_TONE: Record<LimitAt["state"], string> = { ok: "text-foreground", caution: "text-status-warning", fail: "text-destructive" }

/**
 * A limit's NEXT CHANGE as signed figures — "+" adds hours, "−" takes them
 * away (the owner, Dec 2026: "we go with + as adding to hours, - as hours
 * reducing"): "−5:10 +4:50" for a day that drops one duty and adds another.
 */
export function changeParts(c: LimitChange): { sign: "+" | "−"; minutes: number }[] {
  const out: { sign: "+" | "−"; minutes: number }[] = []
  if (c.removed > 0) out.push({ sign: "−", minutes: c.removed })
  if (c.added > 0) out.push({ sign: "+", minutes: c.added })
  return out
}

/**
 * "Today", else the day it happens ("6 Dec", "6 Dec 27" past this year) — UTC,
 * the window's own clock. "Today" only on TODAY: a change on the pointer's own
 * day, scrolled to 9 Dec, is "9 Dec" (Dec 2026 audit — it read "Today").
 */
export function changeDay(c: LimitChange, nowMs: number): string {
  if (c.today && Math.floor(c.dayMs / 86_400_000) === Math.floor(nowMs / 86_400_000)) return "Today"
  return formatDayAt(c.dayMs, "UTC", { weekday: false, year: new Date(c.dayMs).getUTCFullYear() !== new Date(nowMs).getUTCFullYear() })
}

export function ChangeFigures({ change, className }: { change: LimitChange; className?: string }) {
  return (
    <span className={cn("tabular-nums", className ?? "inline-flex gap-x-1.5")}>
      {changeParts(change).map((p) => (
        <span key={p.sign} className={cn("whitespace-nowrap", p.sign === "+" ? "text-foreground" : "text-muted-foreground")}>
          {p.sign}
          {limitSpan(p.minutes)}
        </span>
      ))}
    </span>
  )
}

/**
 * The limits tile: ALL FOUR limits as ONE chart (the owner, Dec 2026:
 * "instead of jumping from one chart to another, we track them in one new
 * chart … so user doesn't have to worry about 4 charts"). The line is how
 * close the CLOSEST limit is at each instant IN HOURS (`headroomAt` — the
 * fewest hours left of the four; "not by %", the owner: 10% of 1000h is not
 * 10% of 90h), so it never jumps when another window takes over; the band
 * under it names the binding one (`bindingRuns`).
 *
 * | | |
 * |---|---|
 * | top left | the BINDING limit at the pointer ("Duty 14d" — `tightestLimit`, the fewest hours left), the instant read under it ("Now", or the pointer's) |
 * | top right | what that limit has LEFT, in its state's colour |
 * | middle | the combined line toward the limit line near the top, the band naming which limit binds (`HeadroomSpark`) |
 * | bottom left | that limit's NEXT CHANGE: when, and "−5:10 +4:50" (`nextLimitChange`) |
 * | bottom right | its hours used, large, over a small "/90" |
 */
export function LimitsFace({ brief, size, fill = false }: { brief: FlightBrief; size?: TileSize; fill?: boolean }) {
  const { rows, atMs } = useLimitsAtPointer(brief)
  // The instant the figures are read at, to the minute — where the sparkline's dot sits.
  const readAt = Math.floor((atMs ?? brief.now) / 60_000) * 60_000
  const r = tightestLimit(rows)
  const change = React.useMemo(() => (r ? nextLimitChange(brief.rolling, r.id, readAt) : null), [brief.rolling, r, readAt])
  if (!r) return <p className="text-[12px] text-muted-foreground">Nothing logged yet</p>
  const cols = size?.cols ?? 1.5
  const short = !fill && (size?.rows ?? 1.25) < 1
  const narrow = cols < 1.25
  const tone = LIMIT_TONE[r.state]
  const when = atMs === null ? "Now" : `${brief.day(atMs).replace(/^\w+,?\s*/, "")}${narrow ? "" : ` ${brief.clock(atMs)}`}`
  return (
    <div className={cn("flex flex-col", !fill && "min-h-0 flex-1")}>
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[13px] font-semibold max-[350px]:text-[12px]" data-morph={`lim-name-${r.id}`}>
            {r.short}
          </span>
          {/* Narrow, what is LEFT takes the line under the name, in its
              colour — beside it, it cut the name to "Dut…" (Dec 2026 audit).
              The instant is the timeline's pointer, said over the tiles. */}
          {narrow && (
            <span className={cn("block truncate text-[12px] font-semibold tabular-nums", tone)} data-morph={`lim-left-${r.id}`}>
              {leftText(r.remainingMinutes)}
            </span>
          )}
        </span>
        {!narrow && (
          <span className={cn("shrink-0 whitespace-nowrap text-[12px] font-semibold leading-tight tabular-nums", tone)} data-morph={`lim-left-${r.id}`}>
            {leftText(r.remainingMinutes)}
          </span>
        )}
      </div>
      {/* The tile's own width: beside what is left, "27 Dec 06:00 AM" was cut. */}
      {!narrow && (
        <span className="block truncate text-[11px] leading-tight text-muted-foreground" suppressHydrationWarning>
          {when}
        </span>
      )}
      <div className={cn("my-1 flex flex-col", fill ? "h-20" : "min-h-0 flex-1")}>
        <HeadroomSpark index={brief.rolling} atMs={readAt} nowMs={brief.now} morph="lim-headroom" band={!short} />
      </div>
      <div className="flex items-end justify-between gap-2">
        {change && !narrow ? (
          <span className="min-w-0 leading-tight" data-morph={`lim-change-${r.id}`}>
            <span className="block whitespace-nowrap text-[11px] text-muted-foreground" suppressHydrationWarning>
              {changeDay(change, brief.now)}
            </span>
            {/* One under the other where they do not fit beside the hours used:
                on a 360px phone "+10:25" ran under the "58:30" (Dec 2026). */}
            <ChangeFigures change={change} className="flex flex-wrap gap-x-1.5 text-[11px] font-medium" />
          </span>
        ) : (
          <span />
        )}
        <p className="flex shrink-0 items-baseline leading-none tabular-nums" data-morph={`lim-used-${r.id}`}>
          <span className={cn("font-semibold tracking-tight", short || narrow ? "text-[20px]" : "text-[clamp(22px,6.3vw,26px)] max-[350px]:text-[18px]")}>{limitSpan(r.usedMinutes)}</span>
          <span className="ml-0.5 text-[12px] font-medium text-muted-foreground">/{Math.round(r.limitMinutes / 60)}</span>
        </p>
      </div>
    </div>
  )
}

/**
 * Under a TALL limits tile, every limit at the pointer — what each has left,
 * fewest hours first (it replaced "If This Duty Runs Late", which the owner
 * found of little value: the combined chart already says how close the day
 * runs to each).
 */
export function LimitsEach({ brief, narrow = false }: { brief: FlightBrief; narrow?: boolean }) {
  const { rows } = useLimitsAtPointer(brief)
  // The binding limit is the face's headline already: the list is the REST,
  // fewest hours left first (it read "Duty 14d 7:00 left" twice, Dec 2026).
  const ordered = [...rows].sort((a, b) => a.remainingMinutes - b.remainingMinutes).slice(1)
  return (
    <TileRows
      caption={narrow ? "Others" : "Other Limits"}
      rows={ordered.map((r) => ({
        key: r.id,
        label: r.short,
        sub: narrow ? undefined : `${limitSpan(r.usedMinutes)}/${Math.round(r.limitMinutes / 60)}`,
        value: leftText(r.remainingMinutes),
        tone: r.state === "ok" ? undefined : r.state,
      }))}
    />
  )
}
