"use client"

/**
 * THE ROUTE — who to call, where, when: every FIR in the order it is flown,
 * the waypoints where a change comes with the pilot's own frequency large
 * enough to read at arm's length, the levels the plan steps to, and what
 * waits on the way (a slot, a SIGMET). Off blocks the times are the clock's,
 * and the next point is marked, so this is the page left open in the cruise.
 *
 * The frequencies belong to the ROUTE (`note:route:WSSS-ZGHA`), so next
 * week's flight has them.
 */

import * as React from "react"
import { X } from "lucide-react"
import { refreshBriefingCaches, useRouteNotes } from "@/hooks/data/use-briefings"
import { firstContactElsewhere, frequencyElsewhere, withFirstContact, withFrequency, type FrequencyPoint } from "@/lib/briefing/frequencies"
import { firName } from "@/lib/briefing/firs"
import { metresText } from "@/lib/briefing/profile"
import { saveBriefingNote, saveFrequencyNote } from "@/lib/db"
import { cn } from "@/lib/utils"
import { showUndoToast } from "@/lib/utils/undo-toast"
import type { FrequencyNote } from "@/types/entities/briefing.types"
import type { BriefModel } from "./brief-model"
import { BriefCard, LookUp, plus } from "./brief-parts"
import { NoteField } from "./note-text"
import { FoldButton } from "./parts"

interface Row {
  p: FrequencyPoint
  /** The FIR it is in, the one departed from named where the package leaves no doubt of it. */
  fir: string
  /** The cruise level the plan takes up here: the first, or the step asked for at this waypoint. */
  level: string
  /** What another route's notes have for it, where this one's have none. */
  offer?: { route: string; freq: string }
}

/** Fewer than this are as quickly taken one by one. */
const USE_ALL_FROM = 3

export function RoutePage({ m, onOpen }: { m: BriefModel; onOpen: (key: "navlog" | "airports") => void }) {
  const { b, a, note, route, points, others, profile, progress, clock, from } = m
  const { codes } = a
  const [all, setAll] = React.useState(false)
  const elsewhere = useRouteNotes(note !== undefined)
  const order = React.useMemo(() => points.filter((p) => !p.note).map((p) => p.wp), [points])
  const rows = React.useMemo<Row[]>(() => {
    const first = profile?.firs[0]?.fir ?? ""
    const out: Row[] = []
    // The call after take-off has a place to be written before there is one: it is on no line of the plan.
    if (first && note !== undefined && !(points[0]?.note && !points[0].wp)) out.push({ p: { wp: "", elapsedMin: null, fir: first, boundary: true, freq: "" }, fir: first, level: "", offer: firstContactElsewhere(elsewhere, route, first) ?? undefined })
    let step = 0
    for (const p of points) {
      let level = ""
      // The top of climb and a step can fall at one waypoint: the step is the one to ask for.
      for (let c = profile?.cruise[step]; c && p.elapsedMin !== null && (c.at ? p.wp === c.at || p.elapsedMin > c.from : p.elapsedMin >= c.from); c = profile?.cruise[step]) {
        const was = profile?.cruise[step - 1]
        level = [`${!was ? "" : c.fl > was.fl ? "Climb " : "Descend "}FL${c.fl}`, c.metres !== null ? metresText(c.metres) : ""].filter(Boolean).join(" · ")
        step += 1
      }
      // The FIR it departs in is on no line of the plan: a waypoint there has none of its own.
      const fir = p.fir || out[out.length - 1]?.fir || first
      const offer = p.freq || !p.wp || note === undefined ? null : frequencyElsewhere(elsewhere, route, { wp: p.wp, fir })
      // Not one the flight is on already.
      const on = out.findLast((x) => x.p.freq || x.offer)
      out.push({ p, fir, level, offer: offer && (on?.p.freq || on?.offer?.freq) !== offer.freq ? offer : undefined })
    }
    return out
  }, [points, profile, note, elsewhere, route])
  const wanted = (r: Row) => r.p.boundary || !!r.p.freq || !!r.level || !!r.offer
  const flying = progress.elapsedMin
  const next = flying === null ? null : rows.find((r) => r.p.elapsedMin !== null && r.p.elapsedMin > flying)?.p
  // Who the flight is talking to: the last change it has passed, or the first call off the ground.
  const nowOn = flying === null ? null : (rows.findLast((r, i) => r.p.freq && rows.slice(0, i + 1).every((x) => (x.p.elapsedMin ?? 0) <= flying))?.p ?? null)
  // In the air it opens where the aeroplane is.
  const sheet = React.useRef<HTMLDivElement>(null)
  const placed = React.useRef(false)
  const ready = note !== undefined && !!next
  React.useLayoutEffect(() => {
    if (!ready || placed.current) return
    placed.current = true
    const row = sheet.current?.querySelector<HTMLElement>("[data-now], [data-next]")
    const scroller = row?.closest<HTMLElement>(".overflow-y-auto")
    if (!row || !scroller) return
    const top = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    if (top > scroller.clientHeight * 0.45) scroller.scrollTop += top - scroller.clientHeight * 0.3
  }, [ready])
  const passed = flying === null ? -1 : rows.findLastIndex((r) => r.p.elapsedMin !== null && r.p.elapsedMin <= flying)
  const shown = all ? rows : rows.filter((r) => wanted(r) || r.p === next)
  const hidden = rows.length - rows.filter(wanted).length
  const groups: { fir: string; rows: Row[] }[] = []
  for (const r of shown) {
    const g = groups[groups.length - 1]
    if (g && g.fir === r.fir) g.rows.push(r)
    else groups.push({ fir: r.fir, rows: [r] })
  }
  const save = ({ p: point, fir }: Row, freq: string) => {
    // A row that is no waypoint of the plan is the note itself, edited where it stands.
    const own = point.note
    const kept = note?.frequencies ?? []
    const saved = !point.wp && !own
      ? saveBriefingNote("route", route, { frequencies: withFirstContact(kept, fir, freq) })
      : own
      ? saveBriefingNote("route", route, { frequencies: kept.flatMap((n) => (n !== own ? [n] : freq.trim() ? [{ ...n, freq: freq.trim().toUpperCase() }] : [])) })
      : saveFrequencyNote(route, { wp: point.wp, fir, freq: point.fir ? point.freq : undefined }, freq, order)
    void saved.then(refreshBriefingCaches)
  }
  // The same route the other way has them all: one tap for the lot.
  const offered = rows.filter((r) => r.offer)
  const useAll = () => {
    const was = note?.frequencies ?? []
    const put = (frequencies: FrequencyNote[]) => saveBriefingNote("route", route, { frequencies }).then(refreshBriefingCaches)
    // The call after take-off is written first, whatever else is.
    void put(offered.toSorted((x, y) => Number(!x.p.wp) - Number(!y.p.wp)).reduce<FrequencyNote[]>((kept, r) => (r.p.wp ? withFrequency(kept, { wp: r.p.wp, fir: r.fir }, r.offer!.freq, order) : withFirstContact(kept, r.fir, r.offer!.freq)), was))
    showUndoToast(`${offered.length} frequencies added`, () => put(was))
  }
  const when = (min: number) => (progress.offMs !== null ? clock(progress.offMs + min * 60_000) : plus(min))
  // What waits in an FIR: said under its first line there, once.
  const warned = new Set<string>()
  const events = (fir: string) => {
    if (!fir || warned.has(fir)) return []
    warned.add(fir)
    return [
      ...a.notams.filter((n) => n.why === "On route" && n.location === fir).map((n) => ({ key: n.key, text: n.headline, tone: n.severity !== "note" })),
      ...a.sigmets.filter((s) => s.fir === fir).map((s, i) => ({ key: `s${i}`, text: [`${s.phenomenon} ${s.where}`, s.top].filter(Boolean).join(" · "), tone: s.onRoute })),
    ]
  }
  const list = groups.map((g) => ({ ...g, events: events(g.fir) }))
  // A NOTAM on the route that is in none of the FIRs listed (a navaid's own code).
  const loose = a.notams.filter((n) => n.why === "On route" && !list.some((g) => g.fir === n.location))
  return (
    <div ref={sheet} className="space-y-4">
      <BriefCard className="py-1">
        {from && <p className="pt-2.5 text-[13px] text-muted-foreground">Route and times as {from}</p>}
        {offered.length >= USE_ALL_FROM && (
          <div className="flex min-h-14 items-center gap-3 py-1.5">
            <p className="min-w-0 flex-1 text-[14px] leading-snug text-muted-foreground">
              {offered.length} frequencies off {[...new Set(offered.map((r) => codes.route(r.offer!.route)))].join(", ")}
            </p>
            <button type="button" onClick={useAll} className="control-surface min-h-11 shrink-0 rounded-full px-4 text-[14px] font-semibold text-foreground">
              Use All
            </button>
          </div>
        )}
        {loose.length > 0 && (
          <div className="space-y-1 py-2.5">
            {loose.map((n) => (
              <Event key={n.key} text={`${codes.short(n.location)} ${n.headline}`} tone={n.severity !== "note"} />
            ))}
          </div>
        )}
        {list.map((g, gi) => (
          <section key={`${g.fir}:${gi}`} aria-label={g.fir ? `${g.fir} ${firName(g.fir)}` : "Route"} className={cn("pb-1.5 pt-3", gi > 0 && "border-t border-border/70")}>
            {(g.fir || g.events.length > 0) && (
              <h2 className="flex items-baseline gap-2 text-[14px]">
                <span className="font-semibold text-foreground">{g.fir}</span>
                <span className="text-muted-foreground">{firName(g.fir)}</span>
              </h2>
            )}
            {g.events.map((x) => (
              <Event key={x.key} text={x.text} tone={x.tone} />
            ))}
            {g.rows.map((r, i) => {
              const { p } = r
              const found = r.offer
              const past = rows.indexOf(r) <= passed
              const isNext = p === next
              const isNow = p === nowOn
              const label = p.wp ? `Frequency at ${p.wp}` : gi === 0 && i === 0 ? "Frequency after take-off" : `Frequency in ${g.fir || "this route"}, no waypoint`
              return (
                <div key={p.wp || `note-${i}`} data-next={isNext || undefined} data-now={isNow || undefined} className={cn("flex min-h-14 items-center gap-3 py-1.5", past && !isNow && "opacity-60")}>
                  <span aria-hidden className={cn("h-2.5 w-2.5 shrink-0 rounded-full", isNow ? "bg-foreground" : isNext ? "bg-primary" : "border-2 border-muted-foreground/70")} />
                  <span className="min-w-0 flex-1 tabular-nums" suppressHydrationWarning>
                    <span className="block text-[17px] leading-tight">
                      <span className={p.wp || (gi === 0 && i === 0) ? "font-semibold text-foreground" : "text-[15px] text-muted-foreground"}>{p.wp || (gi === 0 && i === 0 ? "After take-off" : "No waypoint")}</span>{" "}
                      {p.elapsedMin !== null && <span className="whitespace-nowrap text-[14px] text-muted-foreground">{when(p.elapsedMin)}</span>}
                    </span>
                    {(isNext || isNow || !!r.level) && (
                      <span className="block text-[13px] leading-snug text-muted-foreground">
                        {isNow && <span className="font-medium text-foreground">Now</span>}
                        {isNext && <span className="font-medium text-primary">Next</span>}
                        {(isNext || isNow) && r.level && " · "}
                        {r.level}
                      </span>
                    )}
                  </span>
                  {found && (
                    <button
                      type="button"
                      aria-label={`Use ${found.freq} ${p.wp ? `at ${p.wp}` : "after take-off"}, from ${codes.route(found.route)}`}
                      onClick={() => save(r, found.freq)}
                      className="control-surface flex min-h-11 shrink-0 flex-col items-center justify-center rounded-full px-3.5 leading-tight"
                    >
                      <span className="text-[14px] font-semibold tabular-nums text-foreground">Use {found.freq}</span>
                      <span className="text-[11px] text-muted-foreground">{codes.route(found.route)}</span>
                    </button>
                  )}
                  <label className="note-well flex min-h-11 max-w-[56%] shrink-0 cursor-text items-center justify-end rounded-[10px] px-3">
                    <NoteField label={label} value={p.freq} placeholder="Add" inputMode="decimal" onCommit={(t) => save(r, t)} className={cn("min-w-[2.6rem] text-right font-semibold tabular-nums text-foreground", p.freq.length > 8 ? "text-[17px]" : p.freq ? "text-[21px] tracking-tight" : "text-base")} />
                  </label>
                </div>
              )
            })}
          </section>
        ))}
        {hidden > 0 && (
          <div className="-mx-4 border-t border-border/70">
            <FoldButton open={all} onClick={() => setAll((o) => !o)}>
              {all ? "Only the changes" : `All Waypoints · ${order.length}`}
            </FoldButton>
          </div>
        )}
      </BriefCard>
      {others.length > 0 && <Others others={others} kept={note?.frequencies ?? []} route={route} />}
      <LookUp
        items={[
          { title: "Nav Log", line: [b.route.groundNm !== null ? `${b.route.groundNm} nm` : "", b.route.tripTime].filter(Boolean).join(" · "), onClick: () => onOpen("navlog") },
          { title: "Airports", line: "Along the way", onClick: () => onOpen("airports") },
        ]}
      />
    </div>
  )
}

const Event = ({ text, tone }: { text: string; tone: boolean }) => (
  <p
    className={cn("mt-1.5 rounded-[9px] px-3 py-2 text-[14px] font-medium leading-snug tabular-nums", tone ? "text-status-warning" : "text-muted-foreground")}
    style={{ backgroundColor: tone ? "color-mix(in oklab, var(--card), var(--status-warning) 12%)" : "color-mix(in oklab, var(--card), var(--foreground) 5%)" }}
  >
    {text}
  </p>
)

/** Kept for this route, at waypoints today's plan does not fly. */
function Others({ others, kept, route }: { others: FrequencyNote[]; kept: FrequencyNote[]; route: string }) {
  return (
    <BriefCard title="Not on This Plan">
      {others.map((n, i) => (
        <div key={`${n.fir}:${n.wp}:${i}`} className="flex min-h-11 items-center gap-3 text-[15px] tabular-nums">
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{[n.fir, n.wp].filter(Boolean).join(" · ") || "No waypoint"}</span>
          <span className="font-semibold text-foreground">{n.freq}</span>
          <button
            type="button"
            aria-label={`Remove ${n.wp || n.fir || n.freq}`}
            onClick={() => {
              const put = (frequencies: FrequencyNote[]) => saveBriefingNote("route", route, { frequencies }).then(refreshBriefingCaches)
              void put(kept.filter((x) => x !== n))
              showUndoToast(`${n.freq} removed`, () => put(kept))
            }}
            className="-mr-3 flex h-11 w-11 items-center justify-center text-muted-foreground press-fade"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </BriefCard>
  )
}
