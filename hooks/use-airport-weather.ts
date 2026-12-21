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
 * The latest report of each station seen, so a set of stations the deck has
 * shown before answers in the render it is chosen. It used to keep the
 * PREVIOUS set's answer (`keepPreviousData`), which has nothing for the new
 * airports — the Airport card's METAR, wind and runway in use were blank for
 * the frames before the answer (the owner, Dec 2026: the card "flashes but
 * settling" as the timeline crosses duties).
 *
 * KEPT ON THE DEVICE (localStorage), not only in memory: weather is asked of
 * the server and never cached by the service worker (`/api/` is
 * network-only), so once iOS reloaded the installed app in the air the
 * Weather section read "No weather" and the wind card went blank — the last
 * destination and alternate METAR and TAF, exactly what is wanted at top of
 * descent (the audit, 21 Dec 2026). The saved copy shows with its age; a
 * fresh answer replaces it. Synchronous storage on purpose: the copy is there
 * in the first render after a cold start, before any request has failed.
 */
type AnswerMeta = Pick<WeatherAnswer, "fetchedAt" | "checkedAt" | "stale">
type Seen = { metar?: WeatherAnswer["metar"][string]; taf?: WeatherAnswer["taf"][string]; answer: AnswerMeta }

const STORE_KEY = "oooi:weather-seen:v1"
/** A report past this is no use to anyone, offline or not. */
const KEEP_MS = 36 * 3_600_000
/** A career's worth of airports would grow without end; a duty touches a handful. */
const KEEP_STATIONS = 60

const meta = (a: WeatherAnswer): AnswerMeta => ({ fetchedAt: a.fetchedAt, checkedAt: a.checkedAt, stale: a.stale })

function loadSeen(): Map<string, Seen> {
  const map = new Map<string, Seen>()
  if (typeof window === "undefined") return map
  try {
    const raw = window.localStorage.getItem(STORE_KEY)
    if (!raw) return map
    const now = Date.now()
    for (const [id, h] of Object.entries(JSON.parse(raw) as Record<string, Seen>)) {
      if (!h?.answer || typeof h.answer.checkedAt !== "number") continue
      if (now - h.answer.checkedAt > KEEP_MS) continue
      map.set(id, h)
    }
  } catch {
    // A copy that does not read is no copy; the next answer writes a new one.
  }
  return map
}

function saveSeen() {
  if (typeof window === "undefined") return
  try {
    const kept = [...seen.entries()].sort((a, b) => b[1].answer.checkedAt - a[1].answer.checkedAt).slice(0, KEEP_STATIONS)
    window.localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(kept)))
  } catch {
    // Storage full or refused (private mode): the in-memory copy still serves the session.
  }
}

const seen = loadSeen()

function remember(a: WeatherAnswer): WeatherAnswer {
  const m = meta(a)
  for (const [id, r] of Object.entries(a.metar)) seen.set(id, { ...seen.get(id), metar: r, answer: m })
  for (const [id, t] of Object.entries(a.taf)) seen.set(id, { ...seen.get(id), taf: t, answer: m })
  saveSeen()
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
    /** What is shown is the copy kept on the device: the ask failed (offline, or no internet). */
    saved: !data && !!earlier && !!error,
    /** Nothing to show: the first ask failed. */
    failed: !!error && !shown,
    /** The pilot's Refresh failed; what is shown is the answer before it. */
    refreshFailed,
    loading: isLoading,
    refreshing,
    refresh,
  }
}
