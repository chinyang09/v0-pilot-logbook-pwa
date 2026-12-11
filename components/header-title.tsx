"use client"

import { useLayoutEffect, useRef } from "react"
import { usePathname } from "next/navigation"
import { DETAIL_TITLE_KEY, useHeaderTitle, type HeaderTitleEntry } from "@/lib/layout/header-title"
import { subscribePageTransition } from "@/lib/layout/page-transition"
import { getHeaderSearch, subscribeHeaderSearch } from "@/lib/layout/header-chrome"

/** The size the title lands at in the bar. */
const BAR_TITLE_PX = 17
/** How far outside the leading button the title's path keeps: the arc is
 *  round the button's CENTRE, at least its radius and this much more. */
const ARC_PADDING = 14
/** A scroll that has been still this long, with no finger on the panel, has
 *  come to rest — and only then does a title left between the page and the
 *  bar settle into one of them. */
const SETTLE_IDLE_MS = 140

interface FlyGeometry {
  /** The large title's CENTRE (its text's middle, at mid-line), relative to
   *  the bar row, at scroll 0. */
  ax: number
  ay: number
  /** The title's text width at its own size (unscaled). */
  w: number
  /** Where it lands: the start of the bar's title cell, and its width. */
  toX: number
  toWidth: number
  /** The landed line box's top: centred on the bar. */
  baseTop: number
  lineHeight: number
  /** Scale at the bar, and the scroll at which the title has reached it. */
  scale: number
  distance: number
  /** The leading button's centre and the least radius round it; null where
   *  there is no leading button (the path is then straight). */
  arc: { cx: number; cy: number; rMin: number } | null
}

/**
 * Where the title's CENTRE is, and its scale, at progress `p` (0 the page,
 * 1 the bar).
 *
 * Both ends are the title's centre — in the page, and landed at the start of
 * the bar's title cell (`toX` + half its landed width). Measured round the
 * leading button's centre, the two lie at nearly the SAME distance from it
 * (~70px for a short title: down and to the right of the drawer, then level
 * with it to its right), so the path is a true CIRCULAR arc: the angle moves
 * evenly with the scroll and the radius barely changes. It was anchored on the
 * text's LEFT edge, which starts close to the button and lands far from it;
 * the radius then had to be held out by a curve that let go only at the end,
 * so the title hung and then hurried in near the bar (the owner's "stucked …
 * especially when it's close to threshold", Dec 2026).
 */
function pathAt(g: FlyGeometry, p: number): { x: number; y: number; s: number } {
  const s = 1 + (g.scale - 1) * p
  const ex = g.toX + (g.w * g.scale) / 2
  const ey = g.baseTop + g.lineHeight / 2
  if (!g.arc) return { x: g.ax + (ex - g.ax) * p, y: g.ay + (ey - g.ay) * p, s }
  const { cx, cy, rMin } = g.arc
  const t0 = Math.atan2(g.ay - cy, g.ax - cx)
  let t1 = Math.atan2(ey - cy, ex - cx)
  // The short way round (from below the button to its right).
  if (t1 - t0 > Math.PI) t1 -= 2 * Math.PI
  else if (t0 - t1 > Math.PI) t1 += 2 * Math.PI
  const r0 = Math.hypot(g.ax - cx, g.ay - cy)
  const r1 = Math.hypot(ex - cx, ey - cy)
  const r = Math.max(rMin, r0 + (r1 - r0) * p)
  const t = t0 + (t1 - t0) * p
  return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t), s }
}

/**
 * The header's title cell — the middle cell of a `.header-bar-grid`.
 *
 * A panel's large title FOLLOWS THE SCROLL into the bar (the owner, Dec
 * 2026): a copy laid over the panel's own heading (which goes transparent,
 * so a screen reader still reads it) travels, as the panel scrolls, along an
 * arc round the leading button's centre — its CENTRE on a circle bigger
 * than the button (`pathAt`) — shrinking to `BAR_TITLE_PX`, to the start of
 * the bar's title cell. Nothing
 * snaps while a finger is on the panel. Only once the scroll has come to REST
 * (the finger lifted and the momentum spent, `SETTLE_IDLE_MS`) does a title
 * left part of the way settle: under half way back into the page, past half
 * way into the bar — by scrolling the panel there, so the title rides the
 * same path. The copy is in the header's layer, so it passes OVER the bar
 * rather than under it.
 *
 * Per scroll event: one transform written, from a passive listener on the
 * panel's scroller. Nothing re-renders. The geometry is read from LAYOUT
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
          className="pointer-events-none absolute left-0 top-0 z-[2] will-change-transform"
          style={{ opacity: 0 }}
        >
          <span className="block origin-center truncate whitespace-nowrap">{fly.title}</span>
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
    const cell = cellRef.current
    if (!titleEl || !scroller || !outer || !inner || !cell) return

    let geo: FlyGeometry | null = null
    /** The last progress drawn (-1: nothing yet). */
    let drawn = -1
    let retry = 0
    let tries = 0
    let touching = false
    let idle = 0
    /** The scroll the panel was at when the search put the title in the bar. */
    let beforeSearch: number | null = null
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")

    const showInPage = () => {
      drawn = 0
      outer.style.opacity = "0"
      titleEl.style.opacity = ""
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
      const at = pathAt(g, p)
      // The anchor is the inner span's centre (its transform origin), laid
      // out at (toX + w / 2, the bar's mid-line).
      inner.style.transform = `translate(${at.x - (g.toX + g.w / 2)}px, ${at.y - (g.baseTop + g.lineHeight / 2)}px) scale(${at.s})`
      outer.style.opacity = "1"
      titleEl.style.opacity = "0"
    }

    /** At rest part of the way: into the page or the bar, whichever is nearer. */
    const settle = () => {
      const g = geo
      if (!g || touching) return
      const p = progress(g)
      if (p <= 0.002 || p >= 0.998) return
      scroller.scrollTo({ top: p < 0.5 ? 0 : g.distance, behavior: reduced.matches ? "auto" : "smooth" })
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
      const row = outer.offsetParent as HTMLElement | null
      if (!row || !titleEl.isConnected || titleEl.offsetWidth === 0 || titleEl.offsetHeight === 0) {
        geo = null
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
      inner.style.fontSize = cs.fontSize
      inner.style.fontWeight = cs.fontWeight
      inner.style.lineHeight = `${lineHeight}px`
      inner.style.letterSpacing = cs.letterSpacing
      const t = offsetIn(titleEl, row)
      const c = offsetIn(cell, row)
      const scale = Math.min(1, BAR_TITLE_PX / fontSize)
      const toX = c.left + (parseFloat(cc.paddingLeft) || 0)
      const toWidth = Math.max(0, cell.offsetWidth - (parseFloat(cc.paddingLeft) || 0) - (parseFloat(cc.paddingRight) || 0))
      const rowH = row.offsetHeight
      // `offsetTop` is layout: the heading's place at scroll 0.
      const y = t.top + pt
      const baseTop = rowH / 2 - lineHeight / 2
      // The leading button the path goes round: the drawer, a Back, the ←.
      const lead = cell.previousElementSibling as HTMLElement | null
      const btn = lead?.matches("[data-hc]") ? lead : lead?.querySelector<HTMLElement>("[data-hc]")
      let arc: FlyGeometry["arc"] = null
      if (btn && btn.offsetWidth > 0) {
        const b = offsetIn(btn, row)
        const radius = Math.max(btn.offsetWidth, btn.offsetHeight) / 2
        arc = { cx: b.left + btn.offsetWidth / 2, cy: b.top + btn.offsetHeight / 2, rMin: radius + ARC_PADDING }
      }
      inner.style.maxWidth = `${toWidth / scale}px`
      // Its text's width at its own size (the inner span is shrink-to-fit,
      // capped where the bar would cut it).
      const w = Math.min(inner.offsetWidth, titleEl.offsetWidth - pl)
      geo = {
        ax: t.left + pl + w / 2,
        ay: y + lineHeight / 2,
        w,
        toX,
        toWidth,
        baseTop,
        lineHeight,
        scale,
        distance: Math.max(0, y + lineHeight / 2 - rowH / 2),
        arc,
      }
      outer.style.left = `${toX}px`
      outer.style.top = `${baseTop}px`
      outer.style.transform = "none"
      drawn = -1
      draw()
    }

    /** The header search puts the title in the bar while it is open. */
    const onSearch = () => {
      const g = geo
      const active = !!getHeaderSearch()?.active
      if (!g) return
      if (active && beforeSearch === null) {
        beforeSearch = scroller.scrollTop
        if (scroller.scrollTop < g.distance) scroller.scrollTo({ top: g.distance, behavior: "smooth" })
      } else if (!active && beforeSearch !== null) {
        const back = beforeSearch
        beforeSearch = null
        // Only if the reader has not scrolled since.
        if (back < g.distance && Math.abs(scroller.scrollTop - g.distance) < 4) {
          scroller.scrollTo({ top: back, behavior: "smooth" })
        }
      }
    }

    const ro = new ResizeObserver(measure)
    ro.observe(titleEl)
    ro.observe(cell)
    scroller.addEventListener("scroll", onScroll, { passive: true })
    scroller.addEventListener("touchstart", onTouchStart, { passive: true })
    scroller.addEventListener("touchend", onTouchEnd, { passive: true })
    scroller.addEventListener("touchcancel", onTouchEnd, { passive: true })
    const unsubscribeRoute = isMain ? subscribePageTransition(measure) : () => {}
    const unsubscribeSearch = isMain ? subscribeHeaderSearch(onSearch) : () => {}
    return () => {
      unsubscribeRoute()
      unsubscribeSearch()
      ro.disconnect()
      cancelAnimationFrame(retry)
      clearTimeout(idle)
      scroller.removeEventListener("scroll", onScroll)
      scroller.removeEventListener("touchstart", onTouchStart)
      scroller.removeEventListener("touchend", onTouchEnd)
      scroller.removeEventListener("touchcancel", onTouchEnd)
      showInPage()
    }
  }, [titleEl, scroller, title, cellRef, flyRef, isMain])
}
