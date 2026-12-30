"use client"

/**
 * The flight as a PICTURE to run a finger along: the climb, every cruise level
 * and the descent over the FIRs it goes through, an FIR amber where something
 * there asks for attention. At the finger, over it: where that is, when, the
 * level, who the flight is talking to by the pilot's own notes, and the fuel.
 * In the air it opens where the aeroplane should be, with a mark for now.
 *
 * Plain SVG on measured pixels; the width is read off a ResizeObserver.
 */

import * as React from "react"
import { contactsOf, metresAt, metresText } from "@/lib/briefing/profile"
import { cn } from "@/lib/utils"
import type { BriefModel } from "./brief-model"
import { BriefCard, plus } from "./brief-parts"

const TOP = 20
const HIGH = 92
const BAND = 20
const HEIGHT = TOP + HIGH + BAND + 26
/** The cruise steps are a few hundred metres apart: everything over this level has the top 40% to itself. */
const STRETCH = 0.88

export function FlightPicture({ m }: { m: BriefModel }) {
  const { profile: p, progress, a, clock, from } = m
  const [width, setWidth] = React.useState(0)
  const box = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const contacts = React.useMemo(() => contactsOf(m.points), [m.points])
  const amber = React.useMemo(
    () => new Set([...a.notams.filter((n) => n.why === "On route" && n.severity !== "note").map((n) => n.location), ...a.sigmets.filter((s) => s.onRoute).map((s) => s.fir)]),
    [a.notams, a.sigmets],
  )
  const flying = progress.elapsedMin !== null && p && progress.elapsedMin <= p.total ? progress.elapsedMin : null
  const [picked, setPicked] = React.useState<number | null>(null)
  const dragging = React.useRef(false)
  if (!p) return null
  const start = flying !== null ? p.points.findLastIndex((x) => x.min <= flying) : Math.max(0, p.points.findIndex((x) => x.min >= (p.cruise[0]?.from ?? 0)))
  const at = picked ?? start
  const here = p.points[at]
  // The pilot's own block, less what is burnt to carry it so far.
  const added = from ? 0 : ((a.plan.blockKg ?? 0) - (m.b.fuel.inTanks.kg ?? 0)) - ((a.plan.tripKg ?? 0) - (m.b.fuel.trip.kg ?? 0)) * (here.min / p.total)
  const fuel = here.fuelKg === null ? null : here.fuelKg + added
  const contact = contacts.findLast((c) => c.min <= Math.max(here.min, 0))?.freq
  const fir = p.firs.find((f) => here.min < f.to) ?? p.firs[p.firs.length - 1]

  const x = (min: number) => (min / p.total) * width
  const knee = p.topFl * STRETCH
  const y = (fl: number) => TOP + (fl <= knee ? HIGH - (fl / knee) * HIGH * 0.6 : HIGH * 0.4 - ((fl - knee) / Math.max(1, p.topFl - knee)) * HIGH * 0.4)
  const line = p.line.map((q) => `${x(q.min).toFixed(1)},${y(q.fl).toFixed(1)}`).join("L")
  // A level is written over its stretch, once there is room beside the last one written.
  const levels: { fl: number; at: number }[] = []
  for (const c of p.cruise) {
    const at = Math.min(width - 12, Math.max(12, x((c.from + c.to) / 2)))
    if (at - (levels[levels.length - 1]?.at ?? -99) >= 34) levels.push({ fl: c.fl, at })
  }
  // One under the finger's line steps to the side of it.
  const cursor = x(here.min)
  const clear = (at: number) => (Math.abs(at - cursor) >= 15 ? at : at < cursor && cursor > 40 ? cursor - 15 : cursor + 15)
  // Over the line all along its own width: beside a step the next level's line ran through it.
  const above = (at: number) => {
    const near = p.line.map((q) => [x(q.min), y(q.fl)] as const)
    let top = Infinity
    for (let i = 1; i < near.length; i++) {
      const [x0, y0] = near[i - 1], [x1, y1] = near[i]
      for (const px of [Math.max(x0, at - 13), Math.min(x1, at + 13)]) if (px >= x0 && px <= x1) top = Math.min(top, x1 === x0 ? Math.min(y0, y1) : y0 + ((px - x0) / (x1 - x0)) * (y1 - y0))
    }
    return top
  }
  const step = p.total > 300 ? 120 : p.total > 90 ? 60 : 15
  const hours = Array.from({ length: Math.floor(p.total / step) + 1 }, (_, i) => i * step).filter((t) => x(t) < width - 18)
  const find = (clientX: number) => {
    const r = box.current!.getBoundingClientRect()
    const min = ((clientX - r.left) / r.width) * p.total
    let best = 0
    p.points.forEach((q, i) => {
      if (Math.abs(q.min - min) < Math.abs(p.points[best].min - min)) best = i
    })
    setPicked(best)
  }
  const metres = metresAt(p, here.min)
  const when = progress.offMs !== null ? clock(progress.offMs + here.min * 60_000) : here.min === 0 ? "Takeoff" : plus(here.min)
  const say = [
    { label: when, value: m.a.codes.short(here.name) },
    { label: typeof here.level === "number" && metres !== null ? metresText(metres) : "Level", value: typeof here.level === "number" ? `FL${here.level}` : here.level },
    { label: "Contact", value: contact ?? "—" },
    { label: "Fuel", value: fuel === null ? "—" : `${(fuel / 1000).toFixed(1)}t` },
  ]
  return (
    <BriefCard title={from ? `The Flight · as ${from}` : undefined}>
      <div className="mb-1 grid grid-cols-[1.25fr_1.05fr_1fr_0.8fr] gap-x-2" aria-hidden>
        {say.map((s, i) => (
          <div key={i} className="min-w-0">
            <p className="truncate text-[12px] tabular-nums text-muted-foreground">{s.label}</p>
            <p className="truncate text-[17px] font-semibold leading-tight tabular-nums text-foreground">{s.value}</p>
          </div>
        ))}
      </div>
      <div
        ref={box}
        role="slider"
        tabIndex={0}
        aria-label="Along the flight"
        aria-valuemin={0}
        aria-valuemax={p.points.length - 1}
        aria-valuenow={at}
        aria-valuetext={say.map((s) => `${s.label} ${s.value}`).join(", ")}
        // A finger here reads the flight; it does not turn the page.
        data-no-swipe
        className="cursor-ew-resize touch-pan-y select-none"
        style={{ height: HEIGHT }}
        onPointerDown={(e) => {
          dragging.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          find(e.clientX)
        }}
        onPointerMove={(e) => dragging.current && find(e.clientX)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        onKeyDown={(e) => {
          const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0
          if (!by) return
          e.preventDefault()
          setPicked(Math.max(0, Math.min(p.points.length - 1, at + by)))
        }}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT} aria-hidden className="block overflow-visible text-[11px] font-medium tabular-nums">
            {p.firs.map((f) => {
              const w = Math.max(0, x(f.to) - x(f.from) - 2)
              const on = f === fir
              const warn = amber.has(f.fir)
              return (
                <g key={`${f.fir}:${f.from}`}>
                  <rect
                    x={x(f.from)}
                    y={TOP + HIGH + 5}
                    width={w}
                    height={BAND}
                    rx={4}
                    style={{ fill: on ? "var(--on-surface-active)" : warn ? "color-mix(in oklab, var(--card), var(--status-warning) 22%)" : "var(--control)" }}
                  />
                  {w >= 32 && f.fir && (
                    <text x={x(f.from) + w / 2} y={TOP + HIGH + 5 + 14} textAnchor="middle" style={{ fill: on ? "var(--on-surface-active-fg)" : warn ? "var(--status-warning)" : "var(--muted-foreground)" }}>
                      {f.fir}
                    </text>
                  )}
                </g>
              )
            })}
            <path d={`M${line}L${width},${TOP + HIGH}L0,${TOP + HIGH}Z`} style={{ fill: "var(--foreground)" }} opacity={0.07} />
            <path d={`M${line}`} fill="none" strokeWidth={2.5} strokeLinejoin="round" style={{ stroke: "var(--foreground)" }} />
            {levels.map((l) => (
              <text key={`${l.fl}:${l.at}`} x={clear(l.at)} y={Math.min(y(l.fl), above(clear(l.at))) - 7} textAnchor="middle" className="fill-muted-foreground">
                {l.fl}
              </text>
            ))}
            {hours.map((t) => (
              <text key={t} x={x(t)} y={HEIGHT - 2} textAnchor={t ? "middle" : "start"} className="fill-muted-foreground">
                {step < 60 ? (t ? `${t}m` : "0") : `${t / 60}h`}
              </text>
            ))}
            {flying !== null && <path d={`M${x(flying) - 5},${TOP + HIGH + 4}h10l-5,-8z`} className="fill-primary" />}
            <line x1={x(here.min)} x2={x(here.min)} y1={2} y2={TOP + HIGH + 4} strokeWidth={2} className="stroke-primary" />
            <circle cx={x(here.min)} cy={y(here.fl)} r={5} strokeWidth={2} className="fill-primary stroke-card" />
          </svg>
        )}
      </div>
      {flying !== null && picked !== null && (
        <button type="button" onClick={() => setPicked(null)} className={cn("control-surface mt-2 h-9 rounded-full px-3.5 text-[13px] font-medium")}>
          Now
        </button>
      )}
    </BriefCard>
  )
}
