"use client"

/**
 * DEPARTURE and ARRIVAL — one end of the flight on one page, read down it in
 * the order it is flown: the runway, large, with what is flown off or onto it
 * and the wind on it now; then each step with what the plan, the NOTAMs and
 * the pilot's own notes say of it, for THAT runway alone.
 *
 * The runway is the OFP's until the pilot takes another (the ATIS changed, or
 * there is no brief yet), and which of those it is is said. The notes are the
 * route's (`note:route:WSSS-ZGHA`), so the same page is the flight's with no
 * brief, and the Notes page's.
 */

import * as React from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { NO_RUNWAYS, RunwayDiagram, windWords } from "@/components/dashboard/flight/runway-diagram"
import { skyOf, StationWeather } from "@/components/dashboard/flight/weather"
import { usePreferences } from "@/components/providers/preferences-provider"
import { Disclosure } from "@/components/ui/disclosure"
import { refreshBriefingCaches, useBriefingNote, useRouteNotes, useRunwaysShut } from "@/hooks/data/use-briefings"
import { useAirportCode } from "@/hooks/use-airport-code"
import { useAirportWeather } from "@/hooks/use-airport-weather"
import { useRunwayPick, type RunwayEndOf } from "@/hooks/use-runway-pick"
import { useRunways } from "@/hooks/use-runways"
import { firstContact } from "@/lib/briefing/frequencies"
import { optiClimbPlan } from "@/lib/briefing/opti-climb"
import { procedureNamed, procedureText } from "@/lib/briefing/procedure"
import { addForRunway, againstPlan, differsElsewhere, isRunway, noteForRunway, noteFromAnotherRoute, noteRunways, saysRunway } from "@/lib/briefing/runway-notes"
import { routeNotesText } from "@/lib/briefing/share-notes"
import { spanText } from "@/lib/briefing/fuel"
import { aboutRunway } from "@/lib/briefing/significant"
import { topOfDescent } from "@/lib/briefing/profile"
import { taxiwayClosures } from "@/lib/briefing/taxi"
import type { Briefing, BriefingAlternate } from "@/lib/briefing/types"
import { saveProcedureNote } from "@/lib/db"
import { runwayEnds } from "@/lib/runways/ends"
import { shutEnd } from "@/lib/briefing/runways-shut"
import { cn } from "@/lib/utils"
import { metarConditions, metarReadings, parseTaf, windAt, type ParsedTaf } from "@/lib/weather/brief"
import { favouredRunway, runwayEndsFromGeo, windOn, type WindOnRunway } from "@/lib/weather/runway-wind"
import { useMinute } from "@/hooks/use-minute"
import { formatInstant } from "@/lib/utils/tz-format"
import { stationLocal } from "@/lib/utils/station-local"
import type { ProcedureRow } from "@/types/entities/briefing.types"
import type { BriefModel } from "./brief-model"
import { BriefCard, LimitBar, OpenRow, Step, StepValue } from "./brief-parts"
import { Closures } from "./closures"
import { WxLines } from "./brief-page"
import { sentence } from "./mcdu-page"
import { IntamRows } from "./answers"
import { namesOf, notamAsks, plainLine } from "@/lib/briefing/plain"
import { NotamRow } from "./notam-row"
import { useNotamViews } from "./notam-views"
import { NoteText } from "./note-text"
import { AirportNotes, AirportNotesSection, EditedLine, ShareIconButton, shareNotes } from "./own-notes"
import { kg } from "./parts"

/** The rows of each end, in the order they are flown. */
const END_ROWS: Record<RunwayEndOf, ProcedureRow[]> = { dep: ["taxiOut", "sid"], arr: ["star", "app", "taxiIn"] }

export interface EndInput {
  end: RunwayEndOf
  /** "WSSS-ZGHA" */
  route: string
  /** What keeps the runway picked for a flight; null — for as long as it is looked at. */
  flightId?: string | null
  /** The brief, where there is one. */
  m?: BriefModel
  /** When the flight is due there, where no brief says it. */
  atMs?: number
  /** The weather there now is asked for (a flight's page; not the Notes page's). */
  live?: boolean
  /** The airport's own notes under it — not where they have a tab of their own. */
  airport?: boolean
}

/** One end's runway, and the pilot's notes for it beside what the plan and their other routes say. */
function useEnd({ end, route, flightId = null, m, atMs }: EndInput) {
  const b: Briefing | null = m?.b ?? null
  const from = m?.from
  const note = useBriefingNote("route", route)
  const codes = useAirportCode()
  const [kept, keep] = useRunwayPick(flightId, end)
  const [looked, look] = React.useState<string | null>(null)
  const pick = flightId ? kept : looked
  const setPick = flightId ? keep : look
  const icao = route.split("-")[end === "dep" ? 0 : 1]
  /** The OFP's, unless the brief is only another flight's to prepare from. */
  const planned = (b && !from ? (end === "dep" ? b.route.depRunway : b.route.arrRunway) : "") || null
  const runway = pick ?? planned
  const named = end === "dep" ? "sid" : "star"
  const noteOf = (row: ProcedureRow) => note?.procedures?.[row]?.sector ?? ""
  const elsewhere = useRouteNotes(note !== undefined)
  // How the pilot writes this airport's runways ("02", never "02L"), off the notes for its other routes.
  const sameEnd = elsewhere.filter((n) => n.ref !== route && n.ref.split("-")[end === "dep" ? 0 : 1] === icao).map((n) => n.procedures?.[named]?.sector ?? "")
  const geometry = useRunways([icao], true)[icao]
  const ends = runwayEnds(geometry)
  const noted = noteRunways(END_ROWS[end].map(noteOf))
  // Every end of the airport's, and any the notes or the plan name that it does not list.
  const options = [...ends, ...[...noted, ...(planned ? [planned] : []), ...(pick ? [pick] : [])].filter((r, i, all) => all.indexOf(r) === i && !ends.some((e) => isRunway(r, e)))]
  const { shut, words: shutWords } = useRunwaysShut(icao, (end === "dep" ? m?.times?.depMs : m?.times?.arrMs) ?? atMs, b && !from ? b.notams.items : null)
  const choose = (r: string) => setPick(r === runway && pick ? null : r === planned ? null : r)
  const save = (row: ProcedureRow, side: "plan" | "sector", text: string) => void saveProcedureNote(route, row, side, text).then(refreshBriefingCaches)
  const plannedName = procedureNamed(end === "dep" ? b?.sid : b?.star)
  const plannedText = end === "dep" ? procedureText(b?.sid, "SID") : procedureText(b?.star, "STAR", true)
  return { end, route, b, from, note, codes, icao, planned, pick, runway, named, noteOf, elsewhere, sameEnd, geometry, ends, options, shut, shutWords, choose, save, plannedName, plannedText } as const
}
type End = ReturnType<typeof useEnd>

/* ── the runway ──────────────────────────────────────────────────────────── */

function Hero({ e, m, metar, taf, atMs }: { e: End; m?: BriefModel; metar: string | null; taf: ParsedTaf | null; atMs: number | undefined }) {
  const { end, runway, planned, plannedText, from, b, codes, icao } = e
  const { display } = usePreferences().preferences
  const clock = (ms: number) => formatInstant(ms, display)
  const c = metar ? metarConditions(metar) : null
  const r = metar ? metarReadings(metar) : null
  const verdict = m?.a.verdicts.find((v) => v.icao === icao && v.role === (end === "dep" ? "departure" : "destination"))
  const brief = m?.a.wx.briefs.find((s) => s.station === icao)
  const sky = skyOf(c, brief?.metar?.hazards.find((h) => !/KT$/.test(h)))
  const track = runwayEndsFromGeo(e.geometry ?? []).find((x) => x.ident === runway)
  const on = track && c?.windDir != null && c.windKt ? windOn(track, c.windDir, c.windKt) : null
  // The wind forecast for when the flight is there, which is what the runway will turn on.
  const now = useMinute()
  const then = taf && atMs !== undefined && atMs - now > FORECAST_FROM_MS ? windAt(taf, atMs) : null
  const thenOn = then && track && then.dir !== null && then.kt ? windOn(track, then.dir, then.kt) : null
  const favours = then && !runway ? favouredRunway(runwayEndsFromGeo(e.geometry ?? []).filter((x) => !shutEnd(e.shut, x.ident)), then.dir, then.kt)?.ident : null
  // What is flown there: the plan's on its own runway, else what the pilot's note has for this one.
  const ownNote = runway && saysRunway(e.noteOf(e.named), runway) ? noteForRunway(e.noteOf(e.named), runway)?.replace(/\s*(?:\n| · )\s*/g, " ").trim() : null
  const flown = planned && runway === planned ? plannedText : ownNote && ownNote.length <= 28 ? ownNote : null
  const had = from && b ? (end === "dep" ? b.route.depRunway : b.route.arrRunway) : null
  const source = !runway
    ? null
    : runway === planned
      ? "OFP"
      : [flown ? "from your note" : "your pick", planned ? `OFP has ${planned}${plannedText ? ` · ${plannedText}` : ""}` : ""].filter(Boolean).join(" · ")
  const closed = runway ? shutEnd(e.shut, runway) : undefined
  const [reports, setReports] = React.useState(false)
  // The forecast in words: not once flown, and "nothing significant" only where no report stands over it.
  const forecast = verdict && m && !m.a.over && (verdict.concerns.length > 0 || !!verdict.freezing || verdict.taf !== "covers" || !c) ? verdict : null
  const line = [c && `${windWords(c.windDir, c.windKt) ?? ""}${c.gustKt ? ` G${c.gustKt}` : ""}`, r?.tempC != null ? `${r.tempC}°${r.dewC !== null ? `/${r.dewC}°` : ""}` : "", r?.qnhHpa ? `Q${r.qnhHpa}` : ""].filter(Boolean)
  return (
    <BriefCard>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-muted-foreground">{codes.code(icao)}</p>
          <p className={cn("font-bold leading-none tracking-tight tabular-nums text-foreground", runway ? "text-[3.6rem] max-[350px]:text-[3rem]" : "py-3 text-[1.35rem]")}>{runway ?? (e.options.length ? "Pick a runway" : "Runways not loaded")}</p>
          {flown && <p className="mt-1 text-[1.3rem] font-semibold leading-tight tabular-nums text-primary">{flown}</p>}
          {closed && <p className="mt-1 text-[14px] font-semibold tabular-nums text-status-warning first-letter:uppercase">{e.shutWords(closed)}</p>}
          {source && <p className="mt-1 text-[13px] tabular-nums text-muted-foreground">{source}</p>}
          {had && (
            <p className="mt-1 text-[13px] tabular-nums text-muted-foreground">
              {from} had {had}
              {plannedText ? ` · ${plannedText}` : ""}
            </p>
          )}
        </div>
        {!!e.geometry?.length && (
          <RunwayDiagram
            geometry={e.geometry}
            landing={end === "arr" ? runway : null}
            departing={end === "dep" ? runway : null}
            favoured={NO_RUNWAYS}
            windDir={c?.windDir}
            windKt={c?.windKt}
            gust={c?.gustKt}
            size={136}
            className="shrink-0 max-[350px]:hidden"
          />
        )}
      </div>
      {e.options.length > 1 && (
        <div role="group" aria-label={`${end === "dep" ? "Departure" : "Arrival"} runway`} className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 scrollbar-hide" data-no-swipe>
          {e.options.map((x) => {
            const s = shutEnd(e.shut, x)
            return (
              <button key={x} type="button" aria-pressed={x === runway} aria-label={s ? `${x}, ${e.shutWords(s)}` : undefined} onClick={() => e.choose(x)} className={cn("control-surface h-9 min-w-12 shrink-0 rounded-full px-3 text-[13px] font-medium tabular-nums", x === runway && "control-surface-primary", s && "line-through", s && x !== runway && "text-muted-foreground")}>
                {x}
              </button>
            )
          })}
        </div>
      )}
      {(c || forecast || then) && (
        <div className="mt-3 border-t border-border/70 pt-1">
          <button type="button" aria-expanded={reports} disabled={!brief} onClick={() => setReports((o) => !o)} className="flex min-h-11 w-full items-start gap-2 py-1.5 text-left" suppressHydrationWarning>
            <span className="min-w-0 flex-1 tabular-nums">
              {c && (
                <span className="block text-[15px] leading-snug text-foreground">
                  {line.join(" · ")}
                  {sky && <span className={cn(sky.warn && "font-medium text-status-warning")}> · {sky.text}</span>}
                </span>
              )}
              {on && (on.headKt !== 0 || on.crossKt > 0) && (
                <span className="block text-[14px] leading-snug text-muted-foreground">
                  <OnRunway on={on} />
                </span>
              )}
              {then && (
                <span className="block text-[14px] leading-snug text-muted-foreground">
                  Forecast {clock(atMs!)}: <span className="text-foreground">{windWords(then.dir, then.kt)}{then.gustKt ? ` G${then.gustKt}` : ""}</span>
                  {thenOn && (thenOn.headKt !== 0 || thenOn.crossKt > 0) && <> · <OnRunway on={thenOn} /></>}
                  {favours && ` · favours ${favours}`}
                </span>
              )}
              {forecast && m && <WxLines v={forecast} clock={m.clock} loading={m.a.wx.loading} />}
            </span>
            {brief && <ChevronDown className={cn("mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200", reports && "rotate-180")} aria-hidden />}
          </button>
          <Disclosure open={reports}>{reports && brief && m && <div className="pb-2"><StationWeather b={brief} clock={m.clock} now={m.now} /></div>}</Disclosure>
        </div>
      )}
    </BriefCard>
  )
}

/** Within the hour the report says it better. */
const FORECAST_FROM_MS = 3_600_000

const OnRunway = ({ on }: { on: WindOnRunway }) => (
  <>
    {on.headKt !== 0 && <span className={cn(on.headKt < 0 && "font-medium text-status-warning")}>{on.headKt < 0 ? `Tail ${-on.headKt}` : `Head ${on.headKt}`}</span>}
    {on.headKt !== 0 && on.crossKt > 0 && " · "}
    {on.crossKt > 0 && `Cross ${on.crossKt} from ${on.crossFrom === "R" ? "the right" : "the left"}`}
  </>
)

/* ── the pilot's note at a step ──────────────────────────────────────────── */

function OwnNoteFor({ e, row, label, closed }: { e: End; row: ProcedureRow; label: string; /** The taxiways shut at the flight's time. */ closed?: readonly string[] }) {
  const { note, runway, planned, named, elsewhere, route, codes, plannedName } = e
  const text = e.noteOf(row)
  const typedPlan = note?.procedures?.[row]?.plan ?? ""
  const plan = row === named && planned && runway === planned ? againstPlan(text, planned, plannedName) : null
  // Another of the pilot's notes has this procedure differently: said until the OFP has settled which is right.
  const differs = row === named && !plan ? differsElsewhere(elsewhere, route, row as "sid" | "star", text) : null
  const other = row === named && !text ? noteFromAnotherRoute(elsewhere, route, row as "sid" | "star", plannedName) : null
  // The runway the OFP plans, where the note has the others only: its own line, a tap away.
  const add = row === named && planned && !other ? addForRunway(text, planned, plannedName, e.sameEnd) : null
  return (
    <div className="mt-1.5 space-y-1.5">
      <NoteText label={`${label} note`} value={text} placeholder={`Add ${label === "STAR" || label === "SID" ? `your ${label}` : label.toLowerCase()} note`} onCommit={(t) => e.save(row, "sector", t)} runway={runway} runways={{ ends: e.ends, others: END_ROWS[e.end].map(e.noteOf) }} taxi={row === "taxiOut" || row === "taxiIn"} closed={closed} />
      {plan === "differs" && (
        <p className="text-[13px] font-medium text-status-warning">
          OFP has {plannedName} for {planned}
        </p>
      )}
      {typedPlan && <NoteText label={`${label} OFP note`} value={typedPlan} onCommit={(t) => e.save(row, "plan", t)} className="text-muted-foreground" />}
      {other && (
        <button type="button" onClick={() => e.save(row, "sector", other.text)} className="control-surface flex min-h-9 max-w-full flex-col items-start rounded-[18px] px-3 py-1.5 text-left">
          <span className="text-[13px] font-semibold text-foreground">Use {codes.route(other.route)}&apos;s</span>
          <span className="whitespace-pre-line text-[13px] leading-snug text-muted-foreground">{other.text}</span>
        </button>
      )}
      {add && (
        <button type="button" onClick={() => e.save(row, "sector", add.text)} className="control-surface inline-flex min-h-9 items-center rounded-full px-3 text-[13px] font-semibold tabular-nums text-foreground">
          Add {add.line}
        </button>
      )}
      {differs && (
        <p className="text-[13px] font-medium text-status-warning">
          {codes.route(differs.route)} has {differs.runways.map((r) => `${r.runway}: ${r.designator}`).join(", ")}
        </p>
      )}
    </div>
  )
}

/** The pilot's taxi route, and the taxiways the NOTAMs close while the flight is on them; the NOTAMs themselves a tap under. */
function Taxi({ e, m, row, atMs }: { e: End; m?: BriefModel; row: ProcedureRow; atMs: number | undefined }) {
  const shut = React.useMemo(() => (e.b && atMs !== undefined ? taxiwayClosures(e.b, e.icao, atMs - 3_600_000, atMs + 3_600_000) : null), [e.b, e.icao, atMs])
  const closed = React.useMemo(() => shut?.now.flatMap((c) => c.ways), [shut])
  return (
    <>
      <OwnNoteFor e={e} row={row} label="Taxi" closed={closed} />
      {m && shut && <Closures record={m.record} {...shut} />}
    </>
  )
}

/* ── what the NOTAMs take away there ─────────────────────────────────────── */

function EndNotams({ e, m, onOpen }: { e: End; m: BriefModel; onOpen: (key: "notams") => void }) {
  const { record, a } = m
  const from = m.bulletin ?? m.from
  const views = useNotamViews(record)
  const picked = a.notams.filter((n) => n.location === e.icao && n.why === (e.end === "dep" ? "Departure" : "Destination"))
  // The taxiways are under Taxi already.
  const atMs = m.times ? (e.end === "dep" ? m.times.depMs : m.times.arrMs) : null
  const ways = React.useMemo(() => new Set(atMs === null ? [] : Object.values(taxiwayClosures(m.b, e.icao, atMs - 3_600_000, atMs + 3_600_000)).flatMap((l) => l.map((x) => ("notam" in x ? x.notam.key : x.key)))), [m.b, e.icao, atMs])
  const flagged = views.all.filter((v) => v.status === "flagged" && v.notam.location === e.icao && !ways.has(v.key) && !picked.some((n) => n.notam.key === v.key))
  // What there is on the runway shown: the plan's, or the one the pilot takes off the ATIS.
  const about = React.useMemo(() => (e.runway && atMs !== null ? aboutRunway(m.b, e.end, e.runway, atMs - 3_600_000, atMs + 3_600_000) : null), [m.b, e.end, e.runway, atMs])
  const names = React.useMemo(() => namesOf(m.b), [m.b])
  const named = (about?.notams ?? []).filter((n) => !ways.has(n.key) && !picked.some((x) => x.notam.key === n.key) && !flagged.some((v) => v.key === n.key))
  const rest = views.all.filter((v) => v.notam.location === e.icao && !ways.has(v.key)).length - picked.length - flagged.length - named.length
  const shown = picked.length + flagged.length + named.length
  return (
    <BriefCard title={from ? `NOTAMs · ${from}'s Bulletin` : "NOTAMs"} className="pb-0">
      <div className="-mx-4">
        {picked.map((n) => (
          <NotamRow key={n.key} v={views.of(n.notam)} briefingId={record.id} lead={{ headline: n.headline, why: "", severity: n.severity, checkTimes: n.checkTimes, asks: n.asks }} />
        ))}
        {flagged.map((v) => (
          <NotamRow key={v.key} v={v} briefingId={record.id} />
        ))}
        {(named.length > 0 || !!about?.intams.length) && (
          <>
            <p className="px-4 pb-1 pt-3 text-[13px] text-muted-foreground">On {e.runway}</p>
            {!!about?.intams.length && <IntamRows bare list={about.intams.map((intam) => ({ intam, why: "INTAM" }))} />}
            {named.map((n) => (
              <NotamRow key={n.key} v={views.of(n)} briefingId={record.id} lead={{ headline: plainLine(n, names), why: "", severity: "note", checkTimes: false, asks: notamAsks(n, e.runway ?? "", names) }} />
            ))}
          </>
        )}
        <button type="button" onClick={() => onOpen("notams")} className="flex min-h-11 w-full items-center justify-between gap-3 px-4 text-left text-[14px] text-muted-foreground active:bg-secondary/50">
          {shown === 0
            ? from
              ? `Nothing in ${from}'s bulletin · yours not in yet`
              : rest > 0
                ? `Nothing for this flight · ${rest} in the bulletin`
                : "None in the bulletin"
            : rest > 0
              ? `${rest} more in ${from ? `${from}'s` : "the"} bulletin`
              : "The whole bulletin"}
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
        </button>
      </div>
    </BriefCard>
  )
}

/* ── the steps ───────────────────────────────────────────────────────────── */

const muted = "text-[14px] leading-snug tabular-nums text-muted-foreground"

/** The plan's SID or STAR with its waypoints — a word of it only, once another runway is taken. */
function Planned({ e, waypoints, nm }: { e: End; waypoints?: string[]; nm: number | null }) {
  if (!e.plannedText) return null
  if (e.planned && e.runway !== e.planned)
    return (
      <p className={cn("mt-0.5", muted)}>
        OFP has {e.plannedText} for {e.planned}
      </p>
    )
  return (
    <>
      <StepValue>{e.plannedText}</StepValue>
      {e.plannedName && !!waypoints?.length && (
        <p data-selectable className={cn("mt-0.5", muted)}>
          {waypoints.join(" · ")}
          {nm ? ` · ${nm}\u00a0nm` : ""}
        </p>
      )}
    </>
  )
}

/** Take-off, and the OptiFlight climb: what is keyed on the ground, then each thing done on the way up. */
function TakeOffAndClimb({ m }: { m: BriefModel }) {
  const { b, a } = m
  const rtow = b.rtow
  const opti = optiClimbPlan(b, a.plan.towKg)
  const max = Math.min(b.weights.tow.max ?? Infinity, rtow?.rtowKg ?? Infinity)
  return (
    <>
      <Step title="Takeoff">
        {rtow && (rtow.flaps || rtow.rating) && <StepValue>{[rtow.flaps && `Flaps ${rtow.flaps}`, sentence(rtow.rating)].filter(Boolean).join(" · ")}</StepValue>}
        <LimitBar label="TOW" value={a.plan.towKg} max={Number.isFinite(max) ? max : null} />
        {rtow?.eosid && (
          <p className={cn("mt-1.5", muted)}>
            Engine out: <span className="text-foreground">{sentence(rtow.eosid)}</span>
          </p>
        )}
      </Step>
      <Step title="Climb · OptiFlight">
        {opti ? (
          <>
            {opti.over && <p className="mt-0.5 text-[15px] font-semibold text-status-warning">TOW over {kg(opti.maxTowKg)}: use FMS speeds</p>}
            <dl className={cn("mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[15px] tabular-nums", opti.over && "opacity-60")}>
              <dt className="text-muted-foreground">VERT REV</dt>
              <dd className="font-semibold text-foreground">{opti.vertRev}</dd>
              {opti.climb.map((s) => (
                <React.Fragment key={s.at}>
                  <dt className="text-muted-foreground">{s.at}</dt>
                  <dd className="font-semibold text-foreground">{s.what}</dd>
                </React.Fragment>
              ))}
            </dl>
            <p className={cn("mt-1.5", muted)}>
              {opti.maxTowKg !== null && !opti.over ? `Not above TOW ${kg(opti.maxTowKg)}. ` : ""}
              FMS speed in a level-off{opti.topFl ? ` and above FL${opti.topFl}` : ""}
            </p>
          </>
        ) : (
          <p className={cn("mt-0.5", muted)}>No OptiClimb speeds: standard procedure</p>
        )}
      </Step>
    </>
  )
}

function DepartureSteps({ e, m }: { e: End; m?: BriefModel }) {
  const first = m && firstContact(m.points)
  return (
    <>
      <Step title="Taxi">
        <Taxi e={e} m={m} row="taxiOut" atMs={m?.times?.depMs} />
      </Step>
      {m && !m.from && <TakeOffAndClimb m={m} />}
      <Step title={m?.from ? `SID · ${m.from} had` : "SID"} last={!first}>
        <Planned e={e} waypoints={e.b?.sid?.waypoints.map((w) => w.name)} nm={e.b?.sid?.totalNm ?? null} />
        <OwnNoteFor e={e} row="sid" label="SID" />
      </Step>
      {first && (
        <Step title="First Contact" last>
          <StepValue>
            {first.freq} <span className="text-[14px] font-normal text-muted-foreground">{first.wp ? `at ${first.wp}` : first.fir}</span>
          </StepValue>
        </Step>
      )}
    </>
  )
}

/** On the ground there: logged ON, or seen down. */
const isDown = ({ progress: { offMs, elapsedMin, page } }: BriefModel) => offMs !== null && elapsedMin === null && page === "arrival"

/** When it lands, and what the clocks there say then: the PA's, and the pilot's own way home. */
function Landing({ m }: { m: BriefModel }) {
  const { display } = usePreferences().preferences
  const { short } = useAirportCode()
  const total = m.profile?.total
  const { offMs, about } = m.progress
  const down = isDown(m)
  const lands = offMs !== null && total ? offMs + total * 60_000 : null
  const f = m.b.flight
  const at = down ? null : lands ?? m.times?.arrMs ?? null
  const there = at === null || f.arrUtcOffsetMinutes == null ? null : stationLocal(at, { offsetHours: f.arrUtcOffsetMinutes / 60, code: short(f.arr), home: f.arr === "WSSS" }, display)
  return (
    <Step title="Landing">
      {!down && (lands !== null || !!total) && (
        <StepValue>
          {lands !== null ? `${about ? "About " : ""}${m.clock(lands)}` : `${spanText(total!)} after take-off`}
        </StepValue>
      )}
      {there && (
        <p className={cn("mt-0.5", muted)}>
          {lands === null ? `Due ${m.clock(at!)} · ` : ""}
          {there}
        </p>
      )}
      {!m.from && <LimitBar label="LW" value={m.a.plan.lwKg} max={m.b.weights.lw.max} />}
    </Step>
  )
}

function ArrivalSteps({ e, m }: { e: End; m?: BriefModel }) {
  const tod = e.b ? topOfDescent(e.b, m?.profile ?? null) : null
  const offMs = m?.progress.offMs ?? null
  return (
    <>
      {tod && m && !isDown(m) && (
        <Step title="Top of Descent">
          <StepValue>
            {offMs !== null ? m.clock(offMs + tod.min * 60_000) : `${spanText(tod.min)} after take-off`}{" "}
            <span className="text-[14px] font-normal text-muted-foreground">{[tod.at, tod.toGoNm !== null ? `${tod.toGoNm} nm to go` : ""].filter(Boolean).join(" · ")}</span>
          </StepValue>
        </Step>
      )}
      <Step title={m?.from ? `STAR · ${m.from} had` : "STAR"}>
        <Planned e={e} waypoints={e.b?.star?.waypoints.map((w) => w.name)} nm={e.b?.star?.totalNm ?? null} />
        <OwnNoteFor e={e} row="star" label="STAR" />
      </Step>
      <Step title="Approach">
        <OwnNoteFor e={e} row="app" label="Approach" />
      </Step>
      {m && <Landing m={m} />}
      <Step title="Taxi In" last>
        <Taxi e={e} m={m} row="taxiIn" atMs={m?.times?.arrMs} />
      </Step>
    </>
  )
}

/* ── if not there ────────────────────────────────────────────────────────── */

function Alternate({ x, m, most }: { x: BriefingAlternate; m: BriefModel; most: number }) {
  const { a, clock, now } = m
  const v = a.verdicts.find((y) => y.role === "alternate" && y.icao === x.icao)
  const brief = a.wx.briefs.find((s) => s.station === x.icao)
  return (
    <OpenRow
      className="border-t border-border/70 first:border-t-0"
      more={() => (
        <div className="space-y-3">
          {x.route && (
            <p data-selectable className="text-[14px] leading-snug text-foreground">
              {x.route}
            </p>
          )}
          {brief && <StationWeather b={brief} clock={clock} now={now} />}
          <div className="-mx-4 border-t border-border/70">
            <AirportNotes icao={x.icao} />
          </div>
        </div>
      )}
    >
      <span className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
        <span className="text-[19px] font-semibold leading-tight text-foreground">
          {a.codes.short(x.icao)}
          {x.runway ? ` ${x.runway}` : ""}
        </span>
        <span className="text-[14px] text-muted-foreground">{[x.approach, x.minima].filter(Boolean).join(" · ")}</span>
      </span>
      <span className="mt-1 flex items-center gap-2.5 text-[14px] tabular-nums text-foreground">
        <span className="font-semibold">{x.time ?? "—"}</span>
        <span aria-hidden className="h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-[var(--control)]">
          <span className="block h-full origin-left rounded-full bg-foreground/60" style={{ transform: `scaleX(${most ? (x.fuelKg ?? 0) / most : 0})` }} />
        </span>
        <span>
          {kg(x.fuelKg)}kg <span className="text-muted-foreground">{x.distNm !== null ? `${x.distNm} nm` : ""}</span>
        </span>
      </span>
      {v && !a.over && (
        <span className="mt-0.5 block">
          <WxLines v={v} clock={clock} loading={a.wx.loading} />
        </span>
      )}
    </OpenRow>
  )
}

/* ── the page ────────────────────────────────────────────────────────────── */

export function EndPage({ onOpen, ...input }: EndInput & { onOpen?: (key: "notams") => void }) {
  const { m, end, route, live = true, airport = true } = input
  const e = useEnd(input)
  // With a brief its airports' weather is asked together; without one, this airport's.
  const alone = useAirportWeather(React.useMemo(() => [e.icao], [e.icao]), !m && live)
  const metar = m ? (m.a.over ? null : (m.a.wx.briefs.find((s) => s.station === e.icao)?.metar?.raw ?? null)) : (alone.weather?.metar[e.icao]?.raw ?? null)
  const own = alone.weather?.taf[e.icao]
  const taf = own ? parseTaf(own.raw, own.issued) : (m && !m.a.over ? (m.a.wx.briefs.find((s) => s.station === e.icao)?.taf ?? null) : null)
  const shared = routeNotesText(route, e.note)
  const texts = END_ROWS[end].flatMap((r) => [e.noteOf(r), e.note?.procedures?.[r]?.plan ?? ""])
  const most = Math.max(0, ...(e.b?.alternates ?? []).map((x) => x.fuelKg ?? 0))
  return (
    <>
      <Hero e={e} m={m} metar={metar} taf={taf} atMs={(end === "dep" ? m?.times?.depMs : m?.times?.arrMs) ?? input.atMs} />
      <BriefCard>
        {end === "dep" ? <DepartureSteps e={e} m={m} /> : <ArrivalSteps e={e} m={m} />}
        {shared && (
          <div className="-mb-1.5 mt-3 flex min-h-9 items-center justify-between gap-3 border-t border-border/70 pt-2.5">
            <EditedLine note={e.note} texts={texts} />
            <span className="ml-auto pr-1.5">
              <ShareIconButton label={`Share your ${e.codes.route(route)} notes as text`} onClick={() => void shareNotes(routeNotesText(route, e.note, e.codes))} />
            </span>
          </div>
        )}
      </BriefCard>
      {m && onOpen && <EndNotams e={e} m={m} onOpen={onOpen} />}
      {airport && <AirportNotesSection icao={e.icao} title={`${e.codes.short(e.icao)} · Your Notes`} />}
      {end === "arr" && m && m.b.alternates.length > 0 && (
        <BriefCard title={m.from ? `If Not ${e.codes.short(e.icao)} · as ${m.from}` : `If Not ${e.codes.short(e.icao)}`} className="pb-1.5">
          {m.b.alternates.map((x) => (
            <Alternate key={`${x.icao}:${x.runway}`} x={x} m={m} most={most} />
          ))}
        </BriefCard>
      )}
    </>
  )
}

