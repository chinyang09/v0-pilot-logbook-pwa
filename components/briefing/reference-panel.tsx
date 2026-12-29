"use client"

/**
 * What is there to LOOK UP behind the brief's pages, each a panel of its own:
 * the whole NOTAM bulletin and the INTAMs, the airports along the way with the
 * pilot's notes on them, the nav log with the route as filed, and what changed
 * — from the plan before (`revision`), from the brief it was prepared from
 * (`changes`).
 */

import * as React from "react"
import { ChevronDown } from "lucide-react"
import { FormSection } from "@/components/ui/form-section"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { SegmentedTabs } from "@/components/ui/segmented-tabs"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useAirportByIcao } from "@/hooks/data"
import { useBriefingNote, useBriefingNotesByIds } from "@/hooks/data/use-briefings"
import { useAirportCode } from "@/hooks/use-airport-code"
import { useRunwayLists } from "@/hooks/use-runways"
import { noteId, routeRef } from "@/lib/briefing/ids"
import { tonnes } from "@/lib/briefing/mcdu"
import { notamCounts, type NotamGroup, type NotamView } from "@/lib/briefing/notams"
import { briefingChanges, type BriefingChange } from "@/lib/briefing/prep"
import { flightClock } from "@/lib/briefing/significant"
import { stationsOf, type Briefing, type BriefingRevision, type BriefingStation } from "@/lib/briefing/types"
import { formatDay, formatDayAt } from "@/lib/utils/date"
import { DEFAULT_HOME_BASE } from "@/lib/utils/roster/days-off"
import { formatRunwayLength } from "@/lib/utils/runway-length"
import { formatInstant } from "@/lib/utils/tz-format"
import { cn } from "@/lib/utils"
import { filedMetres, metresText, withCruiseLevels } from "@/lib/briefing/profile"
import type { BriefingRecord } from "@/types/entities/briefing.types"
import { IntamRows } from "./answers"
import { NotamRow } from "./notam-row"
import { useNotamViews } from "./notam-views"
import { AirportNotes } from "./own-notes"
import { Fold, FoldButton, Marked } from "./parts"

export type ReferenceKey = "notams" | "intams" | "airports" | "navlog" | "changes" | "revision"

const TITLES: Record<ReferenceKey, string> = { notams: "NOTAMs", intams: "INTAMs", airports: "Airports", navlog: "Nav Log", changes: "Changes", revision: "What Changed" }

export const isReference = (s: string | null): s is ReferenceKey => !!s && s in TITLES

/* ── the bulletin ────────────────────────────────────────────────────────── */

/** Rows grouped under their category ("RUNWAY", "APPROACH PROCEDURE"…), in the bulletin's order. */
function ByCategory({ views, briefingId }: { views: NotamView[]; briefingId: string }) {
  const cats: { cat: string; views: NotamView[] }[] = []
  for (const v of views) {
    const c = v.notam.category
    const g = cats.find((x) => x.cat === c) ?? cats[cats.push({ cat: c, views: [] }) - 1]
    g.views.push(v)
  }
  return (
    <>
      {cats.map((c) => (
        <div key={c.cat || "-"}>
          {c.cat && <p className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{c.cat.toLowerCase()}</p>}
          {c.views.map((v) => (
            <NotamRow key={v.key} v={v} briefingId={briefingId} />
          ))}
        </div>
      ))}
    </>
  )
}

function NotamLocation({ g, mode, briefingId }: { g: NotamGroup; mode: "review" | "flagged"; briefingId: string }) {
  const [showKnown, setShowKnown] = React.useState(false)
  const { code } = useAirportCode()
  const shown = mode === "flagged" ? g.flagged : [...g.flagged, ...g.fresh]
  const known = mode === "flagged" ? [] : g.known
  if (shown.length === 0 && known.length === 0) return null
  return (
    <div className="border-b border-border last:border-b-0">
      <p className="truncate px-4 pb-0.5 pt-2.5 text-[14px] font-semibold text-foreground">
        {code(g.location)}
        {g.locationName ? <span className="font-normal text-muted-foreground"> · {g.locationName}</span> : null}
      </p>
      <ByCategory views={shown} briefingId={briefingId} />
      {known.length > 0 && (
        <>
          <FoldButton open={showKnown} onClick={() => setShowKnown((s) => !s)} className="pl-11">
            {known.length} seen before
          </FoldButton>
          <Fold open={showKnown}>{showKnown && <ByCategory views={known} briefingId={briefingId} />}</Fold>
        </>
      )}
    </div>
  )
}

/** Past this many new ones the bulletin's sections start folded. */
const NEW_TO_OPEN = 12

/** A `====` section of the bulletin — Departure Airport, Destination Alternate(s), an area — with its airports. */
function NotamSectionBlock({ section, groups, mode, briefingId, many }: { section: string; groups: NotamGroup[]; mode: "review" | "flagged"; briefingId: string; many: boolean }) {
  const c = notamCounts(groups)
  const { short } = useAirportCode()
  // What is new opens by itself while it is a list to read. A first import,
  // where a hundred are new, opened twelve screens of it.
  const active = c.flagged > 0 || (mode === "review" && !many && c.new > 0)
  const [open, setOpen] = React.useState(active)
  if (mode === "flagged" && c.flagged === 0) return null
  return (
    <FormSection>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-12 w-full items-center gap-2 px-4 text-left">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{section}</span>
          <span className="block truncate text-[12px] tabular-nums text-muted-foreground">
            {groups.map((g) => short(g.location)).join(" • ")}
            {c.flagged > 0 && <span className="text-status-warning"> · {c.flagged} flagged</span>}
            {c.new > 0 && <span className="text-primary"> · {c.new} new</span>}
            {c.known > 0 && <span> · {c.known} seen</span>}
          </span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")} aria-hidden />
      </button>
      <Fold open={open}>
        {open && (
          <div className="border-t border-border/70">
            {groups.map((g) => (
              <NotamLocation key={g.location} g={g} mode={mode} briefingId={briefingId} />
            ))}
          </div>
        )}
      </Fold>
    </FormSection>
  )
}

function NotamsSection({ record }: { record: BriefingRecord }) {
  const { groups } = useNotamViews(record)
  const sections = React.useMemo(() => {
    const out: { section: string; groups: NotamGroup[] }[] = []
    for (const g of groups) {
      const s = out.find((x) => x.section === g.section) ?? out[out.push({ section: g.section, groups: [] }) - 1]
      s.groups.push(g)
    }
    return out
  }, [groups])
  const counts = notamCounts(groups)
  const [mode, setMode] = React.useState<"review" | "flagged">("review")
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 px-1">
        <p className="text-[12px] tabular-nums text-muted-foreground">
          {/* Only what there is: "0 flagged · 13 new · 0 seen" was two noughts to read past. */}
          {[
            counts.flagged > 0 && <span key="f" className="font-semibold text-status-warning">{counts.flagged} flagged</span>,
            counts.new > 0 && <span key="n" className="font-semibold text-primary">{counts.new} new</span>,
            counts.known > 0 && <span key="s">{counts.known} seen</span>,
          ]
            .filter((x) => x !== false)
            .map((x, i) => (
              <React.Fragment key={i}>
                {i > 0 && " · "}
                {x}
              </React.Fragment>
            ))}
        </p>
        <SegmentedTabs
          tabs={[
            { value: "review", label: "Review" },
            { value: "flagged", label: "Flagged", count: counts.flagged },
          ]}
          value={mode}
          onChange={setMode}
        />
      </div>
      {mode === "flagged" && counts.flagged === 0 ? (
        <p className="px-1 text-[13px] text-muted-foreground">Nothing flagged</p>
      ) : (
        sections.map((s) => <NotamSectionBlock key={`${mode}:${s.section}`} section={s.section} groups={s.groups} mode={mode} briefingId={record.id} many={counts.new > NEW_TO_OPEN} />)
      )}
    </div>
  )
}

/* ── the airports: who they are and what pilots say ──────────────────────── */

const ROLE_NAME = { departure: "Departure", destination: "Destination", alternate: "Alternate", enroute: "En Route" } as const

/**
 * What the Airports section needs: the flight's two ends, and — where a
 * briefing is imported — the alternates its OFP plans and the airports its
 * WX list names. The notes are the pilot's own (`note:airport:<ICAO>`), so
 * a flight with NO briefing has the section too, from its ends alone (the
 * owner, Nov 2026: "to be made available even without briefing upload").
 */
interface FlightAirports {
  dep: string
  arr: string
  alternates: Briefing["alternates"]
  stations: BriefingStation[]
}

const airportsOfBriefing = (b: Briefing): FlightAirports => ({ dep: b.flight.dep, arr: b.flight.arr, alternates: b.alternates, stations: stationsOf(b) })

/** The departure, destination and alternates once each, then what the WX list adds en route. */
function briefingAirports(a: FlightAirports): { main: BriefingStation[]; enroute: BriefingStation[] } {
  const all = a.stations
  const named = (icao: string, role: BriefingStation["role"]): BriefingStation => all.find((s) => s.icao === icao) ?? { icao, iata: "", name: "", role }
  // An airport once — the departure is often the first alternate too.
  const main = [named(a.dep, "departure"), named(a.arr, "destination"), ...a.alternates.map((x) => named(x.icao, "alternate"))].filter(
    (s, i, xs) => !!s.icao && xs.findIndex((x) => x.icao === s.icao) === i,
  )
  return { main, enroute: all.filter((s) => !main.some((m) => m.icao === s.icao)) }
}

/**
 * One airport as a ROW of its group (the owner, Nov 2026: "group alternates
 * together, group en route together"): its code and name, what it is to this
 * flight on the right, and a line under them — the runways with their lengths
 * (feet or metres, as Settings › Display says), and for an alternate the
 * OFP's runway, approach and distance. A tap unfolds the company's and the
 * community's notes in place.
 */
function AirportRow({
  station,
  runways: list,
  sub,
  defaultOpen,
  role = true,
}: {
  station: BriefingStation
  runways: ReturnType<typeof useRunwayLists>[string] | undefined
  /** What the OFP says about it (an alternate's runway, approach, distance). */
  sub?: string
  defaultOpen: boolean
  /** Say its role on the right (a group already named by role does not). */
  role?: boolean
}) {
  const note = useBriefingNote("airport", station.icao)
  const unit = usePreferences().preferences?.display?.runwayLength
  const runways = (list ?? []).map((r) => [r.id, formatRunwayLength(r.lengthFt ?? 0, unit)].filter(Boolean).join(" ")).join(" • ")
  const [open, setOpen] = React.useState(defaultOpen)
  const noted = !!(note?.company?.trim() || note?.community?.trim())
  // ONE name for an airport everywhere (the owner, Nov 2026: the Flight Deck
  // said "Ho Chi Minh City" where the airport database says "Tan Son
  // Nhat…"): the airport database's, else the WX list's.
  const db = useAirportByIcao(station.icao)
  const { code } = useAirportCode()
  const name = db?.name || station.name || ""
  return (
    <div className="row-divider">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-h-12 w-full items-start gap-2 px-4 py-2.5 text-left">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-foreground">
            {code(station.icao)}
            {name ? <span className="font-normal text-muted-foreground"> · {name}</span> : null}
          </span>
          {/* What the OFP plans (an alternate's runway, approach, distance), then its runways. */}
          {sub && <span className="mt-0.5 block truncate text-[12px] leading-snug tabular-nums text-foreground">{sub}</span>}
          {runways && <span className="mt-0.5 block text-[12px] leading-snug tabular-nums text-muted-foreground">{runways}</span>}
        </span>
        <span className="mt-0.5 flex shrink-0 items-center gap-1.5">
          {(role || (!open && noted)) && (
            <span className="text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
              {[role ? ROLE_NAME[station.role] : null, !open && noted ? "Notes" : null].filter(Boolean).join(" • ")}
            </span>
          )}
          <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform duration-200", open && "rotate-180")} aria-hidden />
        </span>
      </button>
      <Fold open={open}>
        {open && (
          <div className="border-t border-border/70">
            <AirportNotes icao={station.icao} />
          </div>
        )}
      </Fold>
    </div>
  )
}

/**
 * The airport this leg is ABOUT — the one away from home base (the owner,
 * Nov 2026: on WSSS–VVTS–WSSS, VVTS for both legs): the destination on the
 * way out, the departure on the way back; the destination when both or
 * neither end is home.
 */
function outstationOf(dep: string, arr: string): string {
  const home = (icao: string) => DEFAULT_HOME_BASE.includes(icao.toUpperCase())
  if (arr && !home(arr)) return arr
  if (dep && !home(dep)) return dep
  return arr || dep
}

/**
 * The airports in three groups, each one card of rows (the owner, Nov 2026:
 * grouped, and the grouped layout was "terrible"): the FLIGHT — the
 * outstation first and open, then home base; the ALTERNATES the OFP plans,
 * each with its runway, approach and distance; and EN ROUTE, what the WX list
 * adds. Every row unfolds its notes in place.
 */
function AirportsSection({ airports }: { airports: FlightAirports }) {
  const { main, enroute } = briefingAirports(airports)
  const runways = useRunwayLists([...main, ...enroute].map((s) => s.icao))
  const lead = outstationOf(airports.dep, airports.arr)
  // The WX list names twenty along the way: the ones the pilot has written about lead.
  const held = useBriefingNotesByIds(enroute.map((s) => noteId("airport", s.icao)))
  const [all, setAll] = React.useState(false)
  const has = (icao: string) => {
    const n = held.get(noteId("airport", icao))
    return !!(n?.company?.trim() || n?.community?.trim())
  }
  const noted = enroute.filter((s) => has(s.icao))
  const plain = enroute.filter((s) => !has(s.icao))
  const flight = main.filter((s) => s.role !== "alternate")
  const alternates = main.filter((s) => s.role === "alternate")
  // The outstation leads; home base after it.
  const ordered = [...flight.filter((s) => s.icao === lead), ...flight.filter((s) => s.icao !== lead)]
  const altSub = (icao: string) => {
    const a = airports.alternates.find((x) => x.icao === icao)
    if (!a) return undefined
    return [a.runway && `RWY ${a.runway}`, a.approach, a.distNm != null && `${a.distNm}nm`].filter(Boolean).join(" · ") || undefined
  }
  return (
    <div className="space-y-3">
      <FormSection title="Flight">
        {ordered.map((s) => (
          <AirportRow key={s.icao} station={s} runways={runways[s.icao]} defaultOpen={s.icao === lead} />
        ))}
      </FormSection>
      {alternates.length > 0 && (
        <FormSection title="Alternates">
          {alternates.map((s) => (
            <AirportRow key={s.icao} station={s} runways={runways[s.icao]} sub={altSub(s.icao)} defaultOpen={false} role={false} />
          ))}
        </FormSection>
      )}
      {enroute.length > 0 && (
        <FormSection title="En Route">
          {noted.map((s) => (
            <AirportRow key={s.icao} station={s} runways={runways[s.icao]} defaultOpen={false} role={false} />
          ))}
          <FoldButton open={all} onClick={() => setAll((o) => !o)}>
            {plain.length} {noted.length ? "more, with no notes" : "airports, no notes"}
          </FoldButton>
          <Fold open={all}>{all && plain.map((s) => <AirportRow key={s.icao} station={s} runways={runways[s.icao]} defaultOpen={false} role={false} />)}</Fold>
        </FormSection>
      )}
    </div>
  )
}

/* ── the top up: what changed since the brief it was prepared from ──────── */

const CHANGE_GROUPS: { title: string; kinds: BriefingChange["kind"][] }[] = [
  { title: "Aircraft", kinds: ["aircraft"] },
  { title: "Schedule", kinds: ["schedule"] },
  { title: "Route", kinds: ["route", "runway", "procedure", "level"] },
  { title: "Fuel", kinds: ["fuel"] },
  { title: "Weights · Take-Off", kinds: ["weight"] },
  { title: "Alternates", kinds: ["alternate"] },
  { title: "NOTAMs", kinds: ["notam"] },
  { title: "INTAMs", kinds: ["intam"] },
]

/**
 * What this flight's brief says differently from the brief it was prepared
 * from — the "top up" (the owner, Dec 2026). Each change a row: what it is
 * about, then what it says now, with what it said struck through under it;
 * an addition says "New", one that is gone says "Gone".
 */
function ChangesSection({ from, latest }: { from: BriefingRecord; latest: Briefing }) {
  const changes = React.useMemo(() => briefingChanges(from.data!, latest), [from.data, latest])
  const since = `${from.flightNumber} · ${formatDay(from.date, { weekday: false })}`
  if (changes.length === 0)
    return <p className="px-1 text-[14px] text-muted-foreground">Nothing changed since {since}</p>
  return (
    <div className="space-y-3">
      <p className="px-1 text-[12px] text-muted-foreground">Since {since} · fuel and weights not compared</p>
      <ChangeGroups changes={changes} b={latest} />
    </div>
  )
}

/**
 * What a newer plan of this flight changed from the one held before it — the
 * aeroplane, fuel and weights too, which are the pilot's to key again.
 */
function RevisionSection({ b, revision }: { b: Briefing; revision: BriefingRevision }) {
  if (revision.changes.length === 0)
    return <p className="px-1 text-[14px] text-muted-foreground">Same as OFP {revision.ofpVersion}</p>
  return (
    <div className="space-y-3">
      <ChangeGroups changes={revision.changes} b={b} />
    </div>
  )
}

/** A figure's change fits one line: the label, what it was, what it is. */
const isFigure = (c: BriefingChange) => !!c.before && !!c.after && c.before.length <= 14 && c.after.length <= 14

function ChangeGroups({ changes, b }: { changes: readonly BriefingChange[]; b: Briefing }) {
  const codes = useAirportCode()
  // "Alternate WMKJ", "NOTAM WSSS A123": the app's own labels, some of them kept in the brief.
  const airports = [...new Set([b.flight.dep, b.flight.arr, ...changes.flatMap((c) => (c.kind === "alternate" || c.kind === "notam" ? [c.label.split(" ")[1] ?? ""] : []))])]
  const say = (label: string) => codes.text(label, airports)
  return (
    <>
      {CHANGE_GROUPS.map((g) => {
        const rows = changes.filter((c) => g.kinds.includes(c.kind))
        if (rows.length === 0) return null
        return (
          <FormSection key={g.title} title={g.title}>
            {rows.map((c, i) => isFigure(c) ? (
              <div key={`${c.label}:${i}`} className="row-divider flex items-baseline justify-between gap-3 px-4 py-2.5 text-[13px] tabular-nums">
                <p className="min-w-0 truncate text-muted-foreground">{say(c.label)}</p>
                <p data-selectable className="shrink-0">
                  <span className="mr-2 text-[12px] text-muted-foreground line-through">{c.before}</span>
                  <span className="font-semibold text-foreground">{c.after}</span>
                </p>
              </div>
            ) : (
              <div key={`${c.label}:${i}`} className="row-divider px-4 py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 truncate text-[13px] font-semibold text-foreground">{say(c.label)}</p>
                  <p className={cn("shrink-0 text-[11px] font-semibold uppercase tracking-[0.08em]", !c.before ? "text-primary" : !c.after ? "text-muted-foreground" : "text-status-warning")}>
                    {!c.before ? "New" : !c.after ? "Gone" : "Changed"}
                  </p>
                </div>
                {c.after ? (
                  <p data-selectable className="mt-0.5 text-[13px] leading-snug text-foreground">
                    <Marked text={c.after} />
                  </p>
                ) : null}
                {c.before ? (
                  <p data-selectable className={cn("mt-0.5 text-[12px] leading-snug text-muted-foreground", c.after && "line-through")}>
                    {c.before}
                  </p>
                ) : null}
              </div>
            ))}
          </FormSection>
        )
      })}
    </>
  )
}

/* ── the route as filed, and its nav log ─────────────────────────────────── */

function NavLogSection({ b, from }: { b: Briefing; from?: string }) {
  const grid = "grid grid-cols-[minmax(0,1fr)_2.5rem_2.25rem_3rem_3rem] gap-x-2 px-4"
  const levels = b.route.levels ?? []
  const metres = filedMetres(b.route.atc)
  const inMetres = (at: string) => (metres.has(at) ? ` (${metresText(metres.get(at)!)})` : "")
  return (
    <div className="space-y-4">
      <FormSection title={from ? `Route · as ${from}` : "Route"}>
        <p data-selectable className="px-4 py-3 text-[15px] font-medium leading-snug text-foreground">
          {b.route.text}
        </p>
        <p className="border-t border-border/70 px-4 py-2.5 text-[14px] tabular-nums text-muted-foreground">
          {[b.route.groundNm !== null ? `${b.route.groundNm} nm` : "", b.route.airNm !== null ? `${b.route.airNm} nm air` : "", b.route.tripTime].filter(Boolean).join(" · ")}
        </p>
        {levels.length > 1 && (
          <p data-selectable className="border-t border-border/70 px-4 py-2.5 text-[14px] leading-snug tabular-nums text-foreground">
            {levels.map((l) => `${l.at ? `${l.at}/` : ""}FL${l.fl}${inMetres(l.at)}`).join(" · ")}
          </p>
        )}
      </FormSection>
      <FormSection>
        <div className={cn(grid, "border-b border-border/70 py-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground")}>
          <span>Point</span>
          <span className="text-right">Time</span>
          <span className="text-right">FL</span>
          <span className="text-right">To Go</span>
          <span className="text-right">Fuel t</span>
        </div>
        <div className="py-1">
          {withCruiseLevels(b).map((p, i) => (
            <div key={i} className={cn(grid, "py-1 text-[13px] tabular-nums", p.fir ? "text-muted-foreground" : "text-foreground")}>
              <span className="truncate">{p.fir ? `FIR ${p.fir}` : p.name}</span>
              <span className="text-right">
                {Math.floor(p.elapsedMin / 60)}:{String(p.elapsedMin % 60).padStart(2, "0")}
              </span>
              <span className="text-right">{p.level || "—"}</span>
              <span className="text-right">{p.toGoNm ?? "—"}</span>
              <span className="text-right">{tonnes(p.fuelRemainingKg)}</span>
            </div>
          ))}
        </div>
      </FormSection>
    </div>
  )
}

/* ── one of them, as a panel ─────────────────────────────────────────────── */

export function ReferencePanel({ record, section, from, changesFrom, tabs }: { record: BriefingRecord; section: ReferenceKey; /** The flight whose brief this one is prepared from. */ from?: string; changesFrom?: BriefingRecord | null; /** The brief's own pages, over it on a tablet. */ tabs?: React.ReactNode }) {
  const b = record.data!
  const { route } = useAirportCode()
  const { display } = usePreferences().preferences
  const at = flightClock(b)
  // Its day on the clock its times are shown in: an evening off in UTC is the next morning's at Changi.
  const day = at ? formatDayAt(at.depMs, (display?.useZuluTime ?? true) ? "UTC" : undefined, { weekday: false }) : formatDay(b.flight.date, { weekday: false })
  return (
    <ReadingPanel title={TITLES[section]} description={`${b.flight.number} ${route(routeRef(b.flight.dep, b.flight.arr))} · ${day} · ${from ? `from ${from}` : `OFP ${b.flight.ofpVersion}`}`}>
      {tabs}
      {section === "notams" && <NotamsSection record={record} />}
      {section === "intams" && (b.intams.length ? <IntamRows list={b.intams.map((intam) => ({ intam }))} /> : <p className="px-1 text-[14px] text-muted-foreground">None</p>)}
      {section === "airports" && <AirportsSection airports={airportsOfBriefing(b)} />}
      {section === "navlog" && <NavLogSection b={b} from={from} />}
      {section === "changes" && changesFrom?.data && <ChangesSection from={changesFrom} latest={b} />}
      {section === "revision" && b.revision && <RevisionSection b={b} revision={b.revision} />}
    </ReadingPanel>
  )
}

/** The airports of a flight with no brief: its two ends, whose notes are the pilot's own. */
export function FlightAirportsPanel({ dep, arr, tabs }: { dep: string; arr: string; tabs?: React.ReactNode }) {
  return (
    <ReadingPanel title="Airports">
      {tabs}
      <AirportsSection airports={{ dep, arr, alternates: [], stations: [] }} />
    </ReadingPanel>
  )
}
