"use client"

/**
 * WHAT IS KEYED — INIT A, INIT B and the performance figures as the MCDU's own
 * screens show them, slot for slot (the owner, Nov 2026: "mimic the layout so
 * it is easy to compare and key into the MCDU"), the OptiFlight climb under
 * them, and the OFP's fuel table folded at the foot.
 */

import * as React from "react"
import { hhmm, initA, initB, tonnes, type McduPage as Screen } from "@/lib/briefing/mcdu"
import { optiClimbPlan } from "@/lib/briefing/opti-climb"
import { metresText } from "@/lib/briefing/profile"
import type { Briefing } from "@/lib/briefing/types"
import { metarReadings } from "@/lib/weather/brief"
import { cn } from "@/lib/utils"
import type { BriefModel } from "./brief-model"
import { BriefCard, LimitBar, plus } from "./brief-parts"
import { Fold, FoldButton, kg } from "./parts"

/**
 * One MCDU page, drawn as the screen draws it: six rows of a small label over
 * a large value, left and right of the line select keys. Always the dark
 * screen — it is a picture of the instrument, in either theme. Keyed values
 * are in the screen's cyan (pilot-entered data); a reference (distance, the
 * live ground temperature) in its green (computed); what the OFP cannot give
 * in the screen's dashes. A slot whose neighbour is empty takes the whole
 * row, as a long entry does on the screen.
 */
function McduScreen({ page }: { page: Screen }) {
  return (
    <div className="mx-auto w-full max-w-[26rem] rounded-2xl bg-[#101318] px-3 pb-3 pt-2.5 shadow-inner ring-1 ring-black/40" role="group" aria-label={`MCDU ${page.title}`}>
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

function McduSlot({ slot, side, wide = false }: { slot: NonNullable<Screen["rows"][number][number]>; side: "left" | "right"; wide?: boolean }) {
  return (
    <div className={cn("min-h-[46px] min-w-0 py-0.5", side === "right" && "text-right", wide && "col-span-2")}>
      <p className="truncate text-[11px] font-medium tracking-[0.14em] text-white/85">{slot.label}</p>
      <p data-selectable className={cn("truncate text-[19px] font-medium leading-tight tracking-[0.06em] tabular-nums", slot.ref ? "text-emerald-300/90" : "text-cyan-300")}>
        {slot.value}
        {slot.rest ? <span className="text-white/45">{slot.rest}</span> : null}
      </p>
    </div>
  )
}

/** The fuel as a table — kilograms in one column, time in the next (the owner, Nov 2026) — folded until asked for: the screen already says what is keyed. */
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
  const line = "grid grid-cols-[minmax(0,1fr)_5rem_3.5rem] gap-x-3 px-4 py-1.5"
  return (
    <section className="overflow-hidden rounded-xl border border-card-edge bg-card">
      <FoldButton open={open} onClick={() => setOpen((o) => !o)}>
        OFP Fuel · Block {kg(f.inTanks.kg)} kg
      </FoldButton>
      <Fold open={open}>
        {open && (
          <div className="border-t border-border/70 pb-1 text-[14px] tabular-nums">
            {rows.map((r) => (
              <div key={r.label} className={cn(line, r.strong && "font-semibold")}>
                <span className={cn("truncate", !r.strong && "text-muted-foreground")}>{r.label}</span>
                <span className="text-right text-foreground">{kg(r.kg)}</span>
                <span className="text-right text-muted-foreground">{r.time ? hhmm(r.time) : ""}</span>
              </div>
            ))}
            {adjustments.length > 0 && (
              <div className="mt-1 border-t border-border/70 pt-1">
                {adjustments.map((x) => (
                  <div key={x.label} className={line}>
                    <span className="truncate text-muted-foreground">{x.label}</span>
                    <span className="text-right text-foreground">{x.value}</span>
                    <span />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Fold>
    </section>
  )
}

export function McduPage({ m }: { m: BriefModel }) {
  const { b, a } = m
  // The departure's temperature off its live METAR, to check against the ATIS.
  const raw = a.wx.briefs.find((s) => s.station === b.flight.dep)?.metar?.raw
  const own = [a.choice.blockKg !== null ? "block" : "", a.choice.zfwKg !== null ? "ZFW" : ""].filter(Boolean).join(" and ")
  const opti = optiClimbPlan(b, a.plan.towKg)
  const r = b.rtow
  const steps = m.profile?.cruise.filter((c) => c.at) ?? []
  const cell = (label: string, value: React.ReactNode) => (
    <div className="min-w-0">
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className="text-[17px] font-semibold leading-tight tabular-nums text-foreground">{value}</p>
    </div>
  )
  return (
    <>
      <McduScreen page={initA(b, raw ? metarReadings(raw).tempC : null)} />
      <McduScreen page={initB(b, a.choice)} />
      {/* Never the pilot's figure passed off as the OFP's. */}
      {own && (
        <p className="px-1 text-[13px] tabular-nums text-muted-foreground">
          Your {own} · OFP {tonnes(b.fuel.inTanks.kg)} / {tonnes(b.weights.zfw.planned)}
        </p>
      )}
      <BriefCard title="Perf">
        <div className="grid grid-cols-3 gap-3">
          {cell("Runway", b.route.depRunway || "—")}
          {cell("Flaps", r?.flaps || "—")}
          {cell("Rating", sentence(r?.rating) || "—")}
        </div>
        <div className="mt-2">
          <LimitBar label="ZFW" value={a.plan.zfwKg} max={b.weights.zfw.max} />
          <LimitBar label="TOW" value={a.plan.towKg} max={finite(Math.min(b.weights.tow.max ?? Infinity, r?.rtowKg ?? Infinity))} />
          <LimitBar label="LW" value={a.plan.lwKg} max={b.weights.lw.max} />
        </div>
        {r?.rtowKg != null && <p className="mt-2 text-[13px] tabular-nums text-muted-foreground">RTOW {kg(r.rtowKg)} · structural {kg(b.weights.tow.max)}{r.condition ? ` · ${r.condition.toLowerCase()}` : ""}</p>}
      </BriefCard>
      {steps.length > 0 && (
        <BriefCard title="Step Alts" className="pb-2.5">
          {steps.map((c) => (
            <p key={c.at} className="flex min-h-9 items-baseline gap-3 tabular-nums">
              <span data-selectable className="text-[17px] font-semibold text-foreground">FL{c.fl} / {c.at}</span>
              <span className="ml-auto text-[14px] text-muted-foreground">{[c.metres !== null ? metresText(c.metres) : "", plus(c.from)].filter(Boolean).join(" · ")}</span>
            </p>
          ))}
        </BriefCard>
      )}
      <BriefCard title="OptiFlight · VERT REV">
        {opti ? (
          <>
            <p className={cn("text-[21px] font-semibold tabular-nums text-foreground", opti.over && "opacity-60")}>{opti.vertRev}</p>
            <p className={cn("mt-0.5 text-[14px]", opti.over ? "font-medium text-status-warning" : "text-muted-foreground")}>{opti.over ? `TOW over ${kg(opti.maxTowKg)}: use FMS speeds` : opti.maxTowKg !== null ? `Not above TOW ${kg(opti.maxTowKg)}` : ""}</p>
          </>
        ) : (
          <p className="text-[15px] text-muted-foreground">No OptiClimb speeds: standard procedure</p>
        )}
      </BriefCard>
      <FuelTable b={b} />
    </>
  )
}

const finite = (n: number) => (Number.isFinite(n) ? n : null)

/** "FULL Thrust" → "Full thrust"; each sentence its own capital. */
export const sentence = (t: string | undefined) =>
  (t ?? "")
    .toLowerCase()
    .replace(/(^|\. )([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase())
    .replace(/jeppesen/g, "Jeppesen")
    
