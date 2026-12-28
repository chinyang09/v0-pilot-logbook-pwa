"use client"

import { useSyncExternalStore } from "react"
import { getResyncSeen, hasWholeLogbook, initializeDB, userDb } from "@/lib/db"
import { syncService } from "@/lib/sync/sync-service"

/**
 * Whether the whole logbook is on this device (`hasWholeLogbook`), one answer
 * for every reader: `null` until read, and while it is not, how much is here
 * and whether it is an old copy catching up (`resync`) or a first download.
 * Read every second and a half until it is whole: a slow link brings a page at
 * a time, and the sync speaks only at the end.
 */
export interface WholeLogbook {
  whole: boolean | null
  /** Flights here so far. */
  flights: number
  resync: boolean
  /** When anything last arrived, ms. */
  movedAt: number
}

const PENDING: WholeLogbook = { whole: null, flights: 0, resync: false, movedAt: 0 }
const EVERY_MS = 1500

let state = PENDING
let rows = -1
let timer: ReturnType<typeof setTimeout> | null = null
let stop: (() => void) | null = null
const listeners = new Set<() => void>()

async function look(): Promise<WholeLogbook> {
  if (await hasWholeLogbook()) return state.whole ? state : { ...state, whole: true }
  const [flights, seen, ...others] = await Promise.all([
    userDb.flights.count(),
    getResyncSeen(),
    userDb.personnel.count(),
    userDb.scheduleEntries.count(),
    userDb.briefings.count(),
    userDb.notams.count(),
  ])
  const sent = Object.values(seen ?? {}).reduce((n, ids) => n + (ids?.length ?? 0), 0)
  const all = others.reduce((n, c) => n + c, flights + sent)
  const moved = all !== rows
  rows = all
  const resync = seen !== null
  if (!moved && state.whole === false && state.resync === resync) return state
  return { whole: false, flights, resync, movedAt: moved ? Date.now() : state.movedAt }
}

async function read() {
  if (timer) clearTimeout(timer)
  timer = null
  try {
    if (await initializeDB()) {
      const next = await look()
      if (next !== state) {
        state = next
        listeners.forEach((l) => l())
      }
    }
  } catch {
    // Not readable yet: asked again below.
  }
  if (state.whole !== true && listeners.size > 0) timer ??= setTimeout(() => void read(), EVERY_MS)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    void read()
    // A device a month behind stops being whole while the app is open.
    stop = syncService.subscribe(() => void read())
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    stop?.()
    stop = null
    if (timer) clearTimeout(timer)
    timer = null
  }
}

export function useWholeLogbook(): WholeLogbook {
  return useSyncExternalStore(subscribe, () => state, () => PENDING)
}
