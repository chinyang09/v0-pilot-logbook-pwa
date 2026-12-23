"use client"

/**
 * The flight dashboard's INSTRUMENTS — the pieces its widgets are drawn with:
 * the annunciator, the duty clock (a scale in time with three captions under
 * it), the sector chain, the requirement colours and the limit bar.
 *
 * They came from the legal page, which they made up, and they keep its rules:
 * every state carries its own icon (never colour alone); the status ramp means
 * met / close / not met and nothing else; a bar's tone is STATED by its
 * caller, never derived from how full it is; the FDP maximum is the duty's
 * own Reg 14 figure, never a default.
 */

import { formatDayAt } from "@/lib/utils/date"
import * as React from "react"
import { usePageHiddenRef } from "@/hooks/use-page-active"
import { TriangleAlert, OctagonAlert, Info } from "lucide-react"

import { formatDutyClock, formatRestSpan, restMinimumText, type SectorLeg } from "@/lib/utils/dashboard/duty-status"
import type { AnnunciatorState } from "@/lib/utils/dashboard/pilot-status"
import type { PilotStatus } from "@/lib/utils/dashboard/pilot-status"
import type { RequirementState } from "@/lib/utils/dashboard/legality"
import { formatInstant } from "@/lib/utils/tz-format"
import type { DisplayPreferences } from "@/types/db/stores.types"
import { cn } from "@/lib/utils"

/**
 * The ECAM ramp, read as a DARK COCKPIT (the owner, Nov 2026: "no lights means
 * it is good"): nominal shows NOTHING — no green, no tick, no wash — amber is
 * attention and red is action, each with its own icon, because on this page
 * more than any other a flag must survive a colour-blind reader and a sunlit
 * screen.
 *
 * `glow` is a soft radial wash bled into the top of the surface. It is the one
 * decorative move on the page and it is doing a real job: the panel takes on
 * the mood of its own state before a single word has been read.
 */
export const TONE: Record<
  AnnunciatorState,
  { text: string; wash: string; glow: string; icon: React.ComponentType<{ className?: string }> | null }
> = {
  // Dark: nothing lit when all is well.
  current: {
    text: "text-muted-foreground",
    wash: "",
    glow: "from-transparent",
    icon: null,
  },
  warning: {
    text: "text-status-warning",
    wash: "bg-status-warning/10",
    glow: "from-status-warning/[0.14]",
    icon: TriangleAlert,
  },
  action_required: {
    text: "text-destructive",
    wash: "bg-destructive/10",
    glow: "from-destructive/[0.16]",
    icon: OctagonAlert,
  },
  // Not on the status ramp: nothing has been assessed, so it is neither a
  // pass nor a fail. Neutral, like the `unknown` requirement cell.
  getting_started: {
    text: "text-muted-foreground",
    wash: "bg-muted",
    glow: "from-muted-foreground/[0.08]",
    icon: Info,
  },
}

export const REQ_TONE: Record<RequirementState, { icon: string; fill: string; track: string }> = {
  // Dark cockpit: a requirement that is met lights nothing.
  ok: { icon: "text-muted-foreground", fill: "bg-muted-foreground", track: "bg-muted" },
  caution: { icon: "text-status-warning", fill: "bg-status-warning", track: "bg-status-warning/15" },
  fail: { icon: "text-destructive", fill: "bg-destructive", track: "bg-destructive/15" },
  unknown: { icon: "text-muted-foreground", fill: "bg-muted-foreground", track: "bg-muted" },
}

/** One clock for every expansion on the page, so they feel like one control. */

/**
 * A clock that ticks on the MINUTE, gated on this being the tab on screen.
 *
 * The dashboard is keep-alive — mounted on first visit and never unmounted — so
 * an ungated interval re-renders this panel every second for the rest of the
 * session while the user is somewhere else entirely.
 *
 * Every readout it drives is marked `suppressHydrationWarning`. This page is a
 * client component but Next still renders it on the server, and a clock read
 * there can never match the one read a moment later in the browser. The offset
 * name is the case that actually bites: Node's ICU renders "GMT" where the
 * browser renders "GMT+0" for the same zone, so it mismatches in production even
 * when the time agrees. The attribute does NOT inherit, so it goes on each
 * text-bearing node rather than a wrapper.
 */
export function useTick(active: boolean): number {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!active) return
    return startMinuteTicks(setNow)
  }, [active])
  return now
}

/**
 * `useTick` for a kept-alive page: ticking while the page is shown, stopped
 * behind another tab — and neither hiding nor returning renders the page
 * (`usePageHiddenRef`). As `useTick(isActive)` the flag's flip re-rendered the
 * Flight Deck's root, and with it the deck, each time it hid. On return it
 * catches up at once; a return within the same minute changes nothing.
 */
export function usePageTick(): number {
  const [now, setNow] = React.useState(() => Date.now())
  const stopRef = React.useRef<(() => void) | null>(null)
  const hiddenRef = usePageHiddenRef((hidden) => {
    stopRef.current?.()
    stopRef.current = hidden ? null : startMinuteTicks(setNow)
  })
  React.useEffect(() => {
    if (!hiddenRef.current) stopRef.current = startMinuteTicks(setNow)
    return () => {
      stopRef.current?.()
      stopRef.current = null
    }
  }, [hiddenRef])
  return now
}

/**
 * Catch up first — the tab may have been away for hours — then align to the
 * next minute boundary and hold to it. Nothing on these pages is shown to the
 * second, so a 1Hz tick re-rendered the whole panel sixty times for every
 * change a reader could actually see.
 *
 * Both are timeout CALLBACKS rather than a synchronous write, which is what
 * keeps this out of the compiler's set-state-in-effect rule.
 *
 * A new value only when the MINUTE moved: the page coming back within the
 * minute it left wrote a fresh millisecond stamp, which rebuilt every model
 * reading `now` and redrew every tile on the Flight Deck. Returns the stop.
 */
function startMinuteTicks(setNow: React.Dispatch<React.SetStateAction<number>>): () => void {
  // Only while the app is on screen. Behind the home screen an installed app
  // keeps its timers (Chrome slows them to a minute — exactly this clock's
  // pace), so the Flight Deck redrew itself every minute nobody was looking;
  // returning catches up at once.
  let stop: (() => void) | null = null
  const sync = () => {
    const visible = document.visibilityState === "visible"
    if (visible && !stop) stop = tickEachMinute(setNow)
    else if (!visible && stop) {
      stop()
      stop = null
    }
  }
  sync()
  document.addEventListener("visibilitychange", sync)
  return () => {
    document.removeEventListener("visibilitychange", sync)
    stop?.()
    stop = null
  }
}

function tickEachMinute(setNow: React.Dispatch<React.SetStateAction<number>>): () => void {
  const tick = () => setNow((prev) => (Math.floor(prev / 60_000) === Math.floor(Date.now() / 60_000) ? prev : Date.now()))
  const catchUp = window.setTimeout(tick, 0)
  // Each tick is aimed at the NEXT minute's boundary, read off the clock then
  // (a few ms past it). A 60-second interval drifts: each firing a little
  // late, the deck's clock came to change ever later in its minute, and a
  // firing a hair EARLY read the old minute and left it on screen for a
  // whole minute more.
  let align = 0
  const next = () => {
    align = window.setTimeout(() => {
      tick()
      next()
    }, 60_000 - (Date.now() % 60_000) + 15)
  }
  next()
  return () => {
    window.clearTimeout(catchUp)
    window.clearTimeout(align)
  }
}

/* ── Master annunciator ──────────────────────────────────────────────────── */

/* ── Duty ────────────────────────────────────────────────────────────────── */

/**
 * The ramp the duty band draws with.
 *
 * `ok`/`caution`/`fail` are the status ramp and mean what they mean everywhere
 * else on this page — met, close, not met. `info` is deliberately NOT on that
 * ramp: a standby window filling up is a magnitude, not a verdict, and painting
 * it amber would teach the reader that the colour means the same thing there as
 * it does on a requirement cell. `idle` is "there is no limit to draw".
 */
export const RAMP = {
  // Dark cockpit: a bar with room in it is neutral, not green.
  ok: { fill: "bg-foreground/45", text: "text-foreground" },
  caution: { fill: "bg-status-warning", text: "text-status-warning" },
  fail: { fill: "bg-destructive", text: "text-destructive" },
  info: { fill: "bg-primary", text: "text-primary" },
  idle: { fill: "bg-muted-foreground/40", text: "text-muted-foreground" },
} as const

export type Ramp = keyof typeof RAMP

/** One slot of the scale beneath the timeline. */
interface Slot {
  value: string
  label: string
  /** A clock read off the live tick, so it cannot match the server render. */
  live?: boolean
  tone?: Ramp
}

/**
 * The duty band, and the one place the regulatory nuance shows.
 *
 * It answers ONE question, in whichever form the phase demands, and it answers
 * it as a PICTURE with three captions beneath rather than as a column of
 * label/value pairs:
 *
 * | Phase | The question | The bar runs |
 * |---|---|---|
 * | on duty | how much FDP is left | FDP window open → its Reg 14 maximum |
 * | off duty, duty ahead | will the rest reach the report | rest commenced → the later of legal / report |
 * | off duty, nothing ahead | when may I go again | rest commenced → legal |
 * | standby | how long am I committed for | window start → window end |
 *
 * The second row is the one that needed a picture. "Legal from 04:36" says
 * nothing on its own — what a rest period has to be depends on the duty AHEAD
 * as much as the one behind (para 4 wants 24 hours inclusive of a local night
 * before a duty touching the window of circadian low) — so the report time is a
 * CARET on the same scale as the rest, and a report that lands inside the rest
 * still owed is a red band you can see before you have read a word.
 *
 * The maximum is whatever CAAS Reg 14 produced for THIS duty — report time,
 * sectors, crew complement and acclimatisation already applied — and the table
 * that produced it is printed beside it. With no computed maximum the band says
 * so rather than inventing one; a default is a number somebody might fly to.
 */
export function DutyBand({
  status,
  now,
  display,
}: {
  status: PilotStatus
  now: number
  display?: DisplayPreferences
}) {
  const { phase, active, lastDuty, next, rest, standby } = status.duty

  const zone = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])
  const clockAt = (ms: number) => formatInstant(ms, display, zone)
  // "6 NOV" — the app's day (`formatDay`), less the weekday and year a
  // caption has no room for.
  const dayAt = (ms: number) =>
    formatDayAt(ms, display?.useZuluTime === false ? zone : "UTC", { weekday: false, year: false }).toUpperCase()
  // ONE clock per cell. The figure above it is when rest COMMENCED, so the
  // caption says that and which day — it read "08:05Z" over "ENDED 07:05Z",
  // two clocks an hour apart with nothing saying which was which, and no day
  // on a rest that may have begun a week ago. "Min", not "Of": the middle
  // cell is a span ("8d 8h") beside a requirement, not a fraction of it.
  const restFromLabel = (ms: number) => `Rest From ${dayAt(ms)}`

  const onDuty = phase === "on_duty" && active !== null
  // A standby IS a duty. It is not a FLIGHT duty period — paragraph 14's
  // tables never applied to it, so there is no FDP to gauge — but reading it
  // as "off duty" is worse than reading it as a flight duty: the pilot is
  // committed, contactable and could be called at any moment.
  const onStandby = !onDuty && standby !== null

  /**
   * Everything the band renders, decided once. Assembling it here rather than
   * branching through the JSX is what keeps the four phases visibly parallel —
   * they are the same instrument reading a different scale, not four layouts.
   */
  const view = ((): {
    state: string
    chip?: string
    chipTone?: Ramp
    bar: { fromMs: number; toMs: number; tone: Ramp; caretMs?: number; deficitFromMs?: number } | null
    scale: Slot[]
    legs: SectorLeg[]
    nextRoute?: string
  } => {
    /* ── On duty ─────────────────────────────────────────────────────────── */
    if (onDuty) {
      const hasFdp = active.maxFdpMinutes > 0
      // Para 10(b) can open the FDP window BEFORE the crew member reports, so
      // the bar starts where the FDP started, not where the duty did.
      const fdpOpenMs =
        active.startMs - (active.fdpElapsedMinutes - active.elapsedMinutes) * 60_000
      const left = Math.max(0, active.maxFdpMinutes - active.fdpElapsedMinutes)
      const fraction = hasFdp ? active.fdpElapsedMinutes / active.maxFdpMinutes : 0

      return {
        state: "On Duty",
        chip: hasFdp
          ? [
              active.fdpTable && `Table ${active.fdpTable}`,
              `Max ${formatDutyClock(active.maxFdpMinutes)}`,
              active.augmented && "Aug",
            ]
              .filter(Boolean)
              .join(" · ")
          : active.notFdp
            ? `${active.notFdp} · Not an FDP`
            : "No FDP limit computed",
        chipTone: hasFdp ? undefined : "idle",
        bar: hasFdp
          ? {
              fromMs: fdpOpenMs,
              toMs: fdpOpenMs + active.maxFdpMinutes * 60_000,
              tone: active.exceeded ? "fail" : fraction >= 0.8 ? "caution" : "ok",
            }
          : null,
        scale: [
          { value: clockAt(active.startMs), label: "Reported" },
          { value: formatDutyClock(active.flightMinutes), label: "Flight" },
          {
            value: hasFdp ? formatDutyClock(left) : "—",
            label: active.exceeded ? "FDP Over" : "FDP Left",
            live: true,
            tone: active.exceeded ? "fail" : undefined,
          },
        ],
        legs: active.legs,
      }
    }

    /* ── Standby ─────────────────────────────────────────────────────────── */
    if (onStandby) {
      const left = Math.max(0, standby.remainingMinutes)
      return {
        state: "Standby",
        // An un-called standby is rest, so the rest clock keeps running
        // beneath it — "if they ring now, am I legal" has to be answerable.
        chip: rest ? (rest.isLegalNow ? "Rested" : `Rest to ${clockAt(Date.parse(rest.legalAtUtc))}`) : undefined,
        chipTone: rest ? (rest.isLegalNow ? "ok" : "caution") : undefined,
        // The standby's OWN window. It is a magnitude, not a verdict, so it is
        // never on the status ramp — see `RAMP`.
        bar: { fromMs: standby.startMs, toMs: standby.endMs, tone: "info" },
        scale: [
          { value: clockAt(standby.startMs), label: "From" },
          { value: formatDutyClock(left), label: "Left", live: true },
          { value: clockAt(standby.endMs), label: "Until" },
        ],
        legs: [],
        nextRoute: next?.route,
      }
    }

    /* ── Off duty, with a duty ahead ─────────────────────────────────────── */
    // The load-bearing case: rest worked BACKWARDS from the next duty, so the
    // comparison is what this rest IS against what THAT duty needs.
    if (next && next.restRequiredMinutes > 0) {
      const restStartMs = next.reportMs - next.restAvailableMinutes * 60_000
      const legalAtMs = restStartMs + next.restRequiredMinutes * 60_000
      const short = next.legalAtReport === false

      return {
        state: phase === "post_duty" ? "Duty Complete" : "Off Duty",
        bar: {
          fromMs: restStartMs,
          toMs: Math.max(next.reportMs, legalAtMs),
          // Dark cockpit: rest still running toward a legal report is fine.
          tone: short ? "fail" : "ok",
          caretMs: next.reportMs,
          // The rest still owed at the moment of report — the shortfall, drawn
          // where it happens rather than stated as a number somewhere else.
          deficitFromMs: short ? next.reportMs : undefined,
        },
        scale: [
          {
            value: clockAt(restStartMs),
            label: restFromLabel(restStartMs),
          },
          {
            value: formatRestSpan(next.restAvailableMinutes),
            // The shortfall is the card's headline; the caption keeps the rule.
            label: `Min ${next.restMinimum || formatDutyClock(next.restRequiredMinutes)}`,
            tone: short ? "fail" : undefined,
          },
          {
            value: clockAt(next.reportMs),
            label: `Report ${dayAt(next.reportMs)}`,
          },
        ],
        legs: [],
        nextRoute: next.route,
      }
    }

    /* ── Off duty, nothing ahead ─────────────────────────────────────────── */
    // Nothing to work backwards from, so the only thing that can be said is the
    // earliest a duty could be planned — the requirement from the duty just
    // flown alone.
    if (rest) {
      const restStartMs = now - rest.elapsedMinutes * 60_000
      const legalAtMs = Date.parse(rest.legalAtUtc)
      return {
        state: phase === "post_duty" ? "Duty Complete" : "Off Duty",
        bar: {
          fromMs: restStartMs,
          toMs: Number.isFinite(legalAtMs) && legalAtMs > restStartMs ? legalAtMs : now,
          tone: rest.isLegalNow ? "ok" : "caution",
        },
        scale: [
          {
            value: clockAt(restStartMs),
            label: restFromLabel(restStartMs),
          },
          {
            value: formatRestSpan(rest.elapsedMinutes),
            label: `Min ${restMinimumText(rest)}`,
            live: true,
          },
          // Legal now is the headline; "Legal From · Now" under it said it twice.
          ...(rest.isLegalNow ? [] : [{ value: clockAt(legalAtMs), label: "Legal From" }]),
        ],
        legs: [],
      }
    }

    /* ── Nothing known ───────────────────────────────────────────────────── */
    return {
      state: "Off Duty",
      bar: null,
      scale: lastDuty
        ? [{ value: clockAt(lastDuty.debriefMs), label: "Last Duty Ended" }]
        : [],
      legs: [],
      nextRoute: next?.route,
    }
  })()

  const tone = TONE[status.dutyState]
  return (
    <section aria-label="Duty and rest">
      <div className="flex items-center justify-between gap-2">
        <p className={cn("flex shrink-0 items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em]", tone.text)}>
          {view.state}
        </p>
        {view.chip && (
          <p
            // A long multi-sector route can still truncate on a 360px phone;
            // the full text stays reachable.
            title={view.chip}
            className={cn(
              "min-w-0 truncate text-[11px] font-medium tabular-nums",
              view.chipTone ? RAMP[view.chipTone].text : "text-muted-foreground",
            )}
          >
            {view.chip}
          </p>
        )}
      </div>

      {/* What the duty or rest asks of the pilot now — the card's one line in
          large type. Currency and limits are their own cards' to say. */}
      <p className="mt-1 text-[22px] font-semibold leading-[1.1] tracking-tight text-foreground" suppressHydrationWarning>
        {status.dutyAction.headline}
      </p>

      {view.bar && <Timeline {...view.bar} nowMs={now} />}

      {view.scale.length > 0 && <Scale slots={view.scale} />}
    </section>
  )
}

/**
 * The band's one picture: a scale in TIME, with now as the fill's leading edge.
 *
 * A ring was here before and it could only ever draw one quantity. The whole
 * off-duty question is a COMPARISON between two instants on the same axis —
 * when the rest becomes legal and when the next duty reports — and an arc has
 * nowhere to put the second one. On a line they are simply two marks, and a
 * report that lands inside the rest still owed is a red band.
 *
 * The tone is STATED by the caller, never derived from how full the bar is: a
 * nearly-full FDP bar is a warning and a nearly-full REST bar is good news.
 */
export function Timeline({
  fromMs,
  toMs,
  nowMs,
  tone,
  caretMs,
  deficitFromMs,
}: {
  fromMs: number
  toMs: number
  nowMs: number
  tone: Ramp
  /** A second instant on the same axis — the next duty's report time. */
  caretMs?: number
  /** Painted from here to the end: time that is owed and is not available. */
  deficitFromMs?: number
}) {
  const span = Math.max(1, toMs - fromMs)
  const pct = (ms: number) => Math.min(100, Math.max(0, ((ms - fromMs) / span) * 100))

  return (
    <div className="relative mt-2 h-2.5">
      <div className="absolute inset-0 overflow-hidden rounded-full bg-muted">
        {deficitFromMs !== undefined && (
          <span
            className="absolute inset-y-0 right-0 bg-destructive/25"
            style={{ left: `${pct(deficitFromMs)}%` }}
            aria-hidden="true"
          />
        )}
        <span
          className={cn(
            "absolute inset-0 origin-left rounded-full transition-transform duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
            RAMP[tone].fill,
          )}
          style={{ transform: `scaleX(${pct(nowMs) / 100})` }}
          aria-hidden="true"
        />
      </div>
      {caretMs !== undefined && (
        <span
          className="absolute -top-1 h-[18px] w-[2px] -translate-x-1/2 rounded-full bg-foreground"
          style={{ left: `${pct(caretMs)}%` }}
          aria-hidden="true"
        />
      )}
    </div>
  )
}

/**
 * Three figures under the bar, in reading order: where this started, what it
 * comes to, and where it ends.
 *
 * They are the band's whole text. The stack of right-aligned label/value rows
 * they replaced said the same things in a column, which is the shape of a
 * spreadsheet rather than of an instrument — and it left no room for the bar to
 * be wide enough to read.
 */
/**
 * A figure against its limit — "4:00/13:15" — with the limit set smaller and
 * muted: the figure is what is read, and at full size the pair was cut off in
 * a tile half a phone wide ("4:00/13:…", the owner's screenshot, Nov 2026).
 */
function FigureOf({ value }: { value: React.ReactNode }) {
  if (typeof value !== "string") return <>{value}</>
  const at = value.indexOf("/")
  if (at <= 0 || at === value.length - 1) return <>{value}</>
  return (
    <>
      {value.slice(0, at)}
      <span className="text-[11px] font-medium text-muted-foreground">{value.slice(at)}</span>
    </>
  )
}

export function Scale({ slots }: { slots: Slot[] }) {
  return (
    <div className="mt-1.5 flex items-start gap-2">
      {slots.map((slot, i) => (
        <div
          key={slot.label}
          className={cn(
            "min-w-0 flex-1",
            slots.length > 1 && i === 1 && "text-center",
            slots.length > 1 && i === slots.length - 1 && "text-right",
          )}
        >
          <span
            className={cn(
              "block truncate text-sm font-semibold leading-tight tabular-nums",
              slot.tone ? RAMP[slot.tone].text : "text-foreground",
            )}
            suppressHydrationWarning={slot.live}
            data-morph={`slot-${i}-v`}
          >
            <FigureOf value={slot.value} />
          </span>
          <span className="block truncate text-[11px] font-medium uppercase leading-tight tracking-wider text-muted-foreground" data-morph={`slot-${i}-l`}>
            {slot.label}
          </span>
        </div>
      ))}
    </div>
  )
}
