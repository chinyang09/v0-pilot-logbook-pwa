"use client"

import type React from "react"
import { useCallback, useLayoutEffect, useRef } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { DETAIL_MIN_PX, SINGLE_MONTH_PX, WIDE_CONTENT_PX } from "@/lib/layout/panel-widths"

/**
 * The split view's two panels — main and detail — as ONE CSS grid (the
 * owner's choice, Dec 2026: "CSS grid shell"), in place of
 * `react-resizable-panels`.
 *
 * The main panel's width is a PIXEL value in a custom property on the grid
 * (`--split-main`), clamped by the grid itself to a phone's width on either
 * side (`.split-group` in globals.css). Because it is pixels and not a share,
 * a container that narrows — the sidebar opening beside the panels — leaves
 * the main panel as it is and the detail takes the difference, in the SAME
 * layout as the container's own change. The library kept percentages, so the
 * shell held the main panel still with a min/max-width lock and handed the
 * library its new percentage on a 300 ms timer: a second and a third layout
 * after the slide (the owner's "layout change happens a little later").
 *
 * The divider is dragged by writing that one property — no React render per
 * move — and is committed (and saved) on release. Dragged past half the
 * detail's floor it STOWS the detail (`data-stowed`, the detail's track at
 * 0); its button stows it or brings it back. The detail stays mounted while
 * stowed, as it did as a collapsed panel.
 */

const MAIN_KEY = "split-main-px"
const STOWED_KEY = "split-detail-stowed"
/** Where `react-resizable-panels` kept the layout (`autoSaveId`). */
const LEGACY_KEY = "react-resizable-panels:desktop-panel-layout"
/** The divider's own width (the grid's middle track). */
const HANDLE_PX = 1
/** A keyboard step on the divider. */
const KEY_STEP_PX = 24

interface Saved {
  mainPx: number | null
  stowed: boolean
}

/** The saved split, or the one the library saved before it (its percentages). */
export function readSavedSplit(viewportWidth: number): Saved {
  try {
    const px = localStorage.getItem(MAIN_KEY)
    const stowed = localStorage.getItem(STOWED_KEY)
    if (px !== null || stowed !== null) {
      const n = px === null ? NaN : Number(px)
      return { mainPx: Number.isFinite(n) && n > 0 ? n : null, stowed: stowed === "true" }
    }
    const legacy = localStorage.getItem(LEGACY_KEY)
    if (legacy) {
      const parsed = JSON.parse(legacy) as Record<string, { layout?: number[] }>
      const layout = Object.values(parsed)[0]?.layout
      if (Array.isArray(layout) && layout.length === 2) {
        const [main, detail] = layout
        const isStowed = detail === 0
        // A stowed layout keeps no main share worth reading (it was 100).
        return {
          mainPx: !isStowed && main > 0 ? Math.round((main / 100) * viewportWidth) : null,
          stowed: isStowed,
        }
      }
    }
  } catch {
    // Storage blocked or a value that is not ours: the default split.
  }
  return { mainPx: null, stowed: false }
}

export function saveSplit(mainPx: number | null, stowed: boolean): void {
  try {
    if (mainPx !== null) localStorage.setItem(MAIN_KEY, String(Math.round(mainPx)))
    localStorage.setItem(STOWED_KEY, String(stowed))
  } catch {
    // Storage blocked: the split lasts for the visit.
  }
}

interface SplitPanelsProps {
  main: React.ReactNode
  detail: React.ReactNode
  /** The detail is stowed (the shell owns it: a record opened brings it back). */
  stowed: boolean
  /** The detail covers the main panel, which keeps its layout under it. */
  wide?: boolean
  /** The width beside the panels the open sidebar has. */
  pushedBy?: number
  /** A drag stowed or brought back the detail. */
  onStowedChange: (stowed: boolean) => void
  className?: string
  mainClassName?: string
  detailClassName?: string
}

export function SplitPanels({
  main,
  detail,
  stowed,
  wide = false,
  pushedBy = 0,
  onStowedChange,
  className,
  mainClassName,
  detailClassName,
}: SplitPanelsProps) {
  const groupRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLDivElement>(null)
  // The width the main panel was given, px — null while it keeps the default
  // share (`--split-main` unset). Written to the grid, never rendered.
  const mainPxRef = useRef<number | null>(null)
  const stowedRef = useRef(stowed)

  const writeMain = useCallback((px: number | null) => {
    const g = groupRef.current
    if (!g) return
    if (px === null) g.style.removeProperty("--split-main")
    else g.style.setProperty("--split-main", `${Math.round(px)}px`)
  }, [])
  /** The main panel's share, for the separator: said as it is focused and moved, never rendered. */
  const gripRef = useRef<HTMLDivElement>(null)
  const tellWidth = useCallback(() => {
    const g = groupRef.current
    const m = mainRef.current
    if (g && m) gripRef.current?.setAttribute("aria-valuenow", String(Math.round((m.clientWidth / Math.max(1, g.clientWidth)) * 100)))
  }, [])
  const writeStowed = useCallback((value: boolean) => {
    groupRef.current?.toggleAttribute("data-stowed", value)
  }, [])

  // The width it was left at, before the first paint, so the split never
  // shows the default first.
  useLayoutEffect(() => {
    const px = readSavedSplit(window.innerWidth).mainPx
    mainPxRef.current = px
    writeMain(px)
  }, [writeMain])
  // `data-stowed` is the grid's, set here and by a drag — never rendered, so
  // a drag's own write and React's cannot disagree.
  useLayoutEffect(() => {
    stowedRef.current = stowed
    writeStowed(stowed)
  }, [stowed, writeStowed])

  // ── The drag ──────────────────────────────────────────────────────────
  const dragRef = useRef<{
    id: number
    x: number
    main: number
    group: number
    want: number
    stowed: boolean
    raf: number
  } | null>(null)

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      const g = groupRef.current
      const m = mainRef.current
      if (!g || !m) return
      e.currentTarget.setPointerCapture(e.pointerId)
      const group = g.clientWidth
      const width = m.getBoundingClientRect().width
      dragRef.current = {
        id: e.pointerId,
        x: e.clientX,
        main: width,
        group,
        want: width,
        stowed: stowedRef.current,
        raf: 0,
      }
      g.setAttribute("data-dragging", "")
    },
    [],
  )

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const d = dragRef.current
      if (!d || d.id !== e.pointerId) return
      d.want = d.main + (e.clientX - d.x)
      // Past half the detail's floor it stows; back over it, it returns.
      d.stowed = d.group - HANDLE_PX - d.want < DETAIL_MIN_PX / 2
      if (d.raf) return
      d.raf = requestAnimationFrame(() => {
        const cur = dragRef.current
        if (!cur) return
        cur.raf = 0
        writeStowed(cur.stowed)
        if (!cur.stowed) writeMain(clampMain(cur.want, cur.group))
      })
    },
    [writeMain, writeStowed],
  )

  const endDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const d = dragRef.current
      if (!d || d.id !== e.pointerId) return
      dragRef.current = null
      if (d.raf) cancelAnimationFrame(d.raf)
      groupRef.current?.removeAttribute("data-dragging")
      // A press with no travel is the toggle's, or nothing.
      if (Math.abs(d.want - d.main) < 1) {
        writeStowed(stowedRef.current)
        return
      }
      if (!d.stowed) {
        const px = clampMain(d.want, d.group)
        mainPxRef.current = px
        writeMain(px)
      }
      writeStowed(d.stowed)
      saveSplit(mainPxRef.current, d.stowed)
      if (d.stowed !== stowedRef.current) onStowedChange(d.stowed)
    },
    [onStowedChange, writeMain, writeStowed],
  )

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const g = groupRef.current
      const m = mainRef.current
      if (!g || !m) return
      if (e.key === "Enter") {
        e.preventDefault()
        onStowedChange(!stowedRef.current)
        saveSplit(mainPxRef.current, !stowedRef.current)
        return
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
      if (stowedRef.current) return
      e.preventDefault()
      const step = e.key === "ArrowLeft" ? -KEY_STEP_PX : KEY_STEP_PX
      const px = clampMain(m.getBoundingClientRect().width + step, g.clientWidth)
      mainPxRef.current = px
      writeMain(px)
      tellWidth()
      saveSplit(px, false)
    },
    [onStowedChange, tellWidth, writeMain],
  )

  const toggle = useCallback(() => {
    const next = !stowedRef.current
    saveSplit(mainPxRef.current, next)
    onStowedChange(next)
  }, [onStowedChange])

  return (
    <div ref={groupRef} className={cn("split-group", className)} data-detail-wide={wide ? "" : undefined}>
      <div ref={mainRef} className={cn("split-main", mainClassName)} inert={wide}>
        {main}
      </div>
      {/* The divider — dragged to resize (past the detail's floor it stows
          it), and its button stows the detail or brings it back. Its LINE is
          drawn inside the panels' height (`.split-handle::before`), and a
          finger's reach either side of it takes the drag
          (`.split-handle::after`). */}
      <div
        className="split-handle hidden md:flex"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {/* The separator a screen reader and the keyboard have, BESIDE the
            button: a separator's contents are not read, its button among them. */}
        <div
          ref={gripRef}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize the panels"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={45}
          tabIndex={0}
          className="split-grip"
          onFocus={tellWidth}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          onClick={toggle}
          // A tap, not the start of a drag.
          onPointerDown={(e) => e.stopPropagation()}
          aria-label={stowed ? "Show the detail panel" : "Hide the detail panel"}
          // The pill is 20px wide — too narrow to hit with a finger on an iPad —
          // so the hit area extends 20px further, RIGHTWARDS only: the logbook's
          // year rail sits against the divider's left side at the same height,
          // and growing this to the left would take its taps.
          className={cn(
            "relative z-10 flex h-10 w-5 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:text-foreground after:absolute after:-inset-y-1 after:left-0 after:-right-5 after:content-['']",
            // Stowed, the divider is at the screen's edge: its button sits
            // inside it, not half off.
            stowed && "-translate-x-3.5",
          )}
        >
          {/* Stowed: ‹ brings the detail back in from the right; open: › stows it. */}
          {stowed ? <ChevronLeft className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>
      </div>
      <div
        className={cn("split-detail hidden md:block", detailClassName)}
        // Expanded across a wide screen its rows keep to a width the eye can
        // carry a label across: the gutter takes the rest.
        style={
          wide
            ? ({ "--panel-gutter": `max(0.75rem, calc((100vw - ${pushedBy + WIDE_CONTENT_PX}px) / 2))` } as React.CSSProperties)
            : undefined
        }
      >
        {detail}
      </div>
    </div>
  )
}

/** The main panel at least a phone wide, and room left for the detail's floor. */
function clampMain(px: number, group: number): number {
  const max = Math.max(SINGLE_MONTH_PX, group - HANDLE_PX - DETAIL_MIN_PX)
  return Math.min(Math.max(px, SINGLE_MONTH_PX), max)
}
