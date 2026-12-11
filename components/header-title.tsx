"use client"

import { useLayoutEffect, useRef } from "react"
import { usePathname } from "next/navigation"
import { DETAIL_TITLE_KEY, useHeaderTitle, type HeaderTitleEntry } from "@/lib/layout/header-title"
import { isPageTransitionRunning, subscribePageTransition } from "@/lib/layout/page-transition"

/** The size the title lands at in the bar. */
const BAR_TITLE_PX = 17

interface FlyGeometry {
  /** The large title's text box, relative to the bar row, at scroll 0. */
  x: number
  y: number
  width: number
  lineHeight: number
  /** Where it lands: the start and end of the bar's title cell. */
  toX: number
  toWidth: number
  /** Scale at the bar, and the scroll that takes it there. */
  scale: number
  distance: number
}

/**
 * The header's title cell — the middle cell of a `.header-bar-grid`.
 *
 * A panel's large title RISES INTO THE BAR as the panel scrolls (the owner,
 * Dec 2026, after the Claude app: the title never goes up under the bar).
 * The header draws it: a copy laid exactly over the panel's own heading
 * (which goes transparent, so a screen reader still reads it), that moves
 * up with the scroll, shrinks to `BAR_TITLE_PX` and slides to the start of
 * the bar's title cell — next to the buttons on its left — arriving when its
 * centre reaches the bar's centre, and staying there. The copy is in the
 * header's layer, so it passes OVER the bar's blur rather than under it.
 *
 * Per scroll event: one transform (and a max-width), from a passive listener
 * on the panel's scroller. Nothing re-renders. The geometry is read in a
 * ResizeObserver callback, never mid-commit, and again whenever the title,
 * the bar or the cell changes size (a button appearing beside it moves the
 * cell). A heading not laid out yet (a kept-alive page still being revealed)
 * is retried on the next frames, and until then the panel's own heading shows.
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
          className="pointer-events-none absolute left-0 top-0 origin-[0_50%] truncate whitespace-nowrap"
          style={{ opacity: 0 }}
        >
          {fly.title}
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

function useFlyingTitle(
  fly: HeaderTitleEntry | null,
  cellRef: React.RefObject<HTMLDivElement | null>,
  flyRef: React.RefObject<HTMLSpanElement | null>,
  followsRoutes: boolean,
) {
  const titleEl = fly?.titleEl ?? null
  const scroller = fly?.scroller ?? null

  useLayoutEffect(() => {
    const span = flyRef.current
    const cell = cellRef.current
    if (!titleEl || !scroller || !span || !cell) return

    let geo: FlyGeometry | null = null
    let last = ""
    let retry = 0
    let tries = 0

    const hide = () => {
      geo = null
      last = ""
      span.style.opacity = "0"
      titleEl.style.opacity = ""
    }

    const apply = () => {
      if (!geo) return
      const top = scroller.scrollTop
      const p = geo.distance > 0 ? Math.min(1, Math.max(0, top / geo.distance)) : 1
      // Up with the content until it reaches the bar (down with it through a
      // rubber-band), then held there.
      const ty = -Math.min(top, geo.distance)
      const s = 1 + (geo.scale - 1) * p
      const tx = (geo.toX - geo.x) * p
      const key = `${tx.toFixed(2)}|${ty.toFixed(2)}|${s.toFixed(4)}`
      if (key === last) return
      last = key
      span.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${s})`
      span.style.maxWidth = `${geo.width + (geo.toWidth / geo.scale - geo.width) * p}px`
    }

    const measure = () => {
      cancelAnimationFrame(retry)
      // While a route transition slides the page, its heading carries the
      // title (it moves with the page); the copy takes over when it lands.
      if (followsRoutes && isPageTransitionRunning()) {
        hide()
        return
      }
      const row = span.offsetParent as HTMLElement | null
      const t = titleEl.getBoundingClientRect()
      if (!row || !titleEl.isConnected || t.width === 0 || t.height === 0) {
        hide()
        if (tries++ < 30) retry = requestAnimationFrame(measure)
        return
      }
      tries = 0
      ro.observe(row)
      const r = row.getBoundingClientRect()
      const c = cell.getBoundingClientRect()
      const cs = getComputedStyle(titleEl)
      const cc = getComputedStyle(cell)
      const pl = parseFloat(cs.paddingLeft) || 0
      const pr = parseFloat(cs.paddingRight) || 0
      const pt = parseFloat(cs.paddingTop) || 0
      const fontSize = parseFloat(cs.fontSize) || BAR_TITLE_PX
      const lineHeight = parseFloat(cs.lineHeight) || fontSize * 1.25
      span.style.fontSize = cs.fontSize
      span.style.fontWeight = cs.fontWeight
      span.style.lineHeight = `${lineHeight}px`
      span.style.letterSpacing = cs.letterSpacing
      span.style.left = "0px"
      span.style.top = "0px"
      const x = t.left - r.left + pl
      const y = t.top - r.top + pt + scroller.scrollTop
      span.style.left = `${x}px`
      span.style.top = `${y}px`
      const toX = c.left - r.left + (parseFloat(cc.paddingLeft) || 0)
      const toWidth = Math.max(0, c.width - (parseFloat(cc.paddingLeft) || 0) - (parseFloat(cc.paddingRight) || 0))
      geo = {
        x,
        y,
        width: Math.max(0, t.width - pl - pr),
        lineHeight,
        toX,
        toWidth,
        scale: Math.min(1, BAR_TITLE_PX / fontSize),
        distance: Math.max(0, y + lineHeight / 2 - r.height / 2),
      }
      last = ""
      apply()
      // The handover, in one frame: the copy over the heading, the heading clear.
      span.style.opacity = "1"
      titleEl.style.opacity = "0"
    }

    const ro = new ResizeObserver(measure)
    ro.observe(titleEl)
    ro.observe(cell)
    scroller.addEventListener("scroll", apply, { passive: true })
    const unsubscribe = followsRoutes ? subscribePageTransition(measure) : () => {}
    return () => {
      unsubscribe()
      ro.disconnect()
      cancelAnimationFrame(retry)
      scroller.removeEventListener("scroll", apply)
      hide()
    }
  }, [titleEl, scroller, cellRef, flyRef, followsRoutes])
}
