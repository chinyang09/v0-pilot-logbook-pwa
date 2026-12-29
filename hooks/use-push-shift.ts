"use client"

import { useLayoutEffect, useRef } from "react"
import { slide } from "@/lib/layout/slide"

/** The sidebar push's clock — the length and curve it always had. */
export const PUSH_MS = 200
export const PUSH_EASE = "cubic-bezier(0.25, 0.1, 0.25, 1)"

/**
 * Told of every push as it starts, for what is placed on the SCREEN over a
 * pushed box (the Flight Deck's open card, portalled to the body): it follows
 * the box's drawn place for the slide instead of jumping once the slide's new
 * layout is read (the owner's iPad recording, Dec 2026: "card moves later").
 */
const pushListeners = new Set<() => void>()
export function onPushShift(listener: () => void): () => void {
  pushListeners.add(listener)
  return () => {
    pushListeners.delete(listener)
  }
}

/**
 * A box the opening sidebar PUSHES across, moved on a TRANSFORM instead of a
 * transitioned `width` / `left` (the motion rules: only transform and opacity
 * animate). The layout changes ONCE, in the commit that opens or closes the
 * sidebar, and what moves is a translate from where the box stood to its new
 * place — FLIP, both ways, as a native split view does (the owner, Dec 2026:
 * "when side nav open, the layout change happens a little later … it makes
 * it feel janky").
 *
 * Opening used to keep the OLD layout for the slide and take the new one as
 * it ended: the panels slid across at their old width and then re-laid out
 * in place, 200 ms after the tap — the late move. Now the panels are at their
 * new width from the first frame, and for the slide the content area's far
 * edge stands short of the screen's: with `reveal`, the area is marked
 * (`data-push-reveal`, `--push-reveal`) for the sheet to be carried on to the
 * screen's edge (globals.css), and the mark goes as the slide ends.
 *
 * Returns the offset to lay out with — the target, at once. Reduced motion:
 * no slide.
 */
export function usePushShift(
  ref: React.RefObject<HTMLElement | null>,
  offset: number,
  { reveal = false }: { reveal?: boolean } = {},
): number {
  const prevRef = useRef(offset)
  const animRef = useRef<Animation | null>(null)

  useLayoutEffect(() => {
    const from = prevRef.current
    prevRef.current = offset
    if (from === offset) return
    const el = ref.current
    // Where the box is DRAWN now relative to its new place: the distance
    // moved, plus what an interrupted slide still had to travel.
    let carried = 0
    if (animRef.current && el) {
      const m = getComputedStyle(el).transform
      if (m && m !== "none") carried = new DOMMatrixReadOnly(m).m41
    }
    animRef.current?.cancel()
    animRef.current = null
    const clear = () => {
      if (!el) return
      el.removeAttribute("data-push-reveal")
      el.style.removeProperty("--push-reveal")
    }
    clear()
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if (!el || reduce || typeof el.animate !== "function") {
      pushListeners.forEach((l) => l())
      return
    }
    const startX = from - offset + carried
    if (reveal && startX < 0) {
      // The far edge stands `-startX` short of the screen's at the start.
      el.style.setProperty("--push-reveal", `${-startX}px`)
      el.setAttribute("data-push-reveal", "")
    }
    const anim = slide(
      el,
      [{ transform: `translateX(${startX}px)` }, { transform: "translateX(0)" }],
      { duration: PUSH_MS, easing: PUSH_EASE },
    )
    animRef.current = anim
    const done = () => {
      if (animRef.current !== anim) return
      animRef.current = null
      clear()
    }
    anim.onfinish = done
    anim.oncancel = done
    // After the slide has started, so what follows the box reads it drawn
    // at its old place over its new layout.
    pushListeners.forEach((l) => l())
  }, [offset, ref, reveal])

  return offset
}
