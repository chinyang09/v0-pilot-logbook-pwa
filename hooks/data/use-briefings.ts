"use client"

/**
 * A flight's briefing, the NOTAM register and the route / airport notes
 * (`lib/briefing/`), read from IndexedDB through SWR like every other list.
 * Every key carries the `idb:` prefix, so a sync's `refreshAllData` brings
 * them up to date with what another device wrote.
 */

import { useCallback, useMemo, useSyncExternalStore } from "react"
import useSWR, { mutate as globalMutate } from "swr"
import { getBriefingNote, getFlightBriefing, getBriefingNotesByIds, getNotamRegister, getNotamsAt, getPlaceNotes, getBriefingsDated, getRouteBriefings, getRouteNotes, getBriefTrips } from "@/lib/db"
import { checkDBReady, useDBReady } from "./use-db"
import { noteId } from "@/lib/briefing/ids"
import { lastBulletin, runwaysShut, type RunwayShut } from "@/lib/briefing/runways-shut"
import type { Notam } from "@/lib/briefing/types"
import { usePreferences } from "@/components/providers/preferences-provider"
import { formatDayAt } from "@/lib/utils/date"
import { formatInstant } from "@/lib/utils/tz-format"
import type { BriefTrip } from "@/lib/briefing/brief-trips"
import type { BriefingNoteRecord, BriefingNoteScope, BriefingRecord, NotamRecord } from "@/types/entities/briefing.types"

const OPTS = { revalidateOnFocus: false, revalidateOnMount: true, dedupingInterval: 0 } as const
const EMPTY_REGISTER: ReadonlyMap<string, NotamRecord> = new Map()

export const BRIEFING_KEYS = {
  one: (id: string) => `idb:briefing:${id}`,
  route: (dep: string, arr: string) => `idb:briefing:route:${dep.toUpperCase()}-${arr.toUpperCase()}`,
  register: "idb:notams",
  note: (scope: BriefingNoteScope, ref: string) => `idb:${noteId(scope, ref)}`,
}

/** A flight's briefing by the flight's own briefing id (`getFlightBriefing`); `null` once IndexedDB has answered that there is none. */
export function useBriefing(id: string | null) {
  const { isReady } = useDBReady()
  const { data, isLoading, mutate } = useSWR(
    isReady && id ? BRIEFING_KEYS.one(id) : null,
    async () => ((await checkDBReady()) && id ? ((await getFlightBriefing(id)) ?? null) : null),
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

/** The packages of the days up to a flight's own, for a newer bulletin than it has (`freshBulletin`). Null asks nothing. */
export function useBriefingsBefore(date: string | null, days = 2): BriefingRecord[] {
  const { isReady } = useDBReady()
  const { data } = useSWR(
    isReady && date ? `idb:briefing:before:${date}:${days}` : null,
    async () => ((await checkDBReady()) && date ? await getBriefingsDated(new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10), date) : []),
    OPTS,
  )
  return data ?? NO_BRIEFINGS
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
 * Each briefing as last read this session (`null` — read, none), so the
 * Flight Deck draws a duty it has shown before in the render the timeline
 * chooses it; a new key's read only replaces it (Dec 2026: the deck's rows
 * from a briefing came and went as the duties were scrolled through).
 */
const briefingSeen = new Map<string, BriefingRecord | null>()

/** The briefings of several flights, each under the FLIGHT's briefing id it was asked by. Read by key, never the whole table (each is ~65KB). */
export function useBriefingsByIds(ids: readonly string[]): ReadonlyMap<string, BriefingRecord> {
  const { isReady } = useDBReady()
  const { data } = useSWR(
    isReady && ids.length > 0 ? `idb:briefing:some:${ids.join("|")}` : null,
    async () => {
      if (!(await checkDBReady())) return []
      const found = await Promise.all(ids.map((id) => getFlightBriefing(id)))
      found.forEach((r, i) => briefingSeen.set(ids[i], r ?? null))
      return found.flatMap((r, i) => (r ? [{ id: ids[i], r }] : []))
    },
    OPTS,
  )
  const idsKey = ids.join("|")
  return useMemo(() => {
    const held = data ?? (idsKey ? idsKey.split("|").flatMap((id) => { const r = briefingSeen.get(id); return r ? [{ id, r }] : [] }) : [])
    return held.length ? new Map(held.map((x) => [x.id, x.r])) : NONE_BY_ID
  }, [data, idsKey])
}
const NONE_BY_ID: ReadonlyMap<string, BriefingRecord> = new Map()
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

/** Each airport's records as last read this session, for the render a duty is chosen in (as `briefingSeen`). */
const notamsSeen = new Map<string, NotamRecord[]>()

/**
 * The runways shut at an airport at `atMs`, with when each opens and in the
 * pilot's words: off `own`, the flight's own bulletin, else off the last one
 * over that airport that any brief brought (`lastBulletin`).
 */
export function useRunwaysShut(icao: string | null, atMs: number | null | undefined, own?: readonly Notam[] | null) {
  const { isReady } = useDBReady()
  const display = usePreferences().preferences?.display
  const { data } = useSWR(
    isReady && icao && !own ? `${BRIEFING_KEYS.register}:at:${icao}` : null,
    async () => {
      const rows = (await checkDBReady()) && icao ? await getNotamsAt(icao) : []
      if (icao) notamsSeen.set(icao, rows)
      return rows
    },
    OPTS,
  )
  const rows = own ?? data ?? (icao ? notamsSeen.get(icao) : undefined)
  // To five minutes: the clock ticks each one, and nothing opens by the minute.
  const at = atMs == null ? null : Math.floor(atMs / 300_000) * 300_000
  const shut = useMemo(
    () => (rows?.length && icao && at !== null ? runwaysShut(own ? rows.filter((n) => n.location === icao) : lastBulletin(rows as NotamRecord[]), at) : NONE_SHUT),
    [rows, own, icao, at],
  )
  const words = useCallback(
    (s: RunwayShut) =>
      s.untilMs === null
        ? "closed"
        : `closed until ${s.long ? formatDayAt(s.untilMs, display?.useZuluTime === false ? undefined : "UTC", { weekday: false }) : formatInstant(s.untilMs, display)}`,
    [display],
  )
  return { shut, words }
}
const NONE_SHUT: ReadonlyMap<string, RunwayShut> = new Map()

export function useBriefingNote(scope: BriefingNoteScope, ref: string | null) {
  const { isReady } = useDBReady()
  const { data } = useSWR(
    isReady && ref ? BRIEFING_KEYS.note(scope, ref) : null,
    async () => ((await checkDBReady()) && ref ? ((await getBriefingNote(scope, ref)) ?? null) : null),
    OPTS,
  )
  return data as BriefingNoteRecord | null | undefined
}

/** Each note as last read this session, for the render a duty is chosen in (as `briefingSeen`). */
const noteSeen = new Map<string, BriefingNoteRecord | null>()
const NO_NOTES: ReadonlyMap<string, BriefingNoteRecord> = new Map()

/** Several route and airport notes by record id (`noteId`) — the Flight Deck's duty. */
export function useBriefingNotesByIds(ids: readonly string[]): ReadonlyMap<string, BriefingNoteRecord> {
  const { isReady } = useDBReady()
  const idsKey = [...new Set(ids)].join("|")
  const { data } = useSWR(
    isReady && idsKey ? `idb:note:some:${idsKey}` : null,
    async () => {
      if (!(await checkDBReady())) return []
      const wanted = idsKey.split("|")
      const found = await getBriefingNotesByIds(wanted)
      for (const id of wanted) noteSeen.set(id, found.find((n) => n.id === id) ?? null)
      return found
    },
    OPTS,
  )
  return useMemo(() => {
    const held = data ?? (idsKey ? idsKey.split("|").map((id) => noteSeen.get(id)).filter((n): n is BriefingNoteRecord => !!n) : [])
    return held.length ? new Map(held.map((n) => [n.id, n])) : NO_NOTES
  }, [data, idsKey])
}

/** Every route's notes, while `on` — what a new route's SID or STAR can start from. */
export function useRouteNotes(on: boolean): readonly BriefingNoteRecord[] {
  const { isReady } = useDBReady()
  const { data } = useSWR(isReady && on ? "idb:note:routes" : null, async () => ((await checkDBReady()) ? await getRouteNotes() : []), OPTS)
  return data ?? NO_ROUTE_NOTES
}
const NO_ROUTE_NOTES: readonly BriefingNoteRecord[] = []

/** Every route's and airport's notes; undefined until they are read. */
export function usePlaceNotes(): readonly BriefingNoteRecord[] | undefined {
  const { isReady } = useDBReady()
  const { data } = useSWR(isReady ? "idb:note:places" : null, async () => ((await checkDBReady()) ? await getPlaceNotes() : []), OPTS)
  return data
}

const NO_TRIPS: readonly BriefTrip[] = []

/** The flight times the briefs of the last days and those ahead plan. One read for every reader. */
export function useBriefTrips(): readonly BriefTrip[] {
  const { isReady } = useDBReady()
  const { data } = useSWR(
    isReady ? "idb:briefing:trips" : null,
    async () => ((await checkDBReady()) ? await getBriefTrips(new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10)) : []),
    { ...OPTS, dedupingInterval: 60_000 },
  )
  return data ?? NO_TRIPS
}

/** Re-read every briefing cache after a write. */
export function refreshBriefingCaches() {
  return globalMutate((key) => typeof key === "string" && (key.startsWith("idb:briefing") || key === BRIEFING_KEYS.register || key.startsWith("idb:note:")))
}
