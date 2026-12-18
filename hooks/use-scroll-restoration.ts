"use client"

import { useCallback, useRef, type RefCallback, type UIEvent } from "react"

const PREFIX = "scroll-pos:"

/**
 * Remembers a scroll container's position per key (typically the route pathname)
 * and restores it when the element re-mounts — so returning to a page lands you
 * back where you left off, without keeping the page mounted.
 *
 * Backed by sessionStorage, so positions reset when the PWA/tab is closed.
 *
 * Returns a `ref` to attach to the scroll element and an `onScroll` handler to
 * wire onto it. Both compose cleanly with a page's existing ref/onScroll.
 *
 * Restoration happens inside the ref callback, which React invokes during the
 * commit — AFTER the element's children (page content, rendered synchronously
 * from the SWR/Dexie cache) are in the DOM but BEFORE the browser paints. Setting
 * scrollTop there is invisible, so there is no flash at the top before jumping to
 * the saved offset. (The ref callback also never runs during SSR.)
 *
 * @param key Stable key for this scroll context, or null to disable.
 */
export function useScrollRestoration(key: string | null) {
  const elRef = useRef<HTMLElement | null>(null)
  const latestTopRef = useRef(0)
  const rafPendingRef = useRef(false)
  const didRestoreRef = useRef(false)
  /** Stops a restore still waiting for the page to grow (`keepRestoring`). */
  const pendingRef = useRef<(() => void) | null>(null)
  const storageKey = key ? PREFIX + key : null

  const ref = useCallback<RefCallback<HTMLElement>>(
    (node) => {
      if (node) {
        elRef.current = node
        // Restore once, synchronously, before the first paint of this mount.
        if (storageKey && !didRestoreRef.current) {
          didRestoreRef.current = true
          const saved = sessionStorage.getItem(storageKey)
          const top = saved === null ? 0 : Number(saved)
          latestTopRef.current = Number.isFinite(top) ? top : 0
          if (latestTopRef.current > 0) {
            // A page with a large title gets its room to dock a frame later
            // (`data-title-room`, header-title.tsx); lend it that room now,
            // or the first frame paints at the top with the title large.
            // The header's own figure replaces this as soon as it is set.
            const room = node.querySelector<HTMLElement>("[data-title-room]")
            if (room && !room.style.minHeight) room.style.minHeight = `${node.clientHeight + latestTopRef.current}px`
            node.scrollTop = latestTopRef.current
            if (node.scrollTop < latestTopRef.current - 1) keepRestoring(node, latestTopRef.current, pendingRef)
          }
        }
      } else {
        pendingRef.current?.()
        // Unmount: persist the final position so navigating away always saves.
        if (storageKey) {
          try {
            sessionStorage.setItem(storageKey, String(latestTopRef.current))
          } catch {
            // Ignore storage errors
          }
        }
        elRef.current = null
      }
    },
    [storageKey]
  )

  const onScroll = useCallback(
    (e: UIEvent<HTMLElement>) => {
      if (!storageKey) return
      // A restore still landing: its own clamped steps are not a position
      // to remember.
      if (pendingRef.current) return
      latestTopRef.current = e.currentTarget.scrollTop
      // Throttle writes to at most once per frame to avoid scroll jank.
      if (rafPendingRef.current) return
      rafPendingRef.current = true
      requestAnimationFrame(() => {
        rafPendingRef.current = false
        try {
          sessionStorage.setItem(storageKey, String(latestTopRef.current))
        } catch {
          // Ignore storage errors
        }
      })
    },
    [storageKey]
  )

  return { ref, onScroll }
}

/**
 * A saved position the page cannot reach YET — its content is still arriving
 * (the FDP page's chart), or the room a large title needs to dock into the
 * bar is set a frame later (`data-title-room`, header-title.tsx). Set at
 * mount, the scroll was clamped short of it, so a page left with its title in
 * the bar came back with it large (the owner, Dec 2026: "it should remember
 * if it is header or title"). The position is applied again each time the
 * page grows, until it lands, the pilot touches the page, or a couple of
 * seconds pass.
 */
function keepRestoring(node: HTMLElement, top: number, pendingRef: { current: (() => void) | null }) {
  const stop = () => {
    ro.disconnect()
    window.clearTimeout(timer)
    for (const t of INPUTS) node.removeEventListener(t, stop)
    if (pendingRef.current === stop) pendingRef.current = null
  }
  const ro = new ResizeObserver(() => {
    node.scrollTop = top
    if (node.scrollTop >= top - 1) stop()
  })
  ro.observe(node)
  const content = node.querySelector<HTMLElement>("[data-title-room]") ?? (node.firstElementChild as HTMLElement | null)
  if (content) ro.observe(content)
  for (const el of node.children) if (el !== content) ro.observe(el)
  const timer = window.setTimeout(stop, 2500)
  for (const t of INPUTS) node.addEventListener(t, stop, { passive: true })
  pendingRef.current = stop
}

const INPUTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const
