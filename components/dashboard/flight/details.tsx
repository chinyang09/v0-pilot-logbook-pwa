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

import * as React from "react"
import { markDeckReturn } from "@/hooks/use-deck-return"
import { useRouter } from "next/navigation"
import { RefreshCw } from "lucide-react"
import { weatherStatus } from "./weather"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { dutyWindow, formatDutyClock, formatRestSpan } from "@/lib/utils/dashboard/duty-status"
import { circadianWords, dutyCore, type DutyCore } from "./duty-clock"
import type { Requirement } from "@/lib/utils/dashboard/legality"
import { cn } from "@/lib/utils"
import { formatDay } from "@/lib/utils/date"
import { REQ_TONE } from "./instruments"
import { fdpMinutesOf } from "@/lib/utils/roster/fdp-calculator"
import { SegmentedTabs } from "@/components/ui/segmented-tabs"
import { LIMIT_WINDOWS, type LimitId } from "@/lib/utils/dashboard/limit-detail"
import { LIMIT_CAUTION_SHARE, limitTicks, limitsAt, nextLimitChange, tightestLimit, type LimitAt } from "@/lib/utils/dashboard/deck-timeline"
import { LimitSpark } from "./limit-spark"
import { HeadroomSpark } from "./headroom-spark"
import { BriefingBody, DaysOffBody, LogbookBody, SunBody } from "./extra-widgets"
import { CardTable, FlightCardDots, FlightCardLegs, type CardRow, crewKey, crewRole, currenciesBySoonest, currencyRows, legNow, limitsOf, leftText, limitSpan, useLimitsAtPointer, ChangeFigures, changeDay, shortDay, shortName } from "./faces"
import { CurrencyDots } from "./currency-dots"
import { dotAt, dotLayout } from "@/lib/utils/dashboard/currency-dots"
import { AirportBody } from "./airport-tile"
import type { FlightBrief } from "./model"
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

/** What each tile answers — the Add Widget menu's line under its name. */
export const WIDGET_HINT: Record<WidgetId, string> = {
  flight: "The legs, gates, aeroplane and crew",
  duty: "Rest, report and the FDP against its maximum",
  airport: "Runways in use, weather and the TAF",
  currency: "Documents and recency, for the duty",
  limits: "The four rolling limits at the timeline",
  sun: "Take-offs and landings by day or night",
  daysOff: "The run since the last day off · para 5",
  briefing: "Each leg's OFP: cruise, fuel, alternate",
  logbook: "The month's block, sectors and gaps",
}

/* ── Building blocks ─────────────────────────────────────────────────────── */

/** A row a tap opens — one line, its figure on the right. */
function TapRow({
  onClick,
  lead,
  title,
  sub,
  right,
}: {
  onClick?: () => void
  lead?: React.ReactNode
  title: React.ReactNode
  sub?: React.ReactNode
  right?: React.ReactNode
}) {
  const Box = onClick ? "button" : "div"
  return (
    <Box
      {...(onClick ? { type: "button" as const, onClick } : {})}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg py-1.5 text-left",
        onClick && "-mx-1.5 px-1.5 transition-colors active:bg-muted/60",
      )}
    >
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-foreground">{title}</span>
        {sub && <span className="block truncate text-xs text-muted-foreground" suppressHydrationWarning>{sub}</span>}
      </span>
      {right && <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground" suppressHydrationWarning>{right}</span>}
    </Box>
  )
}

/** "WL" — a crew member's initials, the avatar a contacts list draws. */
function Initials({ name, morph }: { name: string; morph?: string }) {
  const parts = shortName(name).split(/\s+/).filter(Boolean)
  const text = ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase()
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-foreground" data-morph={morph}>
      {text || "?"}
    </span>
  )
}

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
  switch (id) {
    case "duty":
      // The duty clock's face over its table: rest, report, FDP / max, IN, the estimate.
      return { header: "face", body: dutyRows(brief).length ? <DutyBody brief={brief} /> : null, actions: [fdp] }
    case "flight": {
      // The flight card is the legs and the crew; the FDP is the duty card's
      // (the owner, Dec 2026: "flight card no longer deals with FDP").
      if (brief.duty.atMs === null || brief.duty.standby) return { header: "label", body: null, actions: [] }
      const legs = brief.duty.legs
      return {
        header: "label",
        body: <FlightBody brief={brief} ctx={ctx} />,
        // The legs' dots at the card's foot, as the tile has them at its own.
        foot: legs.length > 1 ? <FlightCardDots brief={brief} /> : undefined,
        // Each leg opens from its own row; what to DO is ask again, and read
        // the briefing of the leg the tile is on.
        actions: [
          ...(legs.length && brief.duty.lookups
            ? [
                {
                  id: "refresh",
                  label: "Check gates and aircraft again",
                  icon: <RefreshCw className={cn("h-3.5 w-3.5", brief.duty.lookupsLoading && "animate-spin")} aria-hidden />,
                  run: brief.duty.refreshLookups,
                  stay: true,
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
                busy: brief.weather.refreshing,
              },
            ]
          : [],
      }
    case "currency":
      return {
        header: "label",
        body: <CurrencyBody brief={brief} />,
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
        actions: [{ id: "sum", label: "Summary", run: () => ctx.go(WIDGET_HREF.logbook!) }],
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
  pairs?: { helper: string; value: string; morph?: string }[]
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
  const rows = dutyRowsOf(brief)
  // What the duty asks of the body (para 4's early start, late finish and
  // window of circadian low) — said on the face, so the card's alone.
  const fatigue = circadianWords(brief, true)
  return rows.length && fatigue.length
    ? [...rows, { label: "Circadian", value: fatigue.join(" · "), sub: "Plan the sleep before it", cardOnly: true }]
    : rows
}

function dutyRowsOf(brief: FlightBrief): DutyRow[] {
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
    const over = c.maxMin > 0 && c.fdpMin > c.maxMin
    const est = c.inHelper === "Sch" ? estimateRow(brief, c.schedInMs, c.latestMs) : null
    return [
      { label: "Duty Start", value: clock(c.startMs), sub: day(c.startMs), morph: "duty-start" },
      {
        label: "FDP",
        value: `${formatDutyClock(c.fdpMin)}${c.maxMin > 0 ? ` / ${formatDutyClock(c.maxMin)}` : ""}`,
        tone: over ? "fail" : undefined,
        pairs: [{ helper: c.fdpHelper, value: formatDutyClock(c.fdpMin), morph: "duty-fdp" }, ...(c.maxMin > 0 ? [{ helper: "Max", value: formatDutyClock(c.maxMin), morph: "duty-fdp-max" }] : [])],
      },
      ...extra,
      {
        label: "IN",
        value: clock(c.inMs),
        tone: over ? "fail" : undefined,
        pairs: [{ helper: c.inHelper, value: clock(c.inMs), morph: "duty-in" }, ...(c.latestMs !== null ? [{ helper: "Max", value: clock(c.latestMs), morph: "duty-in-max" }] : [])],
      },
      ...(est ? [est] : []),
    ]
  }
  const restRow = (r: { restMinutes: number; requiredRestMinutes: number; compliant: boolean }): DutyRow => ({
    label: "Rest",
    value: formatRestSpan(r.restMinutes),
    sub: `Min ${formatDutyClock(r.requiredRestMinutes)}`,
    tone: r.compliant ? undefined : "fail",
  })
  const last: DutyRow[] = lastDuty
    ? [{ label: "Last Duty", value: lastDuty.route || formatDutyClock(lastDuty.elapsedMinutes), sub: `Off ${clock(lastDuty.debriefMs)} · ${day(lastDuty.debriefMs)}`, cardOnly: true }]
    : []

  /* A STANDBY: its window, what it counts toward the limits (para 6(7):
     20% of a home standby), and its cap (para 6(2)(a): 18 hours). */
  if (duty.standby) {
    const sb = duty.standby
    const dp = duty.period
    const len = Math.round((sb.endMs - sb.startMs) / MIN_MS)
    const r = dp?.restBefore ?? null
    const counted = dp?.countedDutyMinutes ?? (dp?.standbyKind === "airport" ? 0 : Math.round(len * 0.2))
    return [
      ...(sb.current ? [] : last),
      ...(!sb.current && r ? [restRow(r)] : []),
      { label: "From", value: clock(sb.startMs), sub: day(sb.startMs), morph: "duty-from" },
      sb.current
        ? { label: "Left", value: span((sb.endMs - brief.now) / MIN_MS), sub: "Not called", morph: "duty-left" }
        : { label: "Length", value: span(len), morph: "duty-left" },
      { label: "Until", value: clock(sb.endMs), sub: day(sb.endMs), morph: "duty-until" },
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
    return coreRows(core, [
      {
        label: active.exceeded ? "FDP Over" : "FDP Left",
        value: span(Math.abs(left)),
        sub: `${formatDutyClock(active.fdpElapsedMinutes)} so far`,
        tone: active.exceeded ? "fail" : undefined,
      },
    ])
  }

  /* Off duty, the next duty ahead: its rest worked back from its report. */
  if (next && next.restRequiredMinutes > 0) {
    const short = next.legalAtReport === false
    return [
      ...last,
      {
        label: "Rest",
        value: formatRestSpan(next.restAvailableMinutes),
        sub: `To report · min ${next.restMinimum || formatDutyClock(next.restRequiredMinutes)}`,
        tone: short ? "fail" : undefined,
      },
      ...(core ? coreRows(core) : [{ label: "Duty Start", value: clock(next.reportMs), sub: day(next.reportMs), morph: "duty-start" }]),
    ]
  }

  /* Off duty, nothing ahead: the rest so far, and when it is legal. */
  if (rest) {
    const legal = Date.parse(rest.legalAtUtc)
    return [
      ...last,
      { label: "Rest", value: formatRestSpan(rest.elapsedMinutes), sub: "So far", morph: "duty-rest" },
      ...(rest.isLegalNow || !Number.isFinite(legal) ? [] : [{ label: "Legal From", value: clock(legal), morph: "duty-legal" }]),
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
  const basis = e.kind === "scheduled" && !brief.duty.lookups ? "As scheduled" : delay
  const margin = room === null ? null : room < 0 ? `${formatDutyClock(-room)} past latest` : `${formatDutyClock(room)} to latest`
  return {
    label: e.kind === "actual" ? "Actual IN" : "Estimated IN",
    value: brief.clock(e.ms),
    sub: [basis, margin].filter(Boolean).join(" · "),
    tone: room === null ? undefined : room < 0 ? "fail" : room < 60 ? "caution" : undefined,
  }
}

/**
 * The duty card's body: `dutyRows` as a two-column table — what it is on the
 * left, its value on the right, read top to bottom as the day runs.
 */
function DutyBody({ brief }: { brief: FlightBrief }) {
  const rows = dutyRows(brief)
  return (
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
                      <span suppressHydrationWarning data-morph={p.morph}>
                        {p.value}
                      </span>
                    </span>
                  ))}
                </span>
              ),
            }
          : { label: r.label, value: r.value, sub: r.sub, tone: r.tone, morph: r.morph },
      )}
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

/** Who, and when last together — a tap opens their card. */
function CrewBody({ brief, go }: { brief: FlightBrief; go: (href: string) => void }) {
  return (
    <div>
      {brief.crew.map((m, i) => (
        <React.Fragment key={m.personId ?? `${m.cabin ? "cabin" : "crew"}:${m.name}`}>
        {/* The cabin, after the flight crew, under a caption of its own. */}
        {m.cabin && !brief.crew[i - 1]?.cabin && (
          <p className="mt-2 border-t border-border/70 pt-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Cabin</p>
        )}
        <TapRow
          key={m.personId ?? m.name}
          onClick={m.personId ? () => go(`/crew?selected=${m.personId}`) : undefined}
          // The tile's initials and name fly into these (shared morph).
          lead={<Initials name={m.name} morph={`crew-ini-${crewKey(m)}`} />}
          title={<span data-morph={`crew-name-${crewKey(m)}`}>{m.name}</span>}
          sub={
            <>
              <span data-morph={`crew-role-${crewKey(m)}`}>{crewRole(m.role, brief.authority)}</span>
              {m.count ? ` · ${m.count} together` : null}
            </>
          }
          right={<span data-morph={`crew-last-${crewKey(m)}`}>{m.last ? shortDay(m.last.date) : "New"}</span>}
        />
        </React.Fragment>
      ))}
    </div>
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
function CurrencyBody({ brief }: { brief: FlightBrief }) {
  const logbook = brief.status.legality.requirements.filter((r) => r.group === "currency" && !r.id.startsWith("doc-"))
  const { attention, current } = brief.currency
  // The year ahead as dots, every expiry ink — a tap on a dot or a row
  // SELECTS its currency (the one dot in colour, the days up to it lit in
  // turn), a second tap deselects. The Currencies page is the footer's.
  const [chosen, setSelected] = React.useState<string | null>(null)
  // Closing, nothing is selected: the morph then copies a calendar at rest.
  const selected = React.useContext(SheetClosingContext) ? null : chosen
  const toggle = (key: string) => setSelected((s) => (s === key ? null : key))
  // The day the dots start: a later duty's, as the rows are forecast to it.
  const today = brief.currencyDay
  const dated = React.useMemo(() => {
    const layout = dotLayout(today, "1y")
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
          "-mx-1 flex w-[calc(100%+0.5rem)] items-baseline gap-2 rounded-md px-1 py-1 text-left transition-[opacity,background-color] active:bg-muted/60",
          isSel && "bg-muted",
          selected !== null && !isSel && "opacity-35",
        )}
      >
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-foreground" data-morph={`cur-name-${key}`}>
          {name}
        </span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground" suppressHydrationWarning>{sub}</span>
        <span className={cn("w-12 shrink-0 text-right text-[13px] font-semibold tabular-nums", tone(state))}>
          <span data-morph={`cur-fig-${key}`}>{figure}</span>
        </span>
      </button>
    )
  }
  const recencyRows = currencyRows(brief).filter((r) => !r.key.startsWith("doc-"))
  const forecast = brief.currencyAsOfMs !== brief.now
  return (
    <div>
      {/* A later duty: every figure below is as it will stand on its day. */}
      {forecast && (
        <p className="mb-1.5 text-xs text-muted-foreground" suppressHydrationWarning>
          As at {formatDay(today)}
        </p>
      )}
      {dated.length > 0 && (
        <div data-morph="cur-dots">
        <CurrencyDots
          today={today}
          ahead="1y"
          marks={dated.map((r) => ({ key: r.key, name: r.name, state: r.state, ymd: r.ymd! }))}
          closest={dated[0]?.key ?? null}
          selected={selected}
          onSelect={setSelected}
          className="mb-2"
        />
        </div>
      )}
      {logbook.map((r) => {
        const shown = recencyRows.find((x) => x.key === r.id)
        // Recency: both halves, and when it lapses; not logged: which sectors.
        const sub =
          (r.detail ?? [])
            .filter((d) => d.label !== "Status")
            .map((d) =>
              r.id === "recency"
                ? d.label === "Lapses"
                  ? `to ${d.value}`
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
            l.lapsesBeforeDuty ? "before duty" : formatDay(l.expiryDate, { weekday: false }),
            l.figure,
            l.state,
          )}
        </div>,
      )}
    </div>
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
 * The limits card: the four limits as ONE chart, then each on its own (the
 * owner, Dec 2026: "1 chart tells the full story, with indication of which
 * one is the limiting one"). Every figure that MOVES the hours is signed the
 * one way: "+" adds hours, "−" takes them away.
 *
 * | | |
 * |---|---|
 * | the hero | "Closest Limit" and the one binding at the pointer (fewest hours left); on the right, Tightest Ahead — the fewest hours any limit has left on a rostered day within 60 days |
 * | the readout | PINNED over the chart: which limit binds, its hours used over "/90" and what is left, and the four limits' HOURS LEFT side by side, the binding one in ink — at the pointer, or at the instant under a finger on the chart (a scrub; a tap on the readout returns it) |
 * | the chart | the combined line (`HeadroomSpark`): how close the closest limit is at each instant, the band under it naming which one, its dates under that |
 * | the tabs | one limit at a time (opening on the binding one): its figure at the pointer on one line (used/limit, what is left), its own chart, small, and the SAME two rows for every limit — Next Change ("−5:10 +4:50", when) and This Duty ("+6:30", what it leaves) — so the card keeps its height |
 *
 * All of it off `limitDetails`, `limitsAt` and the rolling index — the sums the tile reads.
 */
function LimitsBody({ brief }: { brief: FlightBrief }) {
  const details = brief.limits
  // The figures as the tile reads them, at the timeline's pointer.
  const { rows: atPointer, atMs } = useLimitsAtPointer(brief)
  const readAt = Math.floor((atMs ?? brief.now) / 60_000) * 60_000
  const reqs = React.useMemo(() => new Map<string, LimitAt>(atPointer.map((r) => [r.id, r])), [atPointer])
  // Opens on the tile's limit; a tab changes it here only.
  const [chosen, setChosen] = React.useState<LimitId | null>(null)
  const id = chosen ?? tightestLimit(atPointer)?.id ?? details[0]?.id
  const d = details.find((x) => x.id === id) ?? null
  const req = d ? reqs.get(d.id) : undefined
  const change = React.useMemo(() => (d ? nextLimitChange(brief.rolling, d.id, readAt) : null), [brief.rolling, d, readAt])
  if (!d || !req) return <p className="py-1 text-[13px] text-muted-foreground">Nothing logged yet</p>
  // Amber where the tile turns amber (80% used), red at none left.
  const toneOf = (left: number): "fail" | "caution" | undefined => (left <= 0 ? "fail" : left < d.limitMinutes * (1 - LIMIT_CAUTION_SHARE) ? "caution" : undefined)
  const toneClass = (t: "fail" | "caution" | undefined) => (t === "fail" ? "text-destructive" : t === "caution" ? "text-status-warning" : "text-foreground")
  const NONE = "—"
  // What the window holds once the chosen duty is in it — the roster before it
  // counted; a duty already counted (in progress, flown) leaves what is left now.
  const leaves = d.next?.leavesMinutes ?? (d.addsMinutes != null ? d.remainingMinutes : null)
  const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  // The chosen limit's own figure at the pointer is the line over its chart
  // (a row of its own here cost the card a scroll on a phone).
  const rows: CardRow[] = [
    change
      ? { label: "Next Change", value: <ChangeFigures change={change} className="font-semibold" />, sub: changeDay(change, brief.now), morph: `lim-change-${d.id}` }
      : { label: "Next Change", value: NONE },
    d.addsMinutes != null && d.addsMinutes > 0
      ? {
          label: "This Duty",
          value: `+${limitSpan(d.addsMinutes)}`,
          sub: [brief.duty.atMs !== null ? shortDay(ymd(brief.duty.atMs)) : null, leaves != null ? leftText(leaves) : null].filter(Boolean).join(" · "),
          tone: leaves != null ? toneOf(leaves) : undefined,
        }
      : { label: "This Duty", value: NONE },
  ]
  const breach = limitsOf(brief).find((r) => r.id === d.id)?.detail?.some((x) => x.label === "Forecast")
  // The closest ANY limit comes ahead, in HOURS left (the owner: not by share).
  const ahead = details
    .filter((x) => x.tightestAhead && x.limitMinutes > 0)
    .map((x) => ({ x, share: 1 - x.tightestAhead!.leftMinutes / x.limitMinutes }))
    .sort((p, q) => p.x.tightestAhead!.leftMinutes - q.x.tightestAhead!.leftMinutes)[0]
  const tight = ahead?.x.tightestAhead ?? null
  const tightTone = tight && ahead ? (tight.leftMinutes <= 0 ? "fail" : ahead.share >= LIMIT_CAUTION_SHARE ? "caution" : undefined) : undefined
  const binding = tightestLimit(atPointer)
  const pointerWhen = atMs === null ? "Now" : `${brief.day(atMs).replace(/^\w+,?\s*/, "")} ${brief.clock(atMs)}`
  const SHORT = new Map(LIMIT_WINDOWS.map((w) => [w.id, w.short]))
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Closest Limit</p>
          <p className="truncate text-[15px] font-semibold leading-tight" data-morph={binding ? `lim-name-${binding.id}` : undefined}>
            {binding?.short ?? NONE}
          </p>
        </div>
        <div className="shrink-0 text-right leading-tight">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Tightest Ahead</p>
          <p className={cn("text-[14px] font-semibold tabular-nums", tight ? toneClass(tightTone) : "text-muted-foreground")}>{tight ? leftText(tight.leftMinutes) : NONE}</p>
          {tight && ahead && (
            <p className="text-[10px] text-muted-foreground tabular-nums">
              {SHORT.get(ahead.x.id)} · {shortDay(tight.date)}
            </p>
          )}
        </div>
      </div>
      {/* The readout, pinned; a finger on the chart rolls it. */}
      <HeadroomSpark
        index={brief.rolling}
        atMs={readAt}
        nowMs={brief.now}
        height={86}
        className="mt-2.5"
        morph="lim-headroom"
        ticks={(from, to) => limitTicks("duty-28", from, to)}
        tickLabel={tickLabelOf(28)}
        readout={(t) => {
          const all = t === null ? atPointer : limitsAt(brief.rolling, t)
          const b = tightestLimit(all)
          if (!b) return null
          const tone = b.remainingMinutes <= 0 ? "fail" : b.state === "caution" ? "caution" : undefined
          return (
            <span className="block">
              <span className="flex items-end justify-between gap-3">
                <span className="flex items-baseline leading-none tabular-nums" data-morph={t === null ? `lim-used-${b.id}` : undefined}>
                  <span className="text-[34px] font-semibold tracking-tight">{limitSpan(b.usedMinutes)}</span>
                  <span className="ml-0.5 text-[15px] font-medium text-muted-foreground">/{Math.round(b.limitMinutes / 60)}</span>
                  {/* The hero names the limit at the pointer; a scrub can land where another binds. */}
                  {t !== null && <span className="ml-1.5 text-[12px] font-medium text-muted-foreground">{b.short}</span>}
                </span>
                <span className="shrink-0 pb-0.5 text-right leading-tight">
                  <span className={cn("block text-[13px] font-semibold tabular-nums", toneClass(tone))} data-morph={t === null ? `lim-left-${b.id}` : undefined}>
                    {leftText(b.remainingMinutes)}
                  </span>
                  <span className="block text-[11px] text-muted-foreground tabular-nums" suppressHydrationWarning>
                    {t === null ? `${pointerWhen} · tap the chart` : `${brief.day(t).replace(/^\w+,?\s*/, "")} ${brief.clock(t)} · tap to return`}
                  </span>
                </span>
              </span>
              {/* All four at the instant, in HOURS LEFT — the binding one in ink, a concern in its colour. */}
              <span className="mt-1.5 grid grid-cols-4 gap-1 text-[10px] leading-tight tabular-nums">
                {all.map((r) => (
                  <span key={r.id} className="min-w-0">
                    <span className={cn("block truncate", r.id === b.id ? "font-semibold text-foreground" : "text-muted-foreground")}>{r.short}</span>
                    <span className={cn("block truncate font-medium", r.state === "fail" ? "text-destructive" : r.state === "caution" ? "text-status-warning" : r.id === b.id ? "text-foreground" : "text-muted-foreground")}>
                      {r.remainingMinutes < 0 ? `${limitSpan(-r.remainingMinutes)} over` : limitSpan(r.remainingMinutes)}
                    </span>
                  </span>
                ))}
              </span>
            </span>
          )
        }}
      />
      <SegmentedTabs
        tabs={LIMIT_WINDOWS.map((w) => ({ value: w.id, label: w.short }))}
        value={d.id}
        onChange={(v) => setChosen(v as LimitId)}
        className="mt-2.5 w-full"
        dense
      />
      {/* The chosen limit at the pointer: used over its limit, and what is left. */}
      <p className="mt-2 flex items-baseline justify-between gap-3 text-[13px] tabular-nums" suppressHydrationWarning>
        <span className="text-muted-foreground">
          {atMs === null ? "Now" : "At Pointer"}{" "}
          <span className="font-semibold text-foreground">
            {limitSpan(req.usedMinutes)}/{Math.round(d.limitMinutes / 60)}
          </span>
        </span>
        <span className={cn("font-semibold", toneClass(toneOf(req.remainingMinutes)))}>{leftText(req.remainingMinutes)}</span>
      </p>
      <LimitSpark
        key={d.id}
        index={brief.rolling}
        limit={req}
        atMs={readAt}
        nowMs={brief.now}
        height={40}
        className="mt-1"
        morph={`lim-bar-${d.id}`}
      />
      <div className="mt-1">
        <CardTable rows={rows} inlineSub />
      </div>
      {breach && (
        <p className="mt-1.5 border-t border-border/70 pt-1.5 text-[13px] font-semibold text-destructive">Breach ahead on the roster</p>
      )}
    </div>
  )
}
