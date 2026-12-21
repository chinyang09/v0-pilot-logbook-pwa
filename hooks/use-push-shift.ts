"use client"

import { useLayoutEffect, useRef, useState } from "react"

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
 * animate). The layout changes ONCE; what moves is a translate:
 *
 * - pushed FURTHER (the sidebar opening): the box keeps its old layout and
 *   slides across by the difference — its far edge passing off the screen as
 *   it did — and takes the new layout when the slide ends, the transform
 *   dropped in the same commit.
 * - pushed LESS (closing): the box takes the new layout at once, starts where
 *   it stood and slides home — its far edge coming in from off the screen.
 *
 * So neither end ever shows a blank strip, and the box is laid out twice
 * rather than on every frame of the push. Returns the offset to lay out with.
 * Reduced motion: the new layout at once.
 */
export function usePushShift(ref: React.RefObject<HTMLElement | null>, offset: number): number {
  // The offset reached once an opening slide has ended. Laid out with the
  // SMALLER of it and the target: closing takes the new layout at once,
  // opening keeps the old one until the slide is over.
  const [reached, setReached] = useState(offset)
  const applied = Math.min(offset, reached)
  const prevRef = useRef(offset)
  const animRef = useRef<Animation | null>(null)

  useLayoutEffect(() => {
    const from = prevRef.current
    prevRef.current = offset
    if (from === offset) return
    const el = ref.current
    animRef.current?.cancel()
    animRef.current = null
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if (!el || reduce || typeof el.animate !== "function") {
      // A callback's setState, never one in the effect's own body.
      queueMicrotask(() => setReached(offset))
      return
    }
    pushListeners.forEach((l) => l())
    if (offset > from) {
      const anim = el.animate(
        [{ transform: "translateX(0)" }, { transform: `translateX(${offset - from}px)` }],
        { duration: PUSH_MS, easing: PUSH_EASE, fill: "forwards" },
      )
      animRef.current = anim
      anim.onfinish = () => setReached(offset)
    } else {
      // Settled at once: a reopening before this slide ends then starts from
      // this layout, not the one before it.
      queueMicrotask(() => setReached(offset))
      const anim = el.animate(
        [{ transform: `translateX(${from - offset}px)` }, { transform: "translateX(0)" }],
        { duration: PUSH_MS, easing: PUSH_EASE },
      )
      animRef.current = anim
      anim.onfinish = () => {
        animRef.current = null
      }
    }
  }, [offset, ref])

  // The opening slide's held transform goes in the commit that lays the box
  // out at its new place — never a frame of both, or of neither.
  useLayoutEffect(() => {
    if (applied === offset && animRef.current && animRef.current.playState === "finished") {
      animRef.current.cancel()
      animRef.current = null
    }
  }, [applied, offset])

  return applied
}
