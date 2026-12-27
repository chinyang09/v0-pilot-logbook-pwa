"use client"

import { useEffect, useMemo, useRef } from "react"
import useSWR from "swr"
import { useHiddenPause, useRevalidateOnReturn } from "@/hooks/use-page-active"
import { lookup } from "@/lib/lookup/client"
import { airportRunways } from "@/lib/runways/ends"
import { RUNWAYS_MAX_IDS, type RunwayGeo } from "@/lib/runways/parse"

/**
 * The runways of the airports a duty touches: which there are, how long, their
 * thresholds, true headings and elevations (`/api/lookup/runways`).
 *
 * Kept on the device per airport and asked again after a week; until a newer
 * answer is in, and whenever none can be had (a layover, the cruise), the one
 * held stands however old. An answer that is not the whole of it — the
 * server's store not loaded, or this airport still being asked about
 * (`pending`) — is not kept, and is asked again.
 */
const FRESH_MS = 7 * 24 * 3600_000
/** An airport still being asked about is in a few seconds later. */
const PENDING_MS = 5_000
const PENDING_ASKS = 6
/** v2: names and lengths settled from two sources (Dec 2026); v1 was one source's alone. */
const keyOf = (icao: string) => `ooo:runways:v2:${icao}`

function kept(icao: string): { fresh: boolean; runways: RunwayGeo[] | null } | undefined {
  try {
    const raw = window.localStorage.getItem(keyOf(icao))
    if (!raw) return undefined
    const { at, runways } = JSON.parse(raw) as { at: number; runways: RunwayGeo[] | null }
    return { fresh: Date.now() - at < FRESH_MS, runways }
  } catch {
    return undefined
  }
}

interface Answer {
  byId: Record<string, RunwayGeo[] | null>
  /** When it was asked, where some airport's answer is not the whole of it yet; else 0. */
  waiting: number
}

async function fetchRunways(ids: string[]): Promise<Answer> {
  const out: Record<string, RunwayGeo[] | null> = {}
  const ask: string[] = []
  for (const id of ids) {
    const k = kept(id)
    if (k) out[id] = k.runways
    if (!k?.fresh) ask.push(id)
  }
  if (ask.length === 0) return { byId: out, waiting: 0 }
  // The route takes RUNWAYS_MAX_IDS at a time; a briefing's weather list can be more.
  const chunks: string[][] = []
  for (let i = 0; i < ask.length; i += RUNWAYS_MAX_IDS) chunks.push(ask.slice(i, i + RUNWAYS_MAX_IDS))
  const answers = await Promise.all(chunks.map((c) => lookup.runways(c)))
  const failed = answers.find((r) => !r.ok)
  if (failed && !failed.ok && !Object.keys(out).length && answers.every((r) => !r.ok)) throw new Error(failed.error)
  let waiting = 0
  for (const res of answers) {
    if (!res.ok) continue
    const pending = new Set(res.data.pending ?? [])
    for (const [id, runways] of Object.entries(res.data.data)) {
      const whole = res.data.loaded && !pending.has(id)
      if (!whole) {
        waiting = Date.now()
        if (id in out) continue
      }
      out[id] = runways
      if (!whole) continue
      try {
        window.localStorage.setItem(keyOf(id), JSON.stringify({ at: Date.now(), runways }))
        window.localStorage.removeItem(`ooo:runways:v1:${id}`)
        // The weather source's own runway list, read until 27 Dec 2026.
        window.localStorage.removeItem(`ooo:airport-info:${id}`)
      } catch {
        // Kept for this session only.
      }
    }
  }
  return { byId: out, waiting }
}

const NONE: Record<string, RunwayGeo[] | null> = {}

export function useRunways(icaos: readonly string[], enabled: boolean): Record<string, RunwayGeo[] | null> {
  const ids = [...new Set(icaos.map((i) => i.toUpperCase()))].sort()
  // Paused, not switched off, behind another tab (`useHiddenPause`).
  const pause = useHiddenPause()
  const { data, mutate } = useSWR(enabled && ids.length ? `lookup:runways:${ids.join(",")}` : null, () => fetchRunways(ids), {
    revalidateOnFocus: false,
    errorRetryCount: 4,
    errorRetryInterval: 5_000,
    dedupingInterval: 10_000,
    ...pause.swr,
  })
  useRevalidateOnReturn(pause, mutate, 30 * 60_000)
  // A timer of its own: SWR's interval starts over with every render of the deck.
  const waiting = data?.waiting ?? 0
  const key = ids.join(",")
  const asks = useRef({ key, n: 0 })
  useEffect(() => {
    if (asks.current.key !== key) asks.current = { key, n: 0 }
    if (!waiting || asks.current.n >= PENDING_ASKS) return
    const t = setTimeout(() => {
      asks.current.n++
      void mutate()
    }, PENDING_MS)
    return () => clearTimeout(t)
  }, [waiting, mutate, key])
  // What the device keeps answers in the render the airports change; the
  // ask above only fills what it does not (a new duty's runways and info
  // were blank for the frames before the read — Dec 2026).
  const onDevice = useMemo(() => keptAll(key), [key])
  return data?.byId ?? onDevice
}

/** Each airport's runways with their lengths, as every page lists them (`airportRunways`). */
export function useRunwayLists(icaos: readonly string[]): Record<string, { id: string; lengthFt: number | null }[]> {
  const geometry = useRunways(icaos, true)
  const key = icaos.map((i) => i.toUpperCase()).join(",")
  return useMemo(
    () => Object.fromEntries((key ? key.split(",") : []).map((id) => [id, airportRunways(geometry[id])])),
    [key, geometry],
  )
}

function keptAll(idsKey: string): Record<string, RunwayGeo[] | null> {
  if (!idsKey) return NONE
  const out: Record<string, RunwayGeo[] | null> = {}
  for (const id of idsKey.split(",")) {
    const k = kept(id)
    if (k) out[id] = k.runways
  }
  return Object.keys(out).length ? out : NONE
}
