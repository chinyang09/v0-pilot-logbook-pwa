"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { EXIT_MS } from "@/lib/motion"

/**
 * Keep a surface drawn through its exit.
 *
 * A sheet or an alert that returns `null` the moment it closes vanishes in one
 * frame, and its scrim with it — the motion rule is that a leaving surface runs
 * `EXIT_MS` on the panel curve (design audit, Dec 2026). This holds the mount
 * for that long after `open` goes false and says so (`closing`), so the
 * surface can play its exit and then unmount.
 *
 * Opening is decided during render (no effect a frame late), so nothing
 * animates on a cold boot: a surface that mounts closed is simply not drawn.
 * Reduced motion drops the wait.
 */
export function useExitPresence(open: boolean, ms: number = EXIT_MS): { mounted: boolean; closing: boolean } {
  const [held, setHeld] = useState(open)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setHeld(true)
  }

  useEffect(() => {
    if (open || !held) return
    const reduced =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    const t = window.setTimeout(() => setHeld(false), reduced ? 0 : ms)
    return () => window.clearTimeout(t)
  }, [open, held, ms])

  return { mounted: open || held, closing: !open && held }
}

/**
 * For a surface its PARENT unmounts on close (`{open && <TimePicker/>}`):
 * play the exit first, then tell the parent. `leave()` marks the surface
 * leaving at once (draw it closed) and calls `onClosed` after `EXIT_MS`.
 */
export function useLeaveThen(onClosed: () => void, ms: number = EXIT_MS): [leaving: boolean, leave: () => void] {
  const [leaving, setLeaving] = useState(false)
  const onClosedRef = useRef(onClosed)
  useEffect(() => {
    onClosedRef.current = onClosed
  })
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const leave = useCallback(() => {
    setLeaving(true)
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => onClosedRef.current(), reduced ? 0 : ms)
  }, [ms])
  return [leaving, leave]
}
