"use client"

import { useCallback, useEffect, useRef, useState, type RefObject, type UIEvent } from "react"
import { clearHeaderTitle, setHeaderTitle } from "@/lib/layout/header-title"

/**
 * Publishes a panel's large title to the header (see
 * `lib/layout/header-title.ts`).
 *
 * - `titleRef` goes on the large title, `spacerRef` on the scroller's
 *   `h-chrome-top` spacer (its parent is the scroller, unless `scrollerRef`
 *   names it).
 * - "fly" (the default): the entry carries the title element and its
 *   scroller, and the HEADER does the rest — it draws the title over the
 *   panel's own, follows the scroll, and lifts it into the bar
 *   (`components/header-title.tsx`). The panel does nothing per scroll.
 * - "fade": for a panel whose "title" is not a heading (the flight form's
 *   route row). Once that element has scrolled under the bar a small copy
 *   fades in; the distance is measured in a ResizeObserver callback and
 *   `onScroll` costs one comparison per event, writing only when the answer
 *   flips.
 */
export function useCollapsingTitle<T extends HTMLElement = HTMLHeadingElement>(
  key: string | null,
  title: string | undefined,
  scrollerRef?: RefObject<HTMLElement | null>,
  mode: "fly" | "fade" = "fly",
) {
  const [owner] = useState(() => Symbol("header-title"))
  const titleRef = useRef<T>(null)
  const spacerRef = useRef<HTMLDivElement>(null)
  const thresholdRef = useRef<number | null>(null)
  const collapsedRef = useRef(false)

  const publish = useCallback(
    (collapsed: boolean) => {
      if (!key || !title) return
      const titleEl = mode === "fly" ? titleRef.current : null
      const scroller = mode === "fly" ? (scrollerRef?.current ?? scrollParentOf(spacerRef.current)) : null
      setHeaderTitle(key, { title, mode, collapsed, titleEl, scroller, owner })
    },
    [key, title, mode, owner, scrollerRef]
  )

  const evaluate = useCallback(
    (scrollTop: number) => {
      const threshold = thresholdRef.current
      if (mode !== "fade" || !key || !title || threshold == null) return
      // Collapsed once the bulk of the title is under the bar — the last few
      // pixels are the descenders, and waiting for them reads as a lag.
      const collapsed = scrollTop > threshold - 8
      if (collapsed === collapsedRef.current) return
      collapsedRef.current = collapsed
      publish(collapsed)
    },
    [mode, key, title, publish]
  )

  useEffect(() => {
    if (!key || !title) return
    publish(collapsedRef.current)
    return () => clearHeaderTitle(key, owner)
  }, [key, title, owner, publish])

  useEffect(() => {
    if (mode !== "fade") return
    const titleEl = titleRef.current
    const spacer = spacerRef.current
    if (!titleEl || !spacer || !key || !title) return
    const ro = new ResizeObserver(() => {
      thresholdRef.current = titleEl.getBoundingClientRect().bottom - spacer.getBoundingClientRect().bottom
      // A restored scroll position may already be past it.
      const scroller = scrollerRef?.current ?? scrollParentOf(spacer)
      if (scroller) evaluate(scroller.scrollTop)
    })
    ro.observe(titleEl)
    ro.observe(spacer)
    return () => ro.disconnect()
  }, [mode, key, title, evaluate, scrollerRef])

  const onScroll = useCallback((e: UIEvent<HTMLElement>) => evaluate(e.currentTarget.scrollTop), [evaluate])

  return { titleRef, spacerRef, onScroll }
}

/** The nearest ancestor that scrolls vertically (the spacer may sit in a wrapper). */
function scrollParentOf(el: HTMLElement | null): HTMLElement | null {
  for (let n = el?.parentElement ?? null; n; n = n.parentElement) {
    const y = getComputedStyle(n).overflowY
    if (y === "auto" || y === "scroll") return n
  }
  return null
}

/**
 * A page with no large title (the Flight Deck: laid out to the height, it
 * never scrolls) still names itself in the bar, where every other page's
 * title docks (the owner, Dec 2026: "header and title for other pages that
 * now do not have them").
 */
export function useBarTitle(key: string | null, title: string) {
  const [owner] = useState(() => Symbol("header-title"))
  useEffect(() => {
    if (!key) return
    setHeaderTitle(key, { title, mode: "bar", collapsed: true, titleEl: null, scroller: null, owner })
    return () => clearHeaderTitle(key, owner)
  }, [key, title, owner])
}
