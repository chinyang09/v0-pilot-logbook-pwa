"use client"

/**
 * THE BRIEF — what is said to the other seat before anything is keyed, in the
 * order it is said: the flight, the aeroplane, the weather, the NOTAMs, the
 * fuel (the owner, 26 Dec 2026: "imagine you're a user, can you use it as a
 * briefing tool. To brief about the aircraft, weather, notams and fuel
 * requirements"). Each card leads with its answer, and what it was read from
 * is a tap under it.
 */

import * as React from "react"
import { usePreferences } from "@/components/providers/preferences-provider"
import { StationWeather, weatherStatus } from "@/components/dashboard/flight/weather"
import { RecheckButton } from "@/components/ui/recheck-button"
import { useAirportsByIcao } from "@/hooks/data/use-airports-by-icao"
import { useAirportCode } from "@/hooks/use-airport-code"
import { useAirportWeather } from "@/hooks/use-airport-weather"
import { useRunwayLists } from "@/hooks/use-runways"
import { refreshBriefingCaches, useBriefingNote } from "@/hooks/data/use-briefings"
import { placeName } from "@/lib/airports/place-name"
import { concernText, endsWeather, type StationVerdict } from "@/lib/briefing/flight-wx"
import { spanText } from "@/lib/briefing/fuel"
import { notamCounts } from "@/lib/briefing/notams"
import { significantNotams } from "@/lib/briefing/significant"
import { flightClock } from "@/lib/briefing/flight-clock"
import { taxiwayClosures } from "@/lib/briefing/taxi"
import type { FlightProgress } from "@/lib/briefing/progress"
import { warmUpAnswer, warmUpRuleOf } from "@/lib/briefing/warm-up"
import { saveBriefingNote } from "@/lib/db"
import { zoneOf } from "@/lib/utils/home-clock"
import { formatDayAt } from "@/lib/utils/date"
import { formatInstant } from "@/lib/utils/tz-format"
import { briefStations, stationWindows } from "@/lib/weather/brief"
import { cn } from "@/lib/utils"
import type { BriefingRecord } from "@/types/entities/briefing.types"
import { inOrAgo, IntamRows, useAircraftAnswer, whereLine, type AircraftQuestion } from "./answers"
import type { BriefModel } from "./brief-model"
import { BriefCard, LookUp, OpenRow } from "./brief-parts"
import { Closures } from "./closures"
import { FlightPicture } from "./flight-picture"
import { formatDutyClock } from "@/lib/utils/dashboard/duty-status"
import { DELAY_SAID_MIN } from "@/lib/utils/dashboard/estimated-in"
import { FuelCard } from "./fuel-card"
import { NotamRow } from "./notam-row"
import { useNotamViews } from "./notam-views"
import { NoteText } from "./note-text"
import { Fold, FoldButton, kg, type useBriefingWeather } from "./parts"

/* ── the flight ──────────────────────────────────────────────────────────── */

export interface FlightHead {
  number: string
  registration: string
  /** None assigned yet: the aeroplane it is expected on. */
  expectedOn?: string
  type: string
  dep: string
  arr: string
  depMs: number | null
  arrMs: number | null
  ofp?: string
  /** Minutes late it is now expected to leave, or left: the hours this page is read over. */
  lateMin?: number
  /** When it is now expected out and in, where that is not the schedule: the hours its weather is read over. */
  expected?: { depMs: number; arrMs: number } | null
}

/** The logbook's own flight card, for the flight this page is about. */
export function FlightCard({ f, progress, total }: { f: FlightHead; progress?: FlightProgress; total?: number }) {
  const { display } = usePreferences().preferences
  const { code } = useAirportCode()
  const airports = useAirportsByIcao(React.useMemo(() => [f.dep, f.arr], [f.dep, f.arr]))
  const city = (icao: string) => {
    const a = airports.get(icao)
    return a ? placeName(icao, a.city, a.name) : ""
  }
  const zone = zoneOf(display?.useZuluTime ?? true)
  const [day, month, year] = f.depMs === null ? ["—", "", ""] : formatDayAt(f.depMs, zone, { weekday: false }).split(" ")
  const clock = (ms: number | null) => (ms === null ? "" : formatInstant(ms, display))
  // The block gives way to the times and how late: on an iPad held upright the
  // arrival ran off the card. A 12-hour clock takes half as much again.
  const isLate = (f.lateMin ?? 0) >= DELAY_SAID_MIN
  const long = clock(f.depMs).length > 6
  const blockFrom = isLate ? (long ? "hidden @[18rem]/times:inline" : "hidden @[14rem]/times:inline") : long && "hidden @[13.5rem]/times:inline"
  const schFrom = isLate ? (long ? "hidden @[20rem]/times:inline" : "hidden @[16.5rem]/times:inline") : long ? "hidden @[16.5rem]/times:inline" : "hidden @[13rem]/times:inline"
  const lands = progress?.offMs != null && total ? progress.offMs + total * 60_000 : null
  return (
    <section aria-label={`${f.number}, ${f.dep} to ${f.arr}`} className="rounded-xl border border-card-edge bg-card px-4 py-3">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4">
        <div className="text-center" suppressHydrationWarning>
          <p className="text-[3.25rem] font-bold leading-[0.95] tracking-[-0.04em] tabular-nums text-foreground max-[350px]:text-[2.6rem]">{day.padStart(2, "0")}</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {month} {year}
          </p>
        </div>
        <div className="@container/times min-w-0">
          <div className="flex items-center gap-2 whitespace-nowrap text-[14px] tabular-nums max-[350px]:gap-1.5 max-[350px]:text-[13px]" suppressHydrationWarning>
            <span className="font-semibold text-foreground">{clock(f.depMs)}</span>
            {isLate && <span className="-ml-0.5 font-semibold text-status-warning">+{formatDutyClock(f.lateMin!)}</span>}
            <span aria-hidden className="h-px min-w-2 flex-1 bg-muted-foreground/40" />
            {f.depMs !== null && f.arrMs !== null && (
              <span className={cn("whitespace-nowrap text-foreground", blockFrom)}>
                {spanText(Math.round((f.arrMs - f.depMs) / 60_000))} <span className={cn("text-muted-foreground", schFrom)}>sch</span>
              </span>
            )}
            <span aria-hidden className="h-px min-w-2 flex-1 bg-muted-foreground/40" />
            <span className="font-semibold text-foreground">{clock(f.arrMs)}</span>
          </div>
          <div className="flex justify-between gap-3 text-[1.6rem] font-semibold leading-tight tracking-tight text-foreground max-[350px]:text-[1.35rem]">
            <span>{code(f.dep)}</span>
            <span>{code(f.arr)}</span>
          </div>
          <div className="flex min-h-[18px] justify-between gap-3 text-[13px] leading-[18px] text-muted-foreground">
            <span className="truncate">{city(f.dep)}</span>
            <span className="truncate text-right">{city(f.arr)}</span>
          </div>
          <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-[13px] tabular-nums">
            <span className="whitespace-nowrap">
              <span className="font-semibold text-foreground">{f.registration || f.expectedOn || "Aircraft TBA"}</span> <span className="text-muted-foreground">{[f.type, !f.registration && f.expectedOn && "expected"].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="whitespace-nowrap text-muted-foreground">
              {f.number}
              {f.ofp ? ` · OFP ${f.ofp}` : ""}
            </span>
          </div>
        </div>
      </div>
      {progress?.elapsedMin != null && lands !== null && (
        <p className="mt-2 border-t border-border/70 pt-2 text-[13px] tabular-nums text-foreground" suppressHydrationWarning>
          Airborne {progress.about ? "about " : ""}
          {spanText(progress.elapsedMin)} <span className="text-muted-foreground">· by the plan it lands {progress.about ? "about " : ""}</span>
          {clock(lands)}
        </p>
      )}
    </section>
  )
}

/* ── the aeroplane ───────────────────────────────────────────────────────── */

export function AircraftCard({ question, mel, ofp }: { question: AircraftQuestion; mel?: { kg: number; note?: string }; ofp?: string }) {
  const a = useAircraftAnswer(question)
  const { preferences, updateDutyTimes } = usePreferences()
  const clock = (ms: number) => formatInstant(ms, preferences.display)
  const w = a.answer
  const done = a.status === "done"
  const idle = warmUpAnswer(a.type, done ? w.offMin : null, warmUpRuleOf(preferences.dutyTimeDefaults))
  const warmUp = useBriefingNote("aircraft", a.type || null)
  const defects = useBriefingNote("aircraft", a.registration || null)
  const save = (ref: string, notes: string) => void saveBriefingNote("aircraft", ref, { notes }).then(refreshBriefingCaches)
  const asked = done || a.status === "failed" || (a.status === "none" && !!a.registration)
  return (
    <BriefCard
      title="Aircraft"
      aside={
        a.registration && asked && w.state !== "ours" ? (
          <span className="-my-2 flex items-center gap-2 text-[12px] text-muted-foreground" suppressHydrationWarning>
            {a.checkedAt ? `Checked ${clock(a.checkedAt)}` : "Not checked"}
            <RecheckButton onClick={a.refresh} spinning={a.refreshing} label="Check where the aircraft is again" />
          </span>
        ) : undefined
      }
    >
      <p className="text-[20px] font-semibold leading-tight text-foreground">
        {a.registration || a.expected || "Not assigned yet"} <span className="font-normal text-muted-foreground">{[a.type, a.expected && "expected"].filter(Boolean).join(" · ")}</span>
      </p>
      {a.other && (
        <p className="mt-1 text-[14px] font-medium text-status-warning" role="status">
          OFP {ofp} is planned on {a.other}
        </p>
      )}
      {(a.registration || done) && (
        <div className="mt-1 text-[14px] leading-snug tabular-nums text-foreground" suppressHydrationWarning>
          {a.status !== "gone" && (
            <p className={cn(done && w.late && "font-medium text-status-warning")}>
              {done && w.state !== "ours" && w.arrivalMs !== null ? (
                <>
                  {w.headline} <span className="text-muted-foreground">{[w.flight, w.gate ? `Gate ${w.gate}` : ""].filter(Boolean).join(" · ")}</span>
                </>
              ) : (
                whereLine(a, clock)
              )}
            </p>
          )}
          {done && w.state !== "ours" && w.arrivalMs !== null && (
            <p className="text-muted-foreground">
              {w.state === "ground" ? "Landed" : w.state === "air" ? "Lands" : "Due"} {clock(w.arrivalMs)}, {w.arrivalMs < a.now && w.state !== "ground" ? "now" : inOrAgo(w.arrivalMs, a.now)}
              {w.late ? " · under 30 min to turn round" : ""}
            </p>
          )}
          {done && w.mayFly && <p className="text-muted-foreground">May fly again before yours</p>}
          {done && w.offMin !== null && (
            <p>
              Engines off {w.state === "ours" ? "" : "about "}
              <span className="font-semibold">{spanText(w.offMin)}</span> at {question.leavesMs !== null && question.offMs !== null && question.leavesMs - question.offMs >= DELAY_SAID_MIN * 60_000 ? clock(question.leavesMs) : "STD"}
              {idle.verdict && <span className="text-muted-foreground"> · {idle.why}</span>}
            </p>
          )}
        </div>
      )}
      {mel && (
        <p className="mt-1 text-[14px] tabular-nums text-foreground">
          MEL fuel {kg(mel.kg)}kg <span className="text-muted-foreground">{mel.note}</span>
        </p>
      )}
      {(a.registration || (done && idle.remark)) && (
        <div className="mt-3 space-y-2">
          {/* The manual's remarks, the pilot's to change (Settings › Company Rules holds the same two). */}
          {idle.remark && <NoteText label="Engine warm-up" value={idle.remark} onCommit={(t) => void updateDutyTimes({ warmUpRemark: t.trim() || null })} />}
          {idle.ceoRemark && <NoteText label="A320ceo engine run" value={idle.ceoRemark} onCommit={(t) => void updateDutyTimes({ warmUpCeoRemark: t.trim() || null })} />}
          {a.registration && <NoteText key={a.registration} label={`${a.registration} defects`} value={defects?.notes ?? ""} placeholder="Defects" onCommit={(t) => save(a.registration, t)} />}
          {defects?.notes?.trim() && (
            <p className="text-[12px] text-muted-foreground">Noted {formatDayAt(defects.updatedAt ?? defects.createdAt, undefined, { weekday: false })} · verify against the tech log</p>
          )}
          {a.type && warmUp?.notes?.trim() && <NoteText key={a.type} label={`${a.type} warm-up`} value={warmUp?.notes ?? ""} placeholder={`${a.type} warm-up`} onCommit={(t) => save(a.type, t)} />}
        </div>
      )}
    </BriefCard>
  )
}

/* ── the weather ─────────────────────────────────────────────────────────── */

const ROLE = { departure: "Departure", destination: "Destination", alternate: "Alternate", enroute: "" } as const

/** "10 Jan " where that is not within the day ahead; on the clock the time is on. */
const dueDay = (ms: number, clock: (ms: number) => string) => (ms - Date.now() < 18 * 3_600_000 ? "" : `${formatDayAt(ms, zoneOf(clock(ms).endsWith("Z")), { weekday: false, year: false })} `)

/** What is forecast at an airport over the flight's time there; its reports a tap under it. */
export function WxLines({ v, clock, loading, times = true }: { v: StationVerdict; clock: (ms: number) => string; loading: boolean; times?: boolean }) {
  return (
    <>
      {v.concerns.map((c, i) => (
        <span key={i} className={cn("block text-[14px] font-medium leading-snug tabular-nums", c.severity === "unsuitable" ? "text-destructive" : "text-status-warning")}>
          {concernText(c)}
          <span className="font-normal text-muted-foreground">
            {times ? ` · ${clock(c.fromMs)}–${clock(c.toMs)}` : ""}
            {c.severity === "unsuitable" ? " · below minima" : ""}
          </span>
        </span>
      ))}
      {v.freezing && (
        <span className="block text-[14px] leading-snug tabular-nums text-foreground">
          Below freezing
          <span className="text-muted-foreground">{` · low ${String(v.freezing.c).replace("-", "−")}° at ${clock(v.freezing.at)}`}</span>
        </span>
      )}
      {v.reported && (
        <span className={cn("block text-[14px] leading-snug tabular-nums", v.reported.close ? "font-medium text-status-warning" : "text-foreground")}>
          {v.reported.text}
          <span className="font-normal text-muted-foreground">{` · reported ${clock(v.reported.at)}`}</span>
        </span>
      )}
      {((v.concerns.length === 0 && !v.freezing && !v.reported) || v.taf !== "covers") && (
        <span className="block text-[14px] leading-snug tabular-nums text-muted-foreground">
          {v.taf === "none" ? (loading ? "Getting the TAF…" : "No TAF") : v.taf === "outside" ? v.tafDueMs ? `TAF for ${clock(v.fromMs)}–${clock(v.toMs)} due ${dueDay(v.tafDueMs, clock)}${clock(v.tafDueMs)}` : `TAF does not cover ${clock(v.fromMs)}–${clock(v.toMs)}` : "Nothing significant"}
        </span>
      )}
    </>
  )
}

function WxRow({ wx, code, clock, now, v }: { wx: Wx; code: (icao: string) => string; clock: (ms: number) => string; now: number; v: StationVerdict }) {
  const brief = wx.briefs.find((s) => s.station === v.icao)
  return (
    <OpenRow
      className="border-t border-border/70 first-of-type:border-t-0"
      more={() => (brief ? <StationWeather b={brief} clock={clock} now={now} /> : <p className="text-[13px] text-muted-foreground">No weather</p>)}
    >
      <span className="flex items-baseline gap-2">
        <span className="text-[17px] font-semibold leading-tight text-foreground">{code(v.icao)}</span>
        <span className="text-[13px] text-muted-foreground">{ROLE[v.role]}</span>
      </span>
      <WxLines v={v} clock={clock} loading={wx.loading} />
    </OpenRow>
  )
}

type Wx = Pick<ReturnType<typeof useBriefingWeather>, "briefs" | "loading" | "refreshing" | "failed" | "refreshFailed" | "weather" | "refresh">

/** When it was last checked, and the way to check again. */
const wxAside = (wx: Wx, clock: (ms: number) => string) => (
  <span className="-my-2 flex items-center gap-2 text-[12px] text-muted-foreground" suppressHydrationWarning>
    {weatherStatus({ ...wx, asked: true, checkedAt: wx.weather?.checkedAt ?? null, sourceAt: null, stale: !!wx.weather?.stale }, clock)}
    <RecheckButton onClick={wx.refresh} spinning={wx.refreshing} label="Check the weather again" />
  </span>
)

/** Where it leaves from and goes, over the flight's times there: the night before, with no brief in yet, it was nowhere on this page. */
export function EndsWeather({ f }: { f: FlightHead }) {
  const { dep, arr } = f
  const depMs = f.depMs === null ? null : (f.expected?.depMs ?? f.depMs)
  const arrMs = f.arrMs === null ? null : (f.expected?.arrMs ?? f.arrMs)
  const ids = React.useMemo(() => [...new Set([dep, arr])], [dep, arr])
  const wx = useAirportWeather(ids, true)
  const { code } = useAirportCode()
  const { preferences } = usePreferences()
  const clock = (ms: number) => formatInstant(ms, preferences.display)
  const [now] = React.useState(Date.now)
  const windows = React.useMemo(() => stationWindows([{ label: f.number, departureIcao: dep, arrivalIcao: arr, departMs: depMs, arriveMs: arrMs }]), [f.number, dep, arr, depMs, arrMs])
  const briefs = React.useMemo(() => briefStations(ids, windows, wx.weather), [ids, windows, wx.weather])
  if (depMs === null || arrMs === null || now > arrMs) return null
  const read = { ...wx, briefs }
  return (
    <BriefCard title="Weather" className="pb-1.5" aside={wxAside(read, clock)}>
      {endsWeather({ dep, arr, depMs, arrMs }, briefs, now).map((v) => (
        <WxRow key={v.role} wx={read} code={code} clock={clock} now={now} v={v} />
      ))}
    </BriefCard>
  )
}

function WeatherCard({ m }: { m: BriefModel }) {
  const { a, b, clock, from } = m
  const { wx, verdicts, sigmets } = a
  const [quiet, setQuiet] = React.useState(false)
  const of = (role: StationVerdict["role"]) => verdicts.filter((v) => v.role === role)
  const enroute = of("enroute")
  const loud = enroute.filter((v) => v.tone)
  const rest = enroute.filter((v) => !v.tone)
  const unread = rest.filter((v) => v.taf !== "covers").length
  const row = (v: StationVerdict) => <WxRow key={`${v.role}:${v.icao}`} wx={wx} code={a.codes.code} clock={clock} now={m.now} v={v} />
  const none = from
    ? "SIGMETs come with your own brief"
    : b.sigmets === undefined
      ? a.over
        ? null
        : "Import this PDF again to read its SIGMETs"
      : sigmets.length
        ? null
        : "No SIGMET on your route when the brief was issued"
  return (
    <BriefCard
      title="Weather"
      className="pb-1.5"
      aside={wxAside(wx, clock)}
    >
      {of("departure").map(row)}
      {of("destination").map(row)}
      {of("alternate").map(row)}
      {sigmets.map((s, i) => (
        <OpenRow key={i} className="border-t border-border/70" more={() => <p data-selectable className="break-words text-[13px] leading-snug text-muted-foreground">{s.text}</p>}>
          <span className={cn("block text-[15px] font-semibold leading-snug tabular-nums", s.onRoute ? "text-status-warning" : "text-foreground")}>{[`${s.phenomenon} ${s.where}`, s.top].filter(Boolean).join(" · ")}</span>
          <span className="block text-[13px] tabular-nums text-muted-foreground">
            SIGMET {s.fir} · {clock(s.fromMs)}–{clock(s.toMs)}
          </span>
        </OpenRow>
      ))}
      {none && <p className="border-t border-border/70 py-2.5 text-[13px] text-muted-foreground">{none}</p>}
      {!from && !a.over && a.shut.length > 0 && (
        <OpenRow
          className="border-t border-border/70"
          more={() => (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[14px] leading-snug tabular-nums">
              {a.shut.map((s) => (
                <React.Fragment key={s.icao}>
                  <dt className="font-semibold text-foreground">{a.codes.code(s.icao)}</dt>
                  <dd className="text-muted-foreground">
                    {s.what} closed{s.untilMs !== null && ` until ${clock(s.untilMs)}`}
                  </dd>
                </React.Fragment>
              ))}
            </dl>
          )}
        >
          <span className="block text-[13px] text-muted-foreground">Closed as you pass</span>
          <span className="block text-[15px] font-semibold leading-snug text-foreground">{a.shut.map((s) => a.codes.short(s.icao)).join(", ")}</span>
        </OpenRow>
      )}
      {loud.map(row)}
      {rest.length > 0 && (
        <div className="-mx-4 border-t border-border/70">
          <FoldButton open={quiet} onClick={() => setQuiet((o) => !o)}>
            {rest.length} {loud.length ? "more " : ""}en route
            {unread === rest.length ? " · no forecast for your times" : unread > 0 ? ` · ${unread} with no forecast for your times` : " · no significant weather"}
          </FoldButton>
          <Fold open={quiet}>{quiet && <div className="px-4">{rest.map(row)}</div>}</Fold>
        </div>
      )}
    </BriefCard>
  )
}

/* ── NOTAMs ──────────────────────────────────────────────────────────────── */

function NotamsCard({ m, onOpen }: { m: BriefModel; onOpen: (key: "notams" | "intams") => void }) {
  const { a, b, record } = m
  const from = m.bulletin ?? m.from
  const { groups, of } = useNotamViews(record)
  const counts = notamCounts(groups)
  // One NOTAM once, where the departure is an alternate as well.
  const picked = a.notams.filter((n, i, all) => all.findIndex((x) => x.notam.key === n.notam.key && x.headline === n.headline) === i)
  return (
    <>
      <BriefCard title={from ? `NOTAMs · ${from}'s Bulletin` : "NOTAMs"} className="pb-1.5">
        {a.notams.length === 0 && (
          <p className="pb-2 text-[15px] leading-snug text-foreground">
            {from ? `Nothing in ${from}'s that bears on this plan. Yours is not in yet.` : "None affects this plan"}
          </p>
        )}
        {picked.length > 0 && (
          <div className="-mx-4">
            {picked.map((n) => (
              <NotamRow key={n.key} v={of(n.notam)} briefingId={record.id} lead={{ headline: `${a.codes.short(n.location)} ${n.headline}`, why: n.why, severity: n.severity, checkTimes: n.checkTimes, asks: n.asks }} />
            ))}
          </div>
        )}
        {a.intams.length > 0 && (
          <div className="-mx-4 border-t border-border/70">
            <IntamRows bare list={a.intams.map((i) => ({ ...i, why: `INTAM · ${i.why}` }))} />
          </div>
        )}
      </BriefCard>
      <LookUp
        items={[
          {
            title: "All NOTAMs",
            line: (
              <>
                {counts.flagged > 0 && <span className="font-medium text-status-warning">{counts.flagged} flagged</span>}
                {counts.flagged > 0 && !from && counts.new > 0 && " · "}
                {/* New against a bulletin that is itself old says nothing. */}
                {!from && counts.new > 0 && <span className="font-medium text-primary">{counts.new} new</span>}
                {!counts.flagged && (from || !counts.new) && `${b.notams.items.length}`}
              </>
            ),
            onClick: () => onOpen("notams"),
          },
          { title: "All INTAMs", line: `${b.intams.length}`, onClick: () => onOpen("intams") },
        ]}
      />
    </>
  )
}

/** With no brief in: what the bulletin of the flight before says of the two airports, at this flight's times. */
export function BulletinCard({ record, from }: { record: BriefingRecord; from: string }) {
  const b = record.data!
  const { short } = useAirportCode()
  const lists = useRunwayLists(React.useMemo(() => [b.flight.dep, b.flight.arr], [b]))
  const { of } = useNotamViews(record)
  const clock = React.useMemo(() => flightClock(b), [b])
  const picked = React.useMemo(() => significantNotams(b, Object.fromEntries(Object.entries(lists).map(([id, all]) => [id, all.map((r) => r.id)]))).filter((n) => n.why === "Departure" || n.why === "Destination"), [b, lists])
  const ways = React.useMemo(
    () => (clock ? ([[b.flight.dep, clock.depMs], [b.flight.arr, clock.arrMs]] as const).map(([icao, ms]) => ({ icao, shut: taxiwayClosures(b, icao, ms - 3_600_000, ms + 3_600_000) })).filter((x) => x.shut.now.length > 0) : []),
    [b, clock],
  )
  return (
    <BriefCard title={`NOTAMs · ${from}'s Bulletin`} className="pb-1.5">
      {picked.length === 0 && <p className="pb-2 text-[15px] leading-snug text-foreground">{`Nothing in ${from}'s for your times. Yours is not in yet.`}</p>}
      {picked.length > 0 && (
        <div className="-mx-4">
          {picked.map((n) => (
            <NotamRow key={n.key} v={of(n.notam)} briefingId={record.id} lead={{ headline: `${short(n.location)} ${n.headline}`, why: n.why, severity: n.severity, checkTimes: n.checkTimes, asks: n.asks }} />
          ))}
        </div>
      )}
      {ways.map(({ icao, shut }) => (
        <div key={icao} className="border-t border-border/70 py-1">
          <p className="pt-1.5 text-[13px] text-muted-foreground">{short(icao)} taxiways</p>
          <Closures record={record} {...shut} />
        </div>
      ))}
    </BriefCard>
  )
}

/* ── the page ────────────────────────────────────────────────────────────── */

export function BriefPage({ m, onOpen }: { m: BriefModel; onOpen: (key: "notams" | "intams") => void }) {
  const { b, a, from } = m
  const mel = from ? undefined : b.fuel.additionalReasons.find((r) => r.reason.toUpperCase() === "MEL" && r.kg > 0)
  return (
    <>
      <FlightPicture m={m} />
      <AircraftCard question={m.aircraft} mel={mel} ofp={b.flight.ofpVersion} />
      {!a.over && <WeatherCard m={m} />}
      <NotamsCard m={m} onOpen={onOpen} />
      {!from && <FuelCard m={m} />}
    </>
  )
}

