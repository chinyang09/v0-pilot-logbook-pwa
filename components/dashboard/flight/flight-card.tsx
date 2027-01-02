"use client"

/** The Flight & Crew card: a leg a page, its table, and what can be done on it (times, who flies, divert, cancelled). */

import { OfpNote } from "@/components/ofp-note"
import { takeSchedule } from "@/lib/utils/take-schedule"
import { type SegmentedTab, SegmentedTabs } from "@/components/ui/segmented-tabs"
import { useSetPilotFlying, canSetPilotFlying } from "@/hooks/use-set-pilot-flying"
import { cn } from "@/lib/utils"
import { isAirborneLeg, canDivert } from "@/lib/utils/diversion"
import { divertKey, cancelKey } from "@/lib/utils/divert-key"
import { canCancel } from "@/lib/utils/cancelled-duty"
import type { FlightBrief } from "./model"
import { AlertLeg } from "./alert-leg"
import { LegQuestion } from "./leg-question"
import type { FlightLog } from "@/types/entities/flight.types"
import { useRememberedPage, Pager, PagerDots } from "./pager"
import * as React from "react"
import { flightInstantMs } from "@/lib/airports/code-changes"
import { ClockText } from "@/components/ui/clock-text"
import { scheduledOutMs, scheduledInMs } from "@/lib/utils/flight-day"
import { useStampNow } from "@/hooks/use-stamp-now"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { useCardWidth } from "./card-width"
import { type OooiField, canStampNow, oooiFieldsFor, nextOooi, OOOI_LABEL } from "@/lib/utils/oooi-now"
import { CardTable } from "./card-table"
import { LegCardBody } from "./leg-card"
import { legNow, unloggedAt, reportOf, legRetimed, legCancelled, chainOf, legConcern } from "./leg-facts"
import { legRows } from "./leg-rows"

function CardLeg({ brief, i, openFlight }: { brief: FlightBrief; i: number; openFlight: (id: string) => void }) {
  // The aeroplane is on the leg's own line, as the tile has it; its row stays
  // only to say WHY it is expected.
  const rows = legRows(brief, i).flatMap((r) => (r.label !== "Aircraft" ? [r] : r.sub ? [{ ...r, morph: undefined }] : []))
  return (
    <>
      {/* The leg as the tile draws it — the logbook's card — with the cities and Open under it. */}
      <LegCardBody brief={brief} i={i} variant="card" openFlight={openFlight} />
      {/* On the duty in progress, the leg being flown takes its times here. */}
      {brief.duty.current && i === legNow(brief) && brief.duty.legs[i] && !unloggedAt(brief, i) && <OooiNow brief={brief} i={i} />}
      <RetimedLeg brief={brief} i={i} />
      {brief.duty.legs[i] && <WhoFlies f={brief.duty.legs[i]} />}
      {brief.duty.current && brief.duty.legs[i] && <DivertLeg brief={brief} i={i} openFlight={openFlight} />}
      <CancelledLeg brief={brief} i={i} openFlight={openFlight} />
      {rows.length > 0 && (
        <div className="mt-1.5">
          <CardTable rows={rows} />
        </div>
      )}
      <AlertLeg brief={brief} i={i} reportMs={reportOf(brief, i)?.ms ?? null} />
    </>
  )
}

/**
 * OUT, OFF, ON and IN, each a NOW tap, on the current leg of the duty in
 * progress (the owner, Dec 2026, from the first-time-pilot audit: on the day
 * the deck is where the pilot is when the doors close, and a time meant the
 * full form). A time already in reads in the pilot's clock, as the leg over it
 * does ("0458Z" sat under "12:58 PM"), and is corrected in the form; the blank one a tap most likely means is lit. A
 * written time comes with an Undo (`useStampNow`). A signed or locked flight
 * or a simulator shows no strip, nor a leg an hour past its landing with no
 * IN (`unloggedAt`): NOW is not when any of it happened, and the card led with
 * "OUT Now" twelve hours after the aeroplane had left. A time a source already
 * has is shown muted in its place and takes no tap: it is not now, and it is
 * held for the pilot to confirm once the flight is in. A positioning sector
 * has OUT and IN only.
 */
function OooiNow({ brief, i }: { brief: FlightBrief; i: number }) {
  const f = brief.duty.legs[i]
  const stamp = useStampNow()
  const [busy, setBusy] = React.useState<OooiField | null>(null)
  if (!canStampNow(f)) return null
  const fields = oooiFieldsFor(f)
  const g = brief.duty.lookups?.gates[f.id]
  const live = g?.status === "done" ? g.gates.times : undefined
  const told: Record<OooiField, string | null | undefined> = { outTime: live?.actualDeparture, offTime: live?.takeOff, onTime: live?.landing, inTime: live?.actualArrival }
  // Gone by a source that has not its OUT: still not now.
  const past = (k: OooiField) => !!told[k] || (k === "outTime" && !!live?.takeOff) || (k === "onTime" && !!live?.actualArrival)
  const next = nextOooi(f, past)
  return (
    <div role="group" aria-label="Log times now, UTC" className={cn("mt-2 grid gap-1.5", fields.length === 4 ? "grid-cols-4" : "grid-cols-2")}>
      {fields.map((k) => {
        const v = (f[k] || "").trim()
        const label = <span className="text-[11px] font-semibold leading-none text-muted-foreground">{OOOI_LABEL[k]}</span>
        if (v) {
          const at = flightInstantMs(f.date, v, f.outTime)
          return (
            <div key={k} className="flex h-11 flex-col items-center justify-center gap-1 rounded-xl bg-muted/50" aria-label={`${OOOI_LABEL[k]} ${v} UTC`}>
              {label}
              <span className="text-[13px] font-semibold leading-none tabular-nums text-foreground">
                <ClockText text={at !== null ? brief.clock(at) : v} />
              </span>
            </div>
          )
        }
        if (past(k)) {
          const at = told[k] ? Date.parse(told[k] as string) : NaN
          return (
            <div key={k} className="flex h-11 flex-col items-center justify-center gap-1 rounded-xl bg-muted/50">
              {label}
              <span className="text-[13px] leading-none tabular-nums text-muted-foreground">{Number.isFinite(at) ? <ClockText text={brief.clock(at)} /> : "–"}</span>
            </div>
          )
        }
        return (
          <button
            key={k}
            type="button"
            disabled={busy !== null}
            aria-label={`${OOOI_LABEL[k]} now`}
            onClick={async () => {
              setBusy(k)
              try {
                await stamp(f.id, k)
              } finally {
                setBusy(null)
              }
            }}
            className={cn(
              "control-surface flex h-11 flex-col items-center justify-center gap-1 rounded-xl transition-opacity disabled:opacity-50",
              k === next && "ring-1 ring-inset ring-primary/60",
            )}
          >
            {label}
            <span className={cn("text-[13px] font-semibold leading-none", k === next ? "text-primary" : "text-foreground")}>Now</span>
          </button>
        )
      })}
    </div>
  )
}

const PF_PM: SegmentedTab<"pf" | "pm">[] = [
  { value: "pf", label: "PF" },
  { value: "pm", label: "PM" },
]

/** The company has retimed the leg since the roster was read: said, and taken on the pilot's tap. */
function RetimedLeg({ brief, i }: { brief: FlightBrief; i: number }) {
  const f = brief.duty.legs[i]
  const to = legRetimed(brief, i)
  if (!f || !to) return null
  const end = (e: "dep" | "arr") => brief.clock(to[e]?.ofp ?? (e === "dep" ? scheduledOutMs(f) : scheduledInMs(f)) ?? 0)
  return (
    <OfpNote className="mt-2 px-0 py-0" action="Use" locked={f.isLocked} onUse={() => takeSchedule(f.id, to.patch, "retimed")}>
      Retimed <span className="whitespace-nowrap font-semibold">{end("dep").replace(/Z$/, "")}–{end("arr")}</span>
    </OfpNote>
  )
}

/**
 * This pilot flying or monitoring the leg, set where it is agreed
 * (`useSetPilotFlying`). It answers the tap at once and follows the record.
 */
function WhoFlies({ f }: { f: FlightLog }) {
  const set = useSetPilotFlying()
  const [asked, setAsked] = React.useState<boolean | null>(null)
  if (!canSetPilotFlying(f)) return null
  const flying = asked ?? f.pilotFlying ?? false
  return (
    <div className="mt-2 flex items-center justify-between gap-4">
      <span className="text-[13px] text-muted-foreground">Pilot Flying</span>
      <div className="w-28 shrink-0">
        <SegmentedTabs
          tabs={PF_PM}
          value={flying ? "pf" : "pm"}
          onChange={(v) => {
            setAsked(v === "pf")
            void set(f.id, v === "pf").finally(() => setAsked(null))
          }}
          dense
        />
      </div>
    </div>
  )
}

/** An ACTION, not a row of the table: a small capsule on the control surface, on the leg's own line (it was a full-width button, a row of the card to itself). */
/**
 * A leg in the air on the duty in progress may be going somewhere else
 * (`lib/utils/diversion.ts`): said on the leg itself, and only while it is.
 */
function DivertLeg({ brief, i, openFlight }: { brief: FlightBrief; i: number; openFlight: (id: string) => void }) {
  const f = brief.duty.legs[i]
  const e = brief.duty.estimate?.legs[i]
  // In the air by its OUT, or by a source for a pilot who logs after landing.
  const flying = isAirborneLeg(f) || (!!e?.gone && !f.inTime && e.inKind !== "actual" && e.onMs === undefined)
  if (!flying || unloggedAt(brief, i) || !canDivert(f) || f.diversion) return null
  return (
    <LegQuestion
      ask={`Not landing at ${brief.code(f.arrivalIcao, f.arrivalIata)}?`}
      action="Divert"
      label={`Record a diversion of ${f.flightNumber || "this flight"}`}
      onClick={() => openFlight(divertKey(f.id))}
    />
  )
}

/**
 * A leg past its STD and still on blocks may not be going at all: the crew have
 * reported, so it is recorded as cancelled and the duty kept
 * (`lib/utils/cancelled-duty.ts`). Before the STD the flight itself offers it.
 * One the live sources have cancelled says so whenever it is; it is recorded
 * here once the duty has begun — before that it is the next roster's to say.
 */
function CancelledLeg({ brief, i, openFlight }: { brief: FlightBrief; i: number; openFlight: (id: string) => void }) {
  const f = brief.duty.legs[i]
  const out = f ? scheduledOutMs(f) : null
  if (!f || out === null) return null
  const said = legCancelled(brief, i)
  const mayRecord = brief.duty.current && canCancel(f) && (said || (i === legNow(brief) && brief.now >= out && !brief.duty.estimate?.legs[i]?.gone && !unloggedAt(brief, i)))
  const ask = said ? "Live: cancelled" : `${f.flightNumber || "Flight"} not going?`
  if (!mayRecord) return said ? <p className="mt-2 text-[13px] text-status-warning">{ask}</p> : null
  return (
    <LegQuestion
      ask={ask}
      warn={said}
      action={said ? "Record" : "Cancelled"}
      label={`Record ${f.flightNumber || "this flight"} as cancelled`}
      onClick={() => openFlight(cancelKey(f.id))}
    />
  )
}

/**
 * The flight & duty CARD above its crew: the duty on its day and its
 * timeline, then a leg a page — swiped as the tile is — the leg on show's
 * Open under the pages and the dots under it, then the duty's own table
 * (`duty`, the Duty & FDP rows), apart from the legs (the owner).
 */
/**
 * Legs side by side in the open card: two beside the list (iPad, desktop),
 * where the card has the room — the closed tile showed the turnaround's two
 * legs together and the open card one at a time with dots (the audit, 21 Dec
 * 2026). A phone keeps a leg a page.
 */
/**
 * Two legs side by side only where the CARD is wide enough for both — it was
 * the screen's width (`useIsDesktop`), so narrowing the deck's side of the
 * iPad split squeezed two legs into a column with room for one, their codes,
 * gates and times drawn over each other (the owner's recording, 22 Dec 2026).
 * The card measures itself (`card-width.ts`); the dots at its foot read
 * the same width. Until it has been measured, the screen decides, as before.
 */
const TWO_LEGS_MIN_PX = 480
/** Every leg at once where each still has this much: a four-sector day across an iPad held sideways. */
const LEG_MIN_PX = 270
function useCardLegsPerPage(count: number): number {
  const screen = useIsDesktop()
  const width = useCardWidth()
  if (count < 2) return 1
  if (width === null) return screen ? 2 : 1
  return width < TWO_LEGS_MIN_PX ? 1 : width >= count * LEG_MIN_PX ? count : 2
}

export function FlightCardLegs({ brief, openFlight, duty: dutyNode }: { brief: FlightBrief; openFlight: (id: string) => void; duty?: React.ReactNode }) {
  const { duty } = brief
  const count = duty.legs.length
  const per = useCardLegsPerPage(count)
  const [page, setPage] = useRememberedPage(`flight:${duty.atMs}`, legNow(brief), count)
  if (duty.atMs === null) return <p className="py-1 text-[13px] text-muted-foreground">Nothing rostered</p>
  // The leg's Open goes with the LEG, its dots under it (not swiped); the
  // duty's table follows the pager, apart from it (the owner, Nov 2026: Open
  // "should not be in duty & FDP area").
  return (
    <div>
      {/* No eyebrow: the leg's day is the card's own, large; which leg, its dots at the foot. */}
      {count === 0 ? (
        <>
          <p className="truncate text-[21px] font-bold leading-tight tracking-tight text-foreground" data-morph="fl-route">
            {(chainOf(brief).route ?? "").split("-").filter(Boolean).map((c) => brief.code(c)).join(" – ") || "—"}
          </p>
        </>
      ) : (
        <Pager
          count={count}
          page={page}
          onPage={setPage}
          morph="fl"
          perPage={per}
          dotTone={(i) => (legConcern(brief, i) ? "caution" : undefined)}
          // The dots are at the card's foot (`FlightCardDots`), as the tile's are at its own.
          dots={false}
        >
          {(i) => <CardLeg brief={brief} i={i} openFlight={openFlight} />}
        </Pager>
      )}
      {dutyNode}
    </div>
  )
}

/** The flights card's dots, held at its foot under whatever it scrolls — the leg on show, as the tile is swiped. */
export function FlightCardDots({ brief }: { brief: FlightBrief }) {
  const { duty } = brief
  const count = duty.legs.length
  const per = useCardLegsPerPage(count)
  const [page] = useRememberedPage(`flight:${duty.atMs}`, legNow(brief), count)
  // In PAGES, as the pager counts them with legs side by side.
  return (
    <PagerDots
      count={Math.ceil(count / per)}
      page={Math.floor(page / per)}
      morph="fl"
      tone={(g) => Array.from({ length: Math.min(per, count - g * per) }, (_, j) => legConcern(brief, g * per + j)).some(Boolean)}
    />
  )
}
