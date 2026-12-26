"use client"

import { useLayoutEffect, useRef } from "react"
import { usePathname } from "next/navigation"
import { DETAIL_TITLE_KEY, useHeaderTitle, type HeaderTitleEntry } from "@/lib/layout/header-title"
import { subscribePageTransition } from "@/lib/layout/page-transition"
import { subscribeTitleDock, titleDockHeld } from "@/lib/layout/header-chrome"
import { animateScrollTop } from "@/lib/motion"

/** The size the title lands at in the bar. */
const BAR_TITLE_PX = 17
/** A scroll that has been still this long, with no finger on the panel, has
 *  come to rest — and only then does a title left between the page and the
 *  bar settle into one of them. */
const SETTLE_IDLE_MS = 140
/** The settle's length: the Claude app's ran ~500ms, decelerating. */
const SETTLE_MS = 420

interface FlyGeometry {
  /** The large title's text box, top-left, relative to the bar row at scroll 0. */
  x0: number
  y0: number
  /** Where it lands: the start of the bar's title cell, and the landed line
   *  box's top (centred on the bar). */
  toX: number
  y1: number
  lineHeight: number
  /** The bar row's height — the line the header area ends at. */
  rowH: number
  /** Scale at the bar, and the scroll at which the title has reached it. */
  scale: number
  distance: number
}

/** The dock this much further than the title's own rise: there is a line of text under it. */
const LINE_UNDER_PX = 12

/** How far the title has gone ACROSS at progress `p`: quick at first, easing
 *  in — while it goes UP with the scroll, evenly. */
const across = (p: number) => 1 - (1 - p) ** 3
/** How far it has SHRUNK: behind the move across. */
const shrunk = (p: number) => 1 - (1 - p) ** 2

/**
 * The title's top-left corner, and its scale, at progress `p` (0 the page,
 * 1 the bar) — measured off the Claude app, frame by frame (Dec 2026):
 *
 * - UP: evenly with the scroll. The title stays with the page it heads, and
 *   reaches the bar as the sheet under it reaches the band.
 * - ACROSS: on an ease-out cubic of the same progress, so most of the move to
 *   the right happens early (a fifth of the way across by 7% of the scroll,
 *   nine tenths by half of it).
 * - SMALLER: on an ease-out square, later than the move (a quarter by 12%,
 *   three quarters by half) — read off 770 frames of the owner's recording
 *   at 120 a second (27 Dec 2026). On the cubic it shrank before it moved.
 *
 * The two together draw the curve: out to the right first, then up into the
 * bar beside the leading button. It replaced an arc round the button's
 * centre, which moved the title evenly along a circle — not what the
 * reference does.
 */
function pathAt(g: FlyGeometry, p: number): { x: number; y: number; s: number } {
  // A line under the title ("Last flown …") makes the dock further than the
  // title has to rise: spread over all of it, the title lagged its page and
  // that line ran up into it. It keeps to the page and is in the bar first.
  const rise = g.y0 - g.y1
  const up = g.distance - rise > LINE_UNDER_PX && rise > 0 ? Math.min(1, (p * g.distance) / rise) : p
  return {
    x: g.x0 + (g.toX - g.x0) * across(p),
    y: g.y0 + (g.y1 - g.y0) * up,
    s: 1 + (g.scale - 1) * shrunk(p),
  }
}

/** The copy's transform at `p`, from where it is laid out (`toX`, `y1`). */
function transformAt(g: FlyGeometry, p: number): string {
  const at = pathAt(g, p)
  return `translate(${(at.x - g.toX).toFixed(3)}px, ${(at.y - g.y1).toFixed(3)}px) scale(${at.s.toFixed(5)})`
}

/** The path as keyframes: straight between them, this many is a curve. */
const PATH_STEPS = 32

/**
 * The flight tied to the SCROLL itself (a scroll timeline: iOS 26, Chrome
 * 115), so the browser moves the title in the frame it moves the page. Written
 * from scroll events it was a frame or more behind the sheet under it, on a
 * screen drawing 120 a second (the owner, 27 Dec 2026: the Claude app is "a
 * lot smoother"). Null where it cannot be: the scroll listener draws it then.
 */
function flyOnScroll(el: HTMLElement, scroller: HTMLElement, g: FlyGeometry): Animation | null {
  const Timeline = (window as unknown as { ScrollTimeline?: new (o: { source: Element; axis: "block" }) => AnimationTimeline }).ScrollTimeline
  if (!Timeline || g.distance <= 0) return null
  try {
    return el.animate(
      Array.from({ length: PATH_STEPS + 1 }, (_, i) => ({ transform: transformAt(g, i / PATH_STEPS) })),
      { timeline: new Timeline({ source: scroller, axis: "block" }), rangeStart: "0px", rangeEnd: `${g.distance}px`, fill: "both", easing: "linear" } as KeyframeAnimationOptions,
    )
  } catch {
    return null
  }
}

/** More than half the title in the header area: its middle above the bar's
 *  foot (the owner, Dec 2026). Below that, a title at rest goes back. */
function overHalfIn(g: FlyGeometry, p: number): boolean {
  const at = pathAt(g, p)
  return at.y + (g.lineHeight * at.s) / 2 < g.rowH
}

/**
 * The header's title cell — the middle cell of a `.header-bar-grid`.
 *
 * A panel's large title FOLLOWS THE SCROLL into the bar (the owner, Dec
 * 2026): a copy laid over the panel's own heading (which goes transparent,
 * so a screen reader still reads it) travels, as the panel scrolls, up with
 * the page and across on an ease-out (`pathAt`) — shrinking to
 * `BAR_TITLE_PX`, to the start of the bar's title cell. Nothing snaps while a
 * finger is on the panel. Only once the scroll has come to REST (the finger
 * lifted and the momentum spent, `SETTLE_IDLE_MS`) does a title left part of
 * the way settle: with MORE THAN HALF of it in the header area into the bar,
 * otherwise back into the page (`overHalfIn`) — by scrolling the panel there
 * (`SETTLE_MS`), so the title rides the same path. The copy is in the
 * header's layer, so it passes OVER the bar rather than under it — and under
 * the search field, which grows over it.
 *
 * The flight runs on the scroll (`flyOnScroll`); the panel's passive scroll
 * listener only changes what is SHOWN at its two ends — the heading, the copy
 * in flight, the title set in the bar. Nothing re-renders. The geometry is read from LAYOUT
 * offsets (`offsetTop`/`offsetLeft`, which ignore transforms), in a
 * ResizeObserver callback and when a route transition starts — so a page
 * sliding in under a transition is measured where it will rest. While the
 * header search is open the title is put in the bar (the panel is scrolled
 * past it), and brought back when the search closes.
 *
 * A "fade" entry (the flight form's route row) keeps the old behaviour: a
 * small copy centred in the cell, fading in once the row has scrolled away.
 * `aria-hidden` either way. Tapping the cell scrolls the panel to the top.
 */
export function HeaderTitle({ slot, onClick }: { slot: "main" | "detail"; onClick: () => void }) {
  const pathname = usePathname()
  const entry = useHeaderTitle(slot === "main" ? pathname : DETAIL_TITLE_KEY)
  const fly = entry?.mode === "fly" && entry.titleEl && entry.scroller ? entry : null
  const fadeShown = entry?.mode === "fade" && entry.collapsed
  const cellRef = useRef<HTMLDivElement>(null)
  const flyRef = useRef<HTMLSpanElement>(null)

  useFlyingTitle(fly, cellRef, flyRef, slot === "main")

  return (
    <div
      ref={cellRef}
      aria-hidden
      data-header-title
      data-title-slot={slot}
      data-fly={fly ? "" : undefined}
      className="flex h-full min-w-0 cursor-pointer items-center justify-center px-3"
      onClick={onClick}
    >
      {fly ? (
        <span
          // A new span per title, so a page's title never shows for a frame
          // where the last one stood.
          key={`${slot === "main" ? pathname : ""}|${fly.title}`}
          ref={flyRef}
          // Above the leading button: in flight it passes over it, never under.
          className="pointer-events-none absolute left-0 top-0 z-[2]"
          style={{ opacity: 0 }}
        >
          <span data-title-fly className="block origin-top-left truncate whitespace-nowrap">{fly.title}</span>
          <span data-title-bar className="absolute left-0 top-0 block truncate whitespace-nowrap" />
        </span>
      ) : (
        <span
          className="truncate text-[15px] font-semibold leading-tight transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none"
          style={{ opacity: fadeShown ? 1 : 0, transform: fadeShown ? "none" : "translateY(6px)" }}
        >
          {entry?.title ?? ""}
        </span>
      )}
    </div>
  )
}

/** Layout position (transforms ignored) of an element relative to an ancestor. */
function offsetIn(el: HTMLElement, ancestor: HTMLElement): { left: number; top: number } {
  const chain = (node: HTMLElement) => {
    let left = 0
    let top = 0
    let n: HTMLElement | null = node
    while (n) {
      left += n.offsetLeft
      top += n.offsetTop
      n = n.offsetParent as HTMLElement | null
    }
    return { left, top }
  }
  const a = chain(el)
  const b = chain(ancestor)
  return { left: a.left - b.left, top: a.top - b.top }
}

function useFlyingTitle(
  fly: HeaderTitleEntry | null,
  cellRef: React.RefObject<HTMLDivElement | null>,
  flyRef: React.RefObject<HTMLSpanElement | null>,
  isMain: boolean,
) {
  const titleEl = fly?.titleEl ?? null
  const scroller = fly?.scroller ?? null
  const title = fly?.title ?? ""

  useLayoutEffect(() => {
    const outer = flyRef.current
    const inner = outer?.firstElementChild as HTMLElement | null
    const bar = outer?.lastElementChild as HTMLElement | null
    const cell = cellRef.current
    if (!titleEl || !scroller || !outer || !inner || !bar || !cell) return
    bar.textContent = title

    let geo: FlyGeometry | null = null
    /** The last progress drawn (-1: nothing yet). */
    let drawn = -1
    let retry = 0
    let tries = 0
    let touching = false
    let idle = 0
    /** A scroll this hook is driving (a settle, the search), and its stop. */
    let stopScroll: () => void = () => {}
    /** The scroll the panel was at when the search put the title in the bar. */
    let beforeSearch: number | null = null

    // While the title still stands over the sheet the docked edge's
    // hairline is not drawn (`.sheet-corners` in globals.css).
    const openAttr = isMain ? "data-title-open-main" : "data-title-open-detail"
    let open: boolean | null = null
    const setOpen = (next: boolean) => {
      if (next === open) return
      open = next
      if (next) document.documentElement.setAttribute(openAttr, "")
      else document.documentElement.removeAttribute(openAttr)
    }

    // Docked, the sheet's top hairline is not drawn (globals.css,
    // `[data-sheet-docked]`): it would sit along the foot of the band.
    let docked = false
    const setDocked = (next: boolean) => {
      if (next === docked) return
      docked = next
      scroller.toggleAttribute("data-sheet-docked", next)
    }

    // At REST in the bar the title is a line of its own SET at 17px (`bar`),
    // nothing scaled. Scaled down from the large title's 28.8px it was a
    // bitmap of the big text shrunk, which WebKit leaves soft: on the iPad the
    // docked title read as blurred, as if doubled (the owner's video, Dec
    // 2026). In flight it is the large type, scaled (`inner`).
    let landed: boolean | null = null
    const setLanded = (next: boolean) => {
      if (next === landed) return
      landed = next
      inner.style.visibility = next ? "hidden" : ""
      bar.style.visibility = next ? "" : "hidden"
    }
    let flight: Animation | null = null

    const showInPage = () => {
      setDocked(false)
      drawn = 0
      outer.style.opacity = "0"
      titleEl.style.opacity = ""
      if (geo) setOpen(true)
    }
    const progress = (g: FlyGeometry) =>
      g.distance <= 0 ? 1 : Math.min(1, Math.max(0, scroller.scrollTop / g.distance))

    /** The copy where the scroll puts it: on the path, or the heading itself. */
    const draw = () => {
      const g = geo
      if (!g) return
      const p = progress(g)
      if (Math.abs(p - drawn) < 0.0005) return
      if (p <= 0) {
        showInPage()
        return
      }
      drawn = p
      setOpen(p < 0.999)
      setDocked(p >= 0.999)
      setLanded(p >= 0.999)
      if (!flight) inner.style.transform = transformAt(g, p)
      outer.style.opacity = "1"
      titleEl.style.opacity = "0"
    }

    /** At rest part of the way: into the bar with more than half of it in the
     *  header area, else back into the page. */
    const settle = () => {
      const g = geo
      if (!g || touching || titleDockHeld()) return
      const p = progress(g)
      // A copy taken of the header (a route's transition) carries styles, not
      // animations: at rest they say the same.
      if (flight) inner.style.transform = transformAt(g, p)
      if (p <= 0.002 || p >= 0.998) return
      stopScroll()
      stopScroll = animateScrollTop(scroller, overHalfIn(g, p) ? g.distance : 0, SETTLE_MS)
    }
    const armSettle = () => {
      clearTimeout(idle)
      idle = window.setTimeout(settle, SETTLE_IDLE_MS)
    }
    const onScroll = () => {
      draw()
      if (!touching) armSettle()
    }
    const onTouchStart = () => {
      touching = true
      clearTimeout(idle)
    }
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length > 0) return
      touching = false
      armSettle()
    }

    const measure = () => {
      cancelAnimationFrame(retry)
      // While the search is open the title is in the bar under the field, and
      // the bar's cell has closed up for it: the place it was measured to is
      // the one it keeps until the search closes.
      if (geo && titleDockHeld()) return
      const row = outer.offsetParent as HTMLElement | null
      if (!row || !titleEl.isConnected || titleEl.offsetWidth === 0 || titleEl.offsetHeight === 0) {
        geo = null
        setOpen(false)
        showInPage()
        if (tries++ < 30) retry = requestAnimationFrame(measure)
        return
      }
      tries = 0
      ro.observe(row)
      const cs = getComputedStyle(titleEl)
      const cc = getComputedStyle(cell)
      const pl = parseFloat(cs.paddingLeft) || 0
      const pt = parseFloat(cs.paddingTop) || 0
      const fontSize = parseFloat(cs.fontSize) || BAR_TITLE_PX
      const lineHeight = parseFloat(cs.lineHeight) || fontSize * 1.25
      const spacing = parseFloat(cs.letterSpacing)
      const t = offsetIn(titleEl, row)
      const c = offsetIn(cell, row)
      const scale = Math.min(1, BAR_TITLE_PX / fontSize)
      const toX = c.left + (parseFloat(cc.paddingLeft) || 0)
      const toWidth = Math.max(0, cell.offsetWidth - (parseFloat(cc.paddingLeft) || 0) - (parseFloat(cc.paddingRight) || 0))
      const rowH = row.offsetHeight
      // `offsetTop` is layout: the heading's place at scroll 0.
      const y0 = t.top + pt
      const y1 = rowH / 2 - (lineHeight * scale) / 2
      // The scroll at which the sheet under the title meets the band — the
      // title has reached the bar as the page closes up under it. Without a
      // sheet, the distance the title rises.
      // Read off the boxes, not `offsetTop`: offsets are whole pixels and
      // the title's line box is not (1.8rem × 1.2), so the sheet docked half
      // a pixel off the band's foot and its edge stepped as the mouth's took
      // over (the edge is always drawn — globals.css `.sheet-corners::after`).
      const sheet = scroller.querySelector<HTMLElement>(".page-sheet")
      const distance = sheet
        ? sheet.getBoundingClientRect().top - row.getBoundingClientRect().bottom + scroller.scrollTop
        : y0 - y1
      geo = {
        x0: t.left + pl,
        y0,
        toX,
        y1,
        lineHeight,
        rowH,
        scale,
        distance: Math.max(0, distance),
      }
      // The same title in both types: the page's, and the bar's.
      for (const [el, k] of [[inner, 1], [bar, scale]] as const) {
        el.style.fontWeight = cs.fontWeight
        el.style.fontSize = `${fontSize * k}px`
        el.style.lineHeight = `${lineHeight * k}px`
        el.style.letterSpacing = Number.isFinite(spacing) ? `${spacing * k}px` : ""
        el.style.maxWidth = `${(toWidth / scale) * k}px`
      }
      flight?.cancel()
      inner.style.transform = transformAt(geo, progress(geo))
      flight = flyOnScroll(inner, scroller, geo)
      outer.style.left = `${toX}px`
      outer.style.top = `${y1}px`
      outer.style.transform = "none"
      drawn = -1
      draw()
    }

    /** The header search puts the title in the bar while it is open — the
     *  panel scrolled past it on the field's own clock, so the title rises
     *  into the bar under the field as it grows — and back when it closes. */
    const onSearch = () => {
      const g = geo
      const active = !!titleDockHeld()
      if (!g) return
      if (active && beforeSearch === null) {
        beforeSearch = scroller.scrollTop
        clearTimeout(idle)
        stopScroll()
        if (scroller.scrollTop < g.distance) stopScroll = animateScrollTop(scroller, g.distance)
      } else if (!active && beforeSearch !== null) {
        const back = beforeSearch
        beforeSearch = null
        // Only if the reader has not scrolled since.
        if (back < g.distance && Math.abs(scroller.scrollTop - g.distance) < 4) {
          stopScroll()
          stopScroll = animateScrollTop(scroller, back)
        }
      }
    }

    // ROOM TO DOCK, and no more (the owner, Dec 2026: the title must always
    // be able to scroll into the header, but a sheet whose content fits must
    // not scroll with "free play" past that). The title's container
    // (`data-title-room`) is given a min-height of the panel plus exactly
    // the scroll at which the title docks: content that fits scrolls that far
    // and stops; longer content is unaffected. It was a fixed
    // `100% + 4rem`, ~14px more than the dock, so a short page kept moving
    // once its title was in the bar.
    const room = titleEl.closest<HTMLElement>("[data-title-room]")
    let roomPx = -1
    const fitRoom = () => {
      const g = geo
      if (!room || !g) return
      const next = Math.ceil(scroller.clientHeight + g.distance)
      if (next === roomPx) return
      roomPx = next
      room.style.minHeight = `${next}px`
    }
    const roomRo = new ResizeObserver(fitRoom)
    roomRo.observe(scroller)

    const ro = new ResizeObserver(() => {
      measure()
      fitRoom()
    })
    ro.observe(titleEl)
    ro.observe(cell)
    scroller.addEventListener("scroll", onScroll, { passive: true })
    scroller.addEventListener("touchstart", onTouchStart, { passive: true })
    scroller.addEventListener("touchend", onTouchEnd, { passive: true })
    scroller.addEventListener("touchcancel", onTouchEnd, { passive: true })
    const unsubscribeRoute = isMain ? subscribePageTransition(measure) : () => {}
    const unsubscribeSearch = isMain ? subscribeTitleDock(onSearch) : () => {}
    return () => {
      unsubscribeRoute()
      unsubscribeSearch()
      ro.disconnect()
      roomRo.disconnect()
      if (room) room.style.minHeight = ""
      cancelAnimationFrame(retry)
      clearTimeout(idle)
      stopScroll()
      flight?.cancel()
      scroller.removeEventListener("scroll", onScroll)
      scroller.removeEventListener("touchstart", onTouchStart)
      scroller.removeEventListener("touchend", onTouchEnd)
      scroller.removeEventListener("touchcancel", onTouchEnd)
      showInPage()
      setOpen(false)
    }
  }, [titleEl, scroller, title, cellRef, flyRef, isMain])
}
