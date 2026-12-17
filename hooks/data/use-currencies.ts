"use client"

import { useCallback } from "react"
import useSWR, { mutate } from "swr"
import { cache as swrCache } from "swr/_internal"
import {
  getAllCurrenciesWithStatus,
  type CurrencyWithStatus,
} from "@/lib/db"
import { useDBReady, CACHE_KEYS, checkDBReady, keepUnchangedRows } from "./use-db"
import { useHeldWhileHidden } from "@/hooks/use-page-active"

/** One empty list, so "no data yet" is the same reference every render. */
const NONE: never[] = []

/**
 * Fetch currencies from IndexedDB
 */
async function fetchCurrencies(): Promise<CurrencyWithStatus[]> {
  const ready = await checkDBReady()
  if (!ready) return []
  const currencies = await getAllCurrenciesWithStatus()
  console.log("[Currencies] Fetched from IndexedDB:", currencies.length)
  return keepUnchangedRows(CACHE_KEYS.currencies, currencies)
}

/** Read once at idle (`warmPageCaches`), so a page that reads this list
 *  draws complete on its first frame instead of empty and then filled. */
export async function warmCurrenciesCache(): Promise<void> {
  if (swrCache.get(CACHE_KEYS.currencies)) return
  if (!(await checkDBReady())) return
  await mutate(CACHE_KEYS.currencies, fetchCurrencies(), { revalidate: false })
}

/**
 * Hook for all currencies with status
 */
export function useCurrencies() {
  const { isReady } = useDBReady()

  const {
    data,
    error,
    isLoading,
    mutate: mutateCurrencies,
  } = useSWR(isReady ? CACHE_KEYS.currencies : null, fetchCurrencies, {
    revalidateOnFocus: false,
    revalidateOnMount: true,
    dedupingInterval: 0,
  })

  const refresh = useCallback(() => {
    console.log("[Currencies] Refreshing...")
    // Revalidate WITHOUT clearing the cache. Passing `undefined` as data wipes it
    // first, which flips `isLoading` true and flashes this list's skeleton on every
    // background refresh — and hands out a NEW array reference even when nothing
    // changed, so SWR's deep `compare` can't hold the old one and every downstream
    // memo recomputes. `use-flights` has always done it this way; the rest had not.
    return mutateCurrencies()
  }, [mutateCurrencies])

  // Held while this page is behind another tab — see `useHeldWhileHidden`.
  const live = useHeldWhileHidden(data)

  return {
    currencies: live ?? NONE,
    isLoading,
    error,
    refresh,
  }
}
