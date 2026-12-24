"use client"

/**
 * A flight's BRIEFING in sections, read the way the pilot prepares the
 * aeroplane — DIFSRIP, the Airbus MCDU order (DATA, INIT A, F-PLN, SEC F-PLN,
 * RAD NAV, INIT B, PERF) — under the four answers the page leads with
 * (`answers.tsx`: aircraft, weather, NOTAMs, fuel). The page lists the sections (`BRIEFING_SECTIONS`) and each
 * opens in the detail panel, as a Settings section does (the owner, Nov 2026:
 * "scrolling of the briefing should be like the other pages").
 *
 * | section | from | the pilot |
 * |---|---|---|
 * | INIT A, INIT B | the OFP as the MCDU's own pages (`mcdu.ts`); INIT B's fuel and its breakdown, folded | keys it |
 * | F-PLN | the route with its nav log folded under it; procedures (OFP · sector info), the frequency changes at the plan's waypoints | writes sector info and frequencies, per ROUTE |
 * | Alternates | runway, approach, minima, distance, time, fuel, route — and what the TAF brings over the time it could be needed (`alternateConcerns`) | reads |
 * | PERF | the weights against their maxima, OptiClimb | reads |
 * | NOTAMs | what matters to this flight, then the bulletin by section → airport → category, a row each, its words reflowed and its keywords marked (`notam-text.ts`) | flags |
 * | Airports | each airport's runways and the company and community notes per AIRPORT | writes notes |
 */

import * as React from "react"
import { ChevronDown, GripVertical, Plus, X } from "lucide-react"
import { Reorder, useDragControls } from "framer-motion"
import { SPRING } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { DEFAULT_HOME_BASE } from "@/lib/utils/roster/days-off"
import { formatDay } from "@/lib/utils/date"
import { formatZulu } from "@/lib/utils/tz-format"
import { formatClockDisplay } from "@/lib/utils/time"
import { FormSection } from "@/components/ui/form-section"
import { SegmentedTabs } from "@/components/ui/segmented-tabs"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { NoteText } from "./note-text"
import { AirportNotes, EditedLine, ShareIconButton } from "./own-notes"
import { ChoicePicker, type MenuOption } from "@/components/ui/option-menu"
import { useRunwayPick, type RunwayEndOf } from "@/hooks/use-runway-pick"
import { againstPlan, differsElsewhere, isRunway, noteFromAnotherRoute, noteParts, noteRunways, saysRunway } from "@/lib/briefing/runway-notes"
import { routeNotesText } from "@/lib/briefing/share-notes"
import { shareText } from "@/lib/utils/share-flight"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"
import { NotamRow } from "./notam-row"
import { AircraftSection, FuelSection, IntamRows, SignificantSection, useFlightAnswers, useFuelChoice, WeatherSection, type AircraftQuestion } from "./answers"
import { Fig, Fold, FoldButton, kg, Line, Marked, useBriefingWeather } from "./parts"
import { frequencyElsewhere, frequencyPlan } from "@/lib/briefing/frequencies"
import { flightWeather } from "@/lib/briefing/flight-wx"
import type { FuelPlan } from "@/lib/briefing/fuel"
import type { SignificantNotam } from "@/lib/briefing/significant"
import { hhmm, initA, initB, tonnes, type McduPage } from "@/lib/briefing/mcdu"
import { groupNotams, notamCounts, type NotamGroup, type NotamView } from "@/lib/briefing/notams"
import { alternateConcerns, type AlternateConcern } from "@/lib/briefing/alternate-wx"
import { routeRef } from "@/lib/briefing/ids"
import { briefingChanges, type BriefingChange } from "@/lib/briefing/prep"
import { stationsOf, type Briefing, type BriefingRevision, type BriefingStation } from "@/lib/briefing/types"
import { saveBriefingNote, saveFrequencyNote, saveProcedureNote } from "@/lib/db"
import { refreshBriefingCaches, useBriefingNote, useNotamRegister, useRouteNotes } from "@/hooks/data/use-briefings"
import { useRunways } from "@/hooks/use-runways"
import { runwayEnds } from "@/lib/runways/ends"
import { useAirportInfo } from "@/hooks/use-airport-info"
import { useAirportByIcao } from "@/hooks/data"
import { metarReadings } from "@/lib/weather/brief"
import { usePreferences } from "@/components/providers/preferences-provider"
import { formatRunwayLength } from "@/lib/utils/runway-length"
import type { BriefingNoteRecord, BriefingRecord, FrequencyNote, ProcedureRow } from "@/types/entities/briefing.types"

/* ── the sections ────────────────────────────────────────────────────────── */

export { useBriefingWeather } from "./parts"

export type BriefingSectionKey = "aircraft" | "fuel" | "init-a" | "fpln" | "sec" | "init-b" | "perf" | "notams" | "intams" | "airports" | "weather" | "changes" | "revision"

export interface BriefingSectionDef {
  key: BriefingSectionKey
  /** The DIFSRIP letter, for the MCDU's own pages. */
  letter?: string
  label: string
  title: string
}

export const BRIEFING_SECTIONS: BriefingSectionDef[] = [
  { key: "init-a", letter: "I", label: "Init A", title: "INIT A" },
  { key: "fpln", letter: "F", label: "F-PLN", title: "Flight Plan" },
  // "S" is DIFSRIP's SEC F-PLN, where the alternates go; the label names the
  // page, as the other rows' do, so the letter is not a riddle (the audit).
  { key: "sec", letter: "S", label: "SEC · Alternates", title: "Alternates" },
  { key: "init-b", letter: "I", label: "Init B", title: "INIT B · Fuel Pred" },
  { key: "perf", letter: "P", label: "Perf", title: "Performance" },
  { key: "aircraft", label: "Aircraft", title: "Aircraft" },
  { key: "weather", label: "Weather", title: "Weather" },
  { key: "notams", label: "NOTAMs", title: "NOTAMs" },
  { key: "fuel", label: "Fuel", title: "Fuel" },
  { key: "intams", label: "INTAMs", title: "INTAMs" },
  { key: "airports", label: "Airports", title: "Airports" },
  // The top up: what this flight's brief says differently from the one it was prepared from (`prep.ts`).
  { key: "changes", label: "Changes", title: "Changes" },
  // What a newer plan of the SAME flight changed from the one held before it (`revision.ts`).
  { key: "revision", label: "What Changed", title: "What Changed" },
]

/** The four questions the brief answers, first on the page and in the order they are asked (`answers.tsx`). */
export const ANSWER_KEYS: BriefingSectionKey[] = ["aircraft", "weather", "notams", "fuel"]

/** What is there to look up, last on the page. */
export const READ_KEYS: BriefingSectionKey[] = ["intams", "airports"]

/** What a flight prepared from an EARLIER brief can show before its own comes: the aeroplane, fuel and weights are this flight's, so Init A, Init B and Perf wait. */
export const PREP_KEYS: BriefingSectionKey[] = ["fpln", "sec"]

/* ── the MCDU screen ─────────────────────────────────────────────────────── */

/**
 * One MCDU page, drawn as the screen draws it: six rows of a small label over
 * a large value, left and right of the line select keys. Always the dark
 * screen — it is a picture of the instrument, in either theme. Keyed values
 * are in the screen's cyan (pilot-entered data); a reference (time zone,
 * distance, the live ground temperature) in its green (computed); what the
 * OFP cannot give in the screen's dashes. A slot whose neighbour is empty
 * takes the whole row, as a long entry does on the screen.
 */
export function McduScreen({ page }: { page: McduPage }) {
  return (
    <div className="mx-auto max-w-[26rem] rounded-2xl bg-[#101318] px-3 pb-3 pt-2.5 shadow-inner ring-1 ring-black/40" role="group" aria-label={`MCDU ${page.title}`}>
      <p className="pb-1 text-center text-[15px] font-medium tracking-[0.2em] text-white/90">{page.title}</p>
      <div className="grid grid-cols-2 gap-x-3">
        {page.rows.map(([l, r], i) => (
          <React.Fragment key={i}>
            {l && r ? (
              <>
                <McduSlot slot={l} side="left" />
                <McduSlot slot={r} side="right" />
              </>
            ) : l ? (
              <McduSlot slot={l} side="left" wide />
            ) : r ? (
              <>
                <div />
                <McduSlot slot={r} side="right" />
              </>
            ) : (
              <div className="col-span-2 min-h-[46px]" />
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  )
}

function McduSlot({ slot, side, wide = false }: { slot: NonNullable<McduPage["rows"][number][number]>; side: "left" | "right"; wide?: boolean }) {
  return (
    <div className={cn("min-h-[46px] min-w-0 py-0.5", side === "right" && "text-right", wide && "col-span-2")}>
      <p className="truncate text-[11px] font-medium tracking-[0.14em] text-white/85">{slot.label}</p>
      <p
        data-selectable
        className={cn(
          "truncate text-[19px] font-medium leading-tight tracking-[0.06em] tabular-nums",
          slot.ref ? "text-emerald-300/90" : "text-cyan-300",
        )}
      >
        {slot.value}
        {slot.rest ? <span className="text-white/45">{slot.rest}</span> : null}
      </p>
    </div>
  )
}

/* ── INIT A / INIT B ─────────────────────────────────────────────────────── */

function InitASection({ b }: { b: Briefing }) {
  const wx = useBriefingWeather(b)
  return <McduScreen page={initA(b, groundTempOf(b, wx.briefs))} />
}

/** The departure's temperature off its live METAR — GND TEMP, to check against the ATIS. */
export function groundTempOf(b: Briefing, briefs: ReturnType<typeof useBriefingWeather>["briefs"]): number | null {
  const raw = briefs.find((s) => s.station === b.flight.dep)?.metar?.raw
  return raw ? metarReadings(raw).tempC : null
}

/**
 * The fuel as a table — kilograms in one column, time in the next, so the
 * figures tabulate (the owner, Nov 2026) — folded under the screen until
 * asked for: the screen already says what is keyed.
 */
function FuelTable({ b }: { b: Briefing }) {
  const f = b.fuel
  const [open, setOpen] = React.useState(false)
  const rows: { label: string; kg: number | null | undefined; time?: string | null; strong?: boolean }[] = [
    { label: "Trip", kg: f.trip.kg, time: f.trip.time },
    { label: `Route Reserve${f.contingencyPct !== null ? ` ${f.contingencyPct}%` : ""}`, kg: f.contingency.kg, time: f.contingency.time },
    { label: "Alternate", kg: f.alternate.kg, time: f.alternate.time },
    { label: "Final Reserve", kg: f.finalReserve.kg, time: f.finalReserve.time },
    { label: "Additional", kg: f.additional.kg, time: f.additional.time },
    { label: "60 Min Top-Up", kg: f.topup60.kg, time: f.topup60.time },
        { label: "Taxi", kg: f.taxi.kg },
    { label: "Block", kg: f.inTanks.kg, time: f.inTanks.time, strong: true },
    { label: "Min Diversion", kg: f.mdf },
  ]
  const adjustments = [
    ...(f.burnPerTonneZfw !== null ? [{ label: "ZFW +1t", value: `+${f.burnPerTonneZfw}` }] : []),
    ...(f.burn2000Below !== null ? [{ label: "2,000ft Below", value: `+${f.burn2000Below}` }] : []),
    ...f.additionalReasons.filter((r) => r.kg).map((r) => ({ label: r.reason, value: kg(r.kg) })),
  ]
  return (
    <FormSection>
      <FoldButton open={open} onClick={() => setOpen((o) => !o)}>
        OFP Fuel · Block {kg(f.inTanks.kg)} kg
      </FoldButton>
      <Fold open={open}>
        {open && (
          <div className="border-t border-border/70 pb-1 text-[14px] tabular-nums">
            <div className="grid grid-cols-[minmax(0,1fr)_5rem_3.5rem] gap-x-3 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              <span />
              <span className="text-right">kg</span>
              <span className="text-right">Time</span>
            </div>
            {rows.map((r) => (
              <div key={r.label} className={cn("grid grid-cols-[minmax(0,1fr)_5rem_3.5rem] gap-x-3 px-4 py-1.5", r.strong && "font-semibold")}>
                <span className={cn("truncate", !r.strong && "text-muted-foreground")}>{r.label}</span>
                <span className="text-right text-foreground">{kg(r.kg)}</span>
                <span className="text-right text-muted-foreground">{r.time ? hhmm(r.time) : ""}</span>
              </div>
            ))}
            {adjustments.length > 0 && (
              <div className="mt-1 border-t border-border/70 pt-1">
                {adjustments.map((a) => (
                  <div key={a.label} className="grid grid-cols-[minmax(0,1fr)_5rem_3.5rem] gap-x-3 px-4 py-1.5">
                    <span className="truncate text-muted-foreground">{a.label}</span>
                    <span className="text-right text-foreground">{a.value}</span>
                    <span />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Fold>
    </FormSection>
  )
}

function InitBSection({ b, flightId }: { b: Briefing; flightId: string }) {
  const choice = useFuelChoice(flightId)
  const own = [choice.blockKg !== null ? "block" : "", choice.zfwKg !== null ? "ZFW" : ""].filter(Boolean).join(" and ")
  return (
    <div className="space-y-3">
      <McduScreen page={initB(b, choice)} />
      {/* Never the pilot's figure passed off as the OFP's. */}
      {own && (
        <p className="px-1 text-[12px] tabular-nums text-muted-foreground">
          Your {own}, set in Fuel. The OFP plans {tonnes(b.fuel.inTanks.kg)} and {tonnes(b.weights.zfw.planned)}.
        </p>
      )}
      <FuelTable b={b} />
    </div>
  )
}

/* ── F-PLN: route with its nav log, procedures, frequencies (per route) ──── */

/** The rows of each end, in the order they are flown. */
const PROC_ENDS: { end: RunwayEndOf; title: string; rows: { row: ProcedureRow; label: string }[] }[] = [
  { end: "dep", title: "Departure", rows: [{ row: "taxiOut", label: "Taxi" }, { row: "sid", label: "SID" }] },
  { end: "arr", title: "Arrival", rows: [{ row: "star", label: "STAR" }, { row: "app", label: "APP" }, { row: "taxiIn", label: "Taxi" }] },
]

/**
 * The route's procedures: what the pilot keeps from colleagues, under the SID
 * and STAR the OFP plans. The OFP had a column of its own to type in, which in
 * 25 notes was never once used and left the notes half a phone's width (24 Dec
 * 2026); what an older note has there is still shown. The notes are written by runway, so each end names the runway it
 * is read for — the OFP's, or the one the pilot picks when the ATIS says
 * otherwise — and that runway's lines are lit (`RunwayLit`).
 */
function Procedures({ b, note, route, flightId, prepared = false }: { b: Briefing | null; note: BriefingNoteRecord | null | undefined; route: string; flightId: string | null; prepared?: boolean }) {
  const [dep, arr] = route.split("-")
  const share = async () => {
    const done = await shareText(routeNotesText(route, note))
    if (done === "copied") showToast("Notes copied")
    if (done === "failed") showToast("Couldn't share these notes")
  }
  return (
    <FormSection
      title={`Procedures · ${route.replace("-", "–")}`}
      action={routeNotesText(route, note) ? <ShareIconButton label="Share these route notes as text" onClick={() => void share()} /> : undefined}
    >
      {PROC_ENDS.map((e) => (
        <ProcedureEnd
          key={e.end}
          {...e}
          airport={e.end === "dep" ? dep : arr}
          // Another flight's brief says nothing of the runway this one will use.
          planned={b && !prepared ? (e.end === "dep" ? b.route.depRunway : b.route.arrRunway) || null : null}
          procedures={b ? { sid: b.sid?.name, star: b.star?.name } : null}
          note={note}
          route={route}
          flightId={flightId}
        />
      ))}
      <EditedLine note={note} texts={Object.values(note?.procedures ?? {}).flatMap((p) => [p?.sector ?? "", p?.plan ?? ""])} className="border-t border-border/70 px-4 py-2.5" />
    </FormSection>
  )
}

function ProcedureEnd({
  end,
  title,
  rows,
  airport,
  planned,
  procedures,
  note,
  route,
  flightId,
}: (typeof PROC_ENDS)[number] & {
  airport: string
  planned: string | null
  procedures: { sid?: string; star?: string } | null
  note: BriefingNoteRecord | null | undefined
  route: string
  flightId: string | null
}) {
  const [pick, setPick] = useRunwayPick(flightId, end)
  const runway = pick ?? planned
  const noted = noteRunways(rows.map(({ row }) => note?.procedures?.[row]?.sector))
  const save = (row: ProcedureRow, side: "plan" | "sector", text: string) => {
    void saveProcedureNote(route, row, side, text).then(refreshBriefingCaches)
  }
  // The SID out of (or STAR into) this airport, blank here and noted for another route.
  const named = end === "dep" ? "sid" : "star"
  const elsewhere = useRouteNotes(note !== undefined)
  const ends = runwayEnds(useRunways([airport], true)[airport])
  // The runways to choose from: those the notes are written for, and the OFP's.
  const options: MenuOption<string>[] = [
    ...(planned ? [{ value: planned, label: planned, hint: "The OFP's" }] : [{ value: "", label: "Not known yet" }]),
    // "02" in a note is the OFP's 02L already.
    ...noted.filter((r) => !planned || !isRunway(r, planned)).map((r) => ({ value: r, label: r })),
    ...(pick && pick !== planned && !noted.includes(pick) ? [{ value: pick, label: pick }] : []),
  ]
  return (
    <div className="border-b border-border/70 last:border-b-0">
      <div className="flex min-h-9 items-center justify-between gap-3 border-b border-border/70 pl-3 pr-1.5">
        <span className="text-[12px] font-semibold text-foreground">
          {title} <span className="font-normal text-muted-foreground">{airport}</span>
        </span>
        {options.length > 1 ? (
          <ChoicePicker
            label={`${title} runway`}
            value={runway ?? ""}
            options={options}
            onValueChange={(v) => setPick(v === "" || v === planned ? null : v)}
            className="relative flex h-7 items-center gap-1 rounded-full bg-[var(--control)] px-2.5 text-[12px] font-semibold tabular-nums text-foreground after:absolute after:-inset-y-1 after:inset-x-0 after:content-['']"
          >
            {runway ? `RWY ${runway}` : "Runway"}
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
          </ChoicePicker>
        ) : runway ? (
          <span className="pr-1.5 text-[12px] font-semibold tabular-nums text-foreground">RWY {runway}</span>
        ) : null}
      </div>
      {rows.map(({ row, label }) => {
        const text = note?.procedures?.[row]?.sector ?? ""
        const typedPlan = note?.procedures?.[row]?.plan ?? ""
        const name = row === "sid" ? procedures?.sid : row === "star" ? procedures?.star : undefined
        const plan = planned && runway === planned ? againstPlan(text, planned, name) : null
        // Another of the pilot's notes has this procedure differently: said until the OFP has settled which is right.
        const differs = row === named && !plan ? differsElsewhere(elsewhere, route, named, text) : null
        return (
          <div key={row} className="grid grid-cols-[3.25rem_minmax(0,1fr)] border-b border-border/70 last:border-b-0">
            <span className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{label}</span>
            <div className="min-h-11 min-w-0 py-2 pr-4">
              {name && (
                <p className={cn("mb-0.5 text-[12px]", plan === "differs" ? "font-medium text-status-warning" : "text-muted-foreground")}>
                  OFP {plan === "differs" ? "has " : ""}
                  {name}
                </p>
              )}
              <NoteText
                label={`${label} note`}
                value={text}
                placeholder="From colleagues"
                onCommit={(t) => save(row, "sector", t)}
                paint={runway ? (t) => <RunwayLit note={t} runway={runway} /> : undefined}
                runways={{ ends, others: rows.map((r) => note?.procedures?.[r.row]?.sector) }}
              />
              {typedPlan && <NoteText label={`${label} OFP note`} value={typedPlan} onCommit={(t) => save(row, "plan", t)} className="mt-1 text-muted-foreground" />}
              {row === named && !text && (
                <FromAnotherRoute found={noteFromAnotherRoute(elsewhere, route, named, name)} onUse={(t) => save(row, "sector", t)} />
              )}
              {differs && (
                <p className="mt-1 text-[12px] font-medium text-status-warning">
                  {differs.route.replace("-", "–")} has {differs.runways.map((r) => `${r.runway}: ${r.designator}`).join(", ")}
                </p>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** "Use WSSS–VVTS's" under a blank SID or STAR the pilot has noted for another route, with what it says. */
function FromAnotherRoute({ found, onUse }: { found: { route: string; text: string } | null; onUse: (text: string) => void }) {
  if (!found) return null
  return (
    <button type="button" onClick={() => onUse(found.text)} className="control-surface mt-1.5 flex min-h-9 max-w-full flex-col items-start rounded-[18px] px-3 py-1.5 text-left">
      <span className="text-[12px] font-semibold text-foreground">Use {found.route.replace("-", "–")}&apos;s</span>
      <span className="whitespace-pre-line text-[12px] leading-snug text-muted-foreground">{found.text}</span>
    </button>
  )
}

/** A note with one runway's lines lit and the other runways' quiet; what is every runway's as it is. */
function RunwayLit({ note, runway }: { note: string; runway: string }) {
  if (!saysRunway(note, runway)) return <>{note}</>
  return (
    <>
      {noteParts(note).map((p, i) => {
        if (!p.runways) return <React.Fragment key={i}>{p.text}</React.Fragment>
        if (!p.runways.some((r) => isRunway(r, runway)))
          return (
            <span key={i} className="text-muted-foreground">
              {p.text}
            </span>
          )
        // The wash ends with the words, not with the spaces and the break after them.
        const words = p.text.replace(/\s+$/, "")
        return (
          <React.Fragment key={i}>
            <span className="rounded-[4px] bg-primary/15 [box-decoration-break:clone]">{words}</span>
            {p.text.slice(words.length)}
          </React.Fragment>
        )
      })}
    </>
  )
}

const NO_ROWS: FrequencyNote[] = []

/** A frequency row with a key of its own, so a row and what is typed in it move together. */
interface KeyedFrequency {
  k: number
  r: FrequencyNote
}

/**
 * The route's FIR · WP · Freq rows with NO plan to lay them along (a flight
 * with no brief to start from; with one, `PlanFrequencies`), in the order they come — and in the order
 * the PILOT puts them (the owner, Dec 2026: "there is no way I can reorder …
 * missed out a freq in between and had to delete those below in order to add
 * the missing one"). Each row has a GRIP: dragged, the row moves (the Reorder
 * of the Settings › Navigation editor, `sortable-nav-list.tsx`), and with the
 * keyboard ↑ / ↓ on the grip moves it a place. A missed row is added at the
 * foot and carried up to where it goes; the order is saved when it is let go.
 */
function Frequencies({ note, route }: { note: BriefingNoteRecord | null | undefined; route: string }) {
  const rows: FrequencyNote[] = note?.frequencies ?? NO_ROWS
  const nextKey = React.useRef(0)
  const keyed = (list: FrequencyNote[], keep: KeyedFrequency[] = []): KeyedFrequency[] =>
    list.map((r, i) => ({ k: keep[i]?.k ?? nextKey.current++, r }))
  const [items, setItems] = React.useState<KeyedFrequency[]>(() => keyed(rows))
  const itemsRef = React.useRef(items)
  React.useLayoutEffect(() => {
    itemsRef.current = items
  }, [items])
  const [dragging, setDragging] = React.useState(false)
  // The stored rows moved (a save coming back, another device): follow them,
  // keeping each place's key — never in the middle of a drag.
  const [seen, setSeen] = React.useState(rows)
  if (seen !== rows && !dragging) {
    setSeen(rows)
    setItems(keyed(rows, items))
  }
  const save = (next: KeyedFrequency[]) => {
    itemsRef.current = next
    setItems(next)
    void saveBriefingNote("route", route, { frequencies: next.map((x) => x.r) }).then(refreshBriefingCaches)
  }
  const edit = (k: number, field: keyof FrequencyNote, text: string) =>
    save(itemsRef.current.map((x) => (x.k === k ? { k, r: { ...x.r, [field]: text.trim().toUpperCase() } } : x)))
  const remove = (k: number) => {
    const was = itemsRef.current
    const gone = was.find((x) => x.k === k)?.r
    save(was.filter((x) => x.k !== k))
    if (gone && (gone.freq || gone.wp || gone.fir)) showUndoToast(`${gone.freq || gone.wp || gone.fir} removed`, () => save(was))
  }
  const move = (k: number, by: -1 | 1) => {
    const list = [...itemsRef.current]
    const i = list.findIndex((x) => x.k === k)
    const j = i + by
    if (i < 0 || j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    save(list)
  }
  return (
    <FormSection title="FIR · WP · Freq">
      <Reorder.Group as="div" axis="y" values={items} onReorder={setItems}>
        {items.map((x, i) => (
          <FrequencyRow
            key={x.k}
            item={x}
            first={i === 0}
            last={i === items.length - 1}
            onEdit={edit}
            onMove={move}
            onRemove={remove}
            onDragStart={() => setDragging(true)}
            onDragEnd={() => {
              setDragging(false)
              save(itemsRef.current)
            }}
          />
        ))}
      </Reorder.Group>
      <button type="button" onClick={() => save([...itemsRef.current, { k: nextKey.current++, r: { fir: "", wp: "", freq: "" } }])} className="flex min-h-11 w-full items-center gap-2 px-4 text-[14px] text-primary">
        <Plus className="h-4 w-4" /> Add Row
      </button>
    </FormSection>
  )
}

function FrequencyRow({
  item,
  first,
  last,
  onEdit,
  onMove,
  onRemove,
  onDragStart,
  onDragEnd,
}: {
  item: KeyedFrequency
  first: boolean
  last: boolean
  onEdit: (k: number, field: keyof FrequencyNote, text: string) => void
  onMove: (k: number, by: -1 | 1) => void
  onRemove: (k: number) => void
  onDragStart: () => void
  onDragEnd: () => void
}) {
  const controls = useDragControls()
  const { k, r } = item
  const name = r.fir || r.wp || "row"
  return (
    <Reorder.Item
      as="div"
      value={item}
      // Only the grip drags: a touch on a field types, and the panel still scrolls.
      dragListener={false}
      dragControls={controls}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      whileDrag={{ scale: 1.02, zIndex: 3 }}
      transition={SPRING}
      className="relative grid grid-cols-[2.25rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_2.75rem] items-center border-b border-border/70 bg-card"
    >
      <button
        type="button"
        aria-label={`Move ${name} — drag, or the arrow keys`}
        onPointerDown={(e) => controls.start(e)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" && !first) {
            e.preventDefault()
            onMove(k, -1)
          } else if (e.key === "ArrowDown" && !last) {
            e.preventDefault()
            onMove(k, 1)
          }
        }}
        style={{ touchAction: "none" }}
        className="flex h-11 w-9 cursor-grab items-center justify-center text-muted-foreground/60 active:cursor-grabbing"
      >
        <GripVertical className="h-4 w-4" aria-hidden />
      </button>
      <div className="py-2 pr-3">
        <NoteText single label="FIR" value={r.fir} placeholder="FIR" onCommit={(t) => onEdit(k, "fir", t)} />
      </div>
      <div className="border-l border-border/70 px-3 py-2">
        <NoteText single label="Waypoint" value={r.wp} placeholder="WP" onCommit={(t) => onEdit(k, "wp", t)} />
      </div>
      <div className="border-l border-border/70 px-3 py-2">
        <NoteText single label="Frequency" value={r.freq} placeholder="Freq" onCommit={(t) => onEdit(k, "freq", t)} />
      </div>
      <button type="button" aria-label={`Remove ${name}`} onClick={() => onRemove(k)} className="flex h-11 w-11 items-center justify-center text-muted-foreground">
        <X className="h-4 w-4" />
      </button>
    </Reorder.Item>
  )
}


const elapsed = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`

/**
 * The frequency changes AT THE PLAN'S WAYPOINTS (the owner, Dec 2026: "we
 * already have the waypoint from flight plan … record at which waypoints do we
 * expect freq change and what freq. That can be used for future same
 * flights"): the first waypoint past each FIR boundary, where a change is
 * expected, and every one that has a frequency — in the order flown, with its
 * time from take-off. "All Waypoints" opens the rest, so a change anywhere is
 * written where it happens. Kept for the ROUTE (`frequencyPlan`).
 */
function PlanFrequencies({ b, note, route }: { b: Briefing; note: BriefingNoteRecord | null | undefined; route: string }) {
  const [all, setAll] = React.useState(false)
  const { points, others } = React.useMemo(() => frequencyPlan(b, note?.frequencies ?? []), [b, note?.frequencies])
  const order = React.useMemo(() => points.map((p) => p.wp), [points])
  const save = (point: { wp: string; fir: string }, freq: string) => void saveFrequencyNote(route, point, freq, order).then(refreshBriefingCaches)
  const elsewhere = useRouteNotes(note !== undefined)
  const shown = all ? points : points.filter((p) => p.boundary || p.freq)
  const hidden = points.length - points.filter((p) => p.boundary || p.freq).length
  return (
    <FormSection title={`Frequencies · ${route.replace("-", "–")}`}>
      {shown.map((p, i) => {
        const found = p.freq ? null : frequencyElsewhere(elsewhere, route, p)
        return (
        <React.Fragment key={p.wp}>
          {p.fir && p.fir !== shown[i - 1]?.fir && (
            <p className="border-b border-border/70 bg-secondary/40 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{p.fir}</p>
          )}
          <label className={cn("grid min-h-11 grid-cols-[minmax(0,1fr)_3.5rem_minmax(0,1.1fr)] items-center gap-x-3 px-4", !found && "border-b border-border/70 last:border-b-0")}>
            <span className="truncate text-[14px] font-semibold text-foreground">{p.wp}</span>
            <span className="text-right text-[12px] tabular-nums text-muted-foreground">{elapsed(p.elapsedMin)}</span>
            <NoteText single label={`Frequency at ${p.wp}`} value={p.freq} placeholder={p.boundary ? "Change here" : "Freq"} onCommit={(t) => save(p, t)} className="py-2 tabular-nums" />
          </label>
          {found && <FrequencyFrom found={found} wp={p.wp} onUse={(f) => save(p, f)} />}
        </React.Fragment>
        )
      })}
      {hidden > 0 && (
        <FoldButton open={all} onClick={() => setAll((o) => !o)}>
          {all ? "Only the changes" : `All Waypoints · ${points.length}`}
        </FoldButton>
      )}
      {others.length > 0 && (
        <div className="border-t border-border/70">
          <p className="px-4 pb-0.5 pt-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Not on this plan</p>
          {others.map((n, i) => (
            <div key={`${n.fir}:${n.wp}:${i}`} className="flex min-h-11 items-center gap-3 px-4 text-[14px] tabular-nums">
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{[n.fir, n.wp].filter(Boolean).join(" · ") || "No waypoint"}</span>
              <span className="text-foreground">{n.freq}</span>
              <button
                type="button"
                aria-label={`Remove ${n.wp || n.fir || n.freq}`}
                onClick={() => {
                  const was = note?.frequencies ?? []
                  const put = (frequencies: FrequencyNote[]) => saveBriefingNote("route", route, { frequencies }).then(refreshBriefingCaches)
                  void put(was.filter((x) => x !== n))
                  showUndoToast(`${n.freq} removed`, () => put(was))
                }}
                className="-mr-3 flex h-11 w-11 items-center justify-center text-muted-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="border-t border-border/70 px-4 py-2.5 text-[12px] text-muted-foreground">Kept for this route, so the next flight on it starts with them.</p>
    </FormSection>
  )
}

/** The frequency the pilot has at this waypoint on another route, a tap away. */
function FrequencyFrom({ found, wp, onUse }: { found: { route: string; freq: string }; wp: string; onUse: (freq: string) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 pb-2 last:border-b-0">
      <span className="min-w-0 truncate text-[12px] text-muted-foreground">{found.route.replace("-", "–")}</span>
      <button type="button" aria-label={`Use ${found.freq} at ${wp}, from ${found.route}`} onClick={() => onUse(found.freq)} className="control-surface h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium tabular-nums text-foreground">
        Use {found.freq}
      </button>
    </div>
  )
}

/** The nav log, folded under the route it is the detail of. */
function NavLog({ b }: { b: Briefing }) {
  const [open, setOpen] = React.useState(false)
  return (
    <div className="border-t border-border/70">
      <FoldButton open={open} onClick={() => setOpen((s) => !s)}>
        Nav Log · {b.navlog.length} points
      </FoldButton>
      <Fold open={open}>
        {open && (
          <div className="px-4 pb-2">
            <div className="grid grid-cols-[minmax(0,1fr)_3rem_3rem_3.5rem_3.5rem] gap-x-2 border-b border-border/70 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              <span>Point</span>
              <span className="text-right">Time</span>
              <span className="text-right">FL</span>
              <span className="text-right">To Go</span>
              <span className="text-right">Fuel t</span>
            </div>
            {b.navlog.map((p, i) => (
              <div key={i} className={cn("grid grid-cols-[minmax(0,1fr)_3rem_3rem_3.5rem_3.5rem] gap-x-2 py-1 text-[12px] tabular-nums", p.fir ? "text-muted-foreground" : "text-foreground")}>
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
        )}
      </Fold>
    </div>
  )
}

function FplnSection({ b, flightId, prepared }: { b: Briefing; flightId: string; prepared: boolean }) {
  const separator = usePreferences().preferences.display.clockSeparator
  const route = routeRef(b.flight.dep, b.flight.arr)
  const note = useBriefingNote("route", route)
  return (
    <div className="space-y-3">
      <FormSection title="Route">
        <p data-selectable className="px-4 pt-3 text-[14px] font-medium leading-snug text-foreground">
          {b.route.text}
        </p>
        <div className="grid grid-cols-2 divide-x divide-border/70">
          <Fig label="Distance" value={b.route.groundNm !== null ? `${b.route.groundNm}nm` : "—"} sub={b.route.airNm !== null ? `${b.route.airNm}nm air` : undefined} />
          <Fig label="Trip Time" value={b.route.tripTime || "—"} sub={`${formatClockDisplay(b.route.schedDep, separator)}–${formatClockDisplay(b.route.schedArr, separator)}Z`} />
        </div>
        {(b.route.levels?.length ?? 0) > 1 && (
          <div className="border-t border-border/70 px-4 py-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Levels</p>
            <p data-selectable className="mt-0.5 text-[14px] leading-snug tabular-nums text-foreground">
              {b.route.levels!.map((l) => (l.at ? `${l.at}/FL${l.fl}` : `FL${l.fl}`)).join(" • ")}
            </p>
          </div>
        )}
        <NavLog b={b} />
      </FormSection>
      <Procedures b={b} note={note} route={route} flightId={flightId} prepared={prepared} />
      <PlanFrequencies b={b} note={note} route={route} />
    </div>
  )
}

/* ── Alternates ──────────────────────────────────────────────────────────── */

/**
 * What each alternate's TAF brings over the time the flight could need it —
 * the arrival plus its diversion, ± an hour (`useBriefingWeather`'s window).
 */
export function useAlternateConcerns(b: Briefing, wx: ReturnType<typeof useBriefingWeather>): Map<string, AlternateConcern[] | null> {
  return React.useMemo(() => {
    const out = new Map<string, AlternateConcern[] | null>()
    for (const a of b.alternates) {
      const brief = wx.briefs.find((s) => s.station === a.icao)
      const w = brief?.windows.find((x) => x.label === "ALTN") ?? brief?.windows[0]
      out.set(a.icao, brief?.taf && w ? alternateConcerns(brief.taf, w.fromMs, w.toMs, a.minima) : null)
    }
    return out
  }, [b, wx.briefs])
}

/** The worst of the alternates' concerns, for the section's line on the page. */
export function concernTone(concerns: Map<string, AlternateConcern[] | null>): "unsuitable" | "caution" | null {
  let tone: "unsuitable" | "caution" | null = null
  for (const list of concerns.values())
    for (const c of list ?? []) {
      if (c.severity === "unsuitable") return "unsuitable"
      tone = "caution"
    }
  return tone
}

function ConcernLine({ c, clock }: { c: AlternateConcern; clock: (ms: number) => string }) {
  return (
    <p className={cn("text-[13px] font-medium tabular-nums", c.severity === "unsuitable" ? "text-destructive" : "text-status-warning")}>
      {[c.tag, ...c.words].filter(Boolean).join(" ")}
      <span className="font-normal text-muted-foreground">
        {" "}
        · {clock(c.fromMs)}–{clock(c.toMs)}
        {c.severity === "unsuitable" ? " · below minima" : ""}
      </span>
    </p>
  )
}

function SecSection({ b }: { b: Briefing }) {
  const wx = useBriefingWeather(b)
  const concerns = useAlternateConcerns(b, wx)
  const reach = React.useMemo(() => new Map(flightWeather(b, wx.briefs).filter((v) => v.role === "alternate").map((v) => [v.icao, v.taf])), [b, wx.briefs])
  const { preferences } = usePreferences()
  const clock = React.useCallback((ms: number) => formatZulu(ms, preferences.display), [preferences.display])
  if (b.alternates.length === 0) return <p className="px-1 text-[14px] text-muted-foreground">The OFP names no alternate.</p>
  return (
    <FormSection>
      {b.alternates.map((a) => {
        const list = concerns.get(a.icao)
        return (
          <div key={a.icao} className="row-divider px-4 py-3">
            <p className="flex flex-wrap items-baseline gap-x-2 text-[15px] tabular-nums">
              <span className="font-semibold text-foreground">
                {a.icao}/{a.runway}
              </span>
              <span className="text-foreground">{a.approach}</span>
              <span className="text-muted-foreground">{a.minima}</span>
            </p>
            <p className="mt-0.5 text-[13px] tabular-nums text-muted-foreground">
              {[a.distNm !== null ? `${a.distNm}nm` : "", a.time ?? "", a.fuelKg !== null ? `${kg(a.fuelKg)}kg` : ""].filter(Boolean).join(" • ")}
            </p>
            {a.route && (
              <p data-selectable className="mt-0.5 text-[13px] leading-snug text-foreground/80">
                {a.route}
              </p>
            )}
            <div className="mt-1.5 space-y-0.5">
              {list === undefined || (list === null && wx.loading) ? (
                <p className="text-[12px] text-muted-foreground">Getting the TAF…</p>
              ) : list === null ? (
                <p className="text-[12px] text-muted-foreground">No TAF</p>
              ) : (
                <>
                  {list.map((c, i) => (
                    <ConcernLine key={i} c={c} clock={clock} />
                  ))}
                  {/* A TAF that stops short of the time says nothing about it: never "nothing forecast". */}
                  {reach.get(a.icao) === "outside" ? (
                    <p className="text-[12px] text-muted-foreground">The TAF does not cover this flight&apos;s time there</p>
                  ) : list.length === 0 ? (
                    <p className="text-[12px] text-muted-foreground">Nothing in the TAF for this flight&apos;s times</p>
                  ) : null}
                </>
              )}
            </div>
          </div>
        )
      })}
    </FormSection>
  )
}

/* ── PERF ────────────────────────────────────────────────────────────────── */

function PerfSection({ b }: { b: Briefing }) {
  const w = b.weights
  return (
    <div className="space-y-3">
      <FormSection title="Weights · kg">
        <div className="grid grid-cols-3 divide-x divide-border/70">
          <Fig label="Max ZFW" value={kg(w.zfw.max)} sub={`Plan ${kg(w.zfw.planned)}`} />
          <Fig label="Max TOW" value={kg(w.tow.max)} sub={`Plan ${kg(w.tow.planned)}`} />
          <Fig label="Max LW" value={kg(w.lw.max)} sub={`Plan ${kg(w.lw.planned)}`} />
        </div>
      </FormSection>
      {b.optiClimb && (
        <FormSection title="OptiClimb">
          {b.optiClimb.steps.map((s, i) => (
            <Line key={i} label={i === 0 ? "VERT REV" : `At FL${b.optiClimb!.steps[i - 1].fl}`}>
              IAS {s.ias} <span className="text-muted-foreground">to</span> FL{s.fl}
            </Line>
          ))}
          {b.optiClimb.maxTowKg !== null && <Line label="Use up to TOW">{kg(b.optiClimb.maxTowKg)}</Line>}
        </FormSection>
      )}
    </div>
  )
}

/* ── NOTAMs and INTAMs: words reflowed, keywords marked ──────────────────── */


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
  const shown = mode === "flagged" ? g.flagged : [...g.flagged, ...g.fresh]
  const known = mode === "flagged" ? [] : g.known
  if (shown.length === 0 && known.length === 0) return null
  return (
    <div className="border-b border-border last:border-b-0">
      <p className="truncate px-4 pb-0.5 pt-2.5 text-[14px] font-semibold text-foreground">
        {g.location}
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
            {groups.map((g) => g.location).join(" • ")}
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

function NotamsSection({ record, flightId }: { record: BriefingRecord; flightId: string | null }) {
  const register = useNotamRegister()
  const b = record.data!
  const groups = React.useMemo(() => groupNotams(b.notams.items, register, record.id), [b, register, record.id])
  const sections = React.useMemo(() => {
    const out: { section: string; groups: NotamGroup[] }[] = []
    for (const g of groups) {
      const s = out.find((x) => x.section === g.section) ?? out[out.push({ section: g.section, groups: [] }) - 1]
      s.groups.push(g)
    }
    return out
  }, [groups])
  const answers = useFlightAnswers(b, flightId)
  // The pick shows each NOTAM as the list does: its numbers folded, its flag.
  const views = React.useMemo(() => new Map(groups.flatMap((g) => [...g.flagged, ...g.fresh, ...g.known]).map((v) => [v.key, v])), [groups])
  const view = (n: SignificantNotam): NotamView => views.get(n.notam.key) ?? { key: n.notam.key, ids: [n.id], notam: n.notam, status: "known" }
  const counts = notamCounts(groups)
  const [mode, setMode] = React.useState<"review" | "flagged">("review")
  return (
    <div className="space-y-3">
      <SignificantSection a={answers} view={view} briefingId={record.id} />
      <div className="flex items-center justify-between gap-3 px-1 pt-1">
        <p className="text-[12px] tabular-nums text-muted-foreground">
          <span className={cn(counts.flagged && "font-semibold text-status-warning")}>{counts.flagged} flagged</span> ·{" "}
          <span className={cn(counts.new && "font-semibold text-primary")}>{counts.new} new</span> · {counts.known} seen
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
        <p className="px-1 text-[13px] text-muted-foreground">
          Nothing flagged yet. A flagged NOTAM stays flagged on every briefing that carries it — through a re-issue — until it lapses.
        </p>
      ) : (
        sections.map((s) => <NotamSectionBlock key={`${mode}:${s.section}`} section={s.section} groups={s.groups} mode={mode} briefingId={record.id} many={counts.new > NEW_TO_OPEN} />)
      )}
    </div>
  )
}

function IntamsSection({ b }: { b: Briefing }) {
  if (b.intams.length === 0) return <p className="px-1 text-[14px] text-muted-foreground">No INTAMs in this package.</p>
  return <IntamRows list={b.intams.map((intam) => ({ intam }))} />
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
export interface FlightAirports {
  dep: string
  arr: string
  alternates: Briefing["alternates"]
  stations: BriefingStation[]
}

export const airportsOfBriefing = (b: Briefing): FlightAirports => ({ dep: b.flight.dep, arr: b.flight.arr, alternates: b.alternates, stations: stationsOf(b) })

/** The departure, destination and alternates once each, then what the WX list adds en route. */
export function briefingAirports(a: FlightAirports): { main: BriefingStation[]; enroute: BriefingStation[] } {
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
  info,
  sub,
  defaultOpen,
  role = true,
}: {
  station: BriefingStation
  info: ReturnType<typeof useAirportInfo>[string] | undefined
  /** What the OFP says about it (an alternate's runway, approach, distance). */
  sub?: string
  defaultOpen: boolean
  /** Say its role on the right (a group already named by role does not). */
  role?: boolean
}) {
  const note = useBriefingNote("airport", station.icao)
  const unit = usePreferences().preferences?.display?.runwayLength
  const runways = (info?.runways ?? []).map((r) => [r.id, formatRunwayLength(r.lengthFt ?? 0, unit)].filter(Boolean).join(" ")).join(" • ")
  const [open, setOpen] = React.useState(defaultOpen)
  const noted = !!(note?.company?.trim() || note?.community?.trim())
  // ONE name for an airport everywhere (the owner, Nov 2026: the Flight Deck
  // said "Ho Chi Minh City" where the airport database says "Tan Son
  // Nhat…"): the airport database's, else the WX list's, else the source's.
  const db = useAirportByIcao(station.icao)
  const name = db?.name || station.name || info?.name || ""
  return (
    <div className="row-divider">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-h-12 w-full items-start gap-2 px-4 py-2.5 text-left">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-foreground">
            {station.icao}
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
export function outstationOf(dep: string, arr: string): string {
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
export function AirportsSection({ airports }: { airports: FlightAirports }) {
  const { main, enroute } = briefingAirports(airports)
  const info = useAirportInfo([...main, ...enroute].map((s) => s.icao), true)
  const lead = outstationOf(airports.dep, airports.arr)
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
          <AirportRow key={s.icao} station={s} info={info[s.icao]} defaultOpen={s.icao === lead} />
        ))}
      </FormSection>
      {alternates.length > 0 && (
        <FormSection title="Alternates">
          {alternates.map((s) => (
            <AirportRow key={s.icao} station={s} info={info[s.icao]} sub={altSub(s.icao)} defaultOpen={false} role={false} />
          ))}
        </FormSection>
      )}
      {enroute.length > 0 && (
        <FormSection title="En Route">
          {enroute.map((s) => (
            <AirportRow key={s.icao} station={s} info={info[s.icao]} defaultOpen={false} role={false} />
          ))}
        </FormSection>
      )}
    </div>
  )
}

/* ── the duty's other sectors ─────────────────────────────────────────────── */

export interface BriefingSector {
  /** The sector's briefing id (`flightBriefingId`) — imported or not. */
  id: string
  label: string
}

/**
 * The sectors of the duty this briefing's flight is in, as one segmented
 * choice (the owner, Dec 2026: "flights are usually turnaround, so it'll be
 * ideal and useful to be able to access two flight brief" — reaching the
 * return leg's meant Back to the Flight Deck, swiping the card to the next
 * leg and tapping Briefing again). Over the section list, and on a phone
 * over the open section too, so the return leg's NOTAMs are one tap from
 * the outbound's. Nothing when the flight is the duty's only sector.
 */
export function SectorSwitch({ sectors, value, onChange }: { sectors: BriefingSector[]; value: string; onChange: (id: string) => void }) {
  if (sectors.length < 2) return null
  return <SegmentedTabs tabs={sectors.map((s) => ({ value: s.id, label: s.label }))} value={value} onChange={onChange} dense={sectors.length > 2} />
}

/* ── one section, in the detail panel ────────────────────────────────────── */

export function BriefingSectionPanel({
  record,
  section,
  aircraft,
  from,
  changesFrom,
  sectors,
}: {
  record: BriefingRecord
  section: BriefingSectionKey
  /** The aeroplane and the sector before, off the logbook (`AircraftSection`). */
  aircraft: AircraftQuestion
  /** Prepared from an earlier brief (`prepBriefing`): that brief, as the description names it ("TR438 · 22 Nov"). */
  from?: string
  /** The brief this one is topped up from, for the Changes section. */
  changesFrom?: BriefingRecord | null
  /** The duty's other sectors (`SectorSwitch`), over the section — on a phone, where the list is hidden under it. */
  sectors?: React.ReactNode
}) {
  const b = record.data!
  const def = BRIEFING_SECTIONS.find((s) => s.key === section)!
  const description = `${b.flight.number} ${b.flight.dep}–${b.flight.arr} · ${formatDay(b.flight.date, { weekday: false })} · ${from ? `from ${from}` : `OFP ${b.flight.ofpVersion}`}`
  return (
    <ReadingPanel title={def.title} description={description}>
      {sectors}
      {section === "init-a" && <InitASection b={b} />}
      {section === "fpln" && <FplnSection b={b} flightId={record.id} prepared={!!from} />}
      {section === "sec" && <SecSection b={b} />}
      {section === "init-b" && <InitBSection b={b} flightId={record.id} />}
      {section === "aircraft" && <AircraftSection question={aircraft} b={from ? null : b} />}
      {section === "fuel" && <FuelPanel b={b} flightId={record.id} />}
      {section === "perf" && <PerfSection b={b} />}
      {section === "notams" && <NotamsSection record={record} flightId={from ? null : record.id} />}
      {section === "intams" && <IntamsSection b={b} />}
      {section === "airports" && <AirportsSection airports={airportsOfBriefing(b)} />}
      {section === "weather" && <WeatherPanel b={b} prepared={!!from} />}
      {section === "changes" && changesFrom?.data && <ChangesSection from={changesFrom} latest={b} />}
      {section === "revision" && b.revision && <RevisionSection b={b} revision={b.revision} />}
    </ReadingPanel>
  )
}

function FuelPanel({ b, flightId }: { b: Briefing; flightId: string }) {
  return <FuelSection b={b} a={useFlightAnswers(b, flightId)} flightId={flightId} />
}

function WeatherPanel({ b, prepared }: { b: Briefing; prepared: boolean }) {
  return <WeatherSection b={b} a={useFlightAnswers(b, null)} prepared={prepared} />
}

/** The Aircraft section for a flight with no brief yet: which one, where it is, its defects. */
export function FlightAircraftPanel({ aircraft, description, sectors }: { aircraft: AircraftQuestion; description: string; sectors?: React.ReactNode }) {
  return (
    <ReadingPanel title="Aircraft" description={description}>
      {sectors}
      <AircraftSection question={aircraft} b={null} />
    </ReadingPanel>
  )
}

/**
 * The Airports section for a flight with NO briefing imported — its two
 * ends and the pilot's notes on them, which belong to the airport, not to a
 * PDF (`note:airport:<ICAO>`).
 */
export function FlightAirportsPanel({ dep, arr, description, sectors }: { dep: string; arr: string; description: string; sectors?: React.ReactNode }) {
  return (
    <ReadingPanel title="Airports" description={description}>
      {sectors}
      <AirportsSection airports={{ dep, arr, alternates: [], stations: [] }} />
    </ReadingPanel>
  )
}

/**
 * The route's own notes — the procedures (OFP · sector info) and FIR · WP ·
 * Freq — for a flight with NO brief to start from: they belong to the route
 * (`note:route:WSSS-WADD`), not to a PDF, so the pilot can write what
 * colleagues report before any brief exists (the owner, Dec 2026: "currently
 * only after uploading will it allow community input").
 */
export function RouteNotesPanel({ dep, arr, description, sectors, flightId }: { dep: string; arr: string; description: string; sectors?: React.ReactNode; flightId: string | null }) {
  const route = routeRef(dep, arr)
  const note = useBriefingNote("route", route)
  return (
    <ReadingPanel title="Flight Plan" description={description}>
      {sectors}
      <div className="space-y-3">
        <p className="px-1 text-[12px] text-muted-foreground">The OFP&apos;s route and nav log come with the brief. These notes are the route&apos;s, kept for every flight on it.</p>
        <Procedures b={null} note={note} route={route} flightId={flightId} />
        <Frequencies note={note} route={route} />
      </div>
    </ReadingPanel>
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
    return <p className="px-1 text-[14px] text-muted-foreground">Nothing in the route, alternates, NOTAMs or INTAMs changed since {since}.</p>
  return (
    <div className="space-y-3">
      <p className="px-1 text-[12px] text-muted-foreground">
        Since {since}. The aeroplane, fuel and weights are this flight&apos;s own, so they are not compared.
      </p>
      <ChangeGroups changes={changes} />
    </div>
  )
}

/**
 * What a newer plan of this flight changed from the one held before it — the
 * aeroplane, fuel and weights too, which are the pilot's to key again.
 */
function RevisionSection({ b, revision }: { b: Briefing; revision: BriefingRevision }) {
  if (revision.changes.length === 0)
    return <p className="px-1 text-[14px] text-muted-foreground">OFP {b.flight.ofpVersion} says the same as OFP {revision.ofpVersion}.</p>
  return (
    <div className="space-y-3">
      <p className="px-1 text-[12px] text-muted-foreground">
        OFP {b.flight.ofpVersion} replaced OFP {revision.ofpVersion}.
      </p>
      <ChangeGroups changes={revision.changes} />
    </div>
  )
}

/** A figure's change fits one line: the label, what it was, what it is. */
const isFigure = (c: BriefingChange) => !!c.before && !!c.after && c.before.length <= 14 && c.after.length <= 14

function ChangeGroups({ changes }: { changes: readonly BriefingChange[] }) {
  return (
    <>
      {CHANGE_GROUPS.map((g) => {
        const rows = changes.filter((c) => g.kinds.includes(c.kind))
        if (rows.length === 0) return null
        return (
          <FormSection key={g.title} title={g.title}>
            {rows.map((c, i) => isFigure(c) ? (
              <div key={`${c.label}:${i}`} className="row-divider flex items-baseline justify-between gap-3 px-4 py-2.5 text-[13px] tabular-nums">
                <p className="min-w-0 truncate text-muted-foreground">{c.label}</p>
                <p data-selectable className="shrink-0">
                  <span className="mr-2 text-[12px] text-muted-foreground line-through">{c.before}</span>
                  <span className="font-semibold text-foreground">{c.after}</span>
                </p>
              </div>
            ) : (
              <div key={`${c.label}:${i}`} className="row-divider px-4 py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 truncate text-[13px] font-semibold text-foreground">{c.label}</p>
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

export interface SummaryContext {
  groundTempC?: number | null
  /** The fuel with the pilot's own block and ZFW in it. */
  plan?: FuelPlan
}

/** The one-line summary under each section's row on the page, its parts set apart by "•". */
export function sectionSummary(key: BriefingSectionKey, b: Briefing, ctx: SummaryContext = {}): string {
  const join = (parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(" • ")
  switch (key) {
    case "init-a":
      return join([
        b.flight.number,
        b.route.cruiseFl !== null ? `FL${b.route.cruiseFl}/${b.winds.cruiseOat !== null ? `${b.winds.cruiseOat}°` : "---°"}` : "",
        b.winds.tropopause !== null ? `TROPO ${b.winds.tropopause * 100}` : "",
        ctx.groundTempC !== null && ctx.groundTempC !== undefined ? `GND ${ctx.groundTempC}°` : "",
      ])
    case "fpln":
      return join([`${b.sid?.name ?? b.flight.dep} … ${b.star?.name ?? b.flight.arr}`, b.route.groundNm !== null ? `${b.route.groundNm}nm` : "", b.route.tripTime])
    case "sec":
      return join(b.alternates.map((a) => a.icao)) || "None"
    case "init-b":
      return join([`Block ${tonnes(ctx.plan?.blockKg ?? b.fuel.inTanks.kg)}`, `Trip ${tonnes(b.fuel.trip.kg)}`, `MDF ${tonnes(b.fuel.mdf)}`])
    case "perf":
      return b.optiClimb?.steps.length ? join(b.optiClimb.steps.map((s) => `IAS ${s.ias} to FL${s.fl}`)) : "No OptiClimb"
    case "intams":
      return b.intams.length ? join([`${b.intams.length}`, b.intams[0].title]) : "None"
    case "airports":
      return join(briefingAirports(airportsOfBriefing(b)).main.map((s) => s.icao))
    // The page's own: the four answers, and what a newer plan or the top up changed.
    case "aircraft":
    case "weather":
    case "notams":
    case "fuel":
    case "changes":
    case "revision":
      return ""
  }
}
