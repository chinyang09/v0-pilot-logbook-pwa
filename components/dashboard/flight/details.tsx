"use client"

/**
 * What each widget's card holds under its face — and what it can DO.
 *
 * The rule (the owner, Nov 2026: "let users understand more with less
 * words"): a body is FIGURES and SHORT ROWS — a label/value grid like the
 * flight card's preview, rows a tap opens, chips for a state — never a
 * sentence, a section heading or a disclosure. Anything the face already says
 * is not said again. What can be done is an action circle, not a row.
 */

import { askPeriod } from "@/hooks/use-dashboard-period"
import { shownDay } from "@/lib/utils/shown-time"
import * as React from "react"
import { markDeckReturn } from "@/hooks/use-deck-return"
import { useRouter } from "next/navigation"
import { Camera, ChevronRight, RefreshCw } from "lucide-react"
import { askPhotoFor } from "@/lib/ocr/photo-intent"
import { flightToComplete } from "@/lib/utils/flight-to-complete"
import { TimeTap } from "./time-tap"
import { weatherStatus } from "./weather"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { dutyName } from "@/lib/utils/roster/duty-timeline"
import { formatDutyClock, formatRestSpan, restMinimumText } from "@/lib/utils/dashboard/duty-status"
import { dutyCore, FdpBar, overTone, type DutyCore } from "./duty-clock"
import { DISCRETION_CAP, discretionHolder, discretionOf, isCovered } from "@/lib/utils/roster/discretion"
import { extendKey } from "@/lib/utils/divert-key"
import { useDeckPointerMinute } from "@/hooks/use-deck-pointer"
import type { Requirement } from "@/lib/utils/dashboard/legality"
import { useFlights } from "@/hooks/data"
import { unsignedWith, type UnsignedGroup } from "@/lib/utils/experience"
import { categoryLabel, timeCategory } from "@/lib/utils/logbook-rules"
import { cn } from "@/lib/utils"
import { formatDay, formatDayAt } from "@/lib/utils/date"
import { utcInstant } from "@/lib/utils/roster/roster-days"
import { REQ_TONE } from "./instruments"
import { LIMIT_WINDOWS } from "@/lib/utils/dashboard/limit-detail"
import { LIMIT_CAUTION_SHARE, limitTicks, limitsAt, nextLimitChange, tightestLimit, type LimitAt } from "@/lib/utils/dashboard/deck-timeline"
import { HeadroomSpark } from "./headroom-spark"
import { BriefingBody, DaysOffBody, LogbookBody, SunBody } from "./extra-widgets"
import { LegQuestion } from "./leg-question"
import { CardTable, type CardRow } from "./card-table"
import { FlightCardDots, FlightCardLegs } from "./flight-card"
import { crewKey, crewRole, legNow, shortDay } from "./leg-facts"
import { currenciesBySoonest, currencyRows } from "./currency-face"
import { limitsOf, leftText, limitSpan, useLimitsAtPointer, ChangeFigures, changeDay } from "./limits-face"
import { CurrencyDots } from "./currency-dots"
import { dotAt, dotLayout } from "@/lib/utils/dashboard/currency-dots"
import { AirportBody, AirportCardDots, airportsOf } from "./airport-tile"
import type { FlightBrief } from "./model"
import { homeLocal, reportLocal } from "./report-local"
import { pageOf } from "./pager"
import { flightBriefingId } from "@/lib/briefing/ids"
import { SheetClosingContext, type WidgetAction, type WidgetId } from "./widget"

export const WIDGET_TITLE: Record<WidgetId, string> = {
  flight: "Flight & Crew",
  duty: "Duty & FDP",
  airport: "Airport & Weather",
  currency: "Currency",
  limits: "Limits",
  sun: "Sun & Night",
  daysOff: "Days Off",
  briefing: "Briefing",
  logbook: "Logbook",
}

/* ── Building blocks ─────────────────────────────────────────────────────── */

/* ── Bodies ──────────────────────────────────────────────────────────────── */

export interface WidgetCtx {
  openFlight: (id: string) => void
  go: (href: string) => void
  /** Make the dashboard about the duty reporting at `atMs`. */
}

/**
 * A widget's body and its actions. A body of `null` leaves the card its face
 * — nothing more to say is better than saying it again.
 */
export function widgetContent(
  id: WidgetId,
  brief: FlightBrief,
  ctx: WidgetCtx,
): {
  body: React.ReactNode | null
  actions: WidgetAction[]
  /**
   * The card keeps the tile's face as its header — or, where the body says
   * all the face did and more (a narrow tile's list), only the tile's label,
   * so the card does not say each name twice.
   */
  header: "face" | "label"
  /** Held at the card's foot, not scrolled (the flights card's dots). */
  foot?: React.ReactNode
} {
  const fdp: WidgetAction = { id: "fdp", label: "FDP", run: () => ctx.go(WIDGET_HREF.duty!) }
  // Nothing logged yet, or nothing ahead: the way in.
  const importRoster: WidgetAction = { id: "import", label: "Import Roster", run: () => ctx.go("/import") }
  // A simulator day has no flight card to open its entry from; a leg with no IN is opened where that is said.
  const session = brief.duty.standby?.sessions?.[0]
  const toOpen = session ?? brief.duty.unlogged
  const openSession: WidgetAction[] = toOpen ? [{ id: "open", label: "Open", run: () => ctx.openFlight(toOpen.id) }] : []
  // The phone rings on standby: what crewing asks for, checked and put on the roster.
  const sb = brief.duty.standby
  const calledOut: WidgetAction[] = sb?.current && !sb.sessions ? [{ id: "called", label: "Called Out", run: () => ctx.go("/fdp?selected=legal-check") }] : []
  switch (id) {
    case "duty":
      // The duty clock's face over its table: rest, report, FDP / max, IN, the estimate.
      return { header: "face", body: dutyRows(brief).length ? <DutyBody brief={brief} openFlight={ctx.openFlight} /> : null, actions: brief.status.dutyState === "getting_started" ? [importRoster] : [...openSession, ...calledOut, fdp] }
    case "flight": {
      // The flight card is the legs and the crew; the FDP is the duty card's
      // (the owner, Dec 2026: "flight card no longer deals with FDP").
      // Nothing to fly: the card says so, as its tile does — it opened blank (Dec 2026 audit).
      if (brief.duty.atMs === null || brief.duty.standby)
        return {
          header: "label",
          // Open while the duty lost its flying (a flight recorded as cancelled): the duty that is left, not an empty card.
          body: (
            <>
              <p className="text-[15px] font-semibold text-muted-foreground">{brief.duty.standby ? brief.duty.standby.code : "Nothing rostered"}</p>
              {brief.duty.standby && <DutyBody brief={brief} />}
            </>
          ),
          // Nothing ahead is a roster not brought in yet: a new logbook's first day, or the month's end.
          actions: brief.duty.standby ? [] : [importRoster],
        }
      const legs = brief.duty.legs
      // The leg just flown and not yet logged: its photo is the card's first
      // offer (the re-audit, 22 Dec 2026 — "Complete flight", one tap to the
      // camera). The flight opens with its photo row lit (`photo-intent.ts`).
      const toLog = flightToComplete(legs, brief.now)
      return {
        header: "label",
        body: <FlightBody brief={brief} ctx={ctx} />,
        // The legs' dots at the card's foot, as the tile has them at its own.
        foot: legs.length > 1 ? <FlightCardDots brief={brief} /> : undefined,
        // Each leg opens from its own row; what to DO is ask again, and read
        // the briefing of the leg the tile is on.
        actions: [
          ...(toLog
            ? [
                {
                  id: "photo",
                  label: `Log ${toLog.flightNumber || "the flight"} from a photo`,
                  short: "Log",
                  primary: true,
                  icon: <Camera className="h-3.5 w-3.5" aria-hidden />,
                  run: () => {
                    askPhotoFor(toLog.id)
                    ctx.openFlight(toLog.id)
                  },
                  // One tap to the camera; the photo is read as its flight opens.
                  onPhoto: (file: File) => {
                    askPhotoFor(toLog.id, file)
                    ctx.openFlight(toLog.id)
                  },
                },
              ]
            : []),
          ...(legs.length && brief.duty.lookups
            ? [
                {
                  id: "refresh",
                  label: "Check gates and aircraft again",
                  icon: <RefreshCw className={cn("h-3.5 w-3.5", brief.duty.lookupsLoading && "animate-spin")} aria-hidden />,
                  run: brief.duty.refreshLookups,
                  stay: true,
                  online: true,
                  busy: brief.duty.lookupsLoading,
                },
              ]
            : []),
          ...(legs.some((l) => l.flightNumber)
            ? [
                {
                  id: "briefing",
                  label: "Briefing",
                  run: () => {
                    const at = pageOf(`flight:${brief.duty.atMs}`) ?? legNow(brief)
                    const f = legs[Math.min(Math.max(0, at), legs.length - 1)]
                    ctx.go(f.flightNumber ? `/briefing?id=${encodeURIComponent(flightBriefingId(f))}` : "/briefing")
                  },
                },
              ]
            : []),
        ],
      }
    }
    case "airport":
      return {
        header: "label",
        body: <AirportBody brief={brief} openFlight={ctx.openFlight} />,
        foot: airportsOf(brief).length > 1 ? <AirportCardDots brief={brief} /> : undefined,
        actions: brief.weather.asked
          ? [
              {
                // Not "Refresh" (the owner: not apt — the reports follow by
                // themselves every ten minutes): a re-check, its icon alone,
                // beside the time they were last checked.
                id: "refresh",
                label: "Check for newer reports",
                note: weatherStatus(brief.weather, brief.clock) ?? undefined,
                icon: <RefreshCw className={cn("h-3.5 w-3.5", brief.weather.refreshing && "animate-spin")} aria-hidden />,
                run: brief.weather.refresh,
                stay: true,
                online: true,
                busy: brief.weather.refreshing,
              },
            ]
          : [],
      }
    case "currency":
      return {
        header: "label",
        body: <CurrencyBody brief={brief} openFlight={ctx.openFlight} go={ctx.go} />,
        actions: [{ id: "cur", label: "Currencies", run: () => ctx.go(WIDGET_HREF.currency!) }],
      }
    case "limits":
      return { header: "label", body: <LimitsBody brief={brief} />, actions: [fdp] }
    case "sun":
      return { header: "label", body: <SunBody brief={brief} />, actions: [] }
    case "daysOff":
      return { header: "label", body: <DaysOffBody brief={brief} />, actions: [fdp] }
    case "briefing": {
      // A leg's briefing — or the page that imports one.
      const openLeg = (i: number) => {
        const l = brief.duty.legs[i]
        const id = l?.flightNumber ? flightBriefingId(l) : ""
        ctx.go(id ? `/briefing?id=${encodeURIComponent(id)}` : "/briefing")
      }
      return { header: "label", body: <BriefingBody brief={brief} open={openLeg} />, actions: [] }
    }
    case "logbook":
      return {
        header: "label",
        body: <LogbookBody brief={brief} openFlight={ctx.openFlight} />,
        // The Summary of the month this card is about, not of the last 28 days.
        actions: [{ id: "sum", label: "Summary", run: () => {
          askPeriod({ kind: "calendar", span: brief.extras.logbook.month })
          ctx.go(WIDGET_HREF.logbook!)
        } }],
      }
  }
}

/** The section each card's footer leads to — warmed when the card opens (`prefetchSection`). */
export const WIDGET_HREF: Partial<Record<WidgetId, string>> = { duty: "/fdp", limits: "/fdp", currency: "/currencies", daysOff: "/fdp", briefing: "/briefing", logbook: "/summary" }

/** The navigation every body needs, bound to the app's router and panel. */
export function useWidgetCtx(): WidgetCtx & { prefetchSection: (id: WidgetId) => void } {
  const router = useRouter()
  const { setSelectedId } = useDetailPanel()
  return React.useMemo(
    () => ({
      openFlight: (id) => setSelectedId(id),
      go: (href) => {
        // A Back on the page it leads to: an installed iOS app has none of its own.
        markDeckReturn(href)
        router.push(href)
      },
      // The card's footer link, fetched while the card is read: tapped, the
      // page is already here, so the card fades straight onto it.
      prefetchSection: (id) => {
        const href = WIDGET_HREF[id]
        if (href) router.prefetch(href)
      },
    }),
    [router, setSelectedId],
  )
}

/** A row of the duty card's table. */
interface DutyRow {
  label: string
  value: string
  /** A smaller line under the value (the rest's minimum, the day). */
  sub?: string
  tone?: "fail" | "caution"
  /** The face's figure this row's value is — it flies there from the tile. */
  morph?: string
  /** Several values on one row, each under a small helper ("Plan", "Max") —
   *  the card draws these; `value` / `sub` say the same for a plain row. */
  pairs?: { helper: string; value: string; morph?: string; at?: number | null }[]
  /** The instant the value is — a tap takes the timeline there. */
  at?: number | null
  /** Said in the card only — context, not a glance (the last duty: the owner,
   *  round 51: "show last duty in expanded. Not that important in widget"). */
  cardOnly?: boolean
}

const MIN_MS = 60_000

/**
 * The duty card's rows, in the order the day RUNS (the owner, Nov 2026: "2
 * columns, left are headers, right are values. In chronological order"):
 * the duty rested from, the rest before the report (FORECAST to it, not as of
 * now), the report, the FDP, then IN — scheduled and the latest the maximum
 * allows, on one row — and where the duty is actually heading, the ESTIMATED
 * IN, from what the logbook recorded and the sources say now. The face's
 * three figures are rows here, and fly into them.
 */
export function dutyRows(brief: FlightBrief): DutyRow[] {
  const { status, duty, clock, day } = brief
  const { phase, active, next, lastDuty, rest } = status.duty
  const span = (min: number) => formatDutyClock(Math.max(0, Math.round(min)))
  /**
   * The duty's start, its FDP and its IN — each against its maximum, side by
   * side under small helpers ("Plan", "Max"), the numbers the tile's figures
   * are (`dutyCore`), which fly into them — then, while the duty is still to
   * finish, the ESTIMATED IN against the latest. The commander's discretion
   * is the FDP page's (the owner: too much room and attention for every day).
   */
  const coreRows = (c: DutyCore, extra: DutyRow[] = []): DutyRow[] => {
    const over = c.maxMin > 0 ? overTone(brief, c.fdpMin - c.maxMin) : undefined
    const est = c.inHelper === "Sch" && !brief.duty.unlogged ? estimateRow(brief, c.schedInMs, c.latestMs) : null
    return [
      // What the missing IN is to be judged by: it may be on another device, or nowhere.
      ...(duty.unheardMs !== null ? [{ label: "Last Synced", value: clock(duty.unheardMs), sub: day(duty.unheardMs), cardOnly: true }] : []),
      { label: "Report", value: clock(c.startMs), sub: reportLocal(brief, c.startMs) ?? day(c.startMs), morph: "duty-start", at: c.startMs },
      {
        label: "FDP",
        value: `${formatDutyClock(c.fdpMin)}${c.maxMin > 0 ? ` / ${formatDutyClock(c.maxMin)}` : ""}`,
        tone: over,
        // An FDP is taken to where it ENDS: the plan's last on-blocks, the maximum's latest.
        pairs: [
          { helper: c.fdpHelper, value: formatDutyClock(c.fdpMin), morph: "duty-fdp", at: c.inMs },
          ...(c.maxMin > 0 ? [{ helper: "Max", value: formatDutyClock(c.maxMin), morph: "duty-fdp-max", at: c.latestMs }] : []),
        ],
      },
      ...extra,
      ...discretionRow(brief, c),
      {
        label: "IN",
        value: clock(c.inMs),
        tone: over,
        pairs: [
          { helper: c.inHelper, value: clock(c.inMs), morph: "duty-in", at: c.inMs },
          ...(c.latestMs !== null ? [{ helper: "Max", value: clock(c.latestMs), morph: "duty-in-max", at: c.latestMs }] : []),
        ],
      },
      ...(est ? [est] : []),
      ...restAfterRow(),
    ]
  }
  /**
   * On duty, or late for it: what its last IN leaves of the rest before the
   * NEXT duty, and the IN that keeps it legal — the other "latest IN" a crew
   * running late asks about. Left out where the next duty is days away.
   */
  const restAfterRow = (): DutyRow[] => {
    const a = duty.restAfter
    if (!a || a.next.startMs - a.rest.signOffMs > 48 * 60 * MIN_MS) return []
    const { rest: r, next: n } = a
    const live = duty.estimate?.kind !== "scheduled"
    const tight = live && r.status === "tight"
    // Just flown (behind the default), it is what comes next.
    if (duty.index === 0 && !duty.current && r.compliant !== false && !tight) return []
    const min = r.minimumMinutes === undefined ? formatDutyClock(r.requiredMinutes ?? 0) : restMinimumText({ requiredMinutes: r.requiredMinutes ?? 0, minimumMinutes: r.minimumMinutes, withNight: r.withNight ?? false })
    return [
      {
        label: "Rest After",
        value: formatRestSpan(r.minutes),
        sub:
          r.compliant === false && r.minimumEndMs !== null
            ? `Min ${min} · ${dutyName(n)} legal from ${clock(r.minimumEndMs)}`
            : `Min ${min} · ${dutyName(n)} at ${clock(n.startMs)}`,
        tone: r.compliant === false && !r.reduced ? "fail" : r.compliant === false || tight ? "caution" : undefined,
        at: n.startMs,
      },
      ...(a.latestInMs !== null && (r.compliant === false || tight)
        ? [{ label: "IN for Legal Rest", value: clock(a.latestInMs), sub: "Latest", at: a.latestInMs }]
        : []),
    ]
  }
  const reduced = discretionOf(duty.legs)?.rest
  const restRow = (r: { restMinutes: number; requiredRestMinutes: number; compliant: boolean }): DutyRow => {
    const covered = isCovered(reduced, r.requiredRestMinutes - r.restMinutes, "rest")
    return {
      label: "Rest",
      value: formatRestSpan(r.restMinutes),
      sub: `Min ${formatDutyClock(r.requiredRestMinutes)}${covered ? " · on discretion" : ""}`,
      tone: r.compliant ? undefined : covered ? "caution" : "fail",
    }
  }
  const last: DutyRow[] = lastDuty
    ? [{ label: "Last Duty", value: lastDuty.route?.split("-").map((c) => brief.code(c)).join("–") || formatDutyClock(lastDuty.elapsedMinutes), sub: `Released ${clock(lastDuty.debriefMs)} · ${day(lastDuty.debriefMs)}`, cardOnly: true, at: lastDuty.debriefMs }]
    : []

  /* A STANDBY: its window, what it counts toward the limits (para 6(7):
     20% of a home standby), and its cap (para 6(2)(a): 18 hours). */
  if (duty.standby) {
    const sb = duty.standby
    const dp = duty.period
    const len = Math.round((sb.endMs - sb.startMs) / MIN_MS)
    const r = dp?.restBefore ?? null
    if (sb.sessions) {
      // What the training record says of each session, off its logbook entry.
      const named = sb.sessions.length > 1
      const sessions = sb.sessions.flatMap((s): DutyRow[] => {
        const code = s.simSessionCode || s.aircraftType || "Simulator"
        const at = /(?:^|— )@ ([^—]+)/.exec(s.remarks ?? "")?.[1]?.trim()
        return [
          { label: named ? code : "Session", value: named ? `${clock(utcInstant(s.date, s.outTime) ?? sb.startMs)}` : code, sub: at },
          ...(s.picName && s.picName !== "Self" ? [{ label: "Instructor", value: s.picName }] : []),
        ]
      })
      return [
        ...(sb.current ? [] : last),
        ...(!sb.current && r ? [restRow(r)] : []),
        { label: "Start", value: clock(sb.startMs), sub: homeLocal(brief, sb.startMs) ?? day(sb.startMs), morph: "duty-from", at: sb.startMs },
        { label: "Length", value: span(len) },
        { label: "End", value: clock(sb.endMs), sub: homeLocal(brief, sb.endMs) ?? day(sb.endMs), morph: "duty-until", at: sb.endMs },
        ...sessions,
        // A ground duty: what it was, and that it counts whole — the figures above say only when.
        ...(sb.about ? [{ label: "Duty", value: sb.about }, { label: "Counts Toward Limits", value: span(len), sub: "In full · not an FDP" }] : []),
      ]
    }
    const counted = dp?.countedDutyMinutes ?? (dp?.standbyKind === "airport" ? 0 : Math.round(len * 0.2))
    return [
      ...(sb.current ? [] : last),
      ...(!sb.current && r ? [restRow(r)] : []),
      { label: "From", value: clock(sb.startMs), sub: homeLocal(brief, sb.startMs) ?? day(sb.startMs), morph: "duty-from", at: sb.startMs },
      sb.current
        ? { label: "Left", value: span((sb.endMs - brief.now) / MIN_MS), sub: "Not called", morph: "duty-left" }
        : { label: "Length", value: span(len), morph: "duty-left" },
      { label: "Until", value: clock(sb.endMs), sub: homeLocal(brief, sb.endMs) ?? day(sb.endMs), morph: "duty-until", at: sb.endMs },
      { label: "Counts Toward Limits", value: span(counted), sub: dp?.standbyKind === "airport" ? "Airport standby · para 6(3)" : "20% of home standby · para 6(7)" },
      { label: "Standby Cap", value: "18:00", sub: "Para 6(2)(a)" },
    ]
  }

  const core = dutyCore(brief)

  /* A later duty, or one already flown, chosen on the timeline. */
  if (duty.index !== 0 && duty.period) {
    if (!core) return []
    const r = duty.period.restBefore
    return [...(r ? [restRow(r)] : []), ...coreRows(core)]
  }

  /* On duty: the FDP left, then the IN. */
  if (phase === "on_duty" && active) {
    if (!core) return []
    const left = active.maxFdpMinutes - active.fdpElapsedMinutes
    // What is LEFT is the state line's ("8:45 FDP left", over the table) —
    // a row saying it again was the card repeating itself (Dec 2026). Only
    // an exceeded FDP keeps its row, in red.
    return coreRows(
      core,
      active.exceeded && !active.extended && !brief.duty.unlogged ? [{ label: "FDP Over", value: span(Math.abs(left)), sub: `${formatDutyClock(active.fdpElapsedMinutes)} so far`, tone: "fail" }] : [],
    )
  }

  /* Off duty, the next duty ahead: its rest worked back from its report. */
  if (next && next.restRequiredMinutes > 0) {
    const short = next.legalAtReport === false && !next.restReduced
    return [
      ...last,
      {
        // The WHOLE rest to the report — named so, since the FDP page shows
        // the rest so far at its pointer (design audit, Dec 2026).
        label: "Rest Before Report",
        value: formatRestSpan(next.restAvailableMinutes),
        sub: `Min ${next.restMinimum || formatDutyClock(next.restRequiredMinutes)}`,
        tone: short ? "fail" : undefined,
      },
      ...(core ? coreRows(core) : [{ label: "Report", value: clock(next.reportMs), sub: day(next.reportMs), morph: "duty-start", at: next.reportMs }]),
    ]
  }

  /* Off duty, nothing ahead: the rest so far, and when it is legal. */
  if (rest) {
    const legal = Date.parse(rest.legalAtUtc)
    return [
      ...last,
      { label: "Rest", value: formatRestSpan(rest.elapsedMinutes), sub: "So far", morph: "duty-rest" },
      ...(rest.isLegalNow || !Number.isFinite(legal) ? [] : [{ label: "Legal From", value: clock(legal), morph: "duty-legal", at: legal }]),
    ]
  }
  return last
}

/**
 * The ESTIMATED IN row: the duty's last on-blocks as the logbook and the
 * sources have it now — how late against the schedule, and how much of the
 * maximum is left after it. Red past the latest IN, amber within the hour.
 */
export function estimateRow(brief: FlightBrief, schedInMs: number, latestMs: number | null): DutyRow | null {
  const e = brief.duty.estimate
  // Only the schedule, nothing heard from a source: the IN row already says
  // it — a row reading "As scheduled" was clutter (the owner, Dec 2026).
  if (!e || (e.kind === "scheduled" && !brief.duty.lookups)) return null
  const late = e.delayMin ?? Math.round((e.ms - schedInMs) / MIN_MS)
  const room = latestMs === null ? null : Math.round((latestMs - e.ms) / MIN_MS)
  const delay =
    e.kind === "actual" ? "On blocks" : late >= 5 ? `${formatDutyClock(late)} late` : late <= -5 ? `${formatDutyClock(-late)} early` : "On time"
  // Nothing asked of the sources yet (more than 18h out): it is the schedule.
  // Off blocks past every estimate with nothing heard: held at now, and said so.
  const basis = e.overdue ? "Not down yet" : e.kind === "scheduled" && !brief.duty.lookups ? "As scheduled" : delay
  // On time with the hour to spare: the IN row's schedule IS the estimate,
  // and its Max says the room — a row repeating both was clutter (Dec 2026).
  if (e.kind !== "actual" && Math.abs(late) < 5 && (room === null || room >= 60)) return null
  const margin = room === null ? null : room < 0 ? `${formatDutyClock(-room)} past latest` : `${formatDutyClock(room)} to latest`
  return {
    label: e.kind === "actual" ? "Actual IN" : "Estimated IN",
    value: brief.clock(e.ms),
    at: e.ms,
    sub: [basis, margin].filter(Boolean).join(" · "),
    tone: room === null ? undefined : room < 0 ? overTone(brief, -room) : room < 60 ? "caution" : undefined,
  }
}

/**
 * The duty card's body: `dutyRows` as a two-column table — what it is on the
 * left, its value on the right, read top to bottom as the day runs.
 */
function DutyBody({ brief, openFlight }: { brief: FlightBrief; openFlight?: (id: string) => void }) {
  const rows = dutyRows(brief)
  const at = useDeckPointerMinute()
  // The duty as a picture over its table: the allowance, the planned FDP,
  // its legs and the pointer (`FdpBar`, as a tall tile draws it).
  return (
    <>
    <FdpBar brief={brief} at={at} className="mb-2 mt-1" axis />
    <CardTable
      rows={rows.map((r) =>
        r.pairs
          ? {
              label: r.label,
              tone: r.tone,
              value: (
                <span className="inline-flex items-baseline gap-3">
                  {r.pairs.map((p) => (
                    <span key={p.helper} className="inline-flex items-baseline gap-1">
                      <span className="text-[11px] font-normal text-muted-foreground">{p.helper}</span>
                      <TimeTap at={p.at} label={`${r.label} ${p.helper}`}>
                        <span suppressHydrationWarning data-morph={p.morph}>
                          {p.value}
                        </span>
                      </TimeTap>
                    </span>
                  ))}
                </span>
              ),
            }
          : { label: r.label, value: r.value, sub: r.sub, tone: r.tone, morph: r.morph, at: r.at },
      )}
    />
    {openFlight && <DiscretionAsk brief={brief} openFlight={openFlight} />}
    </>
  )
}

/** How far the chosen duty is, or is now expected to run, past its maximum: minutes, 0 inside it. */
function minutesOver(brief: FlightBrief): number {
  const c = dutyCore(brief)
  if (!c || c.maxMin <= 0 || c.latestMs === null || brief.duty.index > 0) return 0
  if (!brief.duty.current) return brief.duty.index < 0 ? Math.max(0, c.fdpMin - c.maxMin) : 0
  if (brief.duty.unlogged) return 0
  const active = brief.status.duty.active
  const est = brief.duty.estimate
  return Math.max(0, (active?.fdpElapsedMinutes ?? 0) - c.maxMin, est && est.kind !== "scheduled" ? Math.round((est.ms - c.latestMs) / MIN_MS) : 0)
}

/** The commander's discretion, once recorded: how much of the 3 hours this FDP takes, and why. */
function discretionRow(brief: FlightBrief, c: DutyCore): DutyRow[] {
  const note = discretionOf(brief.duty.legs)?.fdp
  if (!note || c.maxMin <= 0) return []
  const over = minutesOver(brief)
  const cap = formatDutyClock(DISCRETION_CAP.fdp)
  return [
    {
      label: "Discretion",
      value: over > 0 ? `${formatDutyClock(over)} of ${cap}` : `Up to ${cap}`,
      sub: note.reason,
      tone: over > 0 && !isCovered(note, over, "fdp") ? "fail" : "caution",
      cardOnly: true,
    },
  ]
}

/** Past the maximum, or about to be: the commander may have extended it — asked here, where it is seen. */
function DiscretionAsk({ brief, openFlight }: { brief: FlightBrief; openFlight: (id: string) => void }) {
  const over = minutesOver(brief)
  const legs = brief.duty.legs
  const recorded = !!discretionOf(legs)?.fdp
  const holder = recorded || over > 0 ? discretionHolder(legs, "fdp") : null
  if (!holder) return null
  return (
    <LegQuestion
      ask="Commander’s discretion"
      action={recorded ? "Change" : "Record"}
      label={recorded ? "Change the commander’s discretion recorded" : "Record the commander’s discretion"}
      onClick={() => openFlight(extendKey(holder.id))}
    />
  )
}

/**
 * The flight & crew card: the duty on its day, a leg a page — the leg's own
 * table — its Open and the dots under it (`FlightCardLegs`); then the crew,
 * flight and cabin. The duty's table is the Duty & FDP card's.
 */
function FlightBody({ brief, ctx }: { brief: FlightBrief; ctx: WidgetCtx }) {
  return (
    <div>
      <FlightCardLegs brief={brief} openFlight={ctx.openFlight} />
      {brief.crew.length > 0 && (
        <div className="mt-2 border-t border-border/70 pt-1">
          <CrewBody brief={brief} go={ctx.go} />
        </div>
      )}
    </div>
  )
}

/**
 * Who — the flight crew, then the cabin under a caption of its own — a LINE
 * each in one column (the owner, Dec 2026: "like previous - each a line one
 * column will do"; the grid of two cut the names): the whole name with the
 * seat right after it (the owner, 22 Dec 2026: "crew role to be inline with
 * name, after name"), and at the right how often flown together and when
 * last. No initials badge: two letters "doesn't correlate to anyone" (the
 * owner). A tap opens their card.
 */
function CrewBody({ brief, go }: { brief: FlightBrief; go: (href: string) => void }) {
  const pilots = brief.crew.filter((m) => !m.cabin)
  const cabin = brief.crew.filter((m) => m.cabin)
  const line = (m: (typeof brief.crew)[number]) => {
    const Box = m.personId ? "button" : "div"
    return (
      <Box
        key={m.personId ?? `${m.cabin ? "cabin" : "crew"}:${m.name}`}
        {...(m.personId ? { type: "button" as const, onClick: () => go(`/crew?selected=${m.personId}`) } : {})}
        className={cn("flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-lg py-1.5 text-left", m.personId && "-mx-1 w-[calc(100%+0.5rem)] px-1 transition-colors")}
      >
        {/* The tile's name, seat and history fly into these (shared morph). */}
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5 leading-tight">
          <span className="min-w-0 truncate text-[14px] font-medium text-foreground" data-morph={`crew-name-${crewKey(m)}`}>
            {m.name}
          </span>
          <span className="shrink-0 text-[12px] text-muted-foreground" data-morph={`crew-role-${crewKey(m)}`}>
            {crewRole(m.role, brief.authority)}
          </span>
        </span>
        <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground" suppressHydrationWarning data-morph={`crew-last-${crewKey(m)}`}>
          {m.last ? `${m.count}× · ${shortDay(shownDay(m.last, brief.display?.useZuluTime ?? true))}` : "New"}
        </span>
        {m.personId && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />}
      </Box>
    )
  }
  // A wide card has the pilots and the cabin side by side.
  return (
    <div className={cn(cabin.length > 0 && "gap-x-10 @[44rem]/card:grid @[44rem]/card:grid-cols-[2fr_3fr]")}>
      <div>
        {pilots.map(line)}
        <UnsignedAsk brief={brief} />
      </div>
      {cabin.length > 0 && (
        <div className="@[44rem]/card:border-l @[44rem]/card:border-border/60 @[44rem]/card:pl-5">
          <p className="mt-1.5 border-t border-border/70 pt-2 text-[12px] font-medium text-muted-foreground @[44rem]/card:border-t-0">Cabin</p>
          <div className="[column-gap:2rem] [columns:17rem_2] [&>*]:break-inside-avoid">{cabin.map(line)}</div>
        </div>
      )}
    </div>
  )
}

// The signing screen is fetched when it is first asked for.
const SignSet = React.lazy(() => import("@/components/experience/sign-set").then((m) => ({ default: m.SignSet })))

/** A duty this near is one where its captain is at hand. */
const AT_HAND_MS = 24 * 3600_000

/**
 * The captain on this duty has not signed sectors flown under their
 * supervision: asked for here, while they are in the next seat (24 Dec 2026:
 * 137 of the owner's were unsigned, and the list was a page nobody opens on
 * the day). Only around the duty itself, never on one days away.
 */
function UnsignedAsk({ brief }: { brief: FlightBrief }) {
  const { flights } = useFlights()
  const [signing, setSigning] = React.useState<UnsignedGroup | null>(null)
  const captain = brief.crew.find((m) => !m.cabin && m.role === "PIC")
  const near = brief.duty.current || (brief.duty.atMs !== null && Math.abs(brief.duty.atMs - brief.now) < AT_HAND_MS)
  const group = React.useMemo(
    () => (near && captain ? unsignedWith(flights, { personId: captain.personId, name: captain.name }) : null),
    [near, captain, flights],
  )
  if (!group && !signing) return null
  const n = group?.flights.length ?? 0
  return (
    <>
      {group && (
        <LegQuestion
          ask={`${n === 1 ? (group.flights[0].flightNumber || "1 sector") : `${n} sectors`} not signed yet`}
          action="Sign"
          label={`${group.picName} to sign ${n === 1 ? "one sector" : `${n} sectors`}`}
          onClick={() => setSigning(group)}
        />
      )}
      {signing && (
        <React.Suspense fallback={null}>
          <SignSet key={signing.flights[0].id} group={signing} name={categoryLabel(timeCategory("picusTime"), brief.authority).label} onClose={() => setSigning(null)} />
        </React.Suspense>
      )}
    </>
  )
}

/**
 * The Currencies page, brought to the card: 90-day recency first (it is the
 * one that usually binds — both halves and the day it lapses), sectors not
 * logged, then every document as the page groups them — what needs
 * attention, then what is current, soonest first. ONE line each: the name,
 * the expiry date, the days left, and a flag after it only when there is one
 * (the owner: no gutter of empty icons, and a shorter card). A tap selects it
 * on the dots, a second deselects; the Currencies page is the footer's link.
 */
function CurrencyBody({ brief, openFlight, go }: { brief: FlightBrief; openFlight: (id: string) => void; go: (href: string) => void }) {
  const logbook = brief.status.legality.requirements.filter((r) => r.group === "currency" && !r.id.startsWith("doc-"))
  const { attention, current } = brief.currency
  // Six months ahead as dots, every expiry ink — a tap on a dot or a row
  // SELECTS its currency (the one dot in colour, the days up to it lit in
  // turn), a second tap deselects. The Currencies page is the footer's.
  const [chosen, setSelected] = React.useState<string | null>(null)
  // Closing, nothing is selected: the morph then copies a calendar at rest.
  const selected = React.useContext(SheetClosingContext) ? null : chosen
  const toggle = (key: string) => setSelected((s) => (s === key ? null : key))
  // The day the dots start: a later duty's, as the rows are forecast to it.
  const today = brief.currencyDay
  const dated = React.useMemo(() => {
    const layout = dotLayout(today, "6m")
    return currenciesBySoonest(currencyRows(brief)).filter((r) => r.ymd !== null && dotAt(layout, r.ymd) !== null)
  }, [brief, today])
  if (logbook.length === 0 && attention.length === 0 && current.length === 0) return null
  const tone = (state: Requirement["state"]) => (state === "ok" ? "text-foreground" : REQ_TONE[state].icon)
  const row = (key: string, name: string, sub: string, figure: string, state: Requirement["state"]) => {
    const isSel = selected === key
    return (
      <button
        key={key}
        type="button"
        aria-pressed={isSel}
        onClick={() => toggle(key)}
        className={cn(
          "-mx-1 flex w-[calc(100%+0.5rem)] items-baseline gap-1.5 rounded-md px-1 py-1.5 text-left transition-[opacity,background-color]",
          isSel && "bg-muted",
          selected !== null && !isSel && "opacity-35",
        )}
      >
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-foreground" data-morph={`cur-name-${key}`}>
          {name}
        </span>
        <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground max-[350px]:max-w-[6.5rem]" suppressHydrationWarning>{sub}</span>
        <span className={cn("w-11 shrink-0 text-right text-[13px] font-semibold tabular-nums", tone(state))}>
          <span data-morph={`cur-fig-${key}`}>{figure}</span>
        </span>
      </button>
    )
  }
  const recencyRows = currencyRows(brief).filter((r) => !r.key.startsWith("doc-"))
  const forecast = brief.currencyAsOfMs !== brief.now
  // A wide card has the six months beside what falls in them.
  return (
    <div className="gap-x-10 @[44rem]/card:grid @[44rem]/card:grid-cols-2">
      <div>
      {/* The day every figure is read on — ALWAYS said, today too, so
          scrolling the timeline to another day changes the words, not the
          card's height (the owner, Dec 2026: the line appearing pushed the
          content down). */}
      <p className="mb-1.5 text-xs text-muted-foreground" suppressHydrationWarning>
        As at {forecast ? formatDay(today) : `today, ${formatDay(today, { weekday: false })}`}
      </p>
      {dated.length > 0 && (
        <div data-morph="cur-dots">
        <CurrencyDots
          today={today}
          ahead="6m"
          marks={dated.map((r) => ({ key: r.key, name: r.name, state: r.state, ymd: r.ymd! }))}
          closest={dated[0]?.key ?? null}
          selected={selected}
          onSelect={setSelected}
          className="mb-2"
        />
        </div>
      )}
      </div>
      <div>
      {logbook.map((r) => {
        const shown = recencyRows.find((x) => x.key === r.id)
        if (r.id === "unlogged") return <UnloggedRow key={r.id} r={r} openFlight={openFlight} go={go} />
        // Recency: both halves, and when it lapses.
        const sub =
          (r.detail ?? [])
            .filter((d) => d.label !== "Status")
            .map((d) =>
              r.id === "recency"
                ? d.label === "Lapses"
                  ? // The day of the week cut the name to "Re…" on a 360px phone.
                    d.value.replace(/^\w{3}, /, "")
                  : `${d.label === "Takeoffs" ? "T/O" : "LDG"} ${d.value.split(" / ")[0]}`
                : d.value,
            )
            .join(" · ") || ""
        return row(r.id, shown?.name ?? r.label, sub, shown ? shown.figure.split(" · ")[0] : r.value, shown?.state ?? r.state)
      })}
      {[...attention, ...current].map((l, i) =>
        <div key={l.id} className={cn(i === 0 && logbook.length > 0 && "mt-1 border-t border-border/70 pt-1")}>
          {row(
            `doc-${l.id}`,
            l.name,
            // With its year: a licence valid to 2030 is not "1 Jun".
            l.lapsesBeforeDuty ? "before duty" : l.lapsesInDuty ? "in duty" : formatDay(l.expiryDate, { weekday: false }),
            l.figure,
            l.state,
          )}
        </div>,
      )}
      </div>
    </div>
  )
}

/**
 * Past sectors with no times, in the currency card: how many, the first of
 * them, and a tap opens it — or the logbook's list of them, for several. It has no day on the dots to select, and
 * every flight number in a row left its own name as "N.".
 */
function UnloggedRow({ r, openFlight, go }: { r: Requirement; openFlight: (id: string) => void; go: (href: string) => void }) {
  const named = r.detail ?? []
  const count = Number.parseInt(r.value, 10)
  const one = named.length === 1
  const id = new URLSearchParams(r.href.split("?")[1]).get("selected")
  return (
    <button
      type="button"
      onClick={() => (one ? id && openFlight(id) : go(`/logbook?q=${encodeURIComponent("not logged")}`))}
      className="-mx-1 flex w-[calc(100%+0.5rem)] items-center gap-2 rounded-md px-1 py-1 text-left"
    >
      <span className="shrink-0 text-[14px] font-medium text-foreground" data-morph="cur-name-unlogged">
        {r.label}
      </span>
      <span className="min-w-0 flex-1 truncate text-right text-xs tabular-nums text-muted-foreground">
        {one ? `${named[0].value} · ${named[0].label}` : `from ${named[0]?.value} · ${named[0]?.label}`}
      </span>
      <span className="shrink-0 text-[13px] font-semibold tabular-nums text-status-warning">{one ? "Open" : count}</span>
      <ChevronRight className="-ml-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
/** A date on the card's axis (UTC, as the windows are): "16 Nov" weekly, "Apr" quarterly — "Jan 27" at a year's turn. */
function tickLabelOf(days: number) {
  return (t: number) => {
    const d = new Date(t)
    if (days <= 60) return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
    return d.getUTCMonth() === 0 ? `Jan ${String(d.getUTCFullYear()).slice(2)}` : MONTHS[d.getUTCMonth()]
  }
}

/**
 * The limits card — ONE story, read top to bottom (the owner, Dec 2026: the
 * card was "too cluttered to digest": a hero, a readout, a four-up grid, the
 * chart, tabs, a second chart and two rows said the same few figures several
 * times). It is the tile, made larger, and then what the tile has no room for:
 *
 * | | |
 * |---|---|
 * | the head | the BINDING limit and the instant read on the left; what it has LEFT, large, and its hours used over "/90" on the right — at the pointer, or under a finger on the chart (a scrub; a tap on the head returns it) |
 * | the chart | the combined line (`HeadroomSpark`): the fewest hours left of the four at each instant, the band naming which binds, its dates under it |
 * | the four | each limit on ONE line at the same instant — its name, used over its limit, what is left — in the regulation's order, so a scrub does not reorder them |
 * | the foot | Next Change of the binding limit ("−5:10 +4:50", when) and Tightest Ahead (the fewest hours any limit has left on a rostered day within 60 days) |
 *
 * Every figure that MOVES the hours is signed the one way: "+" adds hours,
 * "−" takes them away. All of it off `limitsAt` and the rolling index — the
 * sums the tile reads.
 */
function LimitsBody({ brief }: { brief: FlightBrief }) {
  const details = brief.limits
  // The figures as the tile reads them, at the timeline's pointer.
  const { rows: atPointer, atMs } = useLimitsAtPointer(brief)
  const readAt = Math.floor((atMs ?? brief.now) / 60_000) * 60_000
  const binding = tightestLimit(atPointer)
  const change = React.useMemo(() => (binding ? nextLimitChange(brief.rolling, binding.id, readAt) : null), [brief.rolling, binding, readAt])
  if (!binding) return <p className="py-1 text-[13px] text-muted-foreground">Nothing logged yet</p>
  const startsMs = brief.rolling.blocks[0]?.startMs ?? null
  const toneClass = (state: LimitAt["state"]) => (state === "fail" ? "text-destructive" : state === "caution" ? "text-status-warning" : "text-foreground")
  const NONE = "—"
  const SHORT = new Map(LIMIT_WINDOWS.map((w) => [w.id, w.short]))
  // The closest ANY limit comes ahead, in HOURS left (the owner: not by share).
  const ahead = details
    .filter((x) => x.tightestAhead && x.limitMinutes > 0)
    .map((x) => ({ x, share: 1 - x.tightestAhead!.leftMinutes / x.limitMinutes }))
    .sort((p, q) => p.x.tightestAhead!.leftMinutes - q.x.tightestAhead!.leftMinutes)[0]
  const tight = ahead?.x.tightestAhead ?? null
  const tightTone = tight && ahead ? (tight.leftMinutes <= 0 ? "fail" : ahead.share >= LIMIT_CAUTION_SHARE ? "caution" : undefined) : undefined
  const breach = limitsOf(brief).some((r) => r.detail?.some((x) => x.label === "Forecast"))
  const when = (t: number | null) => {
    const ms = t ?? atMs
    return ms === null ? "Now" : `${brief.day(ms).replace(/^\w+,?\s*/, "")} ${brief.clock(ms)}`
  }
  const foot: CardRow[] = [
    change
      ? { label: "Next Change", value: <ChangeFigures change={change} className="inline-flex gap-x-1.5 font-semibold" />, sub: changeDay(change, brief.now), morph: `lim-change-${binding.id}` }
      : { label: "Next Change", value: NONE },
    tight && ahead
      ? { label: "Tightest Ahead", value: leftText(tight.leftMinutes), sub: `${SHORT.get(ahead.x.id)} · ${shortDay(tight.date)}`, tone: tightTone }
      : { label: "Tightest Ahead", value: NONE },
    // A logbook younger than the year: what was flown before it is not in the figures.
    ...(startsMs !== null && startsMs > readAt - 365 * 86_400_000
      ? [{ label: "Counted From", value: formatDayAt(startsMs, "UTC", { weekday: false }), sub: "Logbook starts" }]
      : []),
  ]
  return (
    <div>
      <HeadroomSpark
        index={brief.rolling}
        atMs={readAt}
        nowMs={brief.now}
        height={96}
        wide
        morph="lim-headroom"
        ticks={(from, to) => limitTicks("duty-28", from, to)}
        tickLabel={tickLabelOf(28)}
        // The head: the binding limit, at the pointer or under a finger.
        readout={(t) => {
          const b = t === null ? binding : tightestLimit(limitsAt(brief.rolling, t))
          if (!b) return null
          const pinned = t === null
          return (
            <span className="flex items-start justify-between gap-3">
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[15px] font-semibold" data-morph={pinned ? `lim-name-${b.id}` : undefined}>
                  {b.short}
                </span>
                <span className="block text-[11px] text-muted-foreground tabular-nums" suppressHydrationWarning>
                  {when(t)}
                </span>
              </span>
              <span className="shrink-0 text-right leading-tight tabular-nums">
                <span className={cn("block text-[17px] font-semibold", toneClass(b.remainingMinutes <= 0 ? "fail" : b.state))} data-morph={pinned ? `lim-left-${b.id}` : undefined}>
                  {leftText(b.remainingMinutes)}
                </span>
                <span className="block text-[11px] text-muted-foreground" data-morph={pinned ? `lim-used-${b.id}` : undefined}>
                  {limitSpan(b.usedMinutes)}/{Math.round(b.limitMinutes / 60)}
                </span>
              </span>
            </span>
          )
        }}
        // The four at the same instant, one line each.
        below={(t) => {
          const all = t === null ? atPointer : limitsAt(brief.rolling, t)
          const b = t === null ? binding : tightestLimit(all)
          return (
            <span className="mt-2 block border-t border-border/70 @[44rem]/card:mt-0 @[44rem]/card:border-t-0">
              {all.map((r) => (
                <span key={r.id} className="flex items-baseline gap-2 border-b border-border/70 py-1.5 text-[13px] tabular-nums last:border-b-0">
                  <span className={cn("min-w-0 flex-1 truncate", r.id === b?.id ? "font-semibold text-foreground" : "text-muted-foreground")}>{r.short}</span>
                  <span className="shrink-0 text-[12px] text-muted-foreground">
                    {limitSpan(r.usedMinutes)}/{Math.round(r.limitMinutes / 60)}
                  </span>
                  <span className={cn("w-[5.5rem] shrink-0 text-right font-semibold", toneClass(r.remainingMinutes <= 0 ? "fail" : r.state))}>
                    {r.remainingMinutes < 0 ? `${limitSpan(-r.remainingMinutes)} over` : `${limitSpan(r.remainingMinutes)} left`}
                  </span>
                </span>
              ))}
              <span className="mt-1 block border-t border-border/70">
                <CardTable rows={foot} inlineSub />
              </span>
            </span>
          )
        }}
      />
      {/* Only when the row above has not already said it, in red ("6:30 over"). */}
      {breach && !(tight && tight.leftMinutes <= 0) && <p className="mt-1.5 border-t border-border/70 pt-1.5 text-[13px] font-semibold text-destructive">Breach ahead on the roster</p>}
    </div>
  )
}
