"use client"

/**
 * FUEL — is it enough, and what if it were more: what the block reaches, the
 * block laid out as the pieces it is made of with the room left over it, what
 * the weather, NOTAMs and route ask of it, and the pilot's own block and ZFW,
 * which every figure on the brief then follows.
 */

import * as React from "react"
import { refreshBriefingCaches } from "@/hooks/data/use-briefings"
import { spanText } from "@/lib/briefing/fuel"
import { saveBriefingNote } from "@/lib/db"
import { cn } from "@/lib/utils"
import type { BriefModel } from "./brief-model"
import { BriefCard, LimitBar } from "./brief-parts"
import { notForecast, toneClass } from "./answers"
import { NoteField } from "./note-text"
import { kg } from "./parts"

/** A figure typed in kilograms, or in tonnes as the MCDU takes it: "14500", "14.5". */
function readKg(text: string): number | null {
  const n = Number(text.replace(/[,\s]|kg/gi, ""))
  if (!text.trim() || !Number.isFinite(n) || n <= 0) return null
  return Math.round(n < 200 ? n * 1000 : n)
}

const SHADES = [80, 62, 50, 38]

export function FuelCard({ m }: { m: BriefModel }) {
  const { b, a, record } = m
  const { plan, choice, reasons, verdict } = a
  const set = (patch: { blockKg?: number | null; zfwKg?: number | null }) => void saveBriefingNote("flight", record.id, patch).then(refreshBriefingCaches)
  const planned = b.fuel.inTanks.kg
  const unread = a.over ? [] : notForecast(a)
  const hold = (min: number) => (plan.holdKgPerMin === null ? null : Math.ceil((plan.holdKgPerMin * min) / 10) * 10)
  const over = plan.spareKg !== null && plan.spareKg < 0
  const tone = !verdict.covered || over || reasons.some((r) => r.severity === "stop") ? "stop" : reasons.length ? "caution" : null
  const parts = [
    { label: "Trip", kg: plan.tripKg, time: b.fuel.trip.time },
    { label: "Reserve", kg: b.fuel.contingency.kg, time: b.fuel.contingency.time },
    { label: "Alternate", kg: b.fuel.alternate.kg, time: b.fuel.alternate.time },
    { label: "Final", kg: b.fuel.finalReserve.kg, time: b.fuel.finalReserve.time },
  ]
  const added = b.fuel.additionalReasons.filter((r) => r.kg > 0)
  const topup = b.fuel.topup60.kg ?? 0
  const inExtra = [...added.map((r) => `${r.note ? r.note.toLowerCase().replace(/\bftl\b/, "FTL") : r.reason} ${kg(r.kg)}`), topup > 0 ? `60 min top-up ${kg(topup)}` : ""].filter(Boolean).join(" · ")
  const towMax = Math.min(b.weights.tow.max ?? Infinity, b.rtow?.rtowKg ?? Infinity)
  const cell = (label: string, value: React.ReactNode, sub?: React.ReactNode) => (
    <div key={label} className="min-w-0">
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className="text-[15px] font-semibold tabular-nums text-foreground">
        {value} {sub ? <span className="text-[12px] font-normal text-muted-foreground">{sub}</span> : null}
      </p>
    </div>
  )
  return (
    <BriefCard title="Fuel">
      <p className={cn("text-[17px] font-semibold leading-snug text-foreground", toneClass(verdict.covered ? null : "stop"))} role="status">
        {verdict.text}
      </p>
      <div className="mt-2.5 flex items-end justify-between gap-3">
        <div>
          <p className="text-[12px] text-muted-foreground">Block{plan.chosen ? " · yours" : ""}</p>
          <p className="text-[30px] font-semibold leading-none tracking-tight tabular-nums text-foreground">
            {kg(plan.blockKg)} <span className="text-[15px] font-normal tracking-normal text-muted-foreground">kg</span>
          </p>
        </div>
        <div className="text-right">
          <p className="text-[12px] text-muted-foreground">Extra</p>
          <p className={cn("text-[30px] font-semibold leading-none tracking-tight tabular-nums text-foreground", toneClass(tone))}>{plan.extraMin === null ? "—" : spanText(plan.extraMin)}</p>
        </div>
      </div>
      {plan.extraKg !== null && plan.blockKg !== null && (
        <div aria-hidden className="mb-2.5 mt-3 flex h-7 gap-0.5 overflow-hidden rounded-[7px]">
          {parts.map((p, i) => (
            <span key={p.label} style={{ flexGrow: p.kg ?? 0, backgroundColor: `color-mix(in oklab, var(--foreground) ${SHADES[i]}%, var(--card))` }} />
          ))}
          <span className={tone === "stop" ? "bg-destructive" : tone ? "bg-status-warning" : "bg-primary"} style={{ flexGrow: Math.max(0, plan.extraKg) }} />
          <span className="bg-[var(--control)]" style={{ flexGrow: Math.max(0, plan.spareKg ?? 0) }} />
        </div>
      )}
      <div className="grid grid-cols-3 gap-x-3 gap-y-2">
        {parts.map((p) => cell(p.label, kg(p.kg), p.time))}
        {cell("Extra", kg(plan.extraKg), plan.extraMin !== null ? spanText(plan.extraMin) : undefined)}
        {over ? cell(`Over ${plan.spareLimit}`, <span className="text-destructive">{kg(-plan.spareKg!)}</span>) : cell(`To ${plan.spareLimit || "Limit"}`, plan.spareKg === null ? "—" : kg(plan.spareKg))}
      </div>
      {inExtra && <p className="mt-2 text-[13px] text-muted-foreground">In the extra: {inExtra}</p>}

      {(reasons.length > 0 || unread.length > 0) && (
        <div className="mt-3 space-y-1.5 border-t border-border/70 pt-3">
          {reasons.map((r, i) => (
            <p key={i} className="text-[14px] leading-snug text-foreground">
              <span className={cn("font-semibold", toneClass(r.severity))}>{r.about}</span> {r.text}
              {r.moreKg && planned !== null ? (
                <span className="tabular-nums text-muted-foreground">
                  {" "}
                  {kg(r.moreKg)}kg more covers it: block {kg((plan.blockKg ?? planned) + r.moreKg)}.
                </span>
              ) : null}
            </p>
          ))}
          {unread.length > 0 && <p className="text-[13px] text-muted-foreground">{unread.join(" and ")} weather not counted: no forecast for your times</p>}
        </div>
      )}

      <div className="mt-3 border-t border-border/70 pt-3">
        <div className="grid grid-cols-2 gap-2">
          <OwnKg label="Your Block" value={choice.blockKg} planned={planned} onCommit={(v) => set({ blockKg: v })} />
          <OwnKg label="Your ZFW" value={choice.zfwKg} planned={b.weights.zfw.planned} onCommit={(v) => set({ zfwKg: v })} />
        </div>
        {planned !== null && plan.holdKgPerMin !== null && (
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Your block">
            {[0, 15, 30, 60].map((min) => {
              const block = min ? planned + hold(min)! : null
              const on = choice.blockKg === block && (min > 0 || choice.zfwKg === null)
              return (
                <button
                  key={min}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set(min ? { blockKg: block } : { blockKg: null, zfwKg: null })}
                  className={cn("control-surface h-9 rounded-full px-3 text-[13px] font-medium tabular-nums", on && "control-surface-primary")}
                >
                  {min ? `+${min} min` : "OFP"}
                </button>
              )
            })}
          </div>
        )}
        <div className="mt-3">
          <LimitBar label="ZFW" value={plan.zfwKg} max={b.weights.zfw.max} />
          <LimitBar label="TOW" value={plan.towKg} max={Number.isFinite(towMax) ? towMax : null} />
          <LimitBar label="LW" value={plan.lwKg} max={b.weights.lw.max} />
        </div>
        {b.fuel.burnPerTonneZfw !== null && <p className="mt-2 text-[13px] tabular-nums text-muted-foreground">Burns {b.fuel.burnPerTonneZfw} to carry 1,000 more</p>}
      </div>
    </BriefCard>
  )
}

/** A figure the pilot can put their own in place of. */
function OwnKg({ label, value, planned, onCommit }: { label: string; value: number | null; planned: number | null; onCommit: (kg: number | null) => void }) {
  return (
    <label className="note-well block min-w-0 cursor-text rounded-[10px] px-3 py-1.5">
      <span className="block text-[12px] text-muted-foreground">
        {value === null ? label : `${label.replace("Your ", "")} · OFP ${kg(planned)}`}
      </span>
      <NoteField
        // What was typed is read as a weight: the field shows that, or the plan's again.
        key={value ?? "ofp"}
        label={label}
        value={value === null ? "" : kg(value)}
        placeholder={kg(planned)}
        inputMode="decimal"
        onCommit={(t) => {
          const next = readKg(t)
          const settled = next === planned ? null : next
          if (settled !== value) onCommit(settled)
        }}
        className="text-base font-semibold tabular-nums text-foreground"
      />
    </label>
  )
}
