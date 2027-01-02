"use client"

/** The tab bar's highlight: two capsules that crossfade on a tap, and the lens that follows a finger. */

import type React from "react"
import { useRef, useLayoutEffect, useEffect, useImperativeHandle } from "react"
import { useReducedMotion } from "framer-motion"
import { TAP_EASE_CSS } from "@/lib/motion"
import { useItemRects, settleTrack } from "./gravity-indicator"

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
export const LENS_LAG_MS = 70

export function BarHighlight({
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
