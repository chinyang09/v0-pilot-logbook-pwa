"use client"

import { DrawerGlyph } from "@/components/ui/drawer-glyph"
import { warmFlightsCache } from "@/hooks/data/use-flights"
import { warmScheduleCache } from "@/hooks/data/use-schedule"
import { warmCurrenciesCache } from "@/hooks/data/use-currencies"
import { warmDiscrepanciesCache } from "@/hooks/data/use-discrepancies"
import { useBackup } from "@/hooks/data/use-backup"
import { useDiscrepanciesAsking } from "@/hooks/data/use-flight-checks"
import type React from "react"
import { useState, useEffect, useImperativeHandle, useLayoutEffect, useRef, useCallback, memo, useMemo } from "react"
import { usePathname, useRouter } from "next/navigation"
import Link from "next/link"
import { createPortal } from "react-dom"
import { NavGlyph, playNavGlyph, type GlyphKey } from "@/components/nav-glyph"
import { beginTabSlide, endTabSlide, moveTabSlide } from "@/components/tab-slide-sheet"
import { useReducedMotion } from "framer-motion"
import { ChevronDown } from "lucide-react"
import { TAB_CONFIG } from "@/components/nav-tab-config"
import { cn } from "@/lib/utils"
import { MODAL_SCRIM } from "@/components/ui/chrome-overlays"
import { TAB_RESELECT_EVENT } from "@/lib/utils/scroll"
import { PANEL_EASE_CSS, PANEL_MS, MORPH_EASE, TAP_MS, TAP_EASE_CSS, headerEase, tapEase } from "@/lib/motion"
import { PUSH_EASE, PUSH_MS } from "@/hooks/use-push-shift"
import { slide } from "@/lib/layout/slide"
import { Surface } from "@/components/ui/surface"
import { TOP_NAV, useDesktopPill, useHydrated, useIsDesktop } from "@/hooks/use-is-desktop"
import { useSidebar } from "@/hooks/use-sidebar-context"
import { setOverlaySidebarOpen } from "@/lib/layout/panel-mode"
import { SIDEBAR_WIDTH_PX } from "@/lib/layout/panel-widths"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useBackDismiss } from "@/hooks/use-back-dismiss"
import { navSections, navHrefs, PAGE_PARENT } from "@/components/nav-sections"
import { onOpenOverlaySidebar } from "@/lib/layout/header-chrome"
import { NavSyncRim, SyncBadge, SyncStatus, describeSync, useSyncState } from "@/components/sync-status"
import { haptic } from "@/lib/utils/haptics"
import { isShortcut } from "@/lib/utils/shortcuts"
import type { NavTab } from "@/types/db/stores.types"
import { normaliseNavTabs } from "@/lib/utils/nav-tabs"

// ─── Tab config ──────────────────────────────────────────────

/** Where a tab goes. (A tab that became part of another page is folded — see normaliseNavTabs.) */
function tabHref(key: NavTab): string | undefined {
  return TAB_CONFIG[key]?.href
}

// ─── Constants ───────────────────────────────────────────────

const SIDEBAR_WIDTH = SIDEBAR_WIDTH_PX
const SIDEBAR_MARGIN = 4 // distance from viewport edge when expanded
const SIDEBAR_INNER_WIDTH = SIDEBAR_WIDTH - SIDEBAR_MARGIN * 2 // 191
const PILL_HEIGHT = 44 // h-11
/**
 * The MOBILE bottom pill is bigger than the desktop one.
 *
 * They are not the same control at the same size: the desktop pill is a row of
 * text tabs in a dense header, the phone's is the app's primary navigation and
 * the only one, with an icon over a label and a thumb rather than a cursor
 * aiming at it. 60px holds a 56px tab with 2px of bar above and below —
 * raised from 52 on the owner's read on device (Nov 2026) that the bar was
 * cramped; at 56 an earlier round had read it as too big, when it was also
 * full-width.
 */
const MOBILE_PILL_HEIGHT = 60
/**
 * The bottom bar is a STADIUM — half its own height, so its ends are
 * semicircular and it reads as one continuous capsule, the same rule the 44px
 * controls follow (`CONTROL_RADIUS`). It is only a separate constant because
 * the bar is a different height.
 *
 * A squarer corner was tried at 18 (about a third of the height, the
 * proportion the reference tab bars use) and rejected on the look: what makes
 * those read as squircles is CONTINUOUS CURVATURE, not a smaller radius, and
 * a circular arc at that radius just looks like a rounded rectangle. Drawing
 * the real thing needs `corner-shape`, and a corner shape one engine falls
 * back from would leave iOS and Android with different bars — the one thing
 * the one-look rule forbids. Between a rounded rect and a capsule, the
 * capsule.
 */
const MOBILE_PILL_RADIUS = MOBILE_PILL_HEIGHT / 2
/**
 * The bottom bar's width: the screen less the panel gutter each side and
 * 12px more, never wider than 25rem. A phone gets a bar a little inside a
 * flight card's edges (the owner's report: edge to edge read as too big),
 * and an iPad in portrait stops at 400px rather than a slab across the screen.
 */
const MOBILE_PILL_WIDTH = "min(calc(100% - 2 * var(--panel-gutter) - 1.5rem), 25rem)"
const PILL_TOP = SIDEBAR_MARGIN // top offset — aligns pill center with header center

// ─── Morph timing ────────────────────────────────────────────
// Each geometry property animates over MORPH_DUR; the second group starts a
// LEAD ms in so the two overlap without running at once.
//
// ONE lead for both directions, so opening and closing are exact mirrors — the
// top pill and the bottom pill then perform the same motion as each other and
// as themselves in reverse:
//
//   closing  collapse the height (the top pill upward, the bottom pill
//            downward) → at ~80% collapsed — so the panel is still visibly a
//            panel — start sliding into position and resizing to the pill,
//            finishing the last fifth of the collapse on the way → settle.
//   opening  the same played backwards: move + resize first, then grow the
//            height back out.
//
// The lead is sized so the SECOND group starts while the first still has ~20%
// to run — the two overlap into one continuous motion instead of stalling
// between two steps. With MORPH_EASE, 80% of the travel is done at ~50% of the
// duration, hence LEAD ≈ 0.5 × DUR.
//
// ~400ms in total. At 375ms (190/185) the lead was near-FULL: the collapse was
// all but over before anything moved, and the morph read as two snaps back to
// back — fast, but not fluid. The same 400ms with the groups genuinely
// overlapping is fast AND fluid. A second was fluid but slow to sit through.
// (The leads used to differ too — 160 opening / 185 closing — which made the
// two directions feel like different animations. One lead, both ways.)
const MORPH_DUR = 200
const MORPH_LEAD = 100


/**
 * Kill the browser's long-press link menu on nav items — Android's "Open in new
 * tab / Copy link address" sheet, iOS's link preview. Neither is ever what a tap
 * on the nav meant, and on the pill the press-and-hold is the drag lens's own
 * gesture, so the menu interrupts it outright.
 *
 * This is the engine-independent half: both Chrome and modern Safari drive that
 * menu off a `contextmenu` event and both honour `preventDefault`. The
 * `-webkit-touch-callout: none` on `[data-nav-link]` in globals.css stays for
 * older WebKit, which suppresses the callout without firing the event at all —
 * a prefixed property that is simply inert elsewhere, not a platform branch.
 */
const suppressLinkMenu = (e: React.MouseEvent) => e.preventDefault()

/*
 * Every nav navigation passes `scroll: false`. Next otherwise scrolls the new
 * segment into view after each route change — a `getBoundingClientRect` that
 * forces a full layout of all six kept-alive pages (~120ms of a tab switch at a
 * 4× CPU throttle) to scroll a document that cannot scroll: the shell is
 * clipped and every page owns its own scroller.
 */

// ─── Sync status ─────────────────────────────────────────────

/**
 * The sidebar button, carrying the sync state as a BADGE — the bar no longer
 * ends in a cloud (see `components/sync-status.tsx`). Its accessible name
 * says the state too, so a screen reader hears what the badge shows. The
 * words and the manual sync are in the sidebar it opens.
 */
function SidebarToggle({ onClick, label, badge = true }: { onClick: () => void; label: string; badge?: boolean }) {
  const { status, pending } = useSyncState()
  const state = describeSync(status, pending)
  return (
    <button
      onClick={onClick}
      aria-label={state === "Synced" ? label : `${label} · ${state}`}
      // 32px drawn, 40px hit: the pill's height has no room for a bigger
      // circle, so the target grows on the pseudo-element instead.
      className="relative flex items-center justify-center h-8 w-8 rounded-full text-foreground flex-shrink-0 after:absolute after:-inset-1 after:content-['']"
    >
      <DrawerGlyph className="h-5 w-5" />
      {badge && <SyncBadge />}
    </button>
  )
}

// ─── Gravity active-tab indicator ────────────────────────────

/**
 * A "gravity" active-item highlight: a single blob that moves to the active item
 * with a bouncy overshoot, and — because position and size settle at slightly
 * different rates — stretches a touch in the direction of travel for a liquid
 * feel.
 *
 * Crucially the motion never ticks on the MAIN thread. A JS/Framer spring
 * hitches the moment a heavy page (dashboard/FDP) mounts and blocks it; the
 * spring here is solved analytically ONCE per move and handed to WAAPI as
 * transform keyframes, which composite. Works for both the horizontal pill bar
 * and the vertical sidebar (position is always `translate(left, top)`; the
 * changing axis is just whichever of width/height varies). Metrics are
 * measured with a ResizeObserver (setState only in the RO callback) in content
 * coordinates so it's correct inside a scroll area.
 */

/**
 * The highlight SLIDES to its tab — one eased move, no spring and no shape.
 *
 * It was a soft body: two damped oscillators, one for the travel and one for
 * a stretch-and-squash that rang down after it landed. On device the owner
 * read it as springy rather than as the light, quick highlight a tab bar
 * wants (Nov 2026), so the shape is gone and the travel is a plain ease-out:
 * fast off the tab it leaves, settling into the one it lands on.
 *
 * Still sampled to keyframes and handed to WAAPI with linear easing — not a
 * CSS transition — so an interrupted move can be resumed from where the
 * highlight actually IS, computed from these samples and the animation's
 * clock rather than read back from the DOM (see the effect below).
 */
// A tap moving the highlight: the tap rule (lib/motion.ts). It was 300ms.
const SLIDE_MS = TAP_MS
const SLIDE_SAMPLES = 24

function slideTrack(): number[] {
  const xs: number[] = []
  for (let i = 0; i <= SLIDE_SAMPLES; i++) {
    const t = i / SLIDE_SAMPLES
    // The tap curve: quick away, a soft landing.
    xs.push(tapEase(t))
  }
  return xs
}

/** A held highlight landing on its tab on release (`LAND_MS`): the panel curve. */
function settleTrack(): number[] {
  const xs: number[] = []
  for (let i = 0; i <= SLIDE_SAMPLES; i++) xs.push(headerEase(i / SLIDE_SAMPLES))
  return xs
}
type GravRect = { left: number; top: number; width: number; height: number }

/** Sub-pixel-tolerant equality, so a reflow that moves nothing is not news. */
function sameRects(a: GravRect[], b: GravRect[]): boolean {
  if (a.length !== b.length) return false
  return a.every((r, i) => {
    const o = b[i]
    return (
      Math.abs(r.left - o.left) < 0.5 &&
      Math.abs(r.top - o.top) < 0.5 &&
      Math.abs(r.width - o.width) < 0.5 &&
      Math.abs(r.height - o.height) < 0.5
    )
  })
}

/** Every `[data-grav-item]`'s box inside `containerRef`, in its content
 *  coordinates, re-measured by a ResizeObserver (published only on a change). */
function useItemRects(containerRef: React.RefObject<HTMLElement | null>, revision: string): GravRect[] {
  const [rects, setRects] = useState<GravRect[]>([])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const measure = () => {
      const base = el.getBoundingClientRect()
      const items = Array.from(el.querySelectorAll<HTMLElement>("[data-grav-item]"))
      const next = items.map((it) => {
        const r = it.getBoundingClientRect()
        return {
          left: r.left - base.left + el.scrollLeft,
          top: r.top - base.top + el.scrollTop,
          width: r.width,
          height: r.height,
        }
      })
      // Only publish a CHANGE. A ResizeObserver fires for plenty of things
      // that move nothing — a route settling, a font landing, a sub-pixel
      // reflow — and each `setRects` with an equal-but-new array re-ran the
      // animation effect. That is the mid-flight flash: the guard below
      // catches a re-fire to the same destination, but only after the
      // measurement has already been taken as news.
      setRects((prev) => (sameRects(prev, next) ? prev : next))
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    // Items themselves can change size/position (e.g. a collapsing sidebar
    // section) without the container resizing — observe them too.
    el.querySelectorAll<HTMLElement>("[data-grav-item]").forEach((it) => ro.observe(it))
    return () => ro.disconnect()
  }, [containerRef, revision])
  return rects
}

function GravityIndicator({
  containerRef,
  activeIndex,
  className,
  revision = "",
  hidden = false,
  instant = false,
}: {
  containerRef: React.RefObject<HTMLElement | null>
  activeIndex: number
  className?: string
  /** Change this when the set/order of items changes so metrics re-measure. */
  revision?: string
  /** Fade the blob out (drag-lens active) while its transform keeps tracking. */
  hidden?: boolean
  /**
   * Place the blob with NO animation. For the frames where animating would be
   * wrong rather than pretty: while the sidebar is still opening (the spring
   * would only get going as the panel lands, so the blob visibly arrived a
   * beat late), and under the drag lens (it must already be where the lens
   * lands, or it springs across the bar the moment the route catches up).
   */
  instant?: boolean
}) {
  const reduce = useReducedMotion()
  const rects = useItemRects(containerRef, revision)

  // The highlight's move is sampled (`slideTrack`) and handed to WAAPI with
  // linear easing, so it composites off the main thread — a JS-ticked move
  // hitches when a heavy page mounts — and an interrupted move can be
  // resumed from the samples.
  const target = rects[activeIndex]
  const blobRef = useRef<HTMLDivElement>(null)
  const prevTargetRef = useRef<{ left: number; top: number } | null>(null)
  const travelRef = useRef<Animation | null>(null)
  const animatedToRef = useRef<{ left: number; top: number } | null>(null)
  /** The running move's own terms, so where the blob IS can be computed. */
  const flightRef = useRef<{ fromLeft: number; fromTop: number; dx: number; dy: number; xs: number[]; ms: number } | null>(null)

  // A LAYOUT effect: the move starts in the frame the tab changes. As a
  // passive effect it waited behind the arriving page's own effects — on a
  // phone the highlight set off ~370ms after the page was already there (the
  // owner's video, Dec 2026). It only WRITES (an animation from numbers it
  // holds), so starting it before paint forces no layout.
  useLayoutEffect(() => {
    const shape = blobRef.current
    const box = shape?.parentElement
    const t = rects[activeIndex]
    const prev = prevTargetRef.current
    prevTargetRef.current = t ? { left: t.left, top: t.top } : null
    // No animation on the first placement, when the blob is parked instantly,
    // or for a re-measure that didn't actually move it.
    if (!shape || !box || !t || !prev || reduce || instant) return
    if (Math.abs(t.left - prev.left) < 1 && Math.abs(t.top - prev.top) < 1) return

    // Already on the way there. This effect re-runs whenever `rects` is
    // re-measured — the sidebar's ResizeObserver fires as the route settles —
    // and firing a SECOND move to the same destination mid-flight is what
    // made the blob look like it flashed twice on its way across.
    const going = animatedToRef.current
    if (going && Math.abs(going.left - t.left) < 1 && Math.abs(going.top - t.top) < 1) return

    // An interrupted move continues from where the blob actually IS, not from
    // where the last one started — otherwise a tap mid-flight snaps it back to
    // the previous tab before setting off again. Read BEFORE cancelling: once
    // cancelled the computed value reverts to the inline style, which is
    // already the new target.
    //
    // Computed from the move's own samples and the animation's clock, NOT
    // read back with `getComputedStyle(box).transform`. This effect runs on
    // the commit a navigation lands in, with the arriving page's DOM still
    // dirty, so that read forced a style recalculation of the whole page —
    // measured at 312ms (4× throttle) on a sidebar tap to the FDP page.
    let fromLeft = prev.left
    let fromTop = prev.top
    const flight = flightRef.current
    const running = travelRef.current
    if (flight && running?.playState === "running") {
      const p = Math.min(1, Math.max(0, Number(running.currentTime ?? 0) / flight.ms))
      const at = p * (flight.xs.length - 1)
      const i = Math.floor(at)
      const x = flight.xs[i] + (flight.xs[Math.min(i + 1, flight.xs.length - 1)] - flight.xs[i]) * (at - i)
      fromLeft = flight.fromLeft + flight.dx * x
      fromTop = flight.fromTop + flight.dy * x
    }
    travelRef.current?.cancel()

    const dx = t.left - fromLeft
    const dy = t.top - fromTop
    animatedToRef.current = { left: t.left, top: t.top }

    const xs = slideTrack()
    flightRef.current = { fromLeft, fromTop, dx, dy, xs, ms: SLIDE_MS }

    travelRef.current = box.animate(
      xs.map((x) => ({
        transform: `translate(${fromLeft + dx * x}px, ${fromTop + dy * x}px)`,
      })),
      { duration: SLIDE_MS, easing: "linear" },
    )
  }, [activeIndex, rects, reduce, instant])

  return (
    <div
      aria-hidden
      data-grav-blob
      hidden={!target || activeIndex < 0}
      className="absolute left-0 top-0 z-0"
      // `pointer-events:none` inline (belt-and-suspenders) — the blob sits over
      // the active item, and on iOS a *composited* layer (it transforms) can
      // occasionally swallow a touch despite the class. No `will-change` so the
      // layer isn't promoted persistently (the transform transition still
      // composites while animating, so nav stays smooth).
      style={{
        pointerEvents: "none",
        opacity: hidden ? 0 : 1,
        transform: target ? `translate(${target.left}px, ${target.top}px)` : undefined,
        width: target?.width,
        height: target?.height,
        // Only OPACITY transitions: the slide above owns `transform`, and the
        // size is set at once — the tabs are equal columns, so a move never
        // changes it (an eased `width`/`height` was a layout per frame for
        // nothing). Opacity eases even when `instant` is set, because
        // `instant` is about PLACEMENT.
        transition: reduce ? "none" : "opacity 0.34s ease",
      }}
    >
      <div
        ref={blobRef}
        // `--on-surface-active` — the SAME fill an action button gets when it is
        // the active option. The blob and that chip say the same thing ("this
        // is the one you are on"), so a grey blob here and a tinted chip in
        // the header read as two different systems.
        //
        // Opaque, like everything painted on a surface: it sits on the bar's
        // slab, so a translucent fill lets the page through twice and the
        // highlight changes tone as the list scrolls underneath it.
        className={cn("h-full w-full rounded-full bg-[var(--on-surface-active)]", className)}
      />
    </div>
  )
}

/**
 * The tab bar's highlight, after the Claude app's bar (the owner, Dec 2026:
 * "when sliding around with long touchdown, active tab is still highlighted
 * while icon is unfilled", then "analyse … the differences in terms of
 * opacity and highlight behaviour when long hold down and sliding").
 * Measured off the owner's videos, frame by frame, in grey levels on the
 * dark bar (bar 25, the resting capsule 41):
 *
 * - The REST capsule marks the tab the bar is on. It never slides.
 * - A press shows where the finger is: on another tab a faint lens grows in
 *   at ~70% of the tab (`PRESS_SCALE`); on the tab already chosen its own
 *   capsule shrinks to that size.
 * - A TAP, once the finger lifts: the old capsule goes (`FADE_MS`) while the
 *   pressed one grows to full and into the rest fill (`GROW_MS`). No slide.
 * - Hold and SLIDE: the LENS follows the finger. It is LIGHTER than the rest
 *   capsule (51 against 41) and TRANSLUCENT (`.nav-lens-fill`), so over the
 *   capsule it left the two ADD UP (58–61). The capsule of the tab the slide
 *   began on stays but DIMS (`HELD_DIM`: 41 → 32–37), its icon unfilled once
 *   the lens has left it (the icons fill by the lens's distance, `writeSel`).
 * - Let go and the lens lands on its tab and FADES INTO the rest fill there
 *   (51 → 47 → 44 → 41, about 200ms) while the old capsule goes; it is not a
 *   lighter capsule swapped for a darker one at the end.
 *
 * Three boxes: the rest capsule, a GHOST that carries an old capsule out
 * while the rest capsule already sits on the new tab, and the lens (drawn
 * last, so it lies over both). Everything is imperative (WAAPI on transform
 * and opacity, transforms written straight onto the boxes): React renders
 * the boxes once and never writes their transforms, so a render mid-gesture
 * moves nothing.
 */
export type BarHighlightHandle = {
  press: (i: number) => void
  lift: (left: number) => void
  follow: (left: number) => void
  settle: (i: number) => void
  tap: (i: number) => void
  cancel: () => void
}

const PRESS_SCALE = 0.7
const PRESS_MS = 110
const GROW_MS = 200
const FADE_MS = 80
/** The capsule a slide began on, while the finger is away from it. */
const HELD_DIM = 0.55
/** How long the held capsule takes to dim (it fades over the first half-second). */
const HELD_DIM_MS = 360
/** The lens's travel onto its tab after a slide, and its fade into the rest fill. */
const LAND_MS = 260
const LAND_FADE_DELAY = 40
/** How far behind the finger the lens trails while sliding (the time constant of its follow). */
const LENS_LAG_MS = 70

function BarHighlight({
  containerRef,
  index,
  revision,
  handle,
}: {
  containerRef: React.RefObject<HTMLElement | null>
  index: number
  revision: string
  handle: React.Ref<BarHighlightHandle>
}) {
  const reduce = useReducedMotion()
  const rects = useItemRects(containerRef, revision)
  const restBox = useRef<HTMLDivElement>(null)
  const restFill = useRef<HTMLDivElement>(null)
  const ghostBox = useRef<HTMLDivElement>(null)
  const ghostFill = useRef<HTMLDivElement>(null)
  const lensBox = useRef<HTMLDivElement>(null)
  const lensFill = useRef<HTMLDivElement>(null)
  const rectsRef = useRef(rects)
  const indexRef = useRef(index)
  const reduceRef = useRef(reduce)
  /** The tab the rest capsule is drawn on. */
  const restAt = useRef(index)
  /** A gesture (or a crossfade) is under way; the route catching up waits. */
  const busy = useRef(false)
  const pressedRest = useRef(false)
  /** The rest capsule is dimmed under a slide that left it. */
  const dimmed = useRef(false)
  const lensLeft = useRef(0)
  const timer = useRef(0)

  const stopAll = () => {
    for (const el of [restFill.current, ghostFill.current, lensFill.current, lensBox.current]) {
      el?.getAnimations().forEach((a) => a.cancel())
    }
  }
  const at = (box: HTMLDivElement | null, i: number) => {
    const r = rectsRef.current[i]
    if (!box) return
    box.hidden = !r
    if (r) box.style.transform = `translate(${r.left}px, ${r.top}px)`
  }
  const placeRest = (i: number) => {
    restAt.current = i
    at(restBox.current, i)
  }
  const placeLens = (left: number) => {
    const box = lensBox.current
    const top = rectsRef.current[0]?.top ?? 0
    lensLeft.current = left
    if (box) box.style.transform = `translate(${left}px, ${top}px)`
  }
  const showLens = (on: boolean) => {
    if (lensBox.current) lensBox.current.style.visibility = on ? "visible" : "hidden"
  }
  // The capsule on `i` goes, at `from` strength, over `ms` (the rest
  // capsule meanwhile free to take its new place).
  const ghostOut = (i: number, from: number, ms: number) => {
    const box = ghostBox.current
    if (!box) return
    at(box, i)
    box.style.visibility = "visible"
    ghostFill.current?.animate([{ opacity: from }, { opacity: 0 }], { duration: ms, easing: "linear", fill: "forwards" })
  }
  // The gesture is over: the rest capsule on `i`, at full strength; no lens.
  const finish = (i: number) => {
    window.clearTimeout(timer.current)
    stopAll()
    placeRest(i)
    showLens(false)
    if (ghostBox.current) ghostBox.current.style.visibility = "hidden"
    busy.current = false
    pressedRest.current = false
    dimmed.current = false
    // The route moved on meanwhile (a keyboard, the back button).
    if (indexRef.current !== i) crossTo(indexRef.current)
  }
  const after = (ms: number, i: number) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => finish(i), ms)
  }
  // A tap's change: the old capsule goes; the lens grows in where it is
  // (`from` its press) and turns into the rest fill, which takes the place
  // under it.
  const crossTo = (i: number, from = { scale: PRESS_SCALE, opacity: 0.55 }) => {
    const r = rectsRef.current[i]
    if (!r || reduceRef.current) {
      finish0(i)
      return
    }
    busy.current = true
    ghostOut(restAt.current, 1, FADE_MS)
    placeRest(i)
    restFill.current?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], {
      duration: GROW_MS,
      easing: "linear",
      fill: "forwards",
    })
    placeLens(r.left)
    showLens(true)
    lensFill.current?.animate(
      [
        { transform: `scale(${from.scale})`, opacity: from.opacity },
        { transform: "scale(1)", opacity: 1, offset: 0.4 },
        { transform: "scale(1)", opacity: 0 },
      ],
      { duration: GROW_MS, easing: TAP_EASE_CSS, fill: "forwards" },
    )
    after(GROW_MS, i)
  }
  // Straight there (no motion, or nothing to come from).
  const finish0 = (i: number) => {
    window.clearTimeout(timer.current)
    stopAll()
    placeRest(i)
    showLens(false)
    if (ghostBox.current) ghostBox.current.style.visibility = "hidden"
    busy.current = false
    pressedRest.current = false
    dimmed.current = false
  }

  useLayoutEffect(() => {
    rectsRef.current = rects
    reduceRef.current = reduce
    // A re-measure re-places what is at rest (a gesture keeps its own).
    if (!busy.current) placeRest(restAt.current)
  })
  useLayoutEffect(() => {
    indexRef.current = index
    if (busy.current || index === restAt.current) return
    crossTo(index)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the imperative helpers read refs only
  }, [index])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  useImperativeHandle(
    handle,
    () => ({
      press: (i) => {
        if (reduceRef.current) return
        // A crossfade still running ends where it was going.
        if (busy.current) finish0(indexRef.current)
        const r = rectsRef.current[i]
        if (!r) return
        busy.current = true
        window.clearTimeout(timer.current)
        if (i === restAt.current) {
          pressedRest.current = true
          restFill.current?.animate([{ transform: "scale(1)" }, { transform: `scale(${PRESS_SCALE})` }], {
            duration: PRESS_MS,
            easing: TAP_EASE_CSS,
            fill: "forwards",
          })
        } else {
          placeLens(r.left)
          showLens(true)
          lensFill.current?.animate(
            [{ transform: "scale(0.55)", opacity: 0 }, { transform: `scale(${PRESS_SCALE})`, opacity: 0.55 }],
            { duration: PRESS_MS, easing: TAP_EASE_CSS, fill: "forwards" },
          )
        }
      },
      lift: (left) => {
        busy.current = true
        window.clearTimeout(timer.current)
        const fromRest = pressedRest.current
        pressedRest.current = false
        // The tab the slide began on keeps its capsule, at full size and
        // DIMMED — the lens is what says where the finger is now.
        dimmed.current = true
        restFill.current?.getAnimations().forEach((a) => a.cancel())
        restFill.current?.animate(
          [
            { transform: `scale(${fromRest ? PRESS_SCALE : 1})`, opacity: 1 },
            { transform: "scale(1)", opacity: HELD_DIM },
          ],
          { duration: HELD_DIM_MS, easing: TAP_EASE_CSS, fill: "forwards" },
        )
        placeLens(left)
        showLens(true)
        lensFill.current?.getAnimations().forEach((a) => a.cancel())
        lensFill.current?.animate(
          [
            { transform: `scale(${PRESS_SCALE})`, opacity: fromRest ? 0.8 : 0.55 },
            { transform: "scale(1)", opacity: 1 },
          ],
          { duration: PRESS_MS, easing: TAP_EASE_CSS, fill: "forwards" },
        )
      },
      follow: (left) => placeLens(left),
      settle: (i) => {
        const r = rectsRef.current[i]
        const box = lensBox.current
        if (!r || !box || reduceRef.current) {
          finish0(i)
          return
        }
        const from = lensLeft.current
        const top = r.top
        const dx = r.left - from
        box.style.transform = `translate(${r.left}px, ${top}px)`
        lensLeft.current = r.left
        if (Math.abs(dx) >= 0.5) {
          box.animate(
            settleTrack().map((x) => ({ transform: `translate(${from + dx * x}px, ${top}px)` })),
            { duration: LAND_MS, easing: "linear" },
          )
        }
        // The lens turns into the rest fill where it lands: it fades while
        // the rest capsule (already there) comes up under it.
        const strength = dimmed.current ? HELD_DIM : 1
        if (i !== restAt.current) {
          ghostOut(restAt.current, strength, GROW_MS)
          placeRest(i)
          restFill.current?.getAnimations().forEach((a) => a.cancel())
          restFill.current?.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: LAND_MS - LAND_FADE_DELAY,
            delay: LAND_FADE_DELAY,
            easing: "linear",
            fill: "backwards",
          })
        } else {
          restFill.current?.getAnimations().forEach((a) => a.cancel())
          restFill.current?.animate([{ opacity: strength }, { opacity: 1 }], {
            duration: LAND_MS - LAND_FADE_DELAY,
            delay: LAND_FADE_DELAY,
            easing: "linear",
            fill: "backwards",
          })
        }
        lensFill.current?.getAnimations().forEach((a) => a.cancel())
        lensFill.current?.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: LAND_MS - LAND_FADE_DELAY,
          delay: LAND_FADE_DELAY,
          easing: "linear",
          fill: "both",
        })
        after(LAND_MS, i)
      },
      tap: (i) => {
        if (i === restAt.current) {
          if (pressedRest.current) {
            restFill.current?.animate([{ transform: `scale(${PRESS_SCALE})` }, { transform: "scale(1)" }], {
              duration: GROW_MS,
              easing: TAP_EASE_CSS,
              fill: "forwards",
            })
          }
          after(GROW_MS, i)
          return
        }
        lensFill.current?.getAnimations().forEach((a) => a.cancel())
        crossTo(i)
      },
      cancel: () => {
        if (pressedRest.current) {
          restFill.current?.animate([{ transform: `scale(${PRESS_SCALE})` }, { transform: "scale(1)" }], {
            duration: PRESS_MS,
            easing: TAP_EASE_CSS,
            fill: "forwards",
          })
        } else {
          lensFill.current?.animate([{ opacity: 0.55 }, { opacity: 0 }], { duration: PRESS_MS, fill: "forwards" })
        }
        after(PRESS_MS, restAt.current)
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the helpers read refs only
    [],
  )

  const size = rects[0]
  // The rest and ghost capsules are `--on-surface-active`, the selected-thing
  // fill, opaque (see the sidebar's `GravityIndicator`); the lens is the
  // translucent `.nav-lens-fill`. No box carries a React-owned transform.
  const fill = "h-full w-full rounded-full bg-[var(--on-surface-active)]"
  const box = "pointer-events-none absolute left-0 top-0 z-0"
  const dims = { width: size?.width, height: size?.height }
  return (
    <>
      <div ref={restBox} aria-hidden data-grav-blob className={box} style={dims}>
        <div ref={restFill} className={fill} />
      </div>
      <div ref={ghostBox} aria-hidden className={box} style={{ ...dims, visibility: "hidden" }}>
        <div ref={ghostFill} className={fill} />
      </div>
      <div ref={lensBox} aria-hidden data-bar-lens className={box} style={{ ...dims, visibility: "hidden" }}>
        <div ref={lensFill} className="nav-lens-fill h-full w-full rounded-full" />
      </div>
    </>
  )
}


// ─── Shared pill bar content ─────────────────────────────────

/**
 * The mobile sidebar's backdrop is a PROGRESSIVE DARKEN — no blur.
 *
 * It used to be three stacked `backdrop-filter` layers (4 / 10 / 20px, each
 * narrower than the last) making a real ramp of radii, and the reasoning for
 * that construction still holds optically. What it does not survive is the
 * cost: a `backdrop-filter` is a readback of everything behind the element
 * plus a separable blur, re-rasterised whenever the backdrop OR the geometry
 * changes — and this fires during the one 300ms window where the panel beside
 * it is animating `left`, `width` and `height`, on the surface a phone user
 * touches most. Three of them, full screen height.
 *
 * A gradient costs one paint and nothing else, and fading it is a composited
 * opacity. The depth cue moves from "how blurred" to "how dark", which is what
 * the bottom edge treatment has always used and what most native apps use
 * during an active transition.
 *
 * It is ONE element, not two: the flat scrim is the gradient's own
 * `background-color` (from `MODAL_SCRIM`) and the ramp is its
 * `background-image`, so the whole backdrop is a single composited layer that
 * also takes the dismissing tap.
 */
const SIDEBAR_BACKDROP_RAMP =
  "linear-gradient(to right, var(--sidebar-scrim) 0%, transparent 58%)"



/**
 * Shared pill bar row — used in both desktop and mobile collapsed states.
 *
 * Layout: [PanelLeft + sync badge] | [equally spaced tabs], the sync state
 * along the bottom edge (`NavSyncRim`)
 *
 * Desktop: tabs render as text labels
 * Mobile: tabs render as icon + tiny label
 */
// Memoised: the morph around it re-renders on every phase, and the bar's own
// props (tabs, route, a stable toggle) do not change with it.
const PillBarContent = memo(function PillBarContent({
  tabs,
  pathname,
  mode,
  onToggleSidebar,
}: {
  tabs: readonly NavTab[]
  pathname: string
  mode: "desktop" | "mobile"
  onToggleSidebar: () => void
}) {
  const tabsRef = useRef<HTMLDivElement>(null)
  const activeIndex = activeTabIndex(tabs, pathname)
  const router = useRouter()
  const reduce = useReducedMotion()

  // ── Hold and slide (the Claude app's bar, the owner, Dec 2026: "when long
  // hold and sliding between tabs, I want video 2's behaviour"). Press on
  // the bar and slide: the highlight FOLLOWS the finger (a little behind it,
  // smoothed per frame), a label over the finger names the tab under it, and
  // the page CHANGES as the finger crosses into another tab — the route is
  // always the tab under the finger. Let go and the highlight settles from
  // where it is into that tab. It used to snap tab to tab and navigate only
  // on release, so the highlight went back to the page it left for a frame
  // or two before the route caught up (the "flash" on release). Each icon
  // fills as the highlight nears it (`--sel`, nav-glyph.tsx). A plain tap
  // never starts it (10px slop).
  const bar = useRef<BarHighlightHandle | null>(null)
  // The tab the finger last chose, until the route has caught up with it.
  const [heldIndex, setHeldIndex] = useState(-1)
  const [label, setLabel] = useState<{ text: string } | null>(null)
  const labelRef = useRef<HTMLDivElement>(null)
  const suppressClickRef = useRef(false)
  const dragRef = useRef<{
    startX: number
    active: boolean
    nearest: number
    left: number
    top: number
    centres: number[]
    width: number
    fingerX: number
    x: number
    raf: number
    last: number
    /** The tab the route was last sent to. */
    routed: number
    /** The tab the press began on. */
    pressed: number
  } | null>(null)
  const shownIndex = heldIndex >= 0 ? heldIndex : activeIndex
  const shownRef = useRef(shownIndex)
  // On that tab's own page, or on the way to it. A tab is also lit for the
  // pages it stands for (Logbook on Currencies, FDP and Discrepancies; Flight
  // Deck on the Summary), and there a tap has to GO to it: it answered as if
  // already there, and did nothing.
  const atHome = useCallback(
    (i: number) => i === shownIndex && (heldIndex >= 0 || pathname === tabHref(tabs[i])),
    [shownIndex, heldIndex, pathname, tabs],
  )
  useLayoutEffect(() => {
    if (!dragRef.current) shownRef.current = shownIndex
  })

  // The route has caught up: the held index is the route's own again.
  useEffect(() => {
    if (heldIndex >= 0 && heldIndex === activeIndex && !dragRef.current) setHeldIndex(-1)
  }, [heldIndex, activeIndex])
  // A route that never arrives (a failed navigation) gives the bar back.
  useEffect(() => {
    if (heldIndex < 0) return
    const t = window.setTimeout(() => {
      if (!dragRef.current) setHeldIndex(-1)
    }, 1500)
    return () => window.clearTimeout(t)
  }, [heldIndex])

  // Every tab's `--sel` from where the highlight is (a finger drives it), or
  // 1 on the chosen tab and 0 elsewhere (at rest — the CSS crossfades it).
  const writeSel = useCallback((x: number | null) => {
    const el = tabsRef.current
    const drag = dragRef.current
    if (!el) return
    el.querySelectorAll<HTMLElement>("[data-nav-tab-item]").forEach((it, i) => {
      // At rest: what React renders (`--sel` 1 on the chosen tab, 0 elsewhere).
      if (x === null || !drag) it.style.setProperty("--sel", i === shownRef.current ? "1" : "0")
      else {
        const sel = Math.max(0, Math.min(1, 1 - Math.abs(x - drag.centres[i]) / drag.width))
        it.style.setProperty("--sel", sel.toFixed(3))
      }
    })
  }, [])

  // One frame of the drag: the highlight eases toward the finger, the icons
  // fill by its distance, the label rides over the finger. Started on the
  // drag's first move and run until the finger lets go.
  const startLoop = useCallback(() => {
    const tick = (now: number) => {
      const drag = dragRef.current
      if (!drag || !drag.active) return
      const dt = Math.min(48, now - (drag.last || now))
      drag.last = now
      const lo = drag.centres[0]
      const hi = drag.centres[drag.centres.length - 1]
      const goal = Math.max(lo, Math.min(hi, drag.fingerX))
      // A little behind the finger, as the reference's does: measured off
      // the owner's recording of the Claude app (Dec 2026), its lens trails
      // the finger by ~70ms (49px behind at 600px/s, 30 at 450).
      drag.x += (goal - drag.x) * (1 - Math.exp(-dt / LENS_LAG_MS))
      bar.current?.follow(drag.x - drag.width / 2)
      writeSel(drag.x)
      moveTabSlide(drag.x)
      const lab = labelRef.current
      if (lab) {
        lab.style.left = `${drag.left + goal}px`
        lab.style.top = `${drag.top - 10}px`
      }
      drag.raf = requestAnimationFrame(tick)
    }
    const drag = dragRef.current
    if (drag) drag.raf = requestAnimationFrame(tick)
  }, [writeSel])

  const handleLensDown = useCallback((e: React.PointerEvent) => {
    if (reduce) return
    const el = tabsRef.current
    if (!el) return
    const base = el.getBoundingClientRect()
    const items = Array.from(el.querySelectorAll<HTMLElement>("[data-grav-item]"))
    const centres = items.map((it) => {
      const r = it.getBoundingClientRect()
      return r.left - base.left + r.width / 2
    })
    const fingerX = e.clientX - base.left
    let pressed = 0
    centres.forEach((c, i) => {
      if (Math.abs(fingerX - c) < Math.abs(fingerX - centres[pressed])) pressed = i
    })
    // The press shows at once (`BarHighlight`): a faint capsule on another
    // tab, the chosen tab's own capsule shrinking on it.
    bar.current?.press(pressed)
    dragRef.current = {
      startX: e.clientX,
      active: false,
      nearest: pressed,
      left: base.left,
      top: base.top,
      centres,
      width: items[0]?.getBoundingClientRect().width ?? 1,
      fingerX: e.clientX - base.left,
      x: centres[pressed] ?? fingerX,
      raf: 0,
      last: 0,
      routed: shownIndex,
      pressed,
    }
  }, [reduce, shownIndex])

  const handleLensMove = useCallback((e: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag || drag.centres.length === 0) return
    drag.fingerX = e.clientX - drag.left
    if (!drag.active) {
      if (Math.abs(e.clientX - drag.startX) < 10) return
      drag.active = true
      try {
        tabsRef.current?.setPointerCapture(e.pointerId)
      } catch {
        // capture can fail if the pointer is already gone — the drag still tracks
      }
      tabsRef.current?.setAttribute("data-nav-dragging", "")
      beginTabSlide(tabs, drag.centres, drag.width, drag.routed, drag.x)
      // The lens comes out of the press and follows the finger; the tab the
      // slide began on keeps its capsule.
      bar.current?.lift(drag.x - drag.width / 2)
      startLoop()
    }
    let nearest = 0
    let best = Infinity
    drag.centres.forEach((c, i) => {
      const d = Math.abs(drag.fingerX - c)
      if (d < best) {
        best = d
        nearest = i
      }
    })
    if (mode === "mobile") {
      const text = TAB_CONFIG[tabs[nearest]]?.label ?? ""
      setLabel((l) => (l?.text === text ? l : { text }))
    }
    if (nearest !== drag.nearest) {
      drag.nearest = nearest
      haptic("tick")
      setHeldIndex(nearest)
      playNavGlyph(tabsRef.current?.querySelectorAll<HTMLElement>("[data-nav-glyph]")[nearest])
    }
  }, [startLoop, mode, tabs])

  const handleLensEnd = useCallback((e: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag?.active) {
      // A tap: the old capsule goes and the pressed one grows in (the click
      // that follows navigates). A cancelled press takes its capsule back.
      if (drag) {
        if (e.type === "pointerup") {
          bar.current?.tap(drag.pressed)
          // A TOUCH lifted over its tab opens it here, not on the click: a
          // press held still past the long-press time gets no click on
          // Android (the long press is the context menu's, which the links
          // cancel), so holding a tab and letting go did nothing (the owner's
          // video, Dec 2026). The click that a short tap still gets is
          // swallowed. A mouse and a keyboard keep the link's own click.
          const over = e.pointerType !== "mouse" && Math.abs(e.clientX - drag.left - drag.centres[drag.pressed]) <= drag.width / 2
          if (over) {
            suppressClickRef.current = true
            window.setTimeout(() => {
              suppressClickRef.current = false
            }, 400)
            if (!atHome(drag.pressed)) {
              const href = tabHref(tabs[drag.pressed])
              setHeldIndex(drag.pressed)
              playNavGlyph(tabsRef.current?.querySelectorAll<HTMLElement>("[data-nav-glyph]")[drag.pressed])
              if (href) router.push(href, { scroll: false })
            } else {
              window.dispatchEvent(new Event(TAB_RESELECT_EVENT))
            }
          }
        } else bar.current?.cancel()
      }
      dragRef.current = null
      return
    }
    cancelAnimationFrame(drag.raf)
    tabsRef.current?.removeAttribute("data-nav-dragging")
    // Swallow the click synthesised at the end of the drag; the timeout clears
    // the flag if pointer capture already ate the click (so the NEXT tap works).
    suppressClickRef.current = true
    setTimeout(() => {
      suppressClickRef.current = false
    }, 150)
    // The icons crossfade to the chosen tab on the tap curve, and the
    // highlight settles into it from where it was.
    // Its tab is the route's already (it changed as the finger crossed in);
    // a cancelled gesture changes nothing more.
    shownRef.current = drag.nearest
    dragRef.current = null
    writeSel(null)
    bar.current?.settle(drag.nearest)
    setLabel(null)
    // The page opens now, under the slide's sheet (`TabSlideSheet`), which
    // fades off it once it is there — not as each tab was crossed: a page per
    // tab passed over was a heavy mount under a moving finger.
    const href = drag.nearest !== drag.routed ? tabHref(tabs[drag.nearest]) : undefined
    if (href) router.push(href, { scroll: false })
    endTabSlide(href ?? null)
  }, [writeSel, tabs, router, atHome])

  useEffect(() => () => {
    const drag = dragRef.current
    if (drag) cancelAnimationFrame(drag.raf)
  }, [])
  // A render while a finger drives the bar (the tab it chose, the label)
  // writes React's `--sel` — 1 and 0 — over the finger's; put the finger's
  // back before that frame paints (it flashed the icons once per crossing).
  useLayoutEffect(() => {
    const drag = dragRef.current
    if (drag?.active) writeSel(drag.x)
  })
  // The label in its place before its first frame paints.
  const labelShown = !!label
  useLayoutEffect(() => {
    const drag = dragRef.current
    const lab = labelRef.current
    if (!labelShown || !drag || !lab) return
    const lo = drag.centres[0]
    const hi = drag.centres[drag.centres.length - 1]
    lab.style.left = `${drag.left + Math.max(lo, Math.min(hi, drag.fingerX))}px`
    lab.style.top = `${drag.top - 10}px`
  }, [labelShown])

  return (
    <div
      data-pill-row
      className={cn(
        // px-0.5: a highlight sits 2px inside the bar's edge, the inset every
        // capsule with a highlight in it uses (`HIGHLIGHT_INSET` in
        // header-controls.tsx). It was 6px, and the highlight read as a
        // smaller thing floating inside the bar rather than filling its slot.
        "relative flex items-center px-0.5",
        // The bottom bar is the taller of the two — see MOBILE_PILL_HEIGHT.
        mode === "desktop" ? "h-11" : "h-15"
      )}
    >
      {/* Sidebar toggle — the desktop pill's bookend, carrying the sync
          badge. On a phone the drawer is the HEADER's top-left button (the
          Claude app's bar, the owner, Dec 2026), on every page. */}
      {mode === "desktop" && <SidebarToggle onClick={onToggleSidebar} label="Open sidebar" />}

      {/* Tabs — equally spaced, fill remaining space. The gravity blob sits
          behind the labels and stretches between tabs as the route changes.
          touch-action:none so hold-and-slide streams pointermoves on iOS; the
          links cancel `contextmenu` so the hold never pops the browser's own
          link menu on top of the lens (see suppressLinkMenu). */}
      <div
        ref={tabsRef}
        role="navigation"
        aria-label="Tabs"
        className={cn(
          // EQUAL columns, so every tab — and the highlight that slides
          // between them — is the same width, and the spaces between labels
          // are equal too. `justify-evenly` sized each tab to its label, so
          // "Dashboard" carried a wider highlight than "Crew" and the gaps
          // between labels varied with them. On the desktop the pill takes
          // its width from its content, and `1fr` there is the widest label;
          // on a phone the bar's width is fixed and `minmax(0, 1fr)` shares
          // it out evenly whatever the labels.
          "relative grid grid-flow-col items-center flex-1 min-w-0 touch-none",
          mode === "desktop" ? "auto-cols-fr" : "auto-cols-[minmax(0,1fr)]"
        )}
        onPointerDown={handleLensDown}
        onPointerMove={handleLensMove}
        onPointerUp={handleLensEnd}
        onPointerCancel={handleLensEnd}
        onClickCapture={(e) => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false
            e.preventDefault()
            e.stopPropagation()
          }
        }}
      >
        <BarHighlight
          containerRef={tabsRef}
          // The tab the finger chose, until the route has caught up with it.
          index={shownIndex}
          revision={tabs.join(",")}
          handle={bar}
        />
        {tabs.map((tabKey, i) => {
          const tab = TAB_CONFIG[tabKey]
          if (!tab) return null
          const chosen = i === shownIndex

          return (
            <Link
              key={tabKey}
              href={tabHref(tabKey) ?? tab.href}
              scroll={false}
              data-nav-link
              data-nav-tab
              draggable={false}
              onContextMenu={suppressLinkMenu}
              // The highlight goes to the tab on the TAP, not when the route
              // has committed (`heldIndex` holds it until it has).
              onClick={(e) => {
                if (suppressClickRef.current) return
                if (atHome(i)) {
                  // Already here: home, not a navigation to the same page.
                  e.preventDefault()
                  window.dispatchEvent(new Event(TAB_RESELECT_EVENT))
                  return
                }
                setHeldIndex(i)
                if (i !== shownIndex) playNavGlyph(e.currentTarget.querySelector<HTMLElement>("[data-nav-glyph]"))
              }}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") playNavGlyph(e.currentTarget.querySelector<HTMLElement>("[data-nav-glyph]"))
              }}
              className="relative z-[1] flex min-w-0"
            >
              {mode === "desktop" ? (
                <span
                  data-grav-item
                  data-nav-tab-item
                  data-nav-text
                  style={{ "--sel": chosen ? 1 : 0 } as React.CSSProperties}
                  className="flex w-full items-center justify-center h-10 px-3.5 rounded-full text-sm font-medium"
                >
                  {tab.label}
                </span>
              ) : (
                <span
                  data-grav-item
                  data-nav-tab-item
                  style={{ "--sel": chosen ? 1 : 0 } as React.CSSProperties}
                  // The whole column: every tab is one width, and so is its
                  // highlight. A label too long for its share (an iPad window
                  // in Split View is 320) truncates rather than widening its
                  // column. The icon is outlined, filled when chosen
                  // (`NavGlyph`); the ink follows `--sel` (globals.css).
                  className="flex w-full min-w-0 flex-col items-center justify-center gap-1 h-14 px-0.5 rounded-full"
                >
                  <NavGlyph tab={tabKey} className="h-5 w-5" />
                  <span className="max-w-full truncate text-[11px] leading-none">{tab.label}</span>
                </span>
              )}
            </Link>
          )
        })}
      </div>


      {/* The label over the finger while it slides (a phone's bar: its
          icons are under the finger). On the body, over everything — the
          bar clips its content. */}
      {label && typeof document !== "undefined"
        ? createPortal(
            <div ref={labelRef} className="nav-slide-label" aria-hidden>
              {label.text}
            </div>,
            document.body,
          )
        : null}

      {/* Sync status along the bar's bottom edge — no slot of its own. */}
      <NavSyncRim radius={mode === "desktop" ? PILL_HEIGHT / 2 : MOBILE_PILL_RADIUS} />
    </div>
  )
})

// ─── Shared sidebar nav content ──────────────────────────────

/** Height of the floating toggle/sync strip the nav scrolls beneath. */
/* The band the drawer + sync icons float in. It is the PILL's height, so the
   two sets of icons land on the same line when the nav is a sidebar and when
   it is a pill — at 56 against a 44px pill the sidebar's sat visibly lower. */
const SIDEBAR_HEADER_HEIGHT = PILL_HEIGHT

/**
 * The sidebar's floating top strip: the drawer toggle and the sync icon, over
 * a band that the list scrolls beneath.
 *
 * ONE definition for both morphs. These were two copies, and they drifted —
 * the mobile one spent a while laid out as an ordinary row, so the
 * scroll-under only worked on desktop.
 *
 * The band CAPTURES taps. It used to be `pointer-events-none` so only the two
 * controls were hit-testable, which meant a nav item dissolving underneath the
 * icons could still be tapped — you would aim at nothing and land on Airports.
 * The strip is a real surface now: the buttons work, the rest of the band
 * swallows the touch.
 */
function SidebarTopStrip({ onToggle }: { onToggle: () => void }) {
  return (
    <div
      className="absolute inset-x-0 top-0 z-[2] flex items-center justify-between px-3 gap-1"
      style={{ height: SIDEBAR_HEADER_HEIGHT }}
      // Bare-area tap scrolls the nav list back to top, same as tapping the
      // main/detail headers. The strip captures taps anyway (see above), so
      // anything that isn't one of the two buttons is "bare" — including the
      // blur layer, which covers the band.
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button")) return
        e.currentTarget.parentElement
          ?.querySelector("nav")
          ?.scrollTo({ top: 0, behavior: "smooth" })
      }}
    >
      {/* The sync state in WORDS, and the manual sync — the bar shows it as a
          badge and an edge, and this is the room for what they mean. */}
      <SyncStatus className="relative -ml-1" />
      {/* No badge here: the words are right beside it. */}
      <SidebarToggle onClick={onToggle} label="Close sidebar" badge={false} />
    </div>
  )
}

// Memoised, with its items: its props are a route and two constants, and the
// morph re-renders the panel around it on every phase — eleven links each time.
const SidebarNav = memo(function SidebarNav({
  pathname,
  className,
  topInset = 0,
}: {
  pathname: string
  className?: string
  /** Space reserved at the top for chrome floating over the list. */
  topInset?: number
}) {
  const navRef = useRef<HTMLElement>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const toggleSection = (label: string) => {
    setCollapsed((prev) => ({ ...prev, [label]: !prev[label] }))
  }

  const isItemActive = (href: string) => {
    const at = PAGE_PARENT[pathname] ?? pathname
    if (href === "/") return at === "/"
    return at === href || at?.startsWith(href + "/")
  }

  // Rendered item order (matches DOM): dashboard, then each expanded section's
  // items. Drives the vertical gravity blob's target.
  const orderedHrefs = navSections.flatMap((s) =>
    s.heading && collapsed[s.label] ? [] : s.items.map((i) => i.href)
  )
  const activeIndex = orderedHrefs.findIndex((href) => isItemActive(href))

  /**
   * The dissolve as the list passes under the floating toggle/sync strip — the
   * same read as the main panel's header fade. A painted scrim can't be used
   * here: the panel is a raised surface, so the content is masked out rather
   * than covered up.
   *
   * A plain ramp across the whole inset, so an item travelling under the icons
   * stays READABLE while it fades. It used to hold at fully transparent for the
   * first third, which meant the band under the icons was simply blank — the
   * list appeared to stop at the icons rather than run beneath them.
   *
   * The blob is inside this scroller, so this one mask covers it too and it
   * dissolves under the strip along with its own row. It used to sit in a
   * separate overlay that needed the mask applying twice — and when it didn't,
   * the blob stayed solid in a band where its row had already vanished.
   */
  const chromeMask = topInset
    ? `linear-gradient(to bottom, transparent 0, black ${topInset}px)`
    : undefined
  const maskStyle = chromeMask
    ? { maskImage: chromeMask, WebkitMaskImage: chromeMask }
    : {}

  return (
    <div className={cn("relative min-h-0", className)}>
      <nav
        ref={navRef}
        aria-label="Sections"
        className="relative z-[1] h-full overflow-y-scroll overscroll-contain px-panel pb-4 scrollbar-hide"
        style={{
          WebkitOverflowScrolling: "touch",
          touchAction: "pan-y",
          paddingTop: topInset,
          ...maskStyle,
        }}
      >
      {/* The blob lives INSIDE the scroller, so it scrolls with the content on
          the compositor. It used to sit in a non-scrolling overlay translated
          by -scrollTop from a scroll listener, which is a main-thread response
          to a scroll that has already happened — hence the blob visibly
          trailing the items by a frame. Being inside means the nav's own mask
          covers it too, so it dissolves under the top strip along with its own
          row (which is why it no longer needs a separate masked layer). */}
      {/* ALWAYS instant in the sidebar. The spring is a pill-bar effect: the
          list is a scroller whose metrics re-measure as a route settles and as
          the panel finishes morphing, and every re-measure was another chance
          for the blob to re-fire and read as a double flash. A vertical list
          also gives the travel nothing to say — the blob just moves down a row.
          Do not put the animation back here to match the pill. */}
      <GravityIndicator
        containerRef={navRef}
        activeIndex={activeIndex}
        className="rounded-full"
        revision={orderedHrefs.join(",")}
        instant
      />

      {/* One pixel taller than the scroller so the list always has somewhere to
          go: a short nav would otherwise be inert to a drag, which reads as the
          panel being stuck rather than simply full. */}
      <div className="min-h-[calc(100%+1px)]">
      {navSections.map((section, index) => {
        const isCollapsed = section.heading && collapsed[section.label]
        return (
          // Sections without a heading (Dashboard, Logbook) sit together at
          // the top; a heading opens a group of its own.
          <div key={section.label} className={cn(section.heading && "mt-3", !section.heading && index > 0 && "mt-0.5")}>
            {section.heading && (
              <button
                onClick={() => toggleSection(section.label)}
                aria-expanded={!isCollapsed}
                className="grow-hit flex items-center justify-between gap-1.5 w-full pl-3 pr-1.5 mb-1 group cursor-pointer text-left"
              >
                {/* ONE line, like the rows under it: "Duty & Compliance" at
                    the old 12px wide-tracked caps wrapped onto two centred
                    lines in the 191px panel. */}
                <span className="min-w-0 truncate whitespace-nowrap text-[12px] font-medium text-[var(--on-surface-muted)]">
                  {section.label}
                </span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-[var(--on-surface-muted)] transition-transform duration-200",
                    isCollapsed && "-rotate-90"
                  )}
                />
              </button>
            )}
            {!isCollapsed &&
              section.items.map((item) => (
                <SidebarNavItem
                  key={item.href}
                  href={item.href}
                  glyph={item.glyph}
                  label={item.label}
                  isActive={isItemActive(item.href)}
                />
              ))}
          </div>
        )
      })}
      </div>
      </nav>
    </div>
  )
})

const SidebarNavItem = memo(function SidebarNavItem({
  href,
  glyph,
  label,
  isActive,
}: {
  href: string
  glyph: GlyphKey
  label: string
  isActive: boolean
}) {
  return (
    <Link
      href={href}
      scroll={false}
      // Warmed at idle instead — see prefetchNavRoutesWhenIdle.
      prefetch={false}
      data-grav-item
      data-nav-link
      draggable={false}
      onContextMenu={suppressLinkMenu}
      // The icon moves when the row is chosen, and on a mouse as it comes
      // over the row (lucide-animated's hover) — `playNavGlyph`.
      onClick={(e) => {
        if (!isActive) playNavGlyph(e.currentTarget)
      }}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") playNavGlyph(e.currentTarget)
      }}
      className={cn(
        "relative z-[1] flex min-h-10 items-center gap-3 px-3 py-2 rounded-full text-sm transition-[background-color,color,scale] duration-150",
        "active:scale-[0.98]",
        isActive
          ? "text-[var(--on-surface-active-fg)] font-medium"
          : "text-foreground hover:bg-[var(--on-surface-fill-soft)]"
      )}
    >
      {/* A flex box: on a text line the inline glyph sat on the baseline, 2–3px
          above its label. */}
      <span className={cn("flex shrink-0", isActive ? "text-[var(--on-surface-active-fg)]" : "text-foreground")}>
        <NavGlyph tab={glyph} outline className="h-5 w-5" />
      </span>
      {/* ONE line, always. The active weight is wider than the resting one,
          and a label that only just fitted broke onto a second line when its
          row was selected ("Recently deleted"), so the row grew under the
          gravity blob as it landed. */}
      <span className="min-w-0 truncate whitespace-nowrap">{label}</span>
      {href === "/discrepancies" && <DiscrepanciesCount />}
      {href === "/import" && <BackupDue />}
    </Link>
  )
})

/** What waits on the Discrepancies page, on its row: nothing where nothing does. */
const DiscrepanciesCount = memo(function DiscrepanciesCount() {
  const n = useDiscrepanciesAsking()
  if (n === 0) return null
  return (
    <span className="-ml-1.5 -mr-1.5 flex-1 shrink-0 text-right text-xs font-medium tabular-nums text-status-warning">
      {n}
      <span className="sr-only"> to check</span>
    </span>
  )
})

/** A full backup is due, on the row of the page that makes one. A dot: that label leaves no room for a figure. */
const BackupDue = memo(function BackupDue() {
  if (!useBackup().due) return null
  return (
    <span className="absolute right-2 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-status-warning">
      <span className="sr-only">Backup due</span>
    </span>
  )
})

// ─── Viewport measurement hook ───────────────────────────────

/**
 * The sidebar's open height, as a CSS length rather than a measurement.
 *
 * It used to be `window.innerHeight` minus the margins, re-measured on resize.
 * That is not the box a `position: fixed` element is laid out in once a
 * browser has chrome of its own: on iPad Safari in PORTRAIT the sidebar came
 * out taller than the visible page and overshot both ends, its top strip
 * clipped away. `100%` here resolves against the fixed element's own
 * containing block — the viewport, which is precisely the box a fixed element
 * is allowed to occupy (a browser keeps fixed content clear of its toolbars,
 * and an installed app has none). The panel is therefore exactly as tall as
 * the visible app on every surface, with no listener and nothing to fall out
 * of sync. Do not swap it for a viewport UNIT: `vh` is the large viewport in a
 * browser tab and would overshoot again, which is the bug this replaced.
 *
 * BOTH ends come off, not just the top. The desktop panel is top-anchored and
 * the mobile one bottom-anchored, and each has to end clear of the OTHER end
 * too: subtracting only the top left the desktop panel running into the home
 * indicator and put the mobile panel's top strip under the status bar. The
 * lower end is `--nav-bottom-offset` (globals.css) — the ONE "how far above
 * the physical bottom the nav rests" number shared with the bottom pill and
 * the scroll clearance, so the sidebar's lower edge, the pill, and a
 * scrolled-to-rest last row all land on the same line just above the home
 * indicator's bar.
 */
const NAV_BOTTOM_OFFSET = `var(--nav-bottom-offset, ${SIDEBAR_MARGIN}px)`
const EXPANDED_HEIGHT =
  `calc(100% - ${SIDEBAR_MARGIN}px - var(--top-inset, env(safe-area-inset-top, 0px))` +
  ` - ${NAV_BOTTOM_OFFSET} - var(--install-banner-height, 0px))`

// ─── Main export ─────────────────────────────────────────────

/**
 * Which tab a route lights. A tab's OWN page wins over a family match: the
 * Logbook tab also stands for Currencies, so with a
 * Currencies tab in the bar as well `/currencies` matched both — the blob went
 * to whichever came first and BOTH labels read as selected.
 */
/**
 * The nav, from the hardware: `1`–`4` are the tabs in the pilot's own order
 * (a keyboard on a tablet, a desktop window), and a tap on any nav link ticks
 * where the device can (`haptic`) — the tab bar is the one control touched on
 * every visit, and a physical one would click. Both are window listeners, so
 * neither re-renders the nav; the tick is read at the capture phase, before
 * the route change, inside the tap itself.
 */
function useHardwareNav(tabs: readonly NavTab[]) {
  const router = useRouter()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key < "1" || e.key > "9" || e.key.length !== 1 || !isShortcut(e)) return
      const key = tabs[Number(e.key) - 1]
      const href = key ? tabHref(key) : undefined
      if (!href) return
      e.preventDefault()
      router.push(href, { scroll: false })
    }
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.("[data-nav-link]")) haptic("tick")
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("click", onClick, true)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("click", onClick, true)
    }
  }, [tabs, router])
}

function activeTabIndex(tabs: readonly NavTab[], pathname: string): number {
  const own = tabs.findIndex((k) => {
    const href = TAB_CONFIG[k]?.href
    return !!href && (pathname === href || (href !== "/" && pathname.startsWith(href + "/")))
  })
  return own >= 0 ? own : tabs.findIndex((k) => TAB_CONFIG[k]?.isActive(pathname))
}

/**
 * Warm every nav route ONCE, at idle, one route per idle period.
 *
 * Next prefetches a `<Link>` when it scrolls into view, and that includes
 * downloading and EVALUATING the route's client chunks. The sidebar's links
 * only come into view when it opens — so the first open of every session
 * fetched ~40 requests (RSC + page chunks for every section) and evaluated
 * them during the 300ms morph, at the one moment the main thread was needed
 * (~650ms of long tasks per toggle at a 4× CPU throttle). The sidebar's links
 * therefore pass `prefetch={false}` and the same routes are warmed here, when
 * nothing is animating. Online only: offline there is nothing to fetch, and the
 * service worker already holds what it holds.
 */
let navPrefetchScheduled = false
function prefetchNavRoutesWhenIdle(prefetch: (href: string) => void) {
  if (navPrefetchScheduled || typeof window === "undefined") return
  navPrefetchScheduled = true
  const hrefs = [...navHrefs]
  const idle = (fn: () => void) =>
    typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(fn, { timeout: 8000 }) : setTimeout(fn, 1500)
  const next = () => {
    const href = hrefs.shift()
    if (!href) return
    if (navigator.onLine) prefetch(href)
    idle(next)
  }
  // After the first screen has settled, not during it. The lists the pages
  // outside the kept-alive set read (the logbook, roster, currencies, notes) are read
  // then too, so FDP, Currencies and Discrepancies draw whole on their first
  // frame rather than empty and then filled (the owner, Dec 2026).
  window.setTimeout(() => {
    idle(() => {
      void warmFlightsCache().then(warmScheduleCache).then(warmCurrenciesCache).then(warmDiscrepanciesCache).catch(() => {})
    })
    idle(next)
  }, 4000)
}

/**
 * Memoised: it takes no props, and the shell around it re-renders on every
 * selection change (its detail panel and `?selected=` live there) — four times
 * on the tap that adds a flight, each one re-rendering every tab and sidebar
 * item for nothing. It still follows its own route, sidebar and preferences.
 */
export const NavPill = memo(function NavPill() {
  const router = useRouter()
  useEffect(() => {
    prefetchNavRoutesWhenIdle((href) => router.prefetch(href))
  }, [router])
  const canPush = useDesktopPill()
  // From 720px (a tablet) the nav is a sidebar and nothing else.
  const tablet = useIsDesktop()
  const hydrated = useHydrated()
  const { isOpen: sidebarOpen, toggle: toggleSidebar } = useSidebar()
  const pathname = usePathname()
  const { preferences } = usePreferences()
  const prefersReducedMotion = useReducedMotion()

  // Roster is the Logbook tab's second view now: a stored "roster" tab is
  // folded into Logbook and its slot given to the next tab.
  const storedTabs = preferences.navigation.bottomNavTabs
  const tabs = useMemo(() => normaliseNavTabs(storedTabs), [storedTabs])
  useHardwareNav(tabs)

  const desktopPill = (
    <DesktopPillMorph
      tabs={tabs}
      pathname={pathname}
      sidebarOpen={sidebarOpen}
      onToggleSidebar={toggleSidebar}
      prefersReducedMotion={!!prefersReducedMotion}
    />
  )
  const mobilePill = (
    <MobilePillMorph
      tabs={tabs}
      pathname={pathname}
      prefersReducedMotion={!!prefersReducedMotion}
    />
  )

  // Pre-hydration (SSR HTML + the hydration render), useDesktopPill() must
  // report false — JS-picking a variant painted the BOTTOM pill at desktop
  // widths until hydration finished, then jumped to the top pill. Render both
  // variants gated by the same 1120px breakpoint in CSS so the correct one
  // paints immediately; once hydrated, JS picks one and the other unmounts.
  // With the top nav retired (`TOP_NAV`) the bottom bar is a phone's only:
  // before hydration it is drawn below 720px by CSS, as the tablet's
  // sidebar starts closed or comes in once the stores have their values.
  if (!hydrated && !TOP_NAV) return <div className="min-[720px]:hidden">{mobilePill}</div>
  if (!hydrated) {
    return (
      <>
        <div className="hidden min-[1120px]:block">{desktopPill}</div>
        <div className="min-[1120px]:hidden">{mobilePill}</div>
      </>
    )
  }

  if (canPush) return desktopPill
  return tablet ? <TabletSidebar pathname={pathname} prefersReducedMotion={!!prefersReducedMotion} /> : mobilePill
})

// ─── Morph phase state machine (shared) ──────────────────────

type MorphPhase = "pill" | "opening" | "sidebar" | "closing"

/**
 * Morph state machine. Previously the open/close was split into a slide phase
 * then a separate expand phase, which made the pill visibly pause ("stuck")
 * between sliding to the corner and growing into the sidebar. Now position,
 * width AND height all transition together in a single `opening`/`closing`
 * phase, so the morph is one continuous motion.
 */
function useMorphPhase(isOpen: boolean, phaseDuration: number) {
  const [phase, setPhase] = useState<MorphPhase>(isOpen ? "sidebar" : "pill")
  const prevOpenRef = useRef(isOpen)
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    if (prevOpenRef.current === isOpen) return
    prevOpenRef.current = isOpen
    setPhase(isOpen ? "opening" : "closing")
  }, [isOpen])

  const advancePhase = useCallback(() => {
    clearTimeout(safetyTimerRef.current)
    setPhase((current) =>
      current === "opening" ? "sidebar" : current === "closing" ? "pill" : current,
    )
  }, [])

  useEffect(() => {
    if (phase !== "opening" && phase !== "closing") return
    clearTimeout(safetyTimerRef.current)
    safetyTimerRef.current = setTimeout(advancePhase, phaseDuration + 80)
    return () => clearTimeout(safetyTimerRef.current)
  }, [phase, phaseDuration, advancePhase])

  // Sidebar geometry (position + width + height) for the whole open span. The
  // sidebar content rides this too, so it's interactive throughout the open.
  const isSidebarShape = phase === "opening" || phase === "sidebar"

  return { phase, advancePhase, isSidebarShape }
}


/**
 * Build the per-property CSS `transition` for the morph so the two property
 * groups OVERLAP rather than running as a stalled two-step:
 * - opening (pill→sidebar): position+width lead (delay 0), height follows.
 * - closing (sidebar→pill): height leads (delay 0), position+width follow.
 * Same `lead` both ways, so the two directions are mirrors of each other.
 * Settled phases get `"none"`. `positionProps` is the comma-separated geometry
 * (desktop includes `top`; mobile is bottom-anchored so it doesn't).
 */
function morphTransition(phase: MorphPhase, dur: number, lead: number, positionProps: string): string {
  if (phase !== "opening" && phase !== "closing") return "none"
  const group = (props: string, delay: number) =>
    props
      .split(",")
      .map((p) => `${p.trim()} ${dur}ms ${MORPH_EASE} ${delay}ms`)
      .join(", ")
  return phase === "opening"
    ? `${group(positionProps, 0)}, ${group("height", lead)}`
    : `${group("height", 0)}, ${group(positionProps, lead)}`
}

/**
 * The pill's natural (content) width in px — measured, because `width: auto`
 * CANNOT be transitioned.
 *
 * `width` rides in the same transition group as `left`/`transform` so the pill
 * resizes WHILE it moves. With `auto` as the pill endpoint there is nothing to
 * interpolate from or to, so the width snapped on the morph's first frame: the
 * pill visibly shrank to its final size before it had moved anywhere, which
 * read as "resize, then move" instead of one motion. A px value at BOTH ends is
 * the whole fix.
 *
 * Measured off the element itself while it is still `auto`, in the
 * ResizeObserver's first callback (so no `setState` sits in an effect body).
 * Once a width is stored the observer disconnects — the element is then sized
 * by us, so there is nothing left to measure. It is released back to `auto` for
 * a frame and re-measured whenever `revision` (the tab set) changes.
 *
 * `canMeasure` must be false unless the element is currently in PILL shape,
 * otherwise the sidebar's width gets stored as the pill's.
 */
function usePillWidth(
  ref: React.RefObject<HTMLElement | null>,
  revision: string,
  canMeasure: boolean,
): number | null {
  const [measured, setMeasured] = useState<{ revision: string; width: number } | null>(null)
  const width = measured?.revision === revision ? measured.width : null

  useEffect(() => {
    const el = ref.current
    if (!el || width !== null || !canMeasure) return
    const ro = new ResizeObserver(() => {
      const w = el.getBoundingClientRect().width
      if (w > 0) setMeasured({ revision, width: Math.round(w) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref, revision, width, canMeasure])

  // A viewport change can change the natural width (the pill is shrink-to-fit
  // inside it), so drop the stored value and let the observer above take a
  // fresh one. Only while settled as a pill — dropping it mid-morph would
  // leave `auto` as an endpoint again, which is the very thing this avoids.
  useEffect(() => {
    if (!canMeasure) return
    const onResize = () => setMeasured(null)
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [canMeasure])

  return width
}

// ─── Desktop: top pill ↔ sidebar ─────────────────────────────

function DesktopPillMorph({
  tabs,
  pathname,
  sidebarOpen,
  onToggleSidebar,
  prefersReducedMotion,
}: {
  tabs: readonly NavTab[]
  pathname: string
  sidebarOpen: boolean
  onToggleSidebar: () => void
  prefersReducedMotion: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const DUR = prefersReducedMotion ? 0 : MORPH_DUR
  const LEAD = prefersReducedMotion ? 0 : MORPH_LEAD
  const TOTAL = DUR + LEAD

  const { phase, advancePhase, isSidebarShape } = useMorphPhase(sidebarOpen, TOTAL)

  // Settle the phase the instant the morph visually finishes — i.e. when the
  // LAST (delayed) property's transition ends — so the content becomes
  // interactive immediately rather than ~80ms later via the fallback timer
  // (that gap dropped sidebar taps). Keyed to the delayed property so the
  // delayed group is never cut short.
  const handleTransitionEnd = useCallback(
    (e: React.TransitionEvent) => {
      if (e.target !== ref.current) return
      const last = phase === "opening" ? "height" : phase === "closing" ? "transform" : null
      if (last && e.propertyName === last) advancePhase()
    },
    [phase, advancePhase],
  )

  // A px endpoint for the pill so `width` actually interpolates alongside
  // `left`/`transform` instead of snapping (see usePillWidth).
  const pillWidth = usePillWidth(ref, tabs.join(","), phase === "pill")

  // The header's title regions keep clear of the pill while it sits in their
  // row, so they need its width (`.header-regions` in globals.css).
  useEffect(() => {
    if (pillWidth != null) document.documentElement.style.setProperty("--nav-pill-w", `${pillWidth}px`)
  }, [pillWidth])

  const transition = morphTransition(phase, DUR, LEAD, "top, left, transform, width")
  // Reveal the sidebar list in lock-step with the growing/shrinking HEIGHT
  // (drawer clip), not on its own opacity timeline — otherwise the list fades
  // while the panel is still resizing and you see two separate motions. Height
  // is delayed by LEAD on open, leads (delay 0) on close.
  const heightDelay = phase === "opening" ? LEAD : 0
  const contentTransition =
    phase === "opening" || phase === "closing"
      ? `opacity ${DUR}ms ease ${heightDelay}ms`
      : "opacity 200ms ease"

  const style: React.CSSProperties = {
    top: isSidebarShape
      ? `calc(${SIDEBAR_MARGIN}px + var(--top-inset, env(safe-area-inset-top, 0px)) + var(--install-banner-height, 0px))`
      : `calc(${PILL_TOP}px + var(--top-inset, env(safe-area-inset-top, 0px)) + var(--install-banner-height, 0px))`,
    left: isSidebarShape ? SIDEBAR_MARGIN : "50%",
    transform: isSidebarShape ? "translateX(0)" : "translateX(-50%)",
    width: isSidebarShape ? SIDEBAR_INNER_WIDTH : (pillWidth ?? "auto"),
    height: isSidebarShape ? EXPANDED_HEIGHT : PILL_HEIGHT,
    transition,
  }

  return (
    <div
      ref={ref}
      className="fixed z-[100]"
      style={style}
      onTransitionEnd={handleTransitionEnd}
    >
        <Surface
          cornerRadius={isSidebarShape ? 20 : 22}
          className="h-full"
          contentClassName="h-full !overflow-hidden !flex !flex-col"
        >
          {/* Pill bar — always visible */}
          <div
            className={cn("flex-shrink-0", phase !== "pill" && "nav-stowed")}
            style={{
              // Only show the (horizontal) pill content once fully settled as a
              // pill — mid-morph the container is the wrong shape so the tabs look
              // squished. Collapsed to 0 height + non-interactive otherwise.
              opacity: phase === "pill" ? 1 : 0,
              height: phase === "pill" ? PILL_HEIGHT : 0,
              transition: "opacity 0.2s ease",
            }}
          >
            <PillBarContent
              tabs={tabs}
              pathname={pathname}
              mode="desktop"
              onToggleSidebar={onToggleSidebar}
            />
          </div>

          {/* Sidebar header + nav — visible when expanded */}
          <div
            className={cn("flex flex-col flex-1 min-h-0", !isSidebarShape && "nav-stowed")}
            style={{
              // The vertical sidebar list isn't "squished" mid-morph (it's just
              // clipped by the growing height, like a drawer), so keep it visible
              // AND interactive for the whole open span. Gating it on the settled
              // phase left a brief dead window that dropped sidebar taps. Its
              // opacity is timed to the height so reveal + growth are one motion.
              opacity: isSidebarShape ? 1 : 0,
              transition: contentTransition,
            }}
          >
            {/* The nav fills the panel and the header floats over it, so the
                list scrolls UNDER the toggle and sync icons rather than
                stopping short of them. The icons stay hit-testable; the strip
                between them does not swallow scrolls (pointer-events-none on
                the bar, re-enabled on the controls). */}
            <div className="relative flex-1 min-h-0">
              <SidebarNav
                pathname={pathname}
                className="h-full"
                topInset={SIDEBAR_HEADER_HEIGHT}
              />
              <SidebarTopStrip onToggle={onToggleSidebar} />
            </div>
          </div>
        </Surface>
    </div>
  )
}

// ─── Mobile: bottom pill ↔ sidebar ───────────────────────────

function MobilePillMorph({
  tabs,
  pathname,
  prefersReducedMotion,
}: {
  tabs: readonly NavTab[]
  pathname: string
  prefersReducedMotion: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const router = useRouter()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const openSidebar = useCallback(() => setSidebarOpen(true), [])
  // The header's drawer button asks for it (`openOverlaySidebar`).
  useEffect(() => onOpenOverlaySidebar(openSidebar), [openSidebar])
  const DUR = prefersReducedMotion ? 0 : MORPH_DUR
  const LEAD = prefersReducedMotion ? 0 : MORPH_LEAD
  const TOTAL = DUR + LEAD

  const { phase, advancePhase, isSidebarShape } = useMorphPhase(sidebarOpen, TOTAL)

  /**
   * The system BACK gesture closes the sidebar instead of navigating out from
   * under it. On Android that swipe is a history back, and with nothing of ours
   * on the stack it took the router to the previous page while the sidebar
   * stayed open over the top of it.
   *
   * Every other close goes through `dismissSidebar` too, so there is one path.
   */
  const dismissSidebar = useBackDismiss(sidebarOpen, () => setSidebarOpen(false))

  // The shell's header steps out of the way while this is up (see
  // `setOverlaySidebarOpen`); cleared on unmount, when the desktop pill
  // takes over at 1120px.
  useEffect(() => {
    setOverlaySidebarOpen(sidebarOpen)
    return () => setOverlaySidebarOpen(false)
  }, [sidebarOpen])

  /**
   * A tap on a nav item has to release the marker BEFORE it navigates.
   *
   * This is the hazard `useBackDismiss` is built around, and the sidebar is the
   * worst case for it: the items are `<Link>`s, so left alone they push the new
   * route on top of our marker and the marker is then a duplicate entry for the
   * page you just left — one back press that visibly does nothing. Popping it
   * afterwards is no better, because `back()` is queued and would undo the
   * navigation instead.
   *
   * So the click is intercepted once, here, rather than in each item: cancel
   * the Link's own navigation and hand the push to `dismiss` as its follow-up,
   * which runs it after the marker is provably gone.
   */
  const onSidebarNavCapture = useCallback(
    (e: React.MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("[data-nav-link]")
      const href = link?.getAttribute("href")
      if (!href) return
      // Let the browser handle anything that isn't a plain left-click open.
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      dismissSidebar(() => router.push(href, { scroll: false }))
    },
    [dismissSidebar, router],
  )

  // Close on route change — a navigation from anywhere else (a deep link, the
  // bottom pill) should not leave the panel up.
  useEffect(() => {
    setSidebarOpen(false)
  }, [pathname])

  // Escape is the keyboard half of the back gesture (an iPad or a Chromebook
  // with a keyboard). Without it the overlay could only be closed by pointer.
  useEffect(() => {
    if (!sidebarOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) dismissSidebar()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [sidebarOpen, dismissSidebar])

  // Settle the phase the instant the morph visually finishes (see desktop), so
  // the sidebar content becomes interactive immediately instead of ~80ms later.
  const handleTransitionEnd = useCallback(
    (e: React.TransitionEvent) => {
      if (e.target !== ref.current) return
      const last = phase === "opening" ? "height" : phase === "closing" ? "transform" : null
      if (last && e.propertyName === last) advancePhase()
    },
    [phase, advancePhase],
  )

  // Mobile morph — always bottom-anchored. pill: bottom-centre, measured pill
  // width, pill height. opening/closing: height and position+width morph in a sequenced
  // overlap (bottom-anchored, so it grows upward). On CLOSE the height collapses
  // almost fully (LEAD) before position+width move into the pill. sidebar:
  // full height, bottom-left. In the pill state only `transform` animates.
  const transition =
    phase === "pill"
      ? `transform ${prefersReducedMotion ? 0 : PANEL_MS}ms ${PANEL_EASE_CSS}`
      : morphTransition(phase, DUR, LEAD, "left, transform, width")
  // Sidebar content reveal timed to the height (drawer), so growth + reveal are
  // one motion instead of the list fading while the panel is still expanding.
  const heightDelay = phase === "opening" ? LEAD : 0
  const contentTransition =
    phase === "opening" || phase === "closing"
      ? `opacity ${DUR}ms ease ${heightDelay}ms`
      : "opacity 200ms ease"

  const style: React.CSSProperties = {
    position: "fixed" as const,
    bottom: NAV_BOTTOM_OFFSET,
    left: isSidebarShape ? SIDEBAR_MARGIN : "50%",
    transform: isSidebarShape
      ? "translateX(0)"
      // NEVER hidden. It used to slide away on scroll, which meant the primary
      // navigation of the app was missing exactly when you had been reading for
      // a while and wanted to go somewhere else — and it came back on a scroll
      // UP, so getting it required a gesture that also moved the content.
      : "translateX(-50%)",
    // The bottom bar spans the screen the way a flight card does — the
    // viewport less the panel gutter either side — so it is the same SHARE of
    // the screen on every phone, its tabs spread evenly across it, up to 25rem
    // (an iPad in portrait keeps a bar, not a slab). It used to shrink to its
    // content (330px everywhere), which is a different proportion of every
    // screen: most of a 375px window, less of a 412px one.
    // A `calc()` is a length CSS can interpolate against the sidebar's px
    // width, so the morph still moves width with position — only `auto` could
    // not (see usePillWidth, which the desktop pill still needs).
    width: isSidebarShape ? SIDEBAR_INNER_WIDTH : MOBILE_PILL_WIDTH,
    height: isSidebarShape ? EXPANDED_HEIGHT : MOBILE_PILL_HEIGHT,
    transition,
  }

  return (
    <>
      {/* Backdrop — a flat scrim with a darker ramp against the sidebar's edge,
          in ONE element (see SIDEBAR_BACKDROP_RAMP). It rides the MORPH's own
          clock, so the veil arrives with the panel: it is a gradient, so
          fading it is a composited opacity and there is no reason to settle it
          early the way the old blur stack had to. */}
      <div
        className={cn("fixed inset-0 z-[58]", MODAL_SCRIM)}
        style={{
          backgroundImage: SIDEBAR_BACKDROP_RAMP,
          opacity: sidebarOpen ? 1 : 0,
          pointerEvents: sidebarOpen ? "auto" : "none",
          transition: `opacity ${TOTAL}ms ${MORPH_EASE}`,
        }}
        onClick={() => dismissSidebar()}
      />

      <div
        ref={ref}
        className="z-[100]"
        style={style}
        onTransitionEnd={handleTransitionEnd}
      >
        <Surface
          cornerRadius={isSidebarShape ? 20 : MOBILE_PILL_RADIUS}
          className="h-full"
          contentClassName="h-full !overflow-hidden !flex !flex-col"
        >
          {/* Pill bar — visible when collapsed */}
          <div
            className={cn("flex-shrink-0", phase !== "pill" && "nav-stowed")}
            style={{
              // Only show the (horizontal) pill content once fully settled as a
              // pill — mid-morph the container is the wrong shape so the tabs look
              // squished. Collapsed to 0 height + non-interactive otherwise.
              opacity: phase === "pill" ? 1 : 0,
              height: phase === "pill" ? MOBILE_PILL_HEIGHT : 0,
              transition: "opacity 0.2s ease",
            }}
          >
            <PillBarContent
              tabs={tabs}
              pathname={pathname}
              mode="mobile"
              onToggleSidebar={openSidebar}
            />
          </div>

          {/* Sidebar header + nav — visible when expanded */}
          <div
            className={cn("flex flex-col flex-1 min-h-0", !isSidebarShape && "nav-stowed")}
            style={{
              // The vertical sidebar list isn't "squished" mid-morph (it's just
              // clipped by the growing height, like a drawer), so keep it visible
              // AND interactive for the whole open span. Gating it on the settled
              // phase left a brief dead window that dropped sidebar taps. Its
              // opacity is timed to the height so reveal + growth are one motion.
              opacity: isSidebarShape ? 1 : 0,
              transition: contentTransition,
            }}
          >
            {/* Same arrangement as the desktop sidebar: the nav fills the
                panel and the toggle + sync strip FLOATS over it, so the list
                scrolls under the icons rather than starting below them. This
                branch used to lay the strip out as an ordinary row, which is
                why the scroll-under only ever worked on desktop — on a phone
                the list simply stopped at the icons. */}
            <div className="relative flex-1 min-h-0" onClickCapture={onSidebarNavCapture}>
              <SidebarNav
                pathname={pathname}
                className="h-full"
                topInset={SIDEBAR_HEADER_HEIGHT}
              />
              <SidebarTopStrip onToggle={() => dismissSidebar()} />
            </div>
          </div>
        </Surface>
      </div>
    </>
  )
}

// ─── Tablet: the sidebar, and no tab bar ─────────────────────

/**
 * The nav from 720px (the owner, Dec 2026, on an iPad: "it should have its
 * own proper drawer instead of an overlay. on the ipad there is no need for
 * any nav pill", and a video of the Claude app at each width): the sidebar
 * alone — no tab bar at the foot, no pill to morph out of. It sits BESIDE
 * the page: open, it pushes the panels across (`usePushedBy` → the shell's
 * spacer and `usePushShift`, on the same clock as this slide), and it stays
 * open while the pilot moves between pages, remembered across launches
 * (`useSidebar`). Too narrow for both panels beside it (below 920) the main
 * panel takes what is left (the shell's `oneBesideSidebar`). The header's
 * drawer button toggles it (`openOverlaySidebar`), and so does the toggle at
 * its own top. It slides in from the left on a transform; closed it is
 * hidden and inert.
 */
function TabletSidebar({ pathname, prefersReducedMotion }: { pathname: string; prefersReducedMotion: boolean }) {
  const { isOpen: open, toggle } = useSidebar()
  useEffect(() => onOpenOverlaySidebar(toggle), [toggle])
  // It moves with the content it pushes, on the same clock (`slide`): as a CSS
  // transition beside the content's animation it set off frames later, and the
  // content ran ahead of it — over the closing sidebar, away from the opening
  // one (the owner's iPad, 28 Dec 2026).
  const panelRef = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(open)
  const sliding = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    if (wasOpen.current === open) return
    wasOpen.current = open
    const el = panelRef.current
    if (!el || prefersReducedMotion || typeof el.animate !== "function") return
    const away = -(SIDEBAR_INNER_WIDTH + SIDEBAR_MARGIN * 2)
    // From where it is DRAWN, one already on its way included.
    let from = open ? away : 0
    if (sliding.current?.playState === "running" || sliding.current?.playState === "paused") {
      from = new DOMMatrixReadOnly(getComputedStyle(el).transform).m41
    }
    sliding.current?.cancel()
    sliding.current = slide(
      el,
      [
        { transform: `translateX(${from}px)`, visibility: "visible" },
        { transform: `translateX(${open ? 0 : away}px)`, visibility: open ? "visible" : "hidden" },
      ],
      { duration: PUSH_MS, easing: PUSH_EASE },
    )
  }, [open, prefersReducedMotion])
  return (
    <div
      ref={panelRef}
      className="fixed z-[100]"
      inert={!open}
      aria-hidden={!open || undefined}
      style={{
        top: `calc(${SIDEBAR_MARGIN}px + var(--top-inset, env(safe-area-inset-top, 0px)) + var(--install-banner-height, 0px))`,
        left: SIDEBAR_MARGIN,
        width: SIDEBAR_INNER_WIDTH,
        height: EXPANDED_HEIGHT,
        transform: open ? "none" : `translateX(calc(-100% - ${SIDEBAR_MARGIN * 2}px))`,
        visibility: open ? "visible" : "hidden",
      }}
    >
      <Surface cornerRadius={20} className="h-full" contentClassName="h-full !overflow-hidden !flex !flex-col">
        {/* The nav fills the panel and the top strip floats over it, as in
            the phone's sidebar: the list scrolls under the sync state and the
            toggle. */}
        <div className="relative flex-1 min-h-0">
          <SidebarNav pathname={pathname} className="h-full" topInset={SIDEBAR_HEADER_HEIGHT} />
          <SidebarTopStrip onToggle={toggle} />
        </div>
      </Surface>
    </div>
  )
}
