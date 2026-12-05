"use client"

/**
 * The gates the Flight Deck has seen, per leg end, kept on the device
 * (`ooo:gates-seen:v1`) so a change is still named after the app was closed
 * and opened again (`lib/utils/dashboard/gate-changes.ts`). A module store:
 * the dashboard writes what it sees, every ticket reads the same record.
 */

import { useSyncExternalStore } from "react"
import { noteGate, pruneGates, type SeenGates } from "@/lib/utils/dashboard/gate-changes"

const KEY = "ooo:gates-seen:v1"
const EMPTY: SeenGates = {}
let state: SeenGates | null = null
const listeners = new Set<() => void>()

function load(): SeenGates {
  if (state) return state
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null
    state = pruneGates(raw ? (JSON.parse(raw) as SeenGates) : {}, Date.now())
  } catch {
    state = {}
  }
  return state
}

/** Note the published gates just seen; writes (and tells the tickets) only when something moved. */
export function recordGates(entries: ReadonlyArray<{ key: string; gate: string }>, now = Date.now()) {
  const before = load()
  let next = before
  for (const e of entries) next = noteGate(next, e.key, e.gate, now)
  if (next === before) return
  state = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Storage blocked: the change is still named until the page closes.
  }
  for (const l of listeners) l()
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** Every gate seen, and what a changed one was. */
export function useSeenGates(): SeenGates {
  return useSyncExternalStore(subscribe, load, () => EMPTY)
}
