"use client"

/** The row of tabs: a tap, a press held, a finger sliding along it. */

import type React from "react"
import { memo, useRef, useState, useCallback, useLayoutEffect, useEffect } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { createPortal } from "react-dom"
import { playNavGlyph, NavGlyph } from "@/components/nav-glyph"
import { moveTabSlide, beginTabSlide, endTabSlide } from "@/components/tab-slide-sheet"
import { useReducedMotion } from "framer-motion"
import { TAB_CONFIG } from "@/components/nav-tab-config"
import { cn } from "@/lib/utils"
import { TAB_RESELECT_EVENT } from "@/lib/utils/scroll"
import { NavSyncRim } from "@/components/sync-status"
import { haptic } from "@/lib/utils/haptics"
import type { NavTab } from "@/types/db/stores.types"
import { type BarHighlightHandle, LENS_LAG_MS, BarHighlight } from "./bar-highlight"
import { activeTabIndex, tabHref, suppressLinkMenu, PILL_HEIGHT, MOBILE_PILL_RADIUS } from "./geometry"
import { SidebarToggle } from "./sidebar-nav"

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
export const PillBarContent = memo(function PillBarContent({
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
