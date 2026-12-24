"use client"

/**
 * THE BRIEF — the four questions a pilot asks of a package before anything is
 * keyed (the owner, Dec 2026: "I still find brief hard to digest. I do not just
 * want a parser only. I want the brief to answer important questions"):
 *
 * | | the question | answered from |
 * |---|---|---|
 * | Aircraft | which one, is it here, how long will its engines have been off, what is wrong with it | its registration's movements (or our own leg before), the pilot's defects kept per aeroplane |
 * | Weather | is anything forecast where and when we would be there | live TAFs over the flight's times (`flight-wx.ts`), the package's SIGMETs over the route |
 * | NOTAMs | which of the seventy matter | `significant.ts`, INTAMs that name this flight |
 * | Fuel | how much, what is it holding, does what was found above ask for more | `fuel.ts` — it reads the other two |
 *
 * `useFlightAnswers` works all four out once; the page's rows print the answers
 * and each opens its panel. Nominal is unlit (dark cockpit), and what could not
 * be read is said as that, never as clear.
 */

import * as React from "react"
import useSWR from "swr"
import { ChevronDown, RefreshCw } from "lucide-react"
import { cn } from "@/lib/utils"
import { everyWhileVisible } from "@/lib/utils/visible-interval"
import { formatDayAt } from "@/lib/utils/date"
import { formatZulu } from "@/lib/utils/tz-format"
import { normalizeRegistration } from "@/lib/utils/string"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { scheduledInMs, scheduledOutMs } from "@/lib/utils/flight-day"
import { withProvisionalTimes } from "@/lib/utils/tracked-times"
import { lookup } from "@/lib/lookup/client"
import { FormSection } from "@/components/ui/form-section"
import { SettingsRow } from "@/components/ui/settings-row"
import { usePreferences } from "@/components/providers/preferences-provider"
import { StationWeather, weatherStatus } from "@/components/dashboard/flight/weather"
import { useAirportByIcao } from "@/hooks/data"
import { useAirportInfo } from "@/hooks/use-airport-info"
import { refreshBriefingCaches, useBriefingNote } from "@/hooks/data/use-briefings"
import { whereaboutsAnswer, type WhereaboutsAnswer } from "@/hooks/use-aircraft-whereabouts"
import { saveBriefingNote } from "@/lib/db"
import { warmUpAnswer, warmUpRuleOf, type WarmUpRule } from "@/lib/briefing/warm-up"
import { aeroplaneAnswer, type AeroplaneAnswer } from "@/lib/briefing/aeroplane"
import { concernText, couldHold, flightWeather, worstConcern, type StationVerdict } from "@/lib/briefing/flight-wx"
import { fuelPlan, fuelReasons, fuelVerdict, spanText, type AlternateState, type FuelChoice, type FuelPlan, type FuelReason, type FuelVerdict } from "@/lib/briefing/fuel"
import { flightClock, relevantIntams, significantNotams, type SignificantNotam } from "@/lib/briefing/significant"
import { routeSigmets, type RouteSigmet } from "@/lib/briefing/sigmet"
import { reflowLines } from "@/lib/briefing/notam-text"
import type { NotamView } from "@/lib/briefing/notams"
import type { Briefing, Intam } from "@/lib/briefing/types"
import type { FlightLog } from "@/types/entities/flight.types"
import { NoteText } from "./note-text"
import { NotamRow } from "./notam-row"
import { Blocks, Fig, Fold, FoldButton, kg, Line, useBriefingWeather } from "./parts"

/* ── the aeroplane ───────────────────────────────────────────────────────── */

/** The flight the aeroplane is for: the logbook's own, and the sector flown before it in the duty. */
export interface AircraftQuestion {
  /** The logbook's flight, where there is one. */
  flight: FlightLog | null
  /** The duty's sector before it. */
  before: FlightLog | null
  /** The aeroplane the OFP names; "" with no brief. */
  ofpRegistration: string
  ofpType: string
  dep: string
  /** The scheduled off, ms. */
  offMs: number | null
}

const HOUR = 3_600_000
/** The aeroplane's movements are asked from a day before our off until it has gone. */
const ASK_BEFORE_MS = 24 * HOUR

function useMinute(): number {
  const [now, setNow] = React.useState(Date.now)
  React.useEffect(() => everyWhileVisible(() => setNow(Date.now()), 60_000), [])
  return now
}

export interface AircraftAnswer {
  registration: string
  type: string
  /** The OFP's aeroplane where it is another one than the logbook's. */
  other: string
  answer: AeroplaneAnswer
  /** Too early to ask, already gone, being asked, no answer, or answered. */
  status: "early" | "gone" | "none" | "loading" | "failed" | "done"
  checkedAt: number | null
  now: number
  refreshing: boolean
  refresh: () => void
}

export function useAircraftAnswer(q: AircraftQuestion): AircraftAnswer {
  const now = useMinute()
  // The pilot's own aeroplane first: a held OFP can still name the one before it.
  const registration = q.flight?.aircraftReg || q.ofpRegistration
  const type = (q.flight?.aircraftReg && q.flight.aircraftType) || q.ofpType || q.flight?.aircraftType || ""
  const other = q.flight?.aircraftReg && q.ofpRegistration && normalizeRegistration(q.flight.aircraftReg) !== normalizeRegistration(q.ofpRegistration) ? q.ofpRegistration : ""
  const offMs = q.offMs
  const reg = normalizeRegistration(registration)

  const own = React.useMemo(() => {
    const b = q.before ? withProvisionalTimes([q.before])[0] : null
    if (!b || !reg || normalizeRegistration(b.aircraftReg || "") !== reg || b.arrivalIcao !== q.dep) return null
    const inMs = b.inTime ? flightInstantMs(b.date, b.inTime, b.outTime) : scheduledInMs(b)
    return inMs === null ? null : { flightNumber: b.flightNumber || "your last sector", inMs, landed: !!b.inTime }
  }, [q.before, q.dep, reg])

  const gone = !!q.flight?.outTime
  const early = offMs !== null && offMs - now > ASK_BEFORE_MS
  const past = offMs !== null && now - offMs > 6 * HOUR
  const key = reg.length >= 3 && offMs !== null && !own && !gone && !early && !past ? `lookup:where:${reg}:${offMs}` : null
  const { data, isValidating, mutate } = useSWR<WhereaboutsAnswer>(key, async () => whereaboutsAnswer(await lookup.aircraftWhereabouts(registration, new Date(offMs!).toISOString())), {
    revalidateOnFocus: false,
    dedupingInterval: 2 * 60_000,
    refreshInterval: 5 * 60_000,
  })
  const refresh = React.useCallback(() => void mutate(), [mutate])
  const whereabouts = data?.status === "done" ? data.whereabouts : null
  const answer = React.useMemo(() => aeroplaneAnswer({ whereabouts, own, offMs }), [whereabouts, own, offMs])
  const status: AircraftAnswer["status"] = !reg
    ? "none"
    : gone || past
      ? "gone"
      : own
        ? "done"
        : early || offMs === null
          ? "early"
          : !data
            ? "loading"
            : data.status === "failed"
              ? "failed"
              : answer.state === "unknown"
                ? "none"
                : "done"
  return { registration, type, other, answer, status, checkedAt: data?.status === "done" ? data.checkedAt : null, now, refreshing: isValidating, refresh }
}

const inOrAgo = (ms: number, now: number) => {
  const m = Math.round(Math.abs(ms - now) / 60_000)
  const span = m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`
  return ms > now ? `in ${span}` : `${span} ago`
}

/** Where it is, in one line: "On the ground · 09:05Z", "In the air · lands 10:00Z, in 45m". */
function whereLine(a: AircraftAnswer, clock: (ms: number) => string): string {
  const { answer: w } = a
  if (a.status === "loading") return "Finding it…"
  if (a.status === "failed") return "Could not be checked"
  if (a.status === "early") return "Its position shows from a day before"
  if (a.status === "gone") return "Off blocks"
  if (a.status === "none") return a.registration ? "Not tracked" : ""
  if (w.arrivalMs === null) return w.headline
  const at = clock(w.arrivalMs)
  if (w.state === "ground") return `${w.headline} · landed ${at}, ${inOrAgo(w.arrivalMs, a.now)}`
  if (w.state === "ours") return `${w.headline} · in ${at}`
  return `${w.headline} · ${w.state === "air" ? "lands" : "due"} ${at}, ${w.arrivalMs < a.now ? "now" : inOrAgo(w.arrivalMs, a.now)}`
}

/** "Engines off about 1:10 at STD" — off a landing it is about; off our own IN it is so. */
const enginesLine = (w: AeroplaneAnswer): string => (w.offMin === null ? "" : `Engines off ${w.state === "ours" ? "" : "about "}${spanText(w.offMin)} at STD`)

export function aircraftSummary(a: AircraftAnswer, defects: string, clock: (ms: number) => string, rule: WarmUpRule): string {
  const name = [a.registration, a.type].filter(Boolean).join(" ") || "Not assigned yet"
  return [a.other ? `${name}, OFP has ${a.other}` : name, a.registration ? whereLine(a, clock) : "", a.status === "done" ? enginesLine(a.answer) : "", a.status === "done" ? (warmUpAnswer(a.answer.offMin, rule)?.text ?? "") : "", defects ? "Defects noted" : ""].filter(Boolean).join(" • ")
}

export const aircraftTone = (a: AircraftAnswer): "stop" | "caution" | null => (a.other || (a.status === "done" && a.answer.late) ? "caution" : null)

function OwnNote({ label, value, placeholder, onCommit, foot }: { label: string; value: string; placeholder: string; onCommit: (t: string) => void; foot?: string }) {
  return (
    <div className="row-divider px-4 py-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</p>
      <NoteText label={label} value={value} placeholder={placeholder} onCommit={onCommit} />
      {foot ? <p className="mt-1 text-[12px] text-muted-foreground">{foot}</p> : null}
    </div>
  )
}

function RecheckButton({ onClick, spinning, label }: { onClick: () => void; spinning: boolean; label: string }) {
  return (
    <button type="button" onClick={onClick} className="control-surface flex h-9 w-9 shrink-0 items-center justify-center rounded-full" aria-label={label}>
      <RefreshCw className={cn("h-3.5 w-3.5", spinning && "animate-spin")} aria-hidden />
    </button>
  )
}

export function AircraftSection({ question, b }: { question: AircraftQuestion; b: Briefing | null }) {
  const a = useAircraftAnswer(question)
  const { preferences } = usePreferences()
  const clock = React.useCallback((ms: number) => formatZulu(ms, preferences.display), [preferences.display])
  const defects = useBriefingNote("aircraft", a.registration || null)
  // The rule is the pilot's (Settings › Company Rules); a note per TYPE says
  // what it cannot, since engines differ.
  const w = a.answer
  const rule = warmUpRuleOf(preferences.dutyTimeDefaults)
  const idle = a.status === "done" ? warmUpAnswer(w.offMin, rule) : null
  const warmUp = useBriefingNote("aircraft", a.type || null)
  const save = (ref: string, notes: string) => void saveBriefingNote("aircraft", ref, { notes }).then(refreshBriefingCaches)
  const mel = b?.fuel.additionalReasons.find((r) => r.reason.toUpperCase() === "MEL" && r.kg > 0)
  const asked = a.status === "done" || a.status === "failed" || (a.status === "none" && !!a.registration)
  return (
    <div className="space-y-3">
      <FormSection title="Aircraft">
        <Line label="Registration">{[a.registration, a.type].filter(Boolean).join(" ") || "Not assigned yet"}</Line>
        {a.other && (
          <p className="row-divider px-4 py-2.5 text-[13px] text-status-warning" role="status">
            OFP {b?.flight.ofpVersion} is planned on {a.other}. Its fuel and weights are that aeroplane&apos;s.
          </p>
        )}
      </FormSection>
      {a.registration && (
        <>
          {asked && w.state !== "ours" && (
            <div className="flex items-center justify-between gap-2 px-1">
              <p className="text-[12px] text-muted-foreground" suppressHydrationWarning>
                {a.checkedAt ? `Checked ${clock(a.checkedAt)}` : "Not checked"}
              </p>
              <RecheckButton onClick={a.refresh} spinning={a.refreshing} label="Check where the aircraft is again" />
            </div>
          )}
          <FormSection title="Is It Here">
            <div className="px-4 py-3" role="status">
              <p className={cn("text-[17px] font-semibold leading-tight", w.late && a.status === "done" ? "text-status-warning" : "text-foreground")}>
                {a.status === "done" ? w.headline : whereLine(a, clock)}
              </p>
              {a.status === "done" && (w.flight || w.gate) ? (
                <p className="mt-0.5 text-[13px] tabular-nums text-muted-foreground">{[w.flight, w.gate ? `Gate ${w.gate}` : ""].filter(Boolean).join(" • ")}</p>
              ) : null}
            </div>
            {a.status === "done" && w.arrivalMs !== null && (
              <Line label={w.state === "ground" ? "Landed" : w.state === "air" ? "Lands" : w.state === "ours" ? "In" : "Due"}>
                {clock(w.arrivalMs)} <span className="text-muted-foreground">{w.arrivalMs < a.now && (w.state === "air" || w.state === "due") ? "due now" : inOrAgo(w.arrivalMs, a.now)}</span>
              </Line>
            )}
            {a.status === "done" && w.offMin !== null && question.offMs !== null && (
              <Line label="Engines Off at STD">
                {w.state === "ours" ? "" : "about "}
                {spanText(w.offMin)} <span className="text-muted-foreground">to {clock(question.offMs)}</span>
              </Line>
            )}
            {idle && <Line label="Warm-Up">{idle.text}</Line>}
            {a.status === "done" && w.late && <p className="row-divider px-4 py-2.5 text-[13px] text-status-warning">Under 30 minutes to turn it round by your STD.</p>}
            {a.type && (
              <OwnNote
                label={`Warm-Up Note · ${a.type}`}
                value={warmUp?.notes ?? ""}
                placeholder="Anything this engine needs besides"
                foot={rule.longMin === null ? "Set the idle minutes in Settings › Company Rules." : undefined}
                onCommit={(t) => save(a.type, t)}
              />
            )}
          </FormSection>
          <FormSection title="Defects">
            <OwnNote
              label={a.registration}
              value={defects?.notes ?? ""}
              placeholder="Deferred items, as you find them"
              onCommit={(t) => save(a.registration, t)}
              foot={defects?.notes?.trim() ? `Noted ${formatDayAt(defects.updatedAt ?? defects.createdAt, undefined, { weekday: false })}. Verify against the tech log.` : "Kept for this aeroplane's next flight. The package lists none: verify on board."}
            />
            {mel && (
              <Line label="MEL Fuel">
                {kg(mel.kg)}kg{mel.note ? <span className="text-muted-foreground"> {mel.note}</span> : null}
              </Line>
            )}
          </FormSection>
        </>
      )}
    </div>
  )
}

/* ── all of it, worked out once ──────────────────────────────────────────── */

export interface FlightAnswers {
  wx: ReturnType<typeof useBriefingWeather>
  verdicts: StationVerdict[]
  sigmets: RouteSigmet[]
  notams: SignificantNotam[]
  intams: { intam: Intam; why: string }[]
  choice: FuelChoice
  plan: FuelPlan
  reasons: FuelReason[]
  verdict: FuelVerdict
}

const PLANNED: FuelChoice = { blockKg: null, zfwKg: null }

export function useFuelChoice(flightId: string | null): FuelChoice {
  const note = useBriefingNote("flight", flightId)
  const blockKg = note?.blockKg ?? null
  const zfwKg = note?.zfwKg ?? null
  return React.useMemo(() => (blockKg === null && zfwKg === null ? PLANNED : { blockKg, zfwKg }), [blockKg, zfwKg])
}

/** @param flightId the briefing's id, whose own block and ZFW are kept under it; null for one prepared from another flight's. */
export function useFlightAnswers(b: Briefing, flightId: string | null): FlightAnswers {
  const wx = useBriefingWeather(b)
  const choice = useFuelChoice(flightId)
  const ends = React.useMemo(() => [b.flight.dep, b.flight.arr], [b])
  const info = useAirportInfo(ends, true)
  const verdicts = React.useMemo(() => flightWeather(b, wx.briefs), [b, wx.briefs])
  const notams = React.useMemo(() => significantNotams(b, Object.fromEntries(Object.entries(info).map(([id, i]) => [id, i?.runways.map((r) => r.id)]))), [b, info])
  const sigmets = React.useMemo(() => {
    const t = flightClock(b)
    return t ? routeSigmets(b, t.depMs, t.arrMs) : []
  }, [b])
  const intams = React.useMemo(() => relevantIntams(b), [b])
  const plan = React.useMemo(() => fuelPlan(b, choice), [b, choice])
  const { reasons, verdict } = React.useMemo(() => {
    const dest = verdicts.find((v) => v.role === "destination")
    const holds = worstConcern((dest?.concerns ?? []).filter(couldHold))
    const alternates: AlternateState[] = b.alternates.map((a) => {
      const v = verdicts.find((x) => x.role === "alternate" && x.icao === a.icao)
      const shut = notams.find((n) => n.why === "Alternate" && n.location === a.icao && n.severity === "stop" && !n.checkTimes)
      const below = v?.concerns.find((c) => c.severity === "unsuitable")
      const storm = worstConcern((v?.concerns ?? []).filter(couldHold))
      return { icao: a.icao, unusable: shut ? shut.headline : below ? `${concernText(below)}, below minima` : null, caution: storm ? concernText(storm) : null }
    })
    const reasons = fuelReasons(b, plan, {
      destination: holds ? { text: concernText(holds), belowMinima: holds.severity === "unsuitable" } : null,
      alternates,
      others: [
        ...notams.filter((n) => n.fuel && n.severity !== "note").map((n) => ({ about: n.location, text: /only .* open$/.test(n.headline) ? `${n.headline}: arrivals share one runway.` : /CTOT/.test(n.headline) ? `${n.headline}: a slot can hold you on the ground.` : `${n.headline}.`, severity: n.severity === "stop" ? ("stop" as const) : ("caution" as const) })),
        ...sigmets.filter((s) => s.onRoute).map((s) => ({ about: "Route", text: `${s.phenomenon} ${s.where}: allow for going round it.`, severity: "caution" as const })),
      ],
    })
    return { reasons, verdict: fuelVerdict(b, plan, alternates, reasons) }
  }, [b, plan, verdicts, notams, sigmets])
  return React.useMemo(() => ({ wx, verdicts, sigmets, notams, intams, choice, plan, reasons, verdict }), [wx, verdicts, sigmets, notams, intams, choice, plan, reasons, verdict])
}

export const toneClass = (t: "stop" | "caution" | "note" | null | undefined) => (t === "stop" ? "text-destructive" : t === "caution" ? "text-status-warning" : undefined)

/** Whether the forecasts the fuel turns on — the destination and the planned alternate — reach the flight's times there. */
const forecastIn = (a: FlightAnswers) => {
  const dest = a.verdicts.find((v) => v.role === "destination")
  const alt = a.verdicts.find((v) => v.role === "alternate")
  return dest?.taf === "covers" && (!alt || alt.taf === "covers")
}

/* ── Weather ─────────────────────────────────────────────────────────────── */

const wxHeld = (a: FlightAnswers) => a.verdicts.some((v) => v.taf !== "none")

export function weatherSummary(a: FlightAnswers): string {
  if (!wxHeld(a)) return a.wx.loading ? "Getting the weather…" : "No forecast to read"
  const main = a.verdicts.filter((v) => v.role !== "enroute")
  const bad = main.filter((v) => v.tone).map((v) => `${v.icao} ${concernText(worstConcern(v.concerns)!)}`)
  const unread = main.filter((v) => !v.tone && v.taf !== "covers").map((v) => v.icao)
  const enroute = a.verdicts.filter((v) => v.role === "enroute" && v.tone).length
  const parts = [...bad.slice(0, 3), bad.length > 3 ? `${bad.length - 3} more` : "", a.sigmets.length ? `${a.sigmets.length} SIGMET${a.sigmets.length > 1 ? "s" : ""}` : "", enroute ? `${enroute} en route` : "", unread.length ? `No forecast for the time at ${[...new Set(unread)].join(", ")}` : ""]
  return parts.filter(Boolean).join(" • ") || "Nothing significant at your times"
}

export const weatherTone = (a: FlightAnswers) => (a.verdicts.some((v) => v.role !== "enroute" && v.tone === "stop") ? "stop" : a.verdicts.some((v) => v.role !== "enroute" && v.tone) || a.sigmets.some((s) => s.onRoute) ? "caution" : null)

/** One airport: what is forecast over the flight's time there, its reports a tap under it. */
function VerdictRow({ v, wx, clock, now, say }: { v: StationVerdict; wx: FlightAnswers["wx"]; clock: (ms: number) => string; now: number; say?: string }) {
  const [open, setOpen] = React.useState(false)
  const name = useAirportByIcao(v.icao)?.name ?? ""
  const brief = wx.briefs.find((s) => s.station === v.icao)
  return (
    <div className="row-divider">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-12 w-full items-start gap-2 px-4 py-2.5 text-left">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-foreground">
            {v.icao}
            {name ? <span className="font-normal text-muted-foreground"> · {name}</span> : null}
          </span>
          {v.concerns.map((c, i) => (
            <span key={i} className={cn("mt-0.5 block text-[13px] font-medium leading-snug tabular-nums", c.severity === "unsuitable" ? "text-destructive" : "text-status-warning")}>
              {concernText(c)}
              <span className="font-normal text-muted-foreground">
                {" "}
                · {clock(c.fromMs)}–{clock(c.toMs)}
                {c.severity === "unsuitable" ? " · below minima" : ""}
              </span>
            </span>
          ))}
          {(v.concerns.length === 0 || v.taf === "outside") && (
            <span className="mt-0.5 block text-[13px] leading-snug tabular-nums text-muted-foreground">
              {v.taf === "none" ? (wx.loading ? "Getting the TAF…" : "No TAF") : v.taf === "outside" ? `The TAF does not cover ${clock(v.fromMs)}–${clock(v.toMs)}` : `Nothing significant ${clock(v.fromMs)}–${clock(v.toMs)}`}
            </span>
          )}
        </span>
        <span className="mt-0.5 flex shrink-0 items-center gap-1.5">
          {say && <span className="text-[11px] uppercase tracking-[0.08em] text-muted-foreground">{say}</span>}
          <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform duration-200", open && "rotate-180")} aria-hidden />
        </span>
      </button>
      <Fold open={open}>{open && <div className="border-t border-border/70 px-4 py-3">{brief ? <StationWeather b={brief} clock={clock} now={now} /> : <p className="text-[12px] text-muted-foreground">No weather</p>}</div>}</Fold>
    </div>
  )
}

export function WeatherSection({ b, a, prepared = false }: { b: Briefing; a: FlightAnswers; prepared?: boolean }) {
  const { wx, verdicts, sigmets } = a
  const { preferences } = usePreferences()
  const clock = React.useCallback((ms: number) => formatZulu(ms, preferences.display), [preferences.display])
  const [now] = React.useState(Date.now)
  const [quiet, setQuiet] = React.useState(false)
  const ends = verdicts.filter((v) => v.role === "departure" || v.role === "destination").sort((x) => (x.role === "destination" ? -1 : 1))
  const alternates = verdicts.filter((v) => v.role === "alternate")
  const enroute = verdicts.filter((v) => v.role === "enroute")
  const loud = enroute.filter((v) => v.tone)
  const rest = enroute.filter((v) => !v.tone)
  const unread = rest.filter((v) => v.taf !== "covers").length
  const row = (v: StationVerdict, say?: string) => <VerdictRow key={`${v.role}:${v.icao}`} v={v} wx={wx} clock={clock} now={now} say={say} />
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 px-1">
        {/* The Flight Deck's weather card says it the same way: the status
            words beside a re-check icon — no "Refresh" button (the owner, Dec
            2026: not apt; the reports follow by themselves every ten minutes). */}
        <p className="text-[12px] text-muted-foreground" suppressHydrationWarning>
          {weatherStatus({ ...wx, asked: true, checkedAt: wx.weather?.checkedAt ?? null, sourceAt: null, stale: !!wx.weather?.stale }, clock) ?? "Read over the flight's times"}
        </p>
        <RecheckButton onClick={wx.refresh} spinning={wx.refreshing} label="Check the weather again" />
      </div>
      <FormSection title="Flight">{ends.map((v) => row(v, v.role === "departure" ? "Departure" : "Destination"))}</FormSection>
      {alternates.length > 0 && <FormSection title="Alternates">{alternates.map((v) => row(v))}</FormSection>}
      <FormSection title="SIGMETs · from the package">
        {sigmets.map((s, i) => (
          <div key={i} className="row-divider px-4 py-2.5">
            <p className={cn("text-[14px] font-semibold tabular-nums", s.onRoute ? "text-status-warning" : "text-foreground")}>
              {[`${s.phenomenon} ${s.where}`, s.top].filter(Boolean).join(" · ")}
              <span className="font-normal text-muted-foreground">
                {" "}
                · {clock(s.fromMs)}–{clock(s.toMs)}
              </span>
            </p>
            <p data-selectable className="mt-0.5 break-words text-[12px] leading-snug text-muted-foreground">
              {s.text}
            </p>
          </div>
        ))}
        {sigmets.length === 0 && (
          <p className="px-4 py-3 text-[13px] text-muted-foreground">
            {prepared
              ? "They come with this flight's own brief."
              : b.sigmets === undefined
              ? "Import this package again to read its SIGMETs."
              : b.sigmets.length
                ? "None over your route at your times. They last a few hours, so check for newer ones."
                : "The package carries none. They last a few hours, so check for newer ones."}
          </p>
        )}
      </FormSection>
      {enroute.length > 0 && (
        <FormSection title="En Route">
          {loud.map((v) => row(v))}
          {rest.length > 0 && (
            <>
              <FoldButton open={quiet} onClick={() => setQuiet((o) => !o)}>
                {rest.length} {loud.length ? "more" : "airports"}
                {unread > 0 ? ` · ${unread} with no forecast for your times` : " · nothing significant"}
              </FoldButton>
              <Fold open={quiet}>{quiet && rest.map((v) => row(v))}</Fold>
            </>
          )}
        </FormSection>
      )}
    </div>
  )
}

/* ── NOTAMs ──────────────────────────────────────────────────────────────── */

export function notamSummary(a: FlightAnswers, counts?: { flagged: number; new: number }): string {
  const lead = a.notams.find((n) => n.severity !== "note") ?? a.notams[0]
  const more = a.notams.length - 1
  return [
    lead ? `${lead.location} ${lead.headline}` : "Nothing found that affects this flight",
    more > 0 ? `${more} more that matter` : "",
    a.intams.length ? `${a.intams.length} INTAM${a.intams.length > 1 ? "s" : ""}` : "",
    counts?.flagged ? `${counts.flagged} flagged` : "",
    counts?.new ? `${counts.new} new` : "",
  ]
    .filter(Boolean)
    .join(" • ")
}

export const notamTone = (a: FlightAnswers, counts?: { flagged: number }) => (a.notams.some((n) => n.severity === "stop") ? "stop" : a.notams.some((n) => n.severity === "caution") || counts?.flagged ? "caution" : null)

const ROLE_ORDER = ["Departure", "Destination", "Alternate", "On route", "En route airport"]

/** What matters to this flight, by where it bears, over the whole bulletin. */
export function SignificantSection({ a, view, briefingId }: { a: FlightAnswers; view: (n: SignificantNotam) => NotamView; briefingId: string }) {
  const groups = ROLE_ORDER.map((why) => ({ why, list: a.notams.filter((n) => n.why === why) })).filter((g) => g.list.length)
  return (
    <>
      <FormSection title="For This Flight">
        {groups.length === 0 && <p className="px-4 py-3 text-[13px] text-muted-foreground">Nothing found that closes or takes away something this flight plans to use.</p>}
        {groups.map((g) => (
          <div key={g.why}>
            <p className="px-4 pb-0.5 pt-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{g.why}</p>
            {g.list.map((n) => (
              <NotamRow key={n.key} v={view(n)} briefingId={briefingId} lead={{ headline: `${n.location} ${n.headline}`, why: n.why, severity: n.severity, checkTimes: n.checkTimes }} />
            ))}
          </div>
        ))}
        <p className="border-t border-border/70 px-4 py-2.5 text-[12px] text-muted-foreground">Picked by their words and times, as an aid. The whole bulletin is below.</p>
      </FormSection>
      {a.intams.length > 0 && <IntamRows title="INTAMs for This Flight" list={a.intams} />}
    </>
  )
}

export function IntamRows({ title, list }: { title?: string; list: readonly { intam: Intam; why?: string }[] }) {
  const [open, setOpen] = React.useState<string | null>(null)
  return (
    <FormSection title={title}>
      {list.map(({ intam: i, why }) => (
        <div key={i.id} className="border-b border-border/70 last:border-b-0">
          <button type="button" aria-expanded={open === i.id} onClick={() => setOpen((o) => (o === i.id ? null : i.id))} className="flex min-h-12 w-full items-start gap-3 px-4 py-2.5 text-left">
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-semibold tabular-nums text-muted-foreground">{[i.id, why].filter(Boolean).join(" · ")}</span>
              <span className={cn("block text-[14px] leading-snug text-foreground", open !== i.id && "line-clamp-2")}>{i.title}</span>
            </span>
            <ChevronDown className={cn("mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200", open === i.id && "rotate-180")} aria-hidden />
          </button>
          <Fold open={open === i.id}>
            {open === i.id && (
              <div className="space-y-1.5 px-4 pb-3">
                <Blocks blocks={reflowLines(i.body.split("\n"))} />
                {i.auth ? <p className="text-[11px] text-muted-foreground">Auth: {i.auth}</p> : null}
              </div>
            )}
          </Fold>
        </div>
      ))}
    </FormSection>
  )
}

/* ── Fuel ────────────────────────────────────────────────────────────────── */

const extraText = (p: FuelPlan) => (p.extraKg === null ? "—" : `${kg(p.extraKg)}${p.extraMin !== null ? ` / ${spanText(p.extraMin)}` : ""}`)

export function fuelSummary(a: FlightAnswers): string {
  const p = a.plan
  return [
    `Block ${kg(p.blockKg)}${p.chosen ? ", yours" : ""}`,
    `Extra ${extraText(p)}`,
    a.verdict.text,
    a.reasons.length ? `${a.reasons.length} to weigh` : "",
    forecastIn(a) ? "" : "Forecast not in for your times",
  ]
    .filter(Boolean)
    .join(" • ")
}

export const fuelTone = (a: FlightAnswers) => (a.reasons.some((r) => r.severity === "stop") || !a.verdict.covered || (a.plan.spareKg !== null && a.plan.spareKg < 0) ? "stop" : a.reasons.length ? "caution" : null)

/** A figure typed in kilograms, or in tonnes as the MCDU takes it: "14500", "14.5". */
export function readKg(text: string): number | null {
  const n = Number(text.replace(/[,\s]|kg/gi, ""))
  if (!text.trim() || !Number.isFinite(n) || n <= 0) return null
  return Math.round(n < 200 ? n * 1000 : n)
}

function KgRow({ label, value, planned, onCommit }: { label: string; value: number | null; planned: number | null; onCommit: (kg: number | null) => void }) {
  const [draft, setDraft] = React.useState<string | null>(null)
  const shown = value === null ? "" : kg(value)
  const commit = () => {
    if (draft === null) return
    const next = readKg(draft)
    setDraft(null)
    const settled = next === planned ? null : next
    if (settled !== value) onCommit(settled)
  }
  return (
    <SettingsRow
      label={label}
      description={value !== null ? `OFP ${kg(planned)}` : undefined}
      value={draft ?? shown}
      placeholder={kg(planned)}
      inputMode="decimal"
      onChange={(t) => {
        // The swipe's Clear empties it with no field focused: back to the OFP's at once.
        if (t === "" && draft === null) onCommit(null)
        else setDraft(t)
      }}
      onBlur={commit}
    />
  )
}

export function FuelSection({ b, a, flightId }: { b: Briefing; a: FlightAnswers; flightId: string }) {
  const { plan, choice, reasons } = a
  const set = (patch: Partial<FuelChoice>) => void saveBriefingNote("flight", flightId, patch).then(refreshBriefingCaches)
  const added = b.fuel.additionalReasons.filter((r) => r.kg > 0)
  const topup = b.fuel.topup60.kg ?? 0
  const hold = (min: number) => (plan.holdKgPerMin === null ? null : Math.ceil((plan.holdKgPerMin * min) / 10) * 10)
  const planned = b.fuel.inTanks.kg
  return (
    <div className="space-y-3">
      <FormSection title={`Fuel · kg${plan.chosen ? " · yours" : ""}`}>
        <p className={cn("border-b border-border/70 px-4 py-3 text-[17px] font-semibold leading-tight", a.verdict.covered ? "text-foreground" : "text-destructive")} role="status">
          {a.verdict.text}
        </p>
        <div className="grid grid-cols-3 divide-x divide-border/70">
          <Fig label="Block" value={kg(plan.blockKg)} sub={plan.chosen ? `OFP ${kg(planned)}` : undefined} />
          <Fig label="Extra" value={kg(plan.extraKg)} sub={plan.extraMin !== null ? `${spanText(plan.extraMin)} holding` : undefined} />
          <Fig label="Can Add" value={plan.spareKg !== null ? kg(Math.max(0, plan.spareKg)) : "—"} sub={plan.spareLimit ? `to ${plan.spareLimit}` : undefined} />
        </div>
        {plan.spareKg !== null && plan.spareKg < 0 && (
          <p className="border-t border-border/70 px-4 py-2.5 text-[13px] font-medium text-destructive" role="alert">
            {kg(-plan.spareKg)}kg over {plan.spareLimit}.
          </p>
        )}
        {(added.length > 0 || topup > 0) && (
          <Line label="In the Extra">
            {[...added.map((r) => `${r.note ? r.note.toLowerCase().replace(/\bftl\b/, "FTL") : r.reason} ${kg(r.kg)}`), topup > 0 ? `60 min top-up ${kg(topup)}` : ""].filter(Boolean).join(" • ")}
          </Line>
        )}
      </FormSection>
      <FormSection title="What Bears on It">
        {reasons.map((r, i) => (
          <div key={i} className="row-divider px-4 py-2.5">
            <p className="text-[14px] leading-snug text-foreground">
              <span className={cn("font-semibold", toneClass(r.severity))}>{r.about}</span> {r.text}
            </p>
            {r.moreKg && planned !== null ? (
              <p className="mt-0.5 text-[13px] tabular-nums text-muted-foreground">
                {kg(r.moreKg)}kg more would cover it: block {kg((plan.blockKg ?? planned) + r.moreKg)}.
              </p>
            ) : null}
          </div>
        ))}
        {!forecastIn(a) && (
          <p className="row-divider px-4 py-2.5 text-[13px] text-muted-foreground">The forecast for {b.flight.arr} or its alternate does not cover your times yet, so weather is not counted here.</p>
        )}
        {reasons.length === 0 && (
          <p className="px-4 py-3 text-[13px] text-muted-foreground">
            {forecastIn(a) ? "Nothing found in the weather or NOTAMs asks for more than the OFP." : "Nothing in the NOTAMs asks for more than the OFP."}
          </p>
        )}
      </FormSection>
      <FormSection title="Your Block">
        <KgRow label="Block" value={choice.blockKg} planned={planned} onCommit={(v) => set({ blockKg: v })} />
        <KgRow label="ZFW" value={choice.zfwKg} planned={b.weights.zfw.planned} onCommit={(v) => set({ zfwKg: v })} />
        {planned !== null && plan.holdKgPerMin !== null && (
          <div className="row-divider flex flex-wrap gap-2 px-4 py-3">
            {[15, 30, 60].map((m) => (
              <button key={m} type="button" aria-pressed={choice.blockKg === planned + hold(m)!} onClick={() => set({ blockKg: planned + hold(m)! })} className={cn("h-9 rounded-full px-3.5 text-[13px] font-medium tabular-nums", choice.blockKg === planned + hold(m)! ? "control-surface control-surface-primary" : "control-surface")}>
                +{m} min <span className="opacity-70">{kg(hold(m))}</span>
              </button>
            ))}
            {plan.chosen && (
              <button type="button" onClick={() => set({ blockKg: null, zfwKg: null })} className="control-surface h-9 rounded-full px-3.5 text-[13px] font-medium">
                Back to OFP
              </button>
            )}
          </div>
        )}
        <Line label="TOW">
          {kg(plan.towKg)} <span className="text-muted-foreground">max {kg(Math.min(b.weights.tow.max ?? Infinity, b.rtow?.rtowKg ?? Infinity) === Infinity ? null : Math.min(b.weights.tow.max ?? Infinity, b.rtow?.rtowKg ?? Infinity))}</span>
        </Line>
        <Line label="LW">
          {kg(plan.lwKg)} <span className="text-muted-foreground">max {kg(b.weights.lw.max)}</span>
        </Line>
        {b.fuel.burnPerTonneZfw !== null && <Line label="Burn to Carry 1,000">+{b.fuel.burnPerTonneZfw}</Line>}
        <p className="px-4 pb-3 pt-2 text-[12px] text-muted-foreground">Init B follows these. Minutes are holding at the final reserve&apos;s rate.</p>
      </FormSection>
    </div>
  )
}
