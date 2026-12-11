"use client"

import { useLayoutEffect, useRef } from "react"
import { usePathname } from "next/navigation"
import { DETAIL_TITLE_KEY, useHeaderTitle, type HeaderTitleEntry } from "@/lib/layout/header-title"
import { subscribePageTransition } from "@/lib/layout/page-transition"
import { getHeaderSearch, subscribeHeaderSearch } from "@/lib/layout/header-chrome"

/** The size the title lands at in the bar. */
const BAR_TITLE_PX = 17
/** The snap between the page and the bar — the Claude app's: quick, no
 *  in-between. */
const SNAP_MS = 280
/** Slow to start / quick to start. The two axes run on opposite curves so the
 *  title travels round the drawer button rather than through it: rising into
 *  the bar it moves ACROSS first and up last; coming back down, down first
 *  and back across last. */
const EASE_IN = "cubic-bezier(0.6, 0, 0.9, 0.45)"
const EASE_OUT = "cubic-bezier(0.05, 0.6, 0.35, 1)"

interface FlyGeometry {
  /** The large title's text box, relative to the bar row, at scroll 0. */
  x: number
  y: number
  lineHeight: number
  /** Where it lands: the start of the bar's title cell, and its width. */
  toX: number
  toWidth: number
  /** The landed line box's top: centred on the bar. */
  baseTop: number
  /** Scale at the bar, and the scroll at which the title has reached it —
   *  the snap happens at half of it. */
  scale: number
  distance: number
}

/**
 * The header's title cell — the middle cell of a `.header-bar-grid`.
 *
 * A panel's large title is IN THE PAGE or IN THE BAR — never in between (the
 * owner, Dec 2026, after the Claude app). Scrolled past HALF the way to the
 * bar it SNAPS up into it: a copy laid over the panel's own heading (which
 * goes transparent, so a screen reader still reads it) shrinks to
 * `BAR_TITLE_PX` and travels to the start of the bar's title cell, beside the
 * drawer, along a curve round it (`EASE_IN` / `EASE_OUT` on two nested
 * elements, Y on the outer, X and the scale on the inner). Scrolled back
 * under half way it snaps back down the same curve the other way round, and
 * the page's heading takes over again where it now stands. The copy is in the
 * header's layer, so it passes OVER the bar's blur rather than under it.
 *
 * Per scroll event: one comparison, from a passive listener on the panel's
 * scroller. Nothing re-renders. The geometry is read from LAYOUT offsets
 * (`offsetTop`/`offsetLeft`, which ignore transforms), in a ResizeObserver
 * callback and when a route transition starts — so a page sliding in under a
 * transition is measured where it will rest, and a page that arrives with its
 * title already in the bar shows it there from the transition's first frame.
 * While the header search is open the title is put in the bar (the panel is
 * scrolled past it), and brought back when the search closes.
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
          className="pointer-events-none absolute left-0 top-0 z-[2]"
          style={{ opacity: 0 }}
        >
          <span className="block origin-[0_50%] truncate whitespace-nowrap">{fly.title}</span>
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

/** The translate / scale an element is drawn at now (mid-animation included). */
function drawnAt(el: HTMLElement): { x: number; y: number; s: number } {
  const t = getComputedStyle(el).transform
  if (!t || t === "none") return { x: 0, y: 0, s: 1 }
  const m = new DOMMatrixReadOnly(t)
  return { x: m.m41, y: m.m42, s: m.m11 }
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
    /** Where the title is: in the bar, or in the page (null: not decided). */
    let inBar: boolean | null = null
    let anims: Animation[] = []
    let retry = 0
    let tries = 0
    /** The scroll the panel was at when the search put the title in the bar. */
    let beforeSearch: number | null = null
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")

    const stop = () => {
      for (const a of anims) a.cancel()
      anims = []
    }
    /** The copy as it sits in the bar. */
    const placeInBar = (g: FlyGeometry) => {
      outer.style.transform = "none"
      inner.style.transform = `scale(${g.scale})`
    }
    const showInBar = (g: FlyGeometry) => {
      stop()
      placeInBar(g)
      outer.style.opacity = "1"
      titleEl.style.opacity = "0"
    }
    const showInPage = () => {
      stop()
      outer.style.opacity = "0"
      titleEl.style.opacity = ""
    }
    /** The offsets that put the copy over the page's heading as it stands. */
    const overHeading = (g: FlyGeometry) => ({
      dx: g.x - g.toX,
      dy: g.y - scroller.scrollTop - g.baseTop,
    })

    const snap = (toBar: boolean) => {
      const g = geo
      if (!g) return
      inBar = toBar
      if (reduced.matches) {
        if (toBar) showInBar(g)
        else showInPage()
        return
      }
      const { dx, dy } = overHeading(g)
      // From wherever it is drawn now — a snap can turn round mid-flight.
      const running = anims.length > 0
      const fromOuter = running ? drawnAt(outer).y : toBar ? dy : 0
      const fromInner = running ? drawnAt(inner) : toBar ? { x: dx, y: 0, s: 1 } : { x: 0, y: 0, s: g.scale }
      stop()
      outer.style.opacity = "1"
      titleEl.style.opacity = "0"
      const timing = (easing: string): KeyframeAnimationOptions => ({ duration: SNAP_MS, easing })
      if (toBar) {
        placeInBar(g)
        anims = [
          outer.animate([{ transform: `translateY(${fromOuter}px)` }, { transform: "none" }], timing(EASE_IN)),
          inner.animate(
            [{ transform: `translateX(${fromInner.x}px) scale(${fromInner.s})` }, { transform: `scale(${g.scale})` }],
            timing(EASE_OUT),
          ),
        ]
      } else {
        outer.style.transform = `translateY(${dy}px)`
        inner.style.transform = `translateX(${dx}px) scale(1)`
        anims = [
          outer.animate([{ transform: `translateY(${fromOuter}px)` }, { transform: `translateY(${dy}px)` }], timing(EASE_OUT)),
          inner.animate(
            [{ transform: `translateX(${fromInner.x}px) scale(${fromInner.s})` }, { transform: `translateX(${dx}px) scale(1)` }],
            timing(EASE_IN),
          ),
        ]
        // Landed over the heading: the heading takes over, where it now is.
        anims[1].onfinish = () => {
          if (inBar === false) showInPage()
        }
      }
    }

    const decide = () => {
      if (!geo) return
      const half = geo.distance / 2
      const top = scroller.scrollTop
      // A pixel of hysteresis, so resting on the line cannot flicker.
      const want = inBar ? top > half - 1 : top > half + 1
      if (inBar === null) {
        inBar = want
        if (want) showInBar(geo)
        else showInPage()
      } else if (want !== inBar) {
        snap(want)
      }
    }

    const measure = () => {
      cancelAnimationFrame(retry)
      const row = outer.offsetParent as HTMLElement | null
      if (!row || !titleEl.isConnected || titleEl.offsetWidth === 0 || titleEl.offsetHeight === 0) {
        geo = null
        inBar = null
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
      geo = {
        x: t.left + pl,
        y,
        lineHeight,
        toX,
        toWidth,
        baseTop,
        scale,
        distance: Math.max(0, y + lineHeight / 2 - rowH / 2),
      }
      outer.style.left = `${toX}px`
      outer.style.top = `${baseTop}px`
      inner.style.maxWidth = `${toWidth / scale}px`
      if (inBar && anims.length === 0) placeInBar(geo)
      decide()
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
    scroller.addEventListener("scroll", decide, { passive: true })
    const unsubscribeRoute = isMain ? subscribePageTransition(measure) : () => {}
    const unsubscribeSearch = isMain ? subscribeHeaderSearch(onSearch) : () => {}
    return () => {
      unsubscribeRoute()
      unsubscribeSearch()
      ro.disconnect()
      cancelAnimationFrame(retry)
      scroller.removeEventListener("scroll", decide)
      showInPage()
    }
  }, [titleEl, scroller, title, cellRef, flyRef, isMain])
}
