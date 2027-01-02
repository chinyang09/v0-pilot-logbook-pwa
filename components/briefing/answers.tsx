"use client"

/**
 * What the brief ANSWERS (the owner, Dec 2026: "I do not just want a parser
 * only. I want the brief to answer important questions"), worked out once for
 * every page that says it:
 *
 * | | the question | answered from |
 * |---|---|---|
 * | Aircraft | which one, is it here, how long will its engines have been off, what is wrong with it | its registration's movements (or our own leg before), the pilot's defects kept per aeroplane |
 * | Weather | is anything forecast where and when we would be there | live TAFs over the flight's times (`flight-wx.ts`), the package's SIGMETs over the route |
 * | NOTAMs | which of the seventy matter | `significant.ts`, INTAMs that name this flight |
 * | Fuel | how much, what is it holding, does what was found above ask for more | `fuel.ts` — it reads the other two |
 *
 * Nominal is unlit (dark cockpit), and what could not be read is said as that,
 * never as clear.
 */

import * as React from "react"
import useSWR from "swr"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import { normalizeRegistration } from "@/lib/utils/string"
import { expectedInMs } from "@/lib/utils/flight-day"
import { withProvisionalTimes } from "@/lib/utils/tracked-times"
import { lookup } from "@/lib/lookup/client"
import { FormSection } from "@/components/ui/form-section"
import { useAirportByIcao } from "@/hooks/data"
import { useRunwayLists } from "@/hooks/use-runways"
import { useAirportsByIcao } from "@/hooks/data/use-airports-by-icao"
import { hasCoordinates } from "@/lib/utils/flight-calculations"
import { useBriefingNote } from "@/hooks/data/use-briefings"
import { useMinute } from "@/hooks/use-minute"
import type { ComingAircraft } from "@/hooks/use-expected-times"
import { seenDown, whereaboutsAnswer, type WhereaboutsAnswer } from "@/lib/lookup/duty-lookups"
import { aeroplaneAnswer, type AeroplaneAnswer } from "@/lib/briefing/aeroplane"
import { concernText, couldHold, flightWeather, worstConcern, type StationVerdict } from "@/lib/briefing/flight-wx"
import { fuelPlan, fuelReasons, fuelVerdict, spanText, type AlternateState, type FuelChoice, type FuelPlan, type FuelReason, type FuelVerdict } from "@/lib/briefing/fuel"
import { intamAsks, plainWords } from "@/lib/briefing/plain"
import { AskLine } from "./notam-row"
import { atTimes, relevantIntams, shutEnRoute, significantNotams, type ShutAirport, type SignificantNotam } from "@/lib/briefing/significant"
import { flightClock, type FlightClock } from "@/lib/briefing/flight-clock"
import { routeSigmets, type RouteSigmet } from "@/lib/briefing/sigmet"
import { reflowLines } from "@/lib/briefing/notam-text"
import { stationsOf, type Briefing, type Intam } from "@/lib/briefing/types"
import type { FlightLog } from "@/types/entities/flight.types"
import { Blocks, Fold, useBriefingWeather } from "./parts"
import { useAirportCode } from "@/hooks/use-airport-code"
import type { AirportCodes } from "@/lib/airports/airport-codes"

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
  /** When it is now expected to leave, where that is not the schedule. */
  leavesMs: number | null
  /** None assigned yet: the one it is expected on, and the flight bringing it (`useComingAircraft`). */
  coming?: ComingAircraft | null
}

const HOUR = 3_600_000
/** The aeroplane's movements are asked from a day before our off until it has gone. */
const ASK_BEFORE_MS = 24 * HOUR

export interface AircraftAnswer {
  registration: string
  type: string
  /** The OFP's aeroplane where it is another one than the logbook's. */
  other: string
  /** None assigned: the one expected ("" where only its flight is known). Null where nothing is. */
  expected: string | null
  answer: AeroplaneAnswer
  /** Too early to ask, already gone, being asked, no answer, or answered. */
  status: "early" | "gone" | "none" | "loading" | "failed" | "done"
  /** On blocks at the other end. */
  flown: boolean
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
  const { short } = useAirportCode()

  const own = React.useMemo(() => {
    const b = q.before ? withProvisionalTimes([q.before])[0] : null
    if (!b || !reg || normalizeRegistration(b.aircraftReg || "") !== reg || b.arrivalIcao !== q.dep) return null
    const inMs = expectedInMs(b)
    return inMs === null ? null : { flightNumber: b.flightNumber || "your last sector", inMs, landed: !!b.inTime }
  }, [q.before, q.dep, reg])

  const gone = !!q.flight?.outTime
  const early = offMs !== null && offMs - now > ASK_BEFORE_MS
  const past = offMs !== null && now - offMs > 6 * HOUR
  const key = reg.length >= 3 && offMs !== null && !own && !gone && !early && !past ? `lookup:where:${reg}:${offMs}` : null
  const { data, isValidating, mutate } = useSWR<WhereaboutsAnswer>(key, async () => seenDown(whereaboutsAnswer(await lookup.aircraftWhereabouts(registration, new Date(offMs!).toISOString(), { before: q.flight?.flightNumber })), lookup), {
    revalidateOnFocus: false,
    dedupingInterval: 2 * 60_000,
    refreshInterval: 5 * 60_000,
  })
  const refresh = React.useCallback(() => void mutate(), [mutate])
  const coming = !reg ? (q.coming ?? null) : null
  const whereabouts = data?.status === "done" ? data.whereabouts : (coming?.whereabouts ?? null)
  const answer = React.useMemo(() => aeroplaneAnswer({ whereabouts, own, offMs, leavesMs: q.leavesMs, dep: q.dep, nowMs: now, code: short }), [whereabouts, own, offMs, q.leavesMs, q.dep, now, short])
  const status: AircraftAnswer["status"] = !reg
    ? coming?.whereabouts && !gone && !past
      ? "done"
      : "none"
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
  return { registration, type, other, expected: coming ? coming.registration : null, answer, status, flown: !!q.flight?.inTime, checkedAt: data?.status === "done" ? data.checkedAt : null, now, refreshing: isValidating, refresh }
}

export const inOrAgo = (ms: number, now: number) => {
  const m = Math.round(Math.abs(ms - now) / 60_000)
  const span = m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`
  return ms > now ? `in ${span}` : `${span} ago`
}

/** Where it is, in one line: "On the ground · 09:05Z", "In the air · lands 10:00Z, in 45m". */
export function whereLine(a: AircraftAnswer, clock: (ms: number) => string): string {
  const { answer: w } = a
  if (a.status === "loading") return "Finding it…"
  if (a.status === "failed") return "Could not be checked"
  if (a.status === "early") return "Shown from a day before"
  if (a.status === "gone") return a.flown ? "Flown" : "Off blocks"
  if (a.status === "none") return a.registration ? "Not tracked" : ""
  if (w.arrivalMs === null) return w.headline
  const at = clock(w.arrivalMs)
  if (w.state === "ground") return `${w.headline} · landed ${at}, ${inOrAgo(w.arrivalMs, a.now)}`
  if (w.state === "ours") return `${w.headline} · in ${at}`
  return `${w.headline} · ${w.state === "air" ? "lands" : "due"} ${at}, ${w.arrivalMs < a.now ? "now" : inOrAgo(w.arrivalMs, a.now)}`
}

/* ── all of it, worked out once ──────────────────────────────────────────── */

export interface FlightAnswers {
  wx: ReturnType<typeof useBriefingWeather>
  verdicts: StationVerdict[]
  sigmets: RouteSigmet[]
  notams: SignificantNotam[]
  /** Along the way, with no runway open to it as it passes. */
  shut: ShutAirport[]
  intams: { intam: Intam; why: string }[]
  choice: FuelChoice
  plan: FuelPlan
  reasons: FuelReason[]
  verdict: FuelVerdict
  /** Airports as the pilot reads them, for the lines made of these. */
  codes: AirportCodes
  /** On blocks hours ago: today's forecasts and "not in yet" are nothing to a flight that is flown. */
  over: boolean
}

const OVER_AFTER_MS = 3 * 3_600_000

const PLANNED: FuelChoice = { blockKg: null, zfwKg: null }

function useFuelChoice(flightId: string | null): FuelChoice {
  const note = useBriefingNote("flight", flightId)
  const blockKg = note?.blockKg ?? null
  const zfwKg = note?.zfwKg ?? null
  return React.useMemo(() => (blockKg === null && zfwKg === null ? PLANNED : { blockKg, zfwKg }), [blockKg, zfwKg])
}

/** @param flightId the briefing's id, whose own block and ZFW are kept under it; null for one prepared from another flight's. */
/** @param left it has gone: a take-off slot is behind it. */
export function useFlightAnswers(plan0: Briefing, flightId: string | null, expected: FlightClock | null, left = false): FlightAnswers {
  // The plan at the hours it will be flown: its forecasts, NOTAMs and SIGMETs are read there.
  const b = React.useMemo(() => (expected ? atTimes(plan0, expected) : plan0), [plan0, expected])
  const wx = useBriefingWeather(b)
  const codes = useAirportCode()
  const choice = useFuelChoice(flightId)
  const enroute = React.useMemo(() => stationsOf(b).filter((s) => s.role === "enroute").map((s) => s.icao), [b])
  // The runways of every airport it could land at, along the way too: one with all of its shut has none.
  const landings = React.useMemo(() => [...new Set([b.flight.dep, b.flight.arr, ...b.alternates.map((x) => x.icao), ...enroute])].filter(Boolean), [b, enroute])
  const lists = useRunwayLists(landings)
  const runways = React.useMemo(() => Object.fromEntries(Object.entries(lists).map(([id, all]) => [id, all.map((r) => r.id)])), [lists])
  const places = useAirportsByIcao(enroute)
  const positions = React.useMemo(() => Object.fromEntries([...places].flatMap(([id, p]) => (hasCoordinates(p) ? [[id, { lat: p.latitude, lon: p.longitude }]] : []))), [places])
  const [opened] = React.useState(Date.now)
  const over = React.useMemo(() => opened > (flightClock(b)?.arrMs ?? Infinity) + OVER_AFTER_MS, [b, opened])
  const verdicts = React.useMemo(() => flightWeather(b, wx.briefs, positions), [b, wx.briefs, positions])
  const notams = React.useMemo(() => significantNotams(b, runways).filter((n) => !(left && n.slot)), [b, runways, left])
  const shut = React.useMemo(() => shutEnRoute(b, runways, positions), [b, runways, positions])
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
        ...notams.filter((n) => n.fuel && n.severity !== "note").map((n) => ({ about: n.location, text: /only .* open$/.test(n.headline) ? `${n.headline}: one runway to land on.` : /CTOT/.test(n.headline) ? `${n.headline}: slot.` : `${n.headline}.`, severity: n.severity === "stop" ? ("stop" as const) : ("caution" as const) })),
        ...sigmets.filter((s) => s.onRoute).map((s) => ({ about: "Route", text: `${s.phenomenon} ${s.where}.`, severity: "caution" as const })),
      ],
    })
    return { reasons, verdict: fuelVerdict(b, plan, alternates, reasons) }
  }, [b, plan, verdicts, notams, sigmets])
  return React.useMemo(() => {
    // The reasons are worked out in ICAO and said in the pilot's own.
    const named = [b.flight.dep, b.flight.arr, ...b.alternates.map((x) => x.icao)]
    const say = (t: string) => codes.text(t, named)
    return { wx, verdicts, sigmets, notams, shut, intams, choice, plan, codes, over, reasons: reasons.map((r) => ({ ...r, about: say(r.about), text: say(r.text) })), verdict: { ...verdict, text: say(verdict.text) } }
  }, [b, codes, over, wx, verdicts, sigmets, notams, shut, intams, choice, plan, reasons, verdict])
}

export const toneClass = (t: "stop" | "caution" | "note" | null | undefined) => (t === "stop" ? "text-destructive" : t === "caution" ? "text-status-warning" : undefined)

/** Of the forecasts the fuel turns on — the destination's and the planned alternate's — those that do not reach the flight's times there. */
export const notForecast = (a: FlightAnswers): string[] => {
  const dest = a.verdicts.find((v) => v.role === "destination")
  const alternate = a.verdicts.find((v) => v.role === "alternate")
  return [dest, alternate].flatMap((v) => (v && v.taf !== "covers" ? [a.codes.short(v.icao)] : []))
}

/* ── INTAMs ──────────────────────────────────────────────────────────────── */

/** `bare`: rows of a card that has others. */
export function IntamRows({ list, bare = false }: { bare?: boolean; list: readonly { intam: Intam; why?: string }[] }) {
  const [open, setOpen] = React.useState<string | null>(null)
  const asks = React.useMemo(() => new Map(list.map(({ intam }) => [intam.id, intamAsks(intam)])), [list])
  const rows = (
    <>
      {list.map(({ intam: i, why }) => (
        <div key={i.id} className="border-b border-border/70 last:border-b-0">
          <button type="button" aria-expanded={open === i.id} onClick={() => setOpen((o) => (o === i.id ? null : i.id))} className="flex min-h-12 w-full items-start gap-3 px-4 py-2.5 text-left">
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-semibold tabular-nums text-muted-foreground">{[i.id, why].filter(Boolean).join(" · ")}</span>
              <span className={cn("block text-[15px] leading-snug text-foreground", open !== i.id && "line-clamp-2")}>{plainWords(i.title)}</span>
              {asks.get(i.id) && <AskLine ask={asks.get(i.id)!} open={open === i.id} />}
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
    </>
  )
  return bare ? rows : <FormSection>{rows}</FormSection>
}
