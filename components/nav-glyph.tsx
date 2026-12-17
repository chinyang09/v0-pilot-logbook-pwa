"use client"

/**
 * The tab bar's icons, OUTLINED when a tab is not chosen and FILLED when it
 * is (the owner, Dec 2026, after the Claude app's bar: "when selected vs not
 * selected, I want it in the same effect"). The reference's chosen icon is a
 * solid shape with its details cut out of it (a white square with a dark
 * "<>"), its other icons thin grey outlines, and the fill comes and goes WITH
 * the highlight as it slides — half over an icon, the icon is half filled.
 *
 * So each glyph is drawn twice, from Lucide's own geometry: the outline, and
 * a filled version — its BODY filled, its DETAILS stroked in the highlight's
 * colour (`--nav-cut`) so they read as cut out of it. The two are stacked and
 * crossfaded by `--sel` (0..1) on the tab, which the bar sets: 1 on the
 * chosen tab at rest, and every frame while a finger slides along the bar
 * (by how far the highlight is from each tab). The colour follows the same
 * number, muted to the active ink. The opacity and colour carry a short
 * transition at rest (a tap crossfades on the tap curve) that the bar turns
 * off while a finger drives them.
 */

import * as React from "react"
import type { BottomNavTab } from "@/types/db/stores.types"

type El = [tag: "path" | "circle" | "rect" | "line" | "polyline", attrs: Record<string, string>]

interface Glyph {
  outline: El[]
  /** Filled and stroked in the ink. */
  body: El[]
  /** Stroked (or filled, with `fill`) in the highlight's colour, over the body. */
  cut?: El[]
  /** Stroked in the ink, unfilled — the parts that are lines in either version. */
  line?: El[]
  /** No closed shape to fill: the filled version is the outline drawn heavier. */
  heavy?: boolean
}

const p = (d: string): El => ["path", { d }]
const c = (cx: string, cy: string, r: string, fill = false): El => ["circle", { cx, cy, r, ...(fill ? { "data-fill": "1" } : {}) }]

const GAUGE_ARC = "M3.34 19a10 10 0 1 1 17.32 0z"
const BOOK = "M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"
const PLANE =
  "M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"
const PIN = "M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"
const RIBBON = "m15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526"
const GEAR =
  "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
const TRIANGLE = "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"
const BIN_BODY = "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6z"

const GLYPHS: Record<BottomNavTab, Glyph> = {
  dashboard: {
    outline: [p("m12 14 4-4"), p("M3.34 19a10 10 0 1 1 17.32 0")],
    body: [p(GAUGE_ARC)],
    cut: [p("m12 14 4-4")],
  },
  summary: {
    outline: [p("M3 3v16a2 2 0 0 0 2 2h16"), p("M18 17V9"), p("M13 17V5"), p("M8 17v-3")],
    body: [],
    heavy: true,
  },
  logbook: {
    outline: [p(BOOK)],
    body: [p(BOOK)],
    cut: [p("M20 17H6.5")],
  },
  roster: {
    outline: [p("M8 2v4"), p("M16 2v4"), ["rect", { width: "18", height: "18", x: "3", y: "4", rx: "2" }], p("M3 10h18")],
    body: [["rect", { width: "18", height: "18", x: "3", y: "4", rx: "2" }]],
    line: [p("M8 2v4"), p("M16 2v4")],
    cut: [p("M3 10h18")],
  },
  aircraft: { outline: [p(PLANE)], body: [p(PLANE)] },
  crew: {
    outline: [p("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"), c("9", "7", "4"), p("M22 21v-2a4 4 0 0 0-3-3.87"), p("M16 3.13a4 4 0 0 1 0 7.75")],
    body: [p("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2z"), c("9", "7", "4")],
    line: [p("M22 21v-2a4 4 0 0 0-3-3.87"), p("M16 3.13a4 4 0 0 1 0 7.75")],
  },
  airports: { outline: [p(PIN), c("12", "10", "3")], body: [p(PIN)], cut: [c("12", "10", "3", true)] },
  currencies: { outline: [p(RIBBON), c("12", "8", "6")], body: [p(RIBBON), c("12", "8", "6")] },
  settings: { outline: [p(GEAR), c("12", "12", "3")], body: [p(GEAR)], cut: [c("12", "12", "3", true)] },
  account: {
    outline: [c("12", "12", "10"), c("12", "10", "3"), p("M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662")],
    body: [c("12", "12", "10")],
    cut: [c("12", "10", "3", true), p("M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662")],
  },
  fdp: {
    outline: [c("12", "12", "10"), ["polyline", { points: "12 6 12 12 16 14" }]],
    body: [c("12", "12", "10")],
    cut: [["polyline", { points: "12 6 12 12 16 14" }]],
  },
  discrepancies: { outline: [p(TRIANGLE), p("M12 9v4"), p("M12 17h.01")], body: [p(TRIANGLE)], cut: [p("M12 9v4"), p("M12 17h.01")] },
  import: {
    outline: [p("m3 16 4 4 4-4"), p("M7 20V4"), p("m21 8-4-4-4 4"), p("M17 4v16")],
    body: [],
    heavy: true,
  },
  bin: {
    outline: [p("M3 6h18"), p("M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"), p("M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"), ["line", { x1: "10", x2: "10", y1: "11", y2: "17" }], ["line", { x1: "14", x2: "14", y1: "11", y2: "17" }]],
    body: [p(BIN_BODY)],
    line: [p("M3 6h18"), p("M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2")],
    cut: [["line", { x1: "10", x2: "10", y1: "11", y2: "17" }], ["line", { x1: "14", x2: "14", y1: "11", y2: "17" }]],
  },
}

function draw(els: El[], kind: "line" | "body" | "cut", keyPrefix: string) {
  return els.map(([tag, attrs], i) => {
    const { "data-fill": filled, ...rest } = attrs
    const style: React.SVGProps<SVGElement> =
      kind === "body"
        ? { fill: "currentColor", stroke: "currentColor" }
        : kind === "cut"
          ? { fill: filled ? "var(--nav-cut)" : "none", stroke: "var(--nav-cut)" }
          : { fill: "none", stroke: "currentColor" }
    return React.createElement(tag, { key: `${keyPrefix}${i}`, ...rest, ...style })
  })
}

const SVG = { viewBox: "0 0 24 24", strokeLinecap: "round", strokeLinejoin: "round" } as const

/** A tab's icon, outlined or filled by the tab's `--sel` (see the file's note). */
export function NavGlyph({ tab, className }: { tab: BottomNavTab; className?: string }) {
  const g = GLYPHS[tab]
  if (!g) return null
  return (
    <span aria-hidden className={className} style={{ position: "relative", display: "inline-block" }}>
      <svg {...SVG} width="100%" height="100%" strokeWidth={1.75} className="nav-glyph-outline absolute inset-0">
        {draw(g.outline, "line", "o")}
      </svg>
      <svg {...SVG} width="100%" height="100%" strokeWidth={g.heavy ? 2.75 : 2} className="nav-glyph-fill absolute inset-0">
        {g.heavy ? draw(g.outline, "line", "h") : null}
        {draw(g.body, "body", "b")}
        {draw(g.line ?? [], "line", "l")}
        {draw(g.cut ?? [], "cut", "c")}
      </svg>
    </span>
  )
}
