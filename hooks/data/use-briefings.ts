"use client"

/**
 * A flight's briefing, the NOTAM register and the route / airport notes
 * (`lib/briefing/`), read from IndexedDB through SWR like every other list.
 * Every key carries the `idb:` prefix, so a sync's `refreshAllData` brings
 * them up to date with what another device wrote.
 */

import { useCallback, useMemo, useSyncExternalStore } from "react"
import useSWR, { mutate as globalMutate } from "swr"
import { getBriefing, getBriefingNote, getNotamRegister, getRouteBriefings } from "@/lib/db"
import { checkDBReady, useDBReady } from "./use-db"
import { noteId } from "@/lib/briefing/ids"
import type { BriefingNoteRecord, BriefingNoteScope, BriefingRecord, NotamRecord } from "@/types/entities/briefing.types"

const OPTS = { revalidateOnFocus: false, revalidateOnMount: true, dedupingInterval: 0 } as const
const EMPTY_REGISTER: ReadonlyMap<string, NotamRecord> = new Map()

export const BRIEFING_KEYS = {
  one: (id: string) => `idb:briefing:${id}`,
  route: (dep: string, arr: string) => `idb:briefing:route:${dep.toUpperCase()}-${arr.toUpperCase()}`,
  register: "idb:notams",
  note: (scope: BriefingNoteScope, ref: string) => `idb:${noteId(scope, ref)}`,
}

/** A briefing by id; `null` once IndexedDB has answered that there is none. */
export function useBriefing(id: string | null) {
  const { isReady } = useDBReady()
  const { data, isLoading, mutate } = useSWR(
    isReady && id ? BRIEFING_KEYS.one(id) : null,
    async () => ((await checkDBReady()) && id ? ((await getBriefing(id)) ?? null) : null),
    OPTS,
  )
  // No id asks nothing, and is ANSWERED: none (the page opened bare — from a
  // bookmark, a reload — span on "loading" for ever, Dec 2026 audit).
  return { briefing: (id ? data : null) as BriefingRecord | null | undefined, isLoading, refresh: () => mutate() }
}

/**
 * The briefings kept for one route, newest first (`getRouteBriefings`) — the
 * starting points a flight can be prepared from before its own brief comes.
 */
export function useRouteBriefings(dep: string | null | undefined, arr: string | null | undefined): BriefingRecord[] | undefined {
  const { isReady } = useDBReady()
  const { data } = useSWR(
    isReady && dep && arr ? BRIEFING_KEYS.route(dep, arr) : null,
    async () => ((await checkDBReady()) && dep && arr ? await getRouteBriefings(dep, arr) : []),
    OPTS,
  )
  return dep && arr ? data : NO_BRIEFINGS
}

/*
 * The brief a flight is prepared from, when the pilot PICKED one (another
 * flight's, or "none") — per device, by the flight's briefing id. Unpicked,
 * the page takes the last one on the route (`latestOnRoute`). "none" = start
 * from nothing.
 */
const PICK_PREFIX = "ooo:brief-from:"
const pickListeners = new Set<() => void>()
const readPick = (flightId: string): string | null => {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage.getItem(PICK_PREFIX + flightId)
  } catch {
    return null
  }
}

/** The starting point the pilot picked for this flight — a briefing id, "none", or null (not picked). */
export function useStartingPick(flightId: string | null): [string | null, (pick: string | null) => void] {
  const subscribe = useCallback((cb: () => void) => {
    pickListeners.add(cb)
    return () => {
      pickListeners.delete(cb)
    }
  }, [])
  const pick = useSyncExternalStore(
    subscribe,
    () => (flightId ? readPick(flightId) : null),
    () => null,
  )
  const set = useCallback(
    (next: string | null) => {
      if (!flightId) return
      try {
        if (next === null) window.localStorage.removeItem(PICK_PREFIX + flightId)
        else window.localStorage.setItem(PICK_PREFIX + flightId, next)
      } catch {
        // Private mode: the pick lasts as long as the page does not re-read it.
      }
      pickListeners.forEach((l) => l())
    },
    [flightId],
  )
  return [pick, set]
}

/**
 * The briefings of several flights by id — the dashboard's duty, for the
 * alternates its OFPs plan. Read by key, never the whole table (each is ~65KB).
 */
/**
 * Each briefing as last read this session (`null` — read, none), so the
 * Flight Deck draws a duty it has shown before in the render the timeline
 * chooses it; a new key's read only replaces it (Dec 2026: the deck's rows
 * from a briefing came and went as the duties were scrolled through).
 */
const briefingSeen = new Map<string, BriefingRecord | null>()

export function useBriefingsByIds(ids: readonly string[]): BriefingRecord[] {
  const { isReady } = useDBReady()
  const { data } = useSWR(
    isReady && ids.length > 0 ? `idb:briefing:some:${ids.join("|")}` : null,
    async () => {
      if (!(await checkDBReady())) return []
      const found = await Promise.all(ids.map((id) => getBriefing(id)))
      found.forEach((r, i) => briefingSeen.set(ids[i], r ?? null))
      return found.filter((r): r is BriefingRecord => !!r)
    },
    OPTS,
  )
  const idsKey = ids.join("|")
  const earlier = useMemo(() => {
    if (!idsKey) return NO_BRIEFINGS
    const out = idsKey.split("|").map((id) => briefingSeen.get(id)).filter((r): r is BriefingRecord => !!r)
    return out.length ? out : NO_BRIEFINGS
  }, [idsKey])
  return data ?? earlier
}
const NO_BRIEFINGS: BriefingRecord[] = []

/**
 * The register, by record id. Fetched as an ARRAY and indexed here: SWR
 * compares a new answer with `dequal/lite`, which sees no keys on a `Map` and
 * calls any two equal — so a flag set and re-read was dropped as "unchanged".
 */
export function useNotamRegister(): ReadonlyMap<string, NotamRecord> {
  const { isReady } = useDBReady()
  const { data } = useSWR(
    isReady ? BRIEFING_KEYS.register : null,
    async () => ((await checkDBReady()) ? [...(await getNotamRegister()).values()] : []),
    OPTS,
  )
  return useMemo(() => (data ? new Map(data.map((r) => [r.id, r])) : EMPTY_REGISTER), [data])
}

export function useBriefingNote(scope: BriefingNoteScope, ref: string | null) {
  const { isReady } = useDBReady()
  const { data } = useSWR(
    isReady && ref ? BRIEFING_KEYS.note(scope, ref) : null,
    async () => ((await checkDBReady()) && ref ? ((await getBriefingNote(scope, ref)) ?? null) : null),
    OPTS,
  )
  return data as BriefingNoteRecord | null | undefined
}

/** Re-read every briefing cache after a write. */
export function refreshBriefingCaches() {
  return globalMutate((key) => typeof key === "string" && (key.startsWith("idb:briefing") || key === BRIEFING_KEYS.register || key.startsWith("idb:note:")))
}
