"use client"

/**
 * The tiles a pilot ADDS to the Flight Deck (the owner, Nov 2026: "the ability
 * to add and remove widget … we need more relevant widgets"). Each is about the
 * duty the timeline has chosen, as every tile is, and keeps to the deck's
 * rules: one truncated line per fact, dark cockpit (colour only for a reason),
 * the card the tile lifted with a table under it.
 *
 * | Tile | Glance | Card |
 * |---|---|---|
 * | Sun & Night | each leg's take-off and landing by day or night and its night time; when night next begins or ends where the duty goes | each leg's row; the sun at every airport of the duty |
 * | Days Off | which date of the run since the last day off (of seven); the next day off; the days off in 14 and 28 days | the same as rows, and para 5's findings near the duty |
 * | Briefing | each leg's OFP in a line — cruise, trip, block fuel, alternate | each leg's table — and its briefing a tap away |
 * | Logbook | the duty's month: block, sectors, landings, night; what is still to log | the same as rows; each sector not logged opens its flight |
 */

import { shownDay } from "@/lib/utils/shown-time"
import { Moon, Sun } from "lucide-react"
import { cn } from "@/lib/utils"
import { formatDutyClock } from "@/lib/utils/dashboard/duty-status"
import { formatDay } from "@/lib/utils/date"
import { tonnes, type LegSun } from "@/lib/utils/dashboard/deck-widgets"
import { CardTable, type CardRow } from "./card-table"
import { WidgetLabel } from "./widget"
import type { FlightBrief } from "./model"

const digits = (flight: string) => flight.replace(/^[A-Z]{2,3}\s*/i, "") || flight

/** Day or night at an end of a leg: the sun or the moon, the take-off or the landing beside it. */
/** A take-off or landing by day or night: ✈↑ and the sun or moon — narrow, the arrow alone (the ✈ wrapped over its arrow at 2 × 2). */
function Phase({ phase, end, bare = false }: { phase: "day" | "night" | null; end: "↑" | "↓"; bare?: boolean }) {
  const mark = bare ? end : `✈${end}`
  if (!phase) return <span className="shrink-0 whitespace-nowrap text-muted-foreground">{mark} —</span>
  const Icon = phase === "night" ? Moon : Sun
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap" aria-label={`${end === "↑" ? "Take-off" : "Landing"} by ${phase}`}>
      <span className="text-muted-foreground">{mark}</span>
      <Icon className={cn("h-3 w-3", phase === "night" ? "text-foreground" : "text-muted-foreground")} aria-hidden />
    </span>
  )
}

/* ── Sun & Night ─────────────────────────────────────────────────────────── */

export function SunFace({ brief, size }: { brief: FlightBrief; size?: { cols: number; rows: number } }) {
  const sun = brief.extras.sun
  // Narrower than half a phone's row the night minutes are the card's, and the
  // next sun event is an icon and its time (Dec 2026 audit: "1:4", "sunrise 22:…").
  const narrow = (size?.cols ?? 3) < 1.25
  // A tall tile lists more legs, and the next sun event at EVERY airport of
  // the duty rather than the last one alone (it stood under an empty half).
  const tall = (size?.rows ?? 1) >= 1.1
  const places = sun ? (tall ? sun.places.slice(-3) : sun.places.slice(-1)) : []
  return (
    <>
      <WidgetLabel title>Sun & Night</WidgetLabel>
      {!sun || sun.legs.length === 0 ? (
        <p className="text-[12px] text-muted-foreground">No legs on this duty</p>
      ) : sun.legs.every((l) => l.takeoff === null && l.landing === null && l.nightMinutes === null) ? (
        // Rows of dashes said nothing (Dec 2026 audit): say why there is nothing.
        <p className="text-[12px] text-muted-foreground">No airport positions yet</p>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col gap-1.5">
          {sun.legs.slice(0, tall ? 6 : 3).map((l) => (
            <li key={l.id} className="flex min-w-0 items-center justify-between gap-1.5 text-[11px] leading-none tabular-nums">
              <span className="w-8 shrink-0 font-semibold text-foreground">{digits(l.flight)}</span>
              <Phase phase={l.takeoff} end="↑" bare={narrow} />
              <Phase phase={l.landing} end="↓" bare={narrow} />
              {!narrow && <span className="ml-auto shrink-0 text-muted-foreground">{l.nightMinutes !== null ? `${formatDutyClock(l.nightMinutes)} N` : "—"}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto pt-1">
        {places.map((place) => {
          const next = place.events[0]
          if (!next) return null
          return (
            <p key={place.icao} className="flex min-w-0 items-center gap-1 truncate text-[11px] leading-[16px] text-muted-foreground" suppressHydrationWarning>
              {brief.code(place.icao)}
              {narrow ? (
                next.kind === "night" ? <Moon className="h-3 w-3 shrink-0" aria-label="Night from" /> : <Sun className="h-3 w-3 shrink-0" aria-label="Day from" />
              ) : (
                <span>{next.kind === "night" ? "night" : "day"}</span>
              )}
              <span className="font-semibold text-foreground">{brief.clock(next.atMs)}</span>
            </p>
          )
        })}
      </div>
    </>
  )
}

function legRow(brief: FlightBrief, l: LegSun): CardRow {
  const word = (p: "day" | "night" | null) => (p === null ? "—" : p === "night" ? "Night" : "Day")
  return {
    label: l.flight || "Leg",
    value: `${word(l.takeoff)} ↑ · ${word(l.landing)} ↓`,
    sub:
      l.nightMinutes !== null && l.blockMinutes !== null
        ? `${formatDutyClock(l.nightMinutes)} of ${formatDutyClock(l.blockMinutes)} at night`
        : "No position for an end",
  }
}

export function SunBody({ brief }: { brief: FlightBrief }) {
  const sun = brief.extras.sun
  if (!sun || sun.legs.length === 0) return <p className="py-1 text-[13px] text-muted-foreground">No legs on this duty</p>
  return (
    <div className="grid gap-x-10 gap-y-3 [grid-template-columns:repeat(auto-fit,minmax(min(20rem,100%),1fr))]">
      <CardTable rows={sun.legs.map((l) => legRow(brief, l))} />
      {sun.places.map((p) => (
        <div key={p.icao}>
          <p className="text-[12px] font-semibold text-muted-foreground">Night at {brief.code(p.icao)}</p>
          <CardTable
            rows={p.events.map((e) => ({
              label: e.kind === "night" ? "Night From" : "Day From",
              value: brief.clock(e.atMs),
              sub: brief.day(e.atMs),
            }))}
          />
        </div>
      ))}
    </div>
  )
}

/* ── Days Off ────────────────────────────────────────────────────────────── */

/** The worst finding near the duty, as the tile's edge. */
export function daysOffTone(brief: FlightBrief): "fail" | "caution" | null {
  const d = brief.extras.daysOff
  if (!d) return null
  // Past the seventh date worked is para 5(4)(a) exceeded (red); the seventh itself, the last allowed (amber).
  if (d.findings.some((f) => f.severity === "violation") || (d.runDay !== null && d.runDay > 7)) return "fail"
  if (d.findings.length || (d.runDay !== null && d.runDay >= 7)) return "caution"
  return null
}

/**
 * The run since the last day off as SEVEN PILLS (para 5(4)(a) allows seven
 * dates between days off): one lit per date worked, the run's last past
 * seven red. A picture reads before "Day 6 of 7" does (the owner, round 50:
 * "use lesser words, diagrams, charts").
 */
function RunPills({ day, tone }: { day: number; tone: string }) {
  const n = Math.max(7, day)
  return (
    <span className="flex min-w-0 flex-1 items-center gap-[3px]" aria-label={`Date ${day} of 7 since the last day off`}>
      {Array.from({ length: n }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-2 min-w-0 flex-1 rounded-full",
            i >= day ? "bg-foreground/15" : i >= 7 ? "bg-destructive" : tone === "fail" ? "bg-destructive" : tone === "caution" ? "bg-status-warning" : "bg-foreground/70",
          )}
        />
      ))}
    </span>
  )
}

const homeDay = (ms: number) => new Date(ms + 8 * 3_600_000).toISOString().slice(0, 10)

/** "21 – 22 Nov", "29 Nov", and once it has begun "until 22 Nov". */
function offRun(run: { from: string; to: string }, today: string): string {
  const day = (ymd: string) => formatDay(ymd, { weekday: false, year: false })
  if (run.from === today) return run.to === today ? "today" : `until ${day(run.to)}`
  if (run.from === run.to) return day(run.from)
  return run.from.slice(0, 7) === run.to.slice(0, 7) ? `${Number(run.from.slice(8))} – ${day(run.to)}` : `${day(run.from)} – ${day(run.to)}`
}

export function DaysOffFace({ brief, size }: { brief: FlightBrief; size: { cols: number; rows: number } }) {
  const d = brief.extras.daysOff
  const tone = daysOffTone(brief) ?? ""
  const lit = tone === "fail" ? "text-destructive" : tone === "caution" ? "text-status-warning" : "text-foreground"
  // The run's own colour is the run's: amber on its seventh date, red past it
  // — another para 5 finding (back from a trip) is the line under it, in its colour.
  const runTone = d?.runDay == null ? "" : d.runDay > 7 ? "fail" : d.runDay === 7 ? "caution" : ""
  const runLit = runTone === "fail" ? "text-destructive" : runTone === "caution" ? "text-status-warning" : "text-foreground"
  const short = size.rows < 0.75
  const roomy = size.cols >= 2.5
  const next = d?.coming ? offRun(d.coming, homeDay(brief.pointerMs ?? brief.now)) : null
  return (
    <>
      <WidgetLabel title right={short && next && roomy ? <span className="text-[11px] font-semibold text-muted-foreground">Off {next}</span> : undefined}>
        Days Off
      </WidgetLabel>
      {!d ? (
        <p className="text-[12px] text-muted-foreground">No duty chosen</p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5">
          <p className="flex items-center gap-2">
            <span className={cn("shrink-0 text-[22px] font-semibold leading-none tabular-nums", runLit)}>{d.runDay ?? "—"}</span>
            {d.runDay !== null && <RunPills day={d.runDay} tone={runTone} />}
          </p>
          {!(short && roomy) && (
            <p className="truncate text-[11px] text-muted-foreground" suppressHydrationWarning>
              Off <span className="font-semibold text-foreground">{next ?? "—"}</span>
            </p>
          )}
          {!short && (
            <>
              {/* A count short of para 5(4)(b) / (c) is the edge's reason, in its colour (dark cockpit: ink when met). */}
              <p className="truncate text-[11px] tabular-nums text-muted-foreground">
                <span className={cn("font-semibold", tone && d.in14 < 2 ? "text-destructive" : "text-foreground")}>{d.in14}</span>/14d ·{" "}
                <span className={cn("font-semibold", tone && d.in28 < 6 ? "text-destructive" : tone && d.in28 < 8 ? "text-status-warning" : "text-foreground")}>{d.in28}</span>/28d
              </p>
              {/* The finding behind a red / amber edge wherever there is room for it — wide, or tall (two lines narrow). */}
              {(roomy || size.rows >= 1.1) && d.findings[0] && (
                <p className={cn("text-[11px] font-semibold leading-tight", roomy ? "truncate" : "line-clamp-2", lit)}>{d.findings[0].label}</p>
              )}
            </>
          )}
        </div>
      )}
    </>
  )
}

export function DaysOffBody({ brief }: { brief: FlightBrief }) {
  const d = brief.extras.daysOff
  if (!d) return <p className="py-1 text-[13px] text-muted-foreground">No duty chosen</p>
  const today = homeDay(brief.pointerMs ?? brief.now)
  const rows: CardRow[] = [
    { label: d.coming?.from === today ? "Off" : "Next Off", value: d.coming ? offRun(d.coming, today) : "None rostered" },
    { label: "This Duty", value: d.runDay !== null ? `Day ${d.runDay} of 7` : "—", sub: "Para 5(4)(a)", tone: d.runDay !== null && d.runDay > 7 ? "fail" : d.runDay === 7 ? "caution" : undefined },
    ...(d.nextOff && d.nextOff.date !== d.coming?.from ? [{ label: "After This Duty", value: formatDay(d.nextOff.date, { year: false }) }] : []),
    // As the tile colours them: short of 5(4)(b)'s two is a violation (red),
    // 5(4)(c) under six red and six or seven amber (it read amber where the tile read red).
    { label: "In 14 Days", value: `${d.in14}`, sub: "At least 2 · para 5(4)(b)", tone: d.in14 < 2 ? "fail" : undefined },
    { label: "In 28 Days", value: `${d.in28}`, sub: "At least 8 · para 5(4)(c)", tone: d.in28 < 6 ? "fail" : d.in28 < 8 ? "caution" : undefined },
  ]
  return (
    <div className="space-y-2">
      <CardTable rows={rows} />
      {d.findings.length > 0 && (
        <ul className="border-t border-border/70 pt-2">
          {d.findings.map((f) => (
            <li key={`${f.rule}-${f.atMs}`} className={cn("flex justify-between gap-3 py-1 text-[13px]", f.severity === "violation" ? "text-destructive" : "text-status-warning")}>
              <span className="min-w-0">{f.label}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground">Para {f.rule}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/* ── Briefing ────────────────────────────────────────────────────────────── */

/** Over its maximum is an exceedance (red); within 1% of it, a warning (amber). */
export function briefingTone(brief: FlightBrief): "fail" | "caution" | null {
  if (brief.extras.ofp.some((o) => o?.towOver)) return "fail"
  return brief.extras.ofp.some((o) => o?.towTight) ? "caution" : null
}

export function BriefingFace({ brief }: { brief: FlightBrief }) {
  const legs = brief.duty.legs
  return (
    <>
      <WidgetLabel title>Briefing</WidgetLabel>
      {legs.length === 0 ? (
        <p className="text-[12px] text-muted-foreground">No legs on this duty</p>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col gap-1.5">
          {legs.slice(0, 3).map((l, i) => {
            const o = brief.extras.ofp[i]
            return (
              <li key={l.id} className="flex min-w-0 items-baseline gap-2 text-[11px] leading-tight tabular-nums">
                <span className="w-8 shrink-0 font-semibold text-foreground">{digits(l.flightNumber || "")}</span>
                {o ? (
                  <span className="min-w-0 truncate text-muted-foreground">
                    <span className="text-foreground">{o.cruise ?? "—"}</span> · {o.tripTime || "—"} · <span className="text-foreground">{tonnes(o.blockKg)}</span>
                    {o.alternate && <> · {brief.code(o.alternate)}</>}
                    {o.towOver ? (
                      <span className="font-semibold text-destructive"> · TOW</span>
                    ) : (
                      o.towTight && <span className="font-semibold text-status-warning"> · TOW</span>
                    )}
                  </span>
                ) : (
                  <span className="truncate text-muted-foreground">No briefing</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

export function BriefingBody({ brief, open }: { brief: FlightBrief; open: (i: number) => void }) {
  const legs = brief.duty.legs
  if (legs.length === 0) return <p className="py-1 text-[13px] text-muted-foreground">No legs on this duty</p>
  return (
    // Its legs side by side where the card has the room.
    <div className="grid gap-x-10 gap-y-3 [grid-template-columns:repeat(auto-fit,minmax(min(20rem,100%),1fr))]">
      {legs.map((l, i) => {
        const o = brief.extras.ofp[i]
        return (
          <div key={l.id}>
            <button type="button" onClick={() => open(i)} className="flex w-full items-baseline justify-between gap-2 text-left">
              <span className="text-[15px] font-semibold text-foreground">
                {l.flightNumber} <span className="font-normal text-muted-foreground">{brief.code(l.departureIcao)}–{brief.code(l.arrivalIcao)}</span>
              </span>
              <span className="shrink-0 text-[13px] font-medium text-primary">{o ? "Open ›" : "Import ›"}</span>
            </button>
            {o ? (
              <CardTable
                rows={[
                  { label: "Cruise", value: o.cruise ?? "—" },
                  { label: "Trip", value: `${o.tripTime || "—"} · ${tonnes(o.tripKg)}` },
                  { label: "Block Fuel", value: tonnes(o.blockKg) },
                  { label: "Alternate", value: o.alternate ? brief.code(o.alternate) : "—" },
                  {
                    label: "TOW",
                    value: `${tonnes(o.tow.planned)} / ${tonnes(o.tow.max)}`,
                    sub: "Planned / max",
                    tone: o.towOver ? "fail" : o.towTight ? "caution" : undefined,
                  },
                  { label: "NOTAMs", value: String(o.notams) },
                ]}
              />
            ) : (
              <p className="py-1 text-[13px] text-muted-foreground">No OFP</p>
            )}
          </div>
        )
      })}
    </div>
  )
}

/* ── Logbook ─────────────────────────────────────────────────────────────── */

const monthName = (ym: string) => formatDay(`${ym}-15`, { weekday: false, year: "other" }).replace(/^\d+\s*/, "")

export function logbookTone(brief: FlightBrief): "caution" | null {
  return brief.extras.logbook.unlogged.length ? "caution" : null
}

/**
 * "1–16 Dec" — the span the figures cover: to the pointer's day, else to
 * today in the current month (UTC, the logbook's days), else the whole month.
 */
const logbookSpan = (m: { month: string; uptoDay?: string }, nowMs: number) => {
  const today = new Date(nowMs).toISOString().slice(0, 10)
  const to = m.uptoDay ?? (today.startsWith(m.month) ? today : null)
  const day = to ? Number(to.slice(8, 10)) : 0
  return day ? `${day > 1 ? "1–" : ""}${day} ${monthName(m.month)}` : monthName(m.month)
}

/**
 * The month's flying at a glance (the owner, Dec 2026: at 2×2 "to xxxx gets
 * cutoff, user would not know till when. And hours bar doesn't tell user
 * anything"): the block FLOWN, large, with the span it covers on a line of its
 * own under it ("flown · 1–16 Dec" — never in the label, where it was cut);
 * then the month as a bar — flown in ink, what is still ROSTERED faint — with
 * "+25:40 rostered" under it, so the bar has words. The sectors not logged are
 * the label's, in amber.
 */
export function LogbookFace({ brief, size }: { brief: FlightBrief; size: { cols: number; rows: number } }) {
  const m = brief.extras.logbook
  const short = size.rows < 0.75
  const narrow = size.cols < 1.25
  const total = m.blockMinutes + m.rosteredMinutes
  return (
    <>
      <WidgetLabel
        title
        right={
          m.unlogged.length > 0 ? (
            <span className="whitespace-nowrap text-[11px] font-semibold text-status-warning">
              {m.unlogged.length} {narrow ? "to log" : "not logged"}
            </span>
          ) : undefined
        }
      >
        Logbook
      </WidgetLabel>
      <div className="flex min-h-0 flex-1 flex-col gap-1">
        <div>
          <p className="text-[22px] font-semibold leading-none tabular-nums text-foreground">{formatDutyClock(m.blockMinutes)}</p>
          <p className="mt-0.5 whitespace-nowrap text-[11px] leading-tight text-muted-foreground" suppressHydrationWarning>
            flown · {logbookSpan(m, brief.now)}
          </p>
        </div>
        {m.rosteredMinutes > 0 && (
          <div>
            <span
              className="flex h-1.5 overflow-hidden rounded-full bg-foreground/15"
              role="img"
              aria-label={`${formatDutyClock(m.blockMinutes)} flown of ${formatDutyClock(total)} this month with the roster`}
            >
              <span className="h-full rounded-full bg-foreground/70" style={{ width: `${(m.blockMinutes / total) * 100}%` }} />
            </span>
            {!short && (
              <p className="mt-0.5 whitespace-nowrap text-[11px] leading-tight tabular-nums text-muted-foreground">
                <span className="font-semibold text-foreground">+{formatDutyClock(m.rosteredMinutes)}</span> rostered
              </p>
            )}
          </div>
        )}
        {/* The counts want a tile taller than two cells (it was cut in half at 2×2). */}
        {size.rows >= 1 && (
          <p className="mt-auto truncate text-[11px] tabular-nums text-muted-foreground">
            <span className="font-semibold text-foreground">{m.sectors}</span> sec · <span className="font-semibold text-foreground">{m.landings}</span> ldg
            {m.nightMinutes > 0 && !narrow && (
              <>
                {" · "}
                <span className="font-semibold text-foreground">{formatDutyClock(m.nightMinutes)}</span> night
              </>
            )}
          </p>
        )}
      </div>
    </>
  )
}

export function LogbookBody({ brief, openFlight }: { brief: FlightBrief; openFlight: (id: string) => void }) {
  const m = brief.extras.logbook
  return (
    <div className="space-y-2">
      <CardTable
        rows={[
          { label: "Block Flown", value: formatDutyClock(m.blockMinutes), sub: logbookSpan(m, brief.now) },
          { label: "Sectors", value: String(m.sectors) },
          { label: "Landings", value: String(m.landings) },
          { label: "Night", value: formatDutyClock(m.nightMinutes) },
          {
            label: "Still Rostered",
            value: m.rosteredMinutes > 0 ? `+${formatDutyClock(m.rosteredMinutes)}` : String(m.rostered),
            sub: m.rostered > 0 ? `${m.rostered} sector${m.rostered === 1 ? "" : "s"} · ${formatDutyClock(m.blockMinutes + m.rosteredMinutes)} for the month` : undefined,
          },
        ]}
      />
      {m.unlogged.length > 0 && (
        <div className="border-t border-border/70 pt-2">
          <p className="text-[12px] font-semibold text-status-warning">Not Logged</p>
          <ul>
            {m.unlogged.map((u) => (
              <li key={u.id}>
                <button type="button" onClick={() => openFlight(u.id)} className="flex w-full items-baseline justify-between gap-3 py-1.5 text-left text-[13px]">
                  <span className="font-semibold text-foreground">{u.flight || "Flight"}</span>
                  <span className="text-muted-foreground">{formatDay(shownDay(u, brief.display?.useZuluTime ?? true), { year: false })} ›</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
