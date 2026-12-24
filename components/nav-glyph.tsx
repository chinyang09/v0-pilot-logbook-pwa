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

/** Every icon the nav draws: the tabs, and the sidebar's one row that is
 *  never a tab (Feedback). */
export type GlyphKey = BottomNavTab | "feedback"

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
  /** The whole icon's motion (`ANIMS`), where it moves as one. */
  root?: string
}

/** `a`: the part's motion in `ANIMS`; `len`: a part drawn on (`pathLength`). */
const p = (d: string, a?: string): El => ["path", { d, ...(a ? { "data-a": a, pathLength: "1" } : {}) }]
const c = (cx: string, cy: string, r: string, fill = false, a?: string): El => [
  "circle",
  { cx, cy, r, ...(fill ? { "data-fill": "1" } : {}), ...(a ? { "data-a": a, pathLength: "1" } : {}) },
]
const ln = (x1: string, y1: string, x2: string, y2: string, a?: string): El => ["line", { x1, y1, x2, y2, ...(a ? { "data-a": a } : {}) }]

const GAUGE_ARC = "M3.34 19a10 10 0 1 1 17.32 0z"
const BOOK = "M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"
const SIGMA = "M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"
const PLANE =
  "M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"
const PIN = "M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"
const RIBBON = "m15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526"
const GEAR =
  "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
const TRIANGLE = "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"
const BIN_BODY = "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6z"
const BUBBLE = "M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"
const ACCOUNT_SHOULDERS = "M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662"
const USERS_BACK = ["M22 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"] as const

const PAD = "M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4"
const PEN = "M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z"
const PAD_RINGS = [p("M2 6h4"), p("M2 10h4"), p("M2 14h4"), p("M2 18h4")]

const GLYPHS: Record<GlyphKey, Glyph> = {
  dashboard: {
    outline: [p("m12 14 4-4", "needle"), p("M3.34 19a10 10 0 1 1 17.32 0")],
    body: [p(GAUGE_ARC)],
    cut: [p("m12 14 4-4", "needle")],
  },
  summary: {
    outline: [p("M3 3v16a2 2 0 0 0 2 2h16"), p("M18 17V9", "bar2"), p("M13 17V5", "bar1"), p("M8 17v-3", "bar0")],
    body: [],
    heavy: true,
  },
  // Sigma: the sum of it all, drawn on as it is chosen.
  experience: {
    outline: [p(SIGMA, "draw")],
    body: [],
    heavy: true,
  },
  logbook: {
    outline: [p(BOOK)],
    body: [p(BOOK)],
    cut: [p("M20 17H6.5")],
    root: "book",
  },
  roster: {
    outline: [p("M8 2v4"), p("M16 2v4"), ["rect", { width: "18", height: "18", x: "3", y: "4", rx: "2" }], p("M3 10h18")],
    body: [["rect", { width: "18", height: "18", x: "3", y: "4", rx: "2" }]],
    line: [p("M8 2v4"), p("M16 2v4")],
    cut: [p("M3 10h18")],
    root: "hop",
  },
  aircraft: { outline: [p(PLANE, "plane")], body: [p(PLANE, "plane")] },
  crew: {
    outline: [p("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"), c("9", "7", "4"), p(USERS_BACK[0], "beside"), p(USERS_BACK[1], "beside")],
    body: [p("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2z"), c("9", "7", "4")],
    line: [p(USERS_BACK[0], "beside"), p(USERS_BACK[1], "beside")],
  },
  airports: {
    outline: [p(PIN), c("12", "10", "3", false, "dot")],
    body: [p(PIN)],
    cut: [c("12", "10", "3", true, "dot")],
    root: "pin",
  },
  // The pen writes over the pad; filled, it is cut out of it.
  notes: {
    outline: [p(PAD), ...PAD_RINGS, p(PEN, "write")],
    body: [p("M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z")],
    line: PAD_RINGS,
    cut: [p("M9 8h7"), p("M9 12h7"), p("M9 16h4", "write")],
  },
  currencies: { outline: [p(RIBBON), c("12", "8", "6")], body: [p(RIBBON), c("12", "8", "6")], root: "swing" },
  settings: { outline: [p(GEAR, "spin"), c("12", "12", "3")], body: [p(GEAR, "spin")], cut: [c("12", "12", "3", true)] },
  account: {
    outline: [c("12", "12", "10"), c("12", "10", "3", false, "nod"), p(ACCOUNT_SHOULDERS, "nod")],
    body: [c("12", "12", "10")],
    cut: [c("12", "10", "3", true, "nod"), p(ACCOUNT_SHOULDERS, "nod")],
  },
  fdp: {
    outline: [c("12", "12", "10"), ln("12", "12", "12", "6", "hour"), ln("12", "12", "16", "14", "minute")],
    body: [c("12", "12", "10")],
    cut: [ln("12", "12", "12", "6", "hour"), ln("12", "12", "16", "14", "minute")],
  },
  discrepancies: {
    outline: [p(TRIANGLE), p("M12 9v4"), p("M12 17h.01")],
    body: [p(TRIANGLE)],
    cut: [p("M12 9v4"), p("M12 17h.01")],
    root: "shake",
  },
  import: {
    outline: [p("m3 16 4 4 4-4", "down"), p("M7 20V4", "down"), p("m21 8-4-4-4 4", "up"), p("M17 4v16", "up")],
    body: [],
    heavy: true,
  },
  bin: {
    outline: [p("M3 6h18", "lid"), p("M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"), p("M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2", "lid"), ln("10", "11", "10", "17"), ln("14", "11", "14", "17")],
    body: [p(BIN_BODY)],
    line: [p("M3 6h18", "lid"), p("M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2", "lid")],
    cut: [ln("10", "11", "10", "17"), ln("14", "11", "14", "17")],
  },
  feedback: {
    outline: [p(BUBBLE), p("M12 8v6", "plusV"), p("M9 11h6", "plusH")],
    body: [p(BUBBLE)],
    cut: [p("M12 8v6", "plusV"), p("M9 11h6", "plusH")],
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

/**
 * A nav icon. In the tab bar it is outlined or filled by the tab's `--sel`
 * (see the file's note); `outline` draws the outline alone (the sidebar, the
 * slide's placeholder). It MOVES when it is chosen — `playNavGlyph`.
 */
export function NavGlyph({ tab, className, outline = false }: { tab: GlyphKey; className?: string; outline?: boolean }) {
  const g = GLYPHS[tab]
  if (!g) return null
  return (
    <span
      aria-hidden
      data-nav-glyph
      data-a={g.root}
      className={className}
      style={{ position: "relative", display: "inline-block", flexShrink: 0 }}
    >
      <svg {...SVG} width="100%" height="100%" strokeWidth={outline ? 2 : 1.75} className={outline ? "absolute inset-0 overflow-visible" : "nav-glyph-outline absolute inset-0 overflow-visible"}>
        {draw(g.outline, "line", "o")}
      </svg>
      {outline ? null : (
        <svg {...SVG} width="100%" height="100%" strokeWidth={g.heavy ? 2.75 : 2} className="nav-glyph-fill absolute inset-0 overflow-visible">
          {g.heavy ? draw(g.outline, "line", "h") : null}
          {draw(g.body, "body", "b")}
          {draw(g.line ?? [], "line", "l")}
          {draw(g.cut ?? [], "cut", "c")}
        </svg>
      )}
    </span>
  )
}

// ─── The motions ─────────────────────────────────────────────

/**
 * Each icon's one-shot, played as it is CHOSEN (a tap, a slide crossing
 * into it) and, on a mouse, when the pointer comes over it (the owner, Dec
 * 2026: "https://lucide-animated.com/ … for nav bar and side nav"). The
 * gauge, chart, book, plane, users, pin, gear, clock and message motions are
 * lucide-animated's (MIT, pqoqubbw/icons), turned from hover states into a
 * there-and-back; award, user, alert, arrows, bin and calendar are written the
 * same way. They are WAAPI animations of transform, opacity and a stroke
 * drawn on (`pathLength` 1) — no framer controls per icon, no springs (the
 * motion rules: a spring's overshoot is written as a keyframe instead) — and
 * none runs under reduced motion.
 */
interface Motion {
  frames: Keyframe[]
  ms: number
  delay?: number
  /** The pivot, in the icon's 24-unit box. */
  origin?: string
  easing?: string
}

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)"
const IN_OUT = "cubic-bezier(0.4, 0, 0.2, 1)"
const t = (v: string) => ({ transform: v })
const drawOn = (delay = 0, ms = 300): Motion => ({
  frames: [
    { strokeDasharray: "1 2", strokeDashoffset: 1, opacity: 0 },
    { strokeDasharray: "1 2", strokeDashoffset: 0.6, opacity: 1, offset: 0.3 },
    { strokeDasharray: "1 2", strokeDashoffset: 0, opacity: 1 },
  ],
  ms,
  delay,
  easing: IN_OUT,
})

const ANIMS: Record<string, Motion> = {
  // lucide-animated `gauge`: the needle swings 72° and springs back.
  needle: { frames: [t("rotate(0deg)"), t("rotate(72deg)"), t("rotate(-8deg)"), t("rotate(0deg)")], ms: 720, origin: "12px 14px", easing: IN_OUT },
  // `chart-column-increasing`: the bars draw on, one after another.
  bar0: drawOn(0),
  bar1: drawOn(100),
  bar2: drawOn(200),
  // sigma: written in one stroke.
  draw: drawOn(0, 460),
  // `book-text`: the book lifts and rocks.
  book: {
    frames: [
      t("translateY(0) rotate(0deg) scale(1)"),
      { ...t("translateY(-1.5px) rotate(-8deg) scale(1.04)"), offset: 0.2 },
      { ...t("translateY(-2px) rotate(8deg) scale(1.04)"), offset: 0.5 },
      { ...t("translateY(-1px) rotate(-8deg) scale(1.02)"), offset: 0.8 },
      t("translateY(0) rotate(0deg) scale(1)"),
    ],
    ms: 600,
    easing: IN_OUT,
  },
  // `airplane`: off up and away, and back.
  plane: { frames: [t("translate(0,0) scale(1)"), t("translate(3px,-3px) scale(0.8)"), t("translate(0,0) scale(1)")], ms: 640, origin: "12px 12px", easing: IN_OUT },
  // `users`: the one behind slides in beside.
  beside: { frames: [t("translateX(-6px)"), t("translateX(1px)"), t("translateX(0)")], ms: 480, delay: 80, easing: EASE },
  // `map-pin`: the pin hops and its dot draws on.
  pin: { frames: [t("translateY(0)"), { ...t("translateY(-5px)"), offset: 0.4 }, { ...t("translateY(-1px)"), offset: 0.75 }, t("translateY(0)")], ms: 560, easing: IN_OUT },
  dot: drawOn(220, 420),
  // `settings`: the gear turns half a turn (it looks the same there).
  spin: { frames: [t("rotate(0deg)"), t("rotate(180deg)")], ms: 760, origin: "12px 12px", easing: EASE },
  // `clock`: the hour hand goes round, the minute hand moves on.
  hour: { frames: [t("rotate(0deg)"), t("rotate(360deg)")], ms: 640, origin: "12px 12px", easing: IN_OUT },
  minute: { frames: [t("rotate(0deg)"), t("rotate(45deg)"), t("rotate(0deg)")], ms: 640, origin: "12px 12px", easing: IN_OUT },
  // `message-square-plus`: the plus draws on, upright then across.
  plusV: drawOn(0, 400),
  plusH: drawOn(180, 400),
  // Written the same way —
  // award: the medal swings on its ribbon.
  swing: { frames: [t("rotate(0deg)"), t("rotate(-10deg)"), t("rotate(8deg)"), t("rotate(-4deg)"), t("rotate(0deg)")], ms: 640, origin: "50% 0%", easing: IN_OUT },
  // user: a nod.
  nod: { frames: [t("translateY(0)"), t("translateY(-1.5px)"), t("translateY(0.5px)"), t("translateY(0)")], ms: 480, easing: IN_OUT },
  // alert: a shake.
  shake: { frames: [t("rotate(0deg)"), t("rotate(-9deg)"), t("rotate(8deg)"), t("rotate(-6deg)"), t("rotate(4deg)"), t("rotate(0deg)")], ms: 520, origin: "50% 85%", easing: IN_OUT },
  // import & export: one arrow down, the other up.
  down: { frames: [t("translateY(0)"), t("translateY(3px)"), t("translateY(0)")], ms: 520, easing: IN_OUT },
  up: { frames: [t("translateY(0)"), t("translateY(-3px)"), t("translateY(0)")], ms: 520, delay: 60, easing: IN_OUT },
  // notes: the pen writes a line.
  write: { frames: [t("translate(0,0)"), t("translate(-2.5px,2px)"), t("translate(1px,2px)"), t("translate(0,0)")], ms: 600, easing: IN_OUT },
  // bin: the lid lifts.
  lid: { frames: [t("translateY(0) rotate(0deg)"), t("translateY(-1.5px) rotate(-12deg)"), t("translateY(0) rotate(0deg)")], ms: 520, origin: "4px 6px", easing: IN_OUT },
  // calendar: a hop.
  hop: { frames: [t("translateY(0)"), t("translateY(-3px)"), t("translateY(0)")], ms: 440, easing: IN_OUT },
}

let reduceMotion: MediaQueryList | null = null

/** Play an icon's motion (`NavGlyph`'s element, or one inside it). */
export function playNavGlyph(el: Element | null | undefined): void {
  const root = el?.closest?.("[data-nav-glyph]") ?? el?.querySelector?.("[data-nav-glyph]")
  if (!(root instanceof HTMLElement)) return
  if (typeof window === "undefined" || typeof root.animate !== "function") return
  reduceMotion ??= window.matchMedia("(prefers-reduced-motion: reduce)")
  if (reduceMotion.matches) return
  const parts: Element[] = [root, ...root.querySelectorAll("[data-a]")]
  for (const part of parts) {
    const name = part.getAttribute("data-a")
    const m = name ? ANIMS[name] : undefined
    if (!m || !(part instanceof HTMLElement || part instanceof SVGElement)) continue
    for (const a of part.getAnimations()) a.cancel()
    if (part instanceof SVGElement) {
      part.style.transformBox = "view-box"
      part.style.transformOrigin = m.origin ?? "12px 12px"
    } else {
      part.style.transformOrigin = m.origin ?? "50% 50%"
    }
    part.animate(m.frames, { duration: m.ms, delay: m.delay ?? 0, easing: m.easing ?? EASE, fill: "backwards" })
  }
}
