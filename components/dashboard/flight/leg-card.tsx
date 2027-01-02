"use client"

/** One leg drawn on the flight tile: the logbook's card from half a phone's row up, the ticket, the small route-and-number page. */

import { formatDutyClock } from "@/lib/utils/dashboard/duty-status"
import { parseYMDLocal } from "@/lib/utils/date"
import { cn } from "@/lib/utils"
import { useSeenGates } from "@/hooks/use-gate-changes"
import { gateWas, gateKey } from "@/lib/utils/dashboard/gate-changes"
import type { FlightBrief } from "./model"
import type { CrewMate } from "@/lib/utils/dashboard/flight-brief"
import { TileRows } from "./tile-rows"
import { displayDayKey } from "@/lib/utils/dashboard/currency-dots"
import { DELAY_SAID_MIN } from "@/lib/utils/dashboard/estimated-in"
import { ClockText } from "@/components/ui/clock-text"
import { NextDay } from "@/components/ui/next-day"
import { Plane } from "lucide-react"
import { formatHHMMDisplay } from "@/lib/utils/time"
import { formatScheduledDuration } from "@/components/flight-card-body"
import { TimeTap } from "./time-tap"
import {
  isHHMM,
  offSchedule,
  offScheduleText,
  legDelay,
  type LegEndTime,
  cityOf,
  legEndTime,
  legAircraft,
  legFootLine,
  scheduleRange,
  isTold,
  briefName,
  shortName,
  footInBrief,
} from "./leg-facts"
import { legRows, OpenFlight } from "./leg-rows"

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

/** Beside a leg's aeroplane, the one its OFP or a live source names instead: " · OFP 4 9V-NCA", amber. */
function OtherAircraft({ other }: { other?: { reg: string; source: string } }) {
  if (!other) return null
  return <span className="font-semibold text-status-warning">{` · ${other.source} ${other.reg}`}</span>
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

/**
 * One leg as the flights tile has it (the owner, Nov 2026: "show aircraft in
 * use, gate, essentially flight info"): the route large; the flight number
 * and its times; the AEROPLANE (registration and type) and the GATE on a line
 * of their own; then the inbound's landing, or the flight after ours.
 */
export function LegPage({ brief, i, more = false, lines = 3, gates: showGates = true, compactLine = false, ticket = false }: { brief: FlightBrief; i: number; more?: boolean; lines?: 1 | 2 | 3; gates?: boolean; compactLine?: boolean; ticket?: boolean }) {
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
  const overnight = dep?.ms != null && arr?.ms != null && displayDayKey(arr.ms, !!display?.useZuluTime) > displayDayKey(dep.ms, !!display?.useZuluTime)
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
            {end === "arr" && overnight && <NextDay />}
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
