"use client"

import { useCallback, useMemo, useState } from "react"
import useSWR from "swr"
import { useHiddenPause, useRevalidateOnReturn } from "@/hooks/use-page-active"
import { lookup } from "@/lib/lookup/client"
import type { WeatherAnswer } from "@/lib/weather/types"

/**
 * METAR and TAF for some stations, asked only while `active` — the dashboard
 * on screen with a duty close enough for a TAF to cover it, or a panel open.
 * The server answers from its snapshot (at most ten minutes old), so asking
 * again inside five minutes is not worth a request; it asks again every ten
 * while on screen.
 *
 * `refresh` is the pilot's: it asks for FRESH weather (`fresh=1` — the server
 * pulls a snapshot over two minutes old) past every cache, and `refreshing`
 * says so until the answer lands. It used to revalidate the same key, which
 * the browser answered from its own cache: nothing moved and nothing said why
 * (the owner's report, 18 Nov 26).
 */
/**
 * The latest report of each station seen this session, so a set of stations
 * the deck has shown before answers in the render it is chosen. It used to
 * keep the PREVIOUS set's answer (`keepPreviousData`), which has nothing for
 * the new airports — the Airport card's METAR, wind and runway in use were
 * blank for the frames before the answer (the owner, Dec 2026: the card
 * "flashes but settling" as the timeline crosses duties).
 */
const seen = new Map<string, { metar?: WeatherAnswer["metar"][string]; taf?: WeatherAnswer["taf"][string]; answer: WeatherAnswer }>()

function remember(a: WeatherAnswer): WeatherAnswer {
  for (const [id, m] of Object.entries(a.metar)) seen.set(id, { ...seen.get(id), metar: m, answer: a })
  for (const [id, t] of Object.entries(a.taf)) seen.set(id, { ...seen.get(id), taf: t, answer: a })
  return a
}

/** An answer for `stations` from what has been seen, or null when none of them has. */
function fromSeen(key: string): WeatherAnswer | null {
  const ids = key.split(",").filter(Boolean)
  const hits = ids.map((id) => [id, seen.get(id)] as const).filter((h) => !!h[1])
  if (!hits.length) return null
  // The oldest contributing answer speaks for the set ("Checked …").
  const oldest = hits.reduce((o, [, h]) => (h!.answer.checkedAt < o.checkedAt ? h!.answer : o), hits[0][1]!.answer)
  const metar: WeatherAnswer["metar"] = {}
  const taf: WeatherAnswer["taf"] = {}
  for (const [id, h] of hits) {
    if (h!.metar) metar[id] = h!.metar
    if (h!.taf) taf[id] = h!.taf
  }
  return { ...oldest, metar, taf }
}

export function useAirportWeather(stations: readonly string[], active: boolean) {
  const key = active && stations.length > 0 ? `lookup:wx:${stations.join(",")}` : null
  // Paused, not switched off, behind another tab (`useHiddenPause`).
  const pause = useHiddenPause()
  const { data, error, isLoading, mutate } = useSWR<WeatherAnswer>(
    key,
    async () => {
      const result = await lookup.weather([...stations])
      if (!result.ok) throw new Error(result.error)
      return remember(result.data)
    },
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: true,
      dedupingInterval: 5 * 60_000,
      refreshInterval: 10 * 60_000,
      ...pause.swr,
    },
  )
  useRevalidateOnReturn(pause, mutate, 10 * 60_000)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const refresh = useCallback(() => {
    if (stations.length === 0) return
    setRefreshing(true)
    setRefreshFailed(false)
    void mutate(
      async () => {
        const result = await lookup.weather([...stations], { fresh: true })
        if (!result.ok) throw new Error(result.error)
        return remember(result.data)
      },
      { revalidate: false, rollbackOnError: false, populateCache: true },
    )
      .catch(() => setRefreshFailed(true))
      .finally(() => setRefreshing(false))
  }, [mutate, stations])
  const stationsKey = stations.join(",")
  const earlier = useMemo(() => (key && !data ? fromSeen(stationsKey) : null), [key, data, stationsKey])
  const shown = data ?? earlier
  return {
    weather: shown,
    /** Nothing to show: the first ask failed. */
    failed: !!error && !shown,
    /** The pilot's Refresh failed; what is shown is the answer before it. */
    refreshFailed,
    loading: isLoading,
    refreshing,
    refresh,
  }
}
