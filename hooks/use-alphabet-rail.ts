"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react"
import type { Virtualizer } from "@tanstack/react-virtual"
import { FAST_SCROLL_TOP_KEY } from "@/components/ui/fast-scroll"
import { scrollToIndexSettled, scrollToTop } from "@/lib/utils/virtual-scroll"

/** The rail letter a name files under: A–Z, else "#". */
export const railLetter = (s: string | null | undefined): string => {
  const c = s?.[0]?.toUpperCase()
  return c && /[A-Z]/.test(c) ? c : "#"
}

/**
 * The A–Z rail of a virtualised reference list (aircraft, airports, crew):
 * which letter is lit as the list scrolls, and where a tap on a letter goes.
 * The three pages each carried a copy of this (Dec 2026 audit).
 *
 * - `rows` is the list on screen, `browse` the alphabetical list the rail
 *   indexes (the same list unless searching).
 * - `letterOf` names a row's letter, or `null` for a row that has none (a
 *   pinned favourite) — keep it a STABLE function.
 * - While the rail itself is driving the scroll, the scroll does not move the
 *   lit letter (it would flicker through the letters passed on the way).
 */
export function useAlphabetRail<T>({
  scrollRef,
  virtualizer,
  rows,
  browse,
  letterOf,
  scrollMargin,
  searching,
}: {
  scrollRef: RefObject<HTMLElement | null>
  virtualizer: Virtualizer<HTMLElement, Element>
  rows: T[]
  browse: T[]
  letterOf: (row: T) => string | null
  scrollMargin: number
  searching: boolean
}) {
  const [activeKey, setActiveKey] = useState<string | undefined>(undefined)
  const railScrollingRef = useRef(false)

  const indexOf = useMemo(() => {
    const map = new Map<string, number>()
    browse.forEach((row, i) => {
      const letter = letterOf(row)
      if (letter && !map.has(letter)) map.set(letter, i)
    })
    return map
  }, [browse, letterOf])

  useEffect(() => {
    if (searching) return
    const el = scrollRef.current
    if (!el) return
    let ticking = false
    const onScroll = () => {
      if (ticking || railScrollingRef.current) return
      ticking = true
      requestAnimationFrame(() => {
        ticking = false
        const items = virtualizer.getVirtualItems()
        if (items.length === 0) return
        const offset = virtualizer.scrollOffset ?? 0
        // The first row on screen (overscan rows above it skipped).
        const top = items.find((item) => item.start + scrollMargin >= offset) ?? items[0]
        const row = rows[top.index]
        const letter = row === undefined ? null : letterOf(row)
        if (letter) setActiveKey(letter)
      })
    }
    el.addEventListener("scroll", onScroll, { passive: true })
    onScroll()
    return () => el.removeEventListener("scroll", onScroll)
  }, [rows, searching, virtualizer, scrollMargin, letterOf, scrollRef])

  const select = useCallback(
    (letter: string) => {
      railScrollingRef.current = true
      setActiveKey(letter)
      // ★ is the pinned block at the very top, which has no letter of its own.
      if (letter === FAST_SCROLL_TOP_KEY) {
        scrollToTop(virtualizer)
        setTimeout(() => (railScrollingRef.current = false), 150)
        return
      }
      const index = indexOf.get(letter)
      // Settled, not a single call: one scrollToIndex lands short of the letter (see lib/utils/virtual-scroll).
      if (index !== undefined) scrollToIndexSettled(virtualizer, index)
      setTimeout(() => (railScrollingRef.current = false), 250)
    },
    [indexOf, virtualizer],
  )

  return { activeKey, select }
}
