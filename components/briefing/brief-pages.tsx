"use client"

/**
 * The brief's PAGES (the owner, 26 Dec 2026, on the drawing: "build it as
 * drawn"): the brief itself, then the flight in the order it is flown —
 * Departure, Route, Arrival — and what is keyed. The tabs stay at the top as a
 * page is read, and a finger drawn sideways across the page turns it. On a
 * tablet the brief keeps the main panel and the rest stand beside it.
 */

import * as React from "react"
import { SegmentedTabs } from "@/components/ui/segmented-tabs"
import type { BriefPage as PageKey } from "@/lib/briefing/progress"
import { cn } from "@/lib/utils"

export type { PageKey }

const PAGE_LABEL: Record<PageKey, string> = { brief: "Brief", departure: "Dep", route: "Route", arrival: "Arr", mcdu: "MCDU" }

/* ── the page each flight was left on ────────────────────────────────────── */

const LEFT = new Map<string, PageKey>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/**
 * The page on show for a flight: the one it was left on in this stretch of the
 * flight — before it, off blocks, near its end —, else the one wanted now.
 */
export function useBriefPage(key: string, wanted: PageKey, available: readonly PageKey[]): [PageKey, (p: PageKey) => void] {
  const left = React.useSyncExternalStore(
    subscribe,
    () => LEFT.get(key),
    () => undefined,
  )
  const set = React.useCallback(
    (p: PageKey) => {
      LEFT.set(key, p)
      listeners.forEach((l) => l())
    },
    [key],
  )
  const page = left && available.includes(left) ? left : available.includes(wanted) ? wanted : available[0]
  return [page, set]
}

/** The tabs, held under the header as the page scrolls beneath them. */
export function PageTabs({ pages, value, onChange }: { pages: readonly PageKey[]; /** Null while something looked up stands in the pages' place. */ value: PageKey | null; onChange: (p: PageKey) => void }) {
  return (
    <div data-page-tabs className="-mx-panel px-panel sticky top-[calc(var(--chrome-top)+0.75rem)] z-[6] bg-background pb-1">
      <SegmentedTabs tabs={pages.map((p) => ({ value: p, label: PAGE_LABEL[p] }))} value={value as PageKey} onChange={onChange} dense className="[&_[data-segment]]:text-[13px]" />
    </div>
  )
}

/* ── turning the page ────────────────────────────────────────────────────── */

const START_PX = 12
/** Past this much of the page's width, or flung, a page turns. */
const TURN_SHARE = 0.25
const FLING_PX_PER_MS = 0.45
/** A finger from the very edge is the system's own gesture. */
const EDGE_PX = 22

/**
 * The page on show, turned by a sideways finger: it follows the finger and the
 * next arrives from the side it is on. Not from a control that has a sideways
 * gesture of its own (`data-no-swipe`), nor while a note is being typed in.
 */
export function SwipePages({ pages, value, onChange, children, className }: { pages: readonly PageKey[]; value: PageKey; onChange: (p: PageKey) => void; children: React.ReactNode; className?: string }) {
  const box = React.useRef<HTMLDivElement>(null)
  const drag = React.useRef<{ x: number; y: number; at: number; on: boolean } | null>(null)
  const swiped = React.useRef(false)
  const [places] = React.useState(() => new Map<PageKey, number>())
  const at = pages.indexOf(value)
  const move = (dx: number, settle = false) => {
    const el = box.current
    if (!el) return
    el.style.transition = settle ? "translate 180ms cubic-bezier(0.22, 1, 0.36, 1)" : "none"
    el.style.translate = dx ? `${dx}px 0` : "0 0"
  }
  // Which side the page on show came from.
  const [was, setWas] = React.useState<{ value: PageKey; from: "l" | "r" | null }>({ value, from: null })
  if (was.value !== value) setWas({ value, from: at > pages.indexOf(was.value) ? "r" : "l" })
  React.useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.transition = ""
    el.style.translate = ""
  }, [value])
  const end = (dx: number, ms: number) => {
    const w = box.current?.clientWidth ?? 1
    const next = pages[at + (dx < 0 ? 1 : -1)]
    if (next && (Math.abs(dx) > w * TURN_SHARE || (Math.abs(dx) > 30 && Math.abs(dx) / Math.max(1, ms) > FLING_PX_PER_MS))) onChange(next)
    else move(0, true)
  }
  return (
    <div
      className="touch-pan-y"
      onPointerDown={(e) => {
        drag.current = null
        swiped.current = false
        if (e.pointerType === "mouse" || !e.isPrimary) return
        if (e.clientX < EDGE_PX || e.clientX > window.innerWidth - EDGE_PX) return
        const t = e.target as HTMLElement
        if (t.closest("[data-no-swipe], [data-note-edit]") || (t.matches("textarea, input") && t === document.activeElement)) return
        drag.current = { x: e.clientX, y: e.clientY, at: e.timeStamp, on: false }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        const dx = e.clientX - d.x
        if (!d.on) {
          if (Math.abs(e.clientY - d.y) > START_PX) drag.current = null
          if (!drag.current || Math.abs(dx) < START_PX || Math.abs(dx) < Math.abs(e.clientY - d.y) * 1.5) return
          d.on = true
          swiped.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
        }
        // Nothing further that way: it gives a little and comes back.
        move(pages[at + (dx < 0 ? 1 : -1)] ? dx : dx * 0.2)
      }}
      onPointerUp={(e) => {
        const d = drag.current
        drag.current = null
        if (d?.on) end(e.clientX - d.x, e.timeStamp - d.at)
      }}
      onPointerCancel={() => {
        if (drag.current?.on) move(0, true)
        drag.current = null
      }}
      onClickCapture={(e) => {
        // The click at the end of a swipe is not a tap on what was under it.
        if (!swiped.current) return
        swiped.current = false
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <div ref={box} key={value} role="tabpanel" aria-label={PAGE_LABEL[value]} className={cn("space-y-4", was.from === "r" && "brief-in-r", was.from === "l" && "brief-in-l", className)}>
        <PagePlace value={value} places={places} />
        {children}
      </div>
    </div>
  )
}

/**
 * Puts the page just turned to where it was left; one not yet read, or another
 * flight's, starts at its top with the title left in the bar if it was there.
 * The FIRST thing in the page, so that what opens somewhere of its own (the
 * route in the air) has the last word.
 */
function PagePlace({ value, places }: { value: PageKey; places: Map<PageKey, number> }) {
  const here = React.useRef<HTMLSpanElement>(null)
  React.useLayoutEffect(() => {
    const scroller = here.current?.closest<HTMLElement>(".overflow-y-auto")
    const sheet = scroller?.querySelector<HTMLElement>(".page-sheet")
    const bar = scroller?.querySelector<HTMLElement>(".h-chrome-top")
    if (!scroller || !sheet || !bar) return
    // Where the title is in the bar and the sheet meets it.
    const docked = sheet.offsetTop - bar.offsetHeight
    if (scroller.scrollTop >= docked) scroller.scrollTop = Math.max(docked, places.get(value) ?? docked)
    const keep = () => places.set(value, scroller.scrollTop)
    scroller.addEventListener("scroll", keep, { passive: true })
    return () => scroller.removeEventListener("scroll", keep)
  }, [value, places])
  return <span ref={here} hidden />
}
