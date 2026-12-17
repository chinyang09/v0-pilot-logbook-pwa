"use client"

/**
 * A flight's briefing, the NOTAM register and the route / airport notes
 * (`lib/briefing/`), read from IndexedDB through SWR like every other list.
 * Every key carries the `idb:` prefix, so a sync's `refreshAllData` brings
 * them up to date with what another device wrote.
 */

import { useMemo } from "react"
import useSWR, { mutate as globalMutate } from "swr"
import { getBriefing, getBriefingNote, getNotamRegister } from "@/lib/db"
import { checkDBReady, useDBReady } from "./use-db"
import { noteId } from "@/lib/briefing/ids"
import type { BriefingNoteRecord, BriefingRecord, NotamRecord } from "@/types/entities/briefing.types"

const OPTS = { revalidateOnFocus: false, revalidateOnMount: true, dedupingInterval: 0 } as const
const EMPTY_REGISTER: ReadonlyMap<string, NotamRecord> = new Map()

export const BRIEFING_KEYS = {
  one: (id: string) => `idb:briefing:${id}`,
  register: "idb:notams",
  note: (scope: "route" | "airport", ref: string) => `idb:${noteId(scope, ref)}`,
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

export function useBriefingNote(scope: "route" | "airport", ref: string | null) {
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
