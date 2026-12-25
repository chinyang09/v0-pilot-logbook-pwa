"use client"

/**
 * How late each airport is running now (`lookup.airportDelays`), asked while
 * the page is on screen and `enabled`, again every ten minutes. An airport
 * that could not be asked is left out, never read as on time.
 */

import useSWR from "swr"
import { useHiddenPause, useRevalidateOnReturn } from "@/hooks/use-page-active"
import type { Fr24AirportDelays } from "@/lib/fr24/types"
import { lookup } from "@/lib/lookup/client"

const EVERY_MS = 10 * 60_000
const NONE: Record<string, Fr24AirportDelays> = {}

export function useAirportDelays(icaos: readonly string[], enabled: boolean): Record<string, Fr24AirportDelays> {
  const ids = [...new Set(icaos.map((i) => i.toUpperCase()))].sort()
  const pause = useHiddenPause()
  const { data, mutate } = useSWR(
    enabled && ids.length ? `lookup:airport-delays:${ids.join(",")}` : null,
    async () => {
      const answers = await Promise.all(ids.map(async (id) => [id, await lookup.airportDelays(id)] as const))
      return Object.fromEntries(answers.flatMap(([id, a]) => (a.ok ? [[id, a.data] as const] : [])))
    },
    { revalidateOnFocus: false, refreshInterval: EVERY_MS, dedupingInterval: EVERY_MS / 2, ...pause.swr },
  )
  useRevalidateOnReturn(pause, mutate, EVERY_MS)
  return data ?? NONE
}
