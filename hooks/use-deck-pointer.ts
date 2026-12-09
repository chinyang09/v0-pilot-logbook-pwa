"use client"

import { useSyncExternalStore } from "react"

/**
 * The Flight Deck's TIMELINE pointer (the owner, Nov 2026: "a working
 * timeline, similar to that of FDP … we can scroll and select a duty, and the
 * widgets all work around the scrollable timeline … limits also change as we
 * scroll").
 *
 * A MODULE STORE, the `useArranging` shape, so the one tile that follows the
 * pointer minute by minute (the limits) re-renders on its own and nothing
 * else does: the page reads the DUTY under the pointer (`useChosenDuty`),
 * which changes only when the pointer crosses into another duty.
 *
 * | | |
 * |---|---|
 * | `pointer` | the instant under the timeline's centre line while the pilot has scrolled it; `null` while it follows NOW |
 * | `settled` | the same, once the scroll has come to rest — what the tiles' edges are judged at |
 * | `nowRequest` | bumped by the header's Now button: the timeline scrolls back and follows now again |
 * | `atRequest` | an instant a card asked the timeline to go to (a tapped time — the owner, Dec 2026: "tapping on report, in, max scrolls timeline to specific time") |
 */

let pointer: number | null = null
let settled: number | null = null
let nowRequest = 0
let atRequest: { ms: number; n: number } | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function setDeckPointer(ms: number | null): void {
  if (pointer === ms) return
  pointer = ms
  emit()
}

export function setDeckSettled(ms: number | null): void {
  if (settled === ms) return
  settled = ms
  emit()
}

/** Back to now: the timeline scrolls home and follows the clock again. */
export function requestDeckNow(): void {
  nowRequest++
  emit()
}

/** Bring `ms` to the timeline's pointer — a time tapped in a card. */
export function requestDeckAt(ms: number): void {
  if (!Number.isFinite(ms)) return
  atRequest = { ms, n: (atRequest?.n ?? 0) + 1 }
  emit()
}

export function useDeckAtRequest(): { ms: number; n: number } | null {
  return useSyncExternalStore(subscribe, () => atRequest, () => null)
}

/** The pointer as it stands, outside React (a gesture's handlers read it without re-rendering for it). */
export function getDeckPointer(): number | null {
  return pointer
}

/** The instant under the pointer, or null while it follows now — changes every frame of a scroll. */
export function useDeckPointer(): number | null {
  return useSyncExternalStore(subscribe, () => pointer, () => null)
}

/** The pointer once the timeline has come to rest (null: now). */
export function useDeckSettled(): number | null {
  return useSyncExternalStore(subscribe, () => settled, () => null)
}

/** True while the pointer has been scrolled away from now — the header's Now button shows. */
export function useDeckDetached(): boolean {
  return useSyncExternalStore(subscribe, () => settled !== null, () => false)
}

export function useDeckNowRequest(): number {
  return useSyncExternalStore(subscribe, () => nowRequest, () => 0)
}

/**
 * The pointer read through `key` (a stable function): the caller re-renders
 * only when the KEY changes — the minute, the day — not on every frame of a
 * scroll, yet in the scroll itself, not once it has come to rest (the owner,
 * Dec 2026: "calculation realtime … it doesn't change until after scrolling
 * stops"). `null` while the pointer follows now.
 */
export function useDeckPointerKey<K extends string | number>(key: (ms: number) => K): K | null {
  return useSyncExternalStore(
    subscribe,
    () => (pointer === null ? null : key(pointer)),
    () => null,
  )
}

const minuteOf = (ms: number) => Math.floor(ms / 60_000) * 60_000

/** The pointer to the minute (null: now) — for a face that reads the instant, re-rendered once a minute crossed. */
export function useDeckPointerMinute(): number | null {
  return useDeckPointerKey(minuteOf)
}
