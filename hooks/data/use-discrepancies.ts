"use client"

import { useCallback } from "react"
import useSWR, { mutate } from "swr"
import { cache as swrCache } from "swr/_internal"
import {
  getAllDiscrepancies,
  getUnresolvedDiscrepancies,
  type Discrepancy,
} from "@/lib/db"
import { useDBReady, CACHE_KEYS, checkDBReady, keepUnchangedRows } from "./use-db"

/** One empty list, so "no data yet" is the same reference every render. */
const NONE: never[] = []

/**
 * Fetch all discrepancies from IndexedDB
 */
async function fetchDiscrepancies(): Promise<Discrepancy[]> {
  const ready = await checkDBReady()
  if (!ready) return []
  const discrepancies = await getAllDiscrepancies()
  console.log("[Discrepancies] Fetched from IndexedDB:", discrepancies.length)
  return keepUnchangedRows(CACHE_KEYS.discrepancies, discrepancies)
}

/** Read once at idle (`warmPageCaches`), so a page that reads this list
 *  draws complete on its first frame instead of empty and then filled. */
export async function warmDiscrepanciesCache(): Promise<void> {
  if (swrCache.get(CACHE_KEYS.discrepancies)) return
  if (!(await checkDBReady())) return
  await mutate(CACHE_KEYS.discrepancies, fetchDiscrepancies(), { revalidate: false })
}

/**
 * Fetch unresolved discrepancies
 */
async function fetchUnresolvedDiscrepancies(): Promise<Discrepancy[]> {
  const ready = await checkDBReady()
  if (!ready) return []
  return getUnresolvedDiscrepancies()
}

/**
 * Hook for all discrepancies
 */
export function useDiscrepancies() {
  const { isReady } = useDBReady()

  const {
    data,
    error,
    isLoading,
    mutate: mutateDiscrepancies,
  } = useSWR(isReady ? CACHE_KEYS.discrepancies : null, fetchDiscrepancies, {
    revalidateOnFocus: false,
    revalidateOnMount: true,
    dedupingInterval: 0,
  })

  const refresh = useCallback(() => {
    console.log("[Discrepancies] Refreshing...")
    // Revalidate WITHOUT clearing the cache. Passing `undefined` as data wipes it
    // first, which flips `isLoading` true and flashes this list's skeleton on every
    // background refresh — and hands out a NEW array reference even when nothing
    // changed, so SWR's deep `compare` can't hold the old one and every downstream
    // memo recomputes. `use-flights` has always done it this way; the rest had not.
    return mutateDiscrepancies()
  }, [mutateDiscrepancies])

  return {
    discrepancies: data ?? NONE,
    isLoading,
    error,
    refresh,
  }
}

/**
 * Hook for unresolved discrepancies only
 */
export function useUnresolvedDiscrepancies() {
  const { isReady } = useDBReady()

  const {
    data,
    error,
    isLoading,
    mutate: mutateDiscrepancies,
  } = useSWR(
    isReady ? `${CACHE_KEYS.discrepancies}:unresolved` : null,
    fetchUnresolvedDiscrepancies,
    {
      revalidateOnFocus: false,
      revalidateOnMount: true,
      dedupingInterval: 0,
    }
  )

  const refresh = useCallback(() => {
    // Revalidate WITHOUT clearing the cache. Passing `undefined` as data wipes it
    // first, which flips `isLoading` true and flashes this list's skeleton on every
    // background refresh — and hands out a NEW array reference even when nothing
    // changed, so SWR's deep `compare` can't hold the old one and every downstream
    // memo recomputes. `use-flights` has always done it this way; the rest had not.
    return mutateDiscrepancies()
  }, [mutateDiscrepancies])

  return {
    unresolvedDiscrepancies: data ?? NONE,
    isLoading,
    error,
    refresh,
  }
}
