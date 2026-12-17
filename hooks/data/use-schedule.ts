"use client"

import { useCallback } from "react"
import useSWR, { mutate } from "swr"
import { cache as swrCache } from "swr/_internal"
import {
  getAllScheduleEntries,
  type ScheduleEntry,
} from "@/lib/db"
import { useDBReady, CACHE_KEYS, checkDBReady, keepUnchangedRows } from "./use-db"
import { useHeldWhileHidden } from "@/hooks/use-page-active"

/** One empty list, so "no data yet" is the same reference every render. */
const NONE: never[] = []

/**
 * Fetch schedule entries from IndexedDB
 */
async function fetchScheduleEntries(): Promise<ScheduleEntry[]> {
  const ready = await checkDBReady()
  if (!ready) return []
  const entries = await getAllScheduleEntries()
  console.log("[Schedule] Fetched from IndexedDB:", entries.length)
  return keepUnchangedRows(CACHE_KEYS.schedule, entries)
}

/** Read once at idle (`warmPageCaches`), so a page that reads this list
 *  draws complete on its first frame instead of empty and then filled. */
export async function warmScheduleCache(): Promise<void> {
  if (swrCache.get(CACHE_KEYS.schedule)) return
  if (!(await checkDBReady())) return
  await mutate(CACHE_KEYS.schedule, fetchScheduleEntries(), { revalidate: false })
}

/**
 * Hook for schedule entries data
 */
export function useScheduleEntries() {
  const { isReady } = useDBReady()

  const {
    data,
    error,
    isLoading,
    mutate: mutateEntries,
  } = useSWR(isReady ? CACHE_KEYS.schedule : null, fetchScheduleEntries, {
    revalidateOnFocus: false,
    revalidateOnMount: true,
    dedupingInterval: 0,
  })

  const refresh = useCallback(() => {
    console.log("[Schedule] Refreshing...")
    // Revalidate WITHOUT clearing the cache. Passing `undefined` as data wipes it
    // first, which flips `isLoading` true and flashes this list's skeleton on every
    // background refresh — and hands out a NEW array reference even when nothing
    // changed, so SWR's deep `compare` can't hold the old one and every downstream
    // memo recomputes. `use-flights` has always done it this way; the rest had not.
    return mutateEntries()
  }, [mutateEntries])

  // Held while this page is behind another tab — see `useHeldWhileHidden`.
  const live = useHeldWhileHidden(data)

  return {
    scheduleEntries: live ?? NONE,
    isLoading,
    error,
    refresh,
  }
}
