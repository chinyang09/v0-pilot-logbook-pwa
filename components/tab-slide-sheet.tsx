"use client"

/**
 * The sheet while a finger slides along the tab bar — a CAROUSEL of the tabs
 * (the owner, Dec 2026, after the Claude app's bar: "when holding down and
 * sliding, the sheet is like a carousel, sliding between each nav"; then "I
 * want it exactly the same").
 *
 * Measured off the owner's recording, frame by frame (Dec 2026):
 *
 * - It is driven by the bar's LENS, not the finger (the lens trails the
 *   finger by ~70ms, `LENS_LAG_MS` in nav/bar-highlight.tsx).
 * - Each tab is ONE item of the carousel: the tab the slide began on is the
 *   PAGE itself, every other tab a faint placeholder — its FILLED icon,
 *   ~43px, centred. Only the tab whose stretch of the bar the lens is over
 *   shows (one at a time), and it moves AGAINST the lens at 1.5× its travel
 *   (`TRAVEL`): in from one side as the lens crosses into its tab, centred
 *   over its middle, out the other side.
 * - Its opacity is a bell over the lens's distance from the tab's middle,
 *   `exp(-(o / 0.33)²)` in tab widths: 0.9 a tenth of a tab off, half at
 *   0.28, a fifth at the tab's edge (`BELL`).
 * - The page moves and fades the same way — out at the start of the slide
 *   (trailing the lens a little, `PAGE_LAG_MS`), and back in when the lens
 *   comes back over its tab.
 * - Let go: what is on show settles into the middle, at full strength. Over
 *   the slide's own tab that is the page, and the slide is over; over
 *   another, its tab opens (the bar pushes the route) under a blank sheet
 *   carrying the icon, which fades off the page once it has arrived.
 *
 * The page is moved in place (transform and opacity on its sheet's content,
 * or its whole box where it is all sheet), on the compositor; nothing
 * re-renders per frame: React mounts this once per slide, and the bar's
 * frame loop calls `moveTabSlide`, which writes the transforms and opacities.
 *
 * The slide's item is what is ON SCREEN, whatever is mounted under it (the
 * owner's video, 1 Jan 2027: a flight open over the logbook stood still, the
 * tabs' icons drawn over it, while the hidden list moved): the phone's open
 * detail, else the page — and with the Flight Deck its open card, which floats
 * over the page. A page on no tab of the bar is not part of the carousel: it
 * goes as the slide begins.
 *
 * The blank sheet starts where the page's own sheet is (the owner, Dec 2026:
 * "either lower due to the title or higher due to header"). The bar's title —
 * and the page's large title — fade with the page.
 */

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { usePathname } from "next/navigation"
import { NavGlyph } from "@/components/nav-glyph"
import type { NavTab } from "@/types/db/stores.types"

interface SlideState {
  tabs: readonly NavTab[]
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

export function beginTabSlide(tabs: readonly NavTab[], centres: number[], width: number, origin: number, at: number) {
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

/** An item moves against the lens at this many times its travel. */
const TRAVEL = 1.5
/** The bell an item's opacity follows over the lens's distance from its tab (tab widths). */
const BELL = 0.33
/** The page trails the lens a little as the slide begins (its follow's time constant). */
const PAGE_LAG_MS = 55
/** What is on show settles into the middle on release. */
const SETTLE_MS = 120
/** The blank sheet fades off the page that arrived. */
const FADE_MS = 200

/** The tab whose stretch of the bar the lens is over. */
const nearest = (centres: readonly number[]) => centres.reduce((near, c, i) => (Math.abs(c - x) < Math.abs(centres[near] - x) ? i : near), 0)

const bell = (o: number) => Math.exp(-((o / BELL) ** 2))

type Held = { el: HTMLElement; style: Partial<Record<"transform" | "opacity" | "transition" | "willChange" | "visibility", string>> }

const hold = (el: HTMLElement): Held => ({
  el,
  style: { transform: el.style.transform, opacity: el.style.opacity, transition: el.style.transition, willChange: el.style.willChange },
})
const release = (held: readonly Held[]) => {
  for (const { el, style } of held) Object.assign(el.style, style)
}

const isShown = (el: HTMLElement) => typeof el.checkVisibility !== "function" || el.checkVisibility({ visibilityProperty: true })

/** The phone's detail, where one is open over the page (desktop-layout.tsx). */
function overlayOnShow(): HTMLElement | null {
  const el = document.querySelector<HTMLElement>("[data-detail-overlay]:not([inert])")
  return el && el.offsetWidth > 0 ? el : null
}

/** The page's box in the main panel that is on screen (`data-page-box`). */
function pageOnShow(panel: Element): HTMLElement | null {
  for (const box of panel.querySelectorAll<HTMLElement>("[data-page-box]")) {
    if (box.style.visibility === "hidden") continue
    // A page with a sheet under a large title moves its sheet's content (the
    // sheet stays); a page that is all sheet moves whole.
    return box.querySelector<HTMLElement>("[data-tab-slide]") ?? box
  }
  return null
}

/**
 * The finger let go: what is on show settles into the middle at full
 * strength — the page, over its own tab (`home`), else the chosen tab's icon
 * on the blank sheet, which takes the page's place (the next page arrives
 * under it).
 */
function settleSlide(
  pages: readonly Held[],
  titles: readonly HTMLElement[],
  icons: readonly (HTMLDivElement | null)[],
  blank: HTMLDivElement | null,
  origin: number,
  near: number,
  home: boolean,
) {
  const ease = `${SETTLE_MS}ms var(--panel-ease)`
  for (const { el: page } of pages) {
    page.style.transition = `transform ${ease}, opacity ${ease}`
    if (home) {
      page.style.transform = "translate3d(0, 0, 0)"
      page.style.opacity = "1"
    } else page.style.opacity = "0"
  }
  for (const title of titles) {
    title.style.transition = `opacity ${ease}`
    title.style.opacity = home ? "1" : "0"
  }
  icons.forEach((el, i) => {
    if (!el || i === origin) return
    el.style.transition = `transform ${ease}, opacity ${ease}`
    const chosen = !home && i === near
    el.style.opacity = chosen ? "1" : "0"
    if (chosen) el.style.transform = "translate(-50%, -50%)"
  })
  if (!home && blank) blank.style.opacity = "1"
}

export function TabSlideSheet() {
  const s = useSyncExternalStore(subscribe, snapshot, () => null)
  const boxRef = useRef<HTMLDivElement>(null)
  const blankRef = useRef<HTMLDivElement>(null)
  const iconRefs = useRef<(HTMLDivElement | null)[]>([])
  const titleRef = useRef<HTMLElement[]>([])
  /** What moves as the slide's own item, and what its style was. */
  const pageRef = useRef<Held[]>([])
  /** What is only hidden for the slide: the tiles under the Flight Deck's card. */
  const coveredRef = useRef<Held[]>([])
  /** Where the page's item is along the bar (it trails the lens), and when it was last drawn. */
  const pageAt = useRef({ x: 0, t: 0, gone: 0 })
  const pathname = usePathname()

  const placedFor = useRef(0)
  useLayoutEffect(() => {
    if (!s) return
    // Once per slide: start where the page's sheet starts, find the bar's
    // title to fade with it, and take hold of the page.
    if (placedFor.current !== s.id && boxRef.current) {
      placedFor.current = s.id
      const sheet = boxRef.current
      sheet.style.top = ""
      const root = sheet.parentElement
      const overlay = overlayOnShow()
      const panel = overlay ?? root?.parentElement
      // The blank sheet is the ground the slide began on: a page with no sheet
      // (a menu, a form) flashed a lighter one as the finger let go.
      root?.toggleAttribute("data-slide-flat", document.documentElement.hasAttribute(overlay ? "data-flat-detail" : "data-flat-main"))
      const titles: HTMLElement[] = []
      const cell = overlay
        ? overlay.querySelector<HTMLElement>("[data-header-title]")
        : document.querySelector<HTMLElement>('[data-shell-header] [data-header-title][data-title-slot="main"]')
      if (cell) titles.push(cell)
      if (panel) {
        for (const el of panel.querySelectorAll<HTMLElement>("[data-large-title]")) {
          // Not a heading the bar's copy stands in for (transparent then).
          if (el.style.opacity === "0") continue
          if (isShown(el)) titles.push(el)
        }
      }
      titleRef.current = titles
      if (root && panel) {
        const box = root.getBoundingClientRect()
        const barFoot = sheet.getBoundingClientRect().top
        for (const el of panel.querySelectorAll<HTMLElement>(".page-sheet")) {
          if (root.contains(el)) continue
          if (!isShown(el)) continue
          const top = el.getBoundingClientRect().top
          if (top > barFoot + 0.5 && top < box.bottom - 80) {
            sheet.style.top = `${top - box.top}px`
            break
          }
        }
      }
      // A slide begun while the last one was still letting go: that page's
      // style back first, or its moved state would be kept as its own.
      release(pageRef.current)
      release(coveredRef.current)
      const page = overlay ? overlay.querySelector<HTMLElement>("[data-detail-item]") : panel ? pageOnShow(panel) : null
      const card = overlay ? null : document.querySelector<HTMLElement>("[data-deck-card]:not([inert])")
      const grid = card && panel?.querySelector<HTMLElement>("[data-bento-scroll]")
      pageRef.current = [page, card].filter((el) => !!el).map(hold)
      coveredRef.current = grid ? [{ el: grid, style: { visibility: grid.style.visibility } }] : []
      if (grid) grid.style.visibility = "hidden"
      for (const { el } of pageRef.current) {
        el.style.transition = ""
        el.style.willChange = "transform, opacity"
      }
      pageAt.current = { x: s.centres[s.origin] ?? x, t: 0, gone: 0 }
      if (blankRef.current) {
        blankRef.current.style.transition = ""
        blankRef.current.style.opacity = "0"
      }
    }
    const draw = () => {
      if (!state || state.leaving) return
      const { centres, width, origin } = state
      // Only the tab whose stretch of the bar the lens is over shows.
      const near = nearest(centres)
      centres.forEach((c, i) => {
        const el = iconRefs.current[i]
        if (!el || i === origin) return
        const o = (x - c) / width
        el.style.transition = ""
        el.style.opacity = i === near ? bell(o).toFixed(3) : "0"
        el.style.transform = `translate(calc(-50% + ${(-(x - c) * TRAVEL).toFixed(1)}px), -50%)`
      })
      // The page: the same rule, trailing the lens a little.
      const now = performance.now()
      const at = pageAt.current
      const dt = at.t ? Math.min(48, now - at.t) : 16
      at.t = now
      at.x += (x - at.x) * (1 - Math.exp(-dt / PAGE_LAG_MS))
      // On no tab: gone in the page's own time, wherever the finger goes.
      if (origin < 0) at.gone += (1 - at.gone) * (1 - Math.exp(-dt / PAGE_LAG_MS))
      const off = origin < 0 ? 0 : at.x - (centres[origin] ?? at.x)
      const shown = bell(origin < 0 ? at.gone : off / width)
      for (const { el: page } of pageRef.current) {
        page.style.transform = `translate3d(${(-off * TRAVEL).toFixed(1)}px, 0, 0)`
        page.style.opacity = shown.toFixed(3)
      }
      for (const title of titleRef.current) {
        title.style.transition = ""
        title.style.opacity = shown.toFixed(3)
      }
    }
    paint = draw
    draw()
    return () => {
      if (paint === draw) paint = null
    }
  }, [s])

  // Released: what is on show settles into the middle. Over the slide's own
  // tab the page comes back and the slide is over; over another, a blank
  // sheet takes the page's place under its icon, and fades off the page that
  // arrives (at once if it never comes).
  const leaving = s?.leaving
  const arrived = !!leaving && (leaving.href === null || pathname === leaving.href)
  const settledFor = useRef(0)
  useLayoutEffect(() => {
    if (!s || !leaving || settledFor.current === s.id) return
    settledFor.current = s.id
    const { centres, origin } = s
    settleSlide(pageRef.current, titleRef.current, iconRefs.current, blankRef.current, origin, nearest(centres), leaving.href === null)
  }, [s, leaving])

  useEffect(() => {
    if (!leaving) return
    const box = boxRef.current
    const titles = titleRef.current
    const restorePage = () => {
      release(pageRef.current)
      release(coveredRef.current)
      pageRef.current = []
      coveredRef.current = []
    }
    const giveTitleBack = (ms: number) => {
      for (const title of titles) {
        title.style.transition = ms ? `opacity ${ms}ms var(--panel-ease)` : ""
        title.style.opacity = ""
      }
    }
    const done = () => {
      restorePage()
      giveTitleBack(0)
      state = null
      emit()
    }
    if (!arrived) {
      // A route that never comes still gives the screen back.
      const t = window.setTimeout(done, 1500)
      return () => window.clearTimeout(t)
    }
    if (leaving.href === null) {
      // Back on its own tab: the page has settled into place.
      const t = window.setTimeout(done, SETTLE_MS + 20)
      return () => window.clearTimeout(t)
    }
    // The page left behind is hidden (or gone) now: put its style back.
    restorePage()
    if (box) {
      box.style.transition = `opacity ${FADE_MS}ms var(--panel-ease)`
      box.style.opacity = "0"
    }
    giveTitleBack(FADE_MS)
    const t = window.setTimeout(done, FADE_MS + 20)
    return () => window.clearTimeout(t)
  }, [leaving, arrived])

  // A slide cut short by an unmount gives the page its style back.
  useEffect(
    () => () => {
      release(pageRef.current)
      release(coveredRef.current)
      pageRef.current = []
      coveredRef.current = []
    },
    [],
  )

  if (!s) return null
  return (
    <div aria-hidden data-tab-slide-sheet className="pointer-events-none absolute inset-0 z-[91]">
      <div key={s.id} ref={boxRef} className="absolute inset-x-0 bottom-0 top-[var(--chrome-top)] overflow-hidden">
        {/* The blank sheet, shown once the finger lets go over another tab. */}
        <div ref={blankRef} className="tab-slide-blank page-sheet absolute inset-0" style={{ opacity: 0 }} />
        {s.tabs.map((tab, i) => (
          <div
            key={tab}
            ref={(el) => {
              iconRefs.current[i] = el
            }}
            className="tab-slide-icon absolute left-1/2 top-[38%]"
            style={{ opacity: 0 }}
          >
            <NavGlyph tab={tab} className="h-13 w-13" />
          </div>
        ))}
      </div>
    </div>
  )
}
