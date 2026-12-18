"use client"

/**
 * The sheet while a finger slides along the tab bar — a CAROUSEL of the tabs
 * (the owner, Dec 2026, after the Claude app's bar: "when holding down and
 * sliding, the sheet is like a carousel, sliding between each nav").
 *
 * Measured off the reference, frame by frame: as the finger leaves its tab
 * the page fades out under a blank sheet, and each tab the finger passes
 * over shows as a faint placeholder — its icon, centred — that SLIDES with
 * the finger and FADES by how far the finger is from the tab's middle: in
 * from one side at the tab's edge, brightest over its middle, out the other
 * side (the icon travelled ±10% of the screen across one tab). Opposite to
 * the finger, as pages under a carousel move. Nothing navigates while the
 * finger is down; on release the chosen tab opens (the bar pushes the route)
 * and this sheet fades off the page arriving under it.
 *
 * The sheet starts where the page's own sheet is (the owner, Dec 2026: "the
 * sheet … is also dependent on the existing active sheet position. Either
 * lower due to the title or higher due to header"): under a large title it
 * starts below the title, docked it starts under the bar. The bar's title —
 * and the large title, which is the same element in flight — fades with the
 * page and comes back with the arriving page's.
 *
 * Nothing re-renders per frame: React mounts the sheet once (`active`), and
 * the bar's frame loop writes its opacity and each icon's transform straight
 * onto the elements (`moveTabSlide`).
 */

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { usePathname } from "next/navigation"
import { NavGlyph } from "@/components/nav-glyph"
import type { BottomNavTab } from "@/types/db/stores.types"

interface SlideState {
  tabs: readonly BottomNavTab[]
  /** Each tab's centre along the bar, and a tab's width (px). */
  centres: number[]
  width: number
  origin: number
  /** Set on release: the route the sheet waits for before it fades. */
  leaving: { href: string | null } | null
  /** One per slide, so the sheet is placed once per slide. */
  id: number
}

let state: SlideState | null = null
let x = 0
let nextId = 1
const listeners = new Set<() => void>()
let paint: (() => void) | null = null

function emit() {
  for (const l of listeners) l()
}

export function beginTabSlide(tabs: readonly BottomNavTab[], centres: number[], width: number, origin: number, at: number) {
  state = { tabs, centres, width, origin, leaving: null, id: nextId++ }
  x = at
  emit()
}

/** The highlight's centre along the bar, every frame of the drag. */
export function moveTabSlide(at: number) {
  x = at
  paint?.()
}

/** The finger lifted: `href` is the tab to wait for, null to stay put. */
export function endTabSlide(href: string | null) {
  if (!state) return
  state = { ...state, leaving: { href } }
  emit()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const snapshot = () => state

/** How far across the sheet an icon travels over one tab (each side). */
const TRAVEL = 0.2
const FADE_MS = 200

export function TabSlideSheet() {
  const s = useSyncExternalStore(subscribe, snapshot, () => null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const iconRefs = useRef<(HTMLDivElement | null)[]>([])
  const titleRef = useRef<HTMLElement[]>([])
  const pathname = usePathname()

  const placedFor = useRef(0)
  useLayoutEffect(() => {
    if (!s) return
    // Once per slide: start where the page's sheet starts, and find the bar's
    // title to fade with it.
    if (placedFor.current !== s.id && sheetRef.current) {
      placedFor.current = s.id
      const sheet = sheetRef.current
      sheet.style.top = ""
      const root = sheet.parentElement
      const panel = root?.parentElement
      // The bar's title cell (a docked title, a title in flight), and the
      // page's own large title where it stands.
      const titles: HTMLElement[] = []
      const cell = document.querySelector<HTMLElement>('[data-shell-header] [data-header-title][data-title-slot="main"]')
      if (cell) titles.push(cell)
      if (panel) {
        for (const el of panel.querySelectorAll<HTMLElement>("[data-large-title]")) {
          // Not a heading the bar's copy stands in for (transparent then).
          if (el.style.opacity === "0") continue
          if (typeof el.checkVisibility !== "function" || el.checkVisibility({ visibilityProperty: true })) titles.push(el)
        }
      }
      titleRef.current = titles
      if (root && panel) {
        const box = root.getBoundingClientRect()
        const barFoot = sheet.getBoundingClientRect().top
        for (const el of panel.querySelectorAll<HTMLElement>(".page-sheet")) {
          if (root.contains(el)) continue
          if (typeof el.checkVisibility === "function" && !el.checkVisibility({ visibilityProperty: true })) continue
          const top = el.getBoundingClientRect().top
          if (top > barFoot + 0.5 && top < box.bottom - 80) {
            sheet.style.top = `${top - box.top}px`
            break
          }
        }
      }
    }
    const draw = () => {
      const sheet = sheetRef.current
      if (!sheet || !state) return
      const { centres, width, origin } = state
      const w = sheet.clientWidth
      // The page stays while the finger is over its own tab, and is gone by
      // the time it is halfway to the next.
      const away = Math.abs(centres[origin] - x) / width
      if (!state.leaving) {
        const shown = Math.min(1, away * 2.2)
        sheet.style.opacity = String(shown)
        for (const title of titleRef.current) {
          title.style.transition = ""
          title.style.opacity = String(1 - shown)
        }
      }
      centres.forEach((c, i) => {
        const el = iconRefs.current[i]
        if (!el) return
        const o = (c - x) / width
        el.style.opacity = String(Math.max(0, 1 - Math.abs(o) * 1.6))
        el.style.transform = `translate(calc(-50% + ${(o * TRAVEL * w).toFixed(1)}px), -50%)`
      })
    }
    // A new slide while the last one's sheet was still fading off.
    if (!s.leaving && sheetRef.current) sheetRef.current.style.transition = ""
    paint = draw
    draw()
    return () => {
      if (paint === draw) paint = null
    }
  }, [s])

  // Released: fade once the chosen page is the one on screen (at once when
  // the finger came back to its own tab), then go.
  const leaving = s?.leaving
  const arrived = !!leaving && (leaving.href === null || pathname === leaving.href)
  useEffect(() => {
    if (!leaving) return
    const sheet = sheetRef.current
    const titles = titleRef.current
    // The arriving page's title comes in as the sheet goes.
    const giveTitleBack = (ms: number) => {
      for (const title of titles) {
        title.style.transition = ms ? `opacity ${ms}ms var(--panel-ease)` : ""
        title.style.opacity = ""
      }
    }
    const done = () => {
      giveTitleBack(0)
      state = null
      emit()
    }
    if (!arrived) {
      // A route that never comes still gives the screen back.
      const t = window.setTimeout(done, 1500)
      return () => window.clearTimeout(t)
    }
    if (!sheet || Number(sheet.style.opacity || 0) < 0.02) {
      done()
      return
    }
    sheet.style.transition = `opacity ${FADE_MS}ms var(--panel-ease)`
    sheet.style.opacity = "0"
    giveTitleBack(FADE_MS)
    const t = window.setTimeout(done, FADE_MS + 20)
    return () => window.clearTimeout(t)
  }, [leaving, arrived])

  if (!s) return null
  return (
    <div aria-hidden data-tab-slide-sheet className="pointer-events-none absolute inset-0 z-[90]">
      <div
        ref={sheetRef}
        className="page-sheet absolute inset-x-0 bottom-0 top-[var(--chrome-top)] overflow-hidden"
        style={{ opacity: 0 }}
      >
        {s.tabs.map((tab, i) => (
          <div
            key={tab}
            ref={(el) => {
              iconRefs.current[i] = el
            }}
            className="absolute left-1/2 top-[38%] text-muted-foreground/45"
            style={{ opacity: 0 }}
          >
            <NavGlyph tab={tab} outline className="h-11 w-11" />
          </div>
        ))}
      </div>
    </div>
  )
}
