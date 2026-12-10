"use client"

import { useSyncExternalStore } from "react"

/**
 * Which duty the Flight Deck is about — the one under the TIMELINE's pointer
 * (the owner, Nov 2026: "we can scroll and select a duty … when a duty is
 * selected, widgets change according to the selected duty"). It was a menu in
 * the header, and before that a menu over the flights tile's date line.
 *
 * A MODULE STORE, the `useArranging` shape: the timeline sets the duty its
 * pointer is on (`setChosenDuty`, a duty period's id — `null` is the default,
 * the duty in progress, else the next), and the page reads it back.
 */

let chosen: string | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function setChosenDuty(id: string | null): void {
  if (chosen === id) return
  chosen = id
  emit()
}

export function useChosenDuty(): string | null {
  return useSyncExternalStore(subscribe, () => chosen, () => null)
}
