"use client"

import { useMemo } from "react"
import useSWR from "swr"
import { useHiddenPause, useRevalidateOnReturn } from "@/hooks/use-page-active"
import { lookup } from "@/lib/lookup/client"
import { useAirportInfo } from "@/hooks/use-airport-info"
import { airportRunways } from "@/lib/runways/ends"
import { RUNWAYS_MAX_IDS, type RunwayGeo } from "@/lib/runways/parse"

/**
 * Airports' runway GEOMETRY — thresholds, true headings, elevations
 * (`/api/lookup/runways`, OurAirports) — for the airports a duty touches.
 *
 * Kept on the device 30 days per airport, so the second look costs nothing
 * and works offline; an answer from a server whose store is not loaded yet
 * (`loaded: false`) is never kept, and is asked again.
 */
const KEPT_MS = 30 * 24 * 3600_000
const keyOf = (icao: string) => `ooo:runways:v1:${icao}`

function kept(icao: string): RunwayGeo[] | null | undefined {
  try {
    const raw = window.localStorage.getItem(keyOf(icao))
    if (!raw) return undefined
    const { at, runways } = JSON.parse(raw) as { at: number; runways: RunwayGeo[] | null }
    return Date.now() - at < KEPT_MS ? runways : undefined
  } catch {
    return undefined
  }
}

async function fetchRunways(ids: string[]): Promise<Record<string, RunwayGeo[] | null>> {
  const out: Record<string, RunwayGeo[] | null> = {}
  const ask: string[] = []
  for (const id of ids) {
    const k = kept(id)
    if (k === undefined) ask.push(id)
    else out[id] = k
  }
  if (ask.length === 0) return out
  // The route takes RUNWAYS_MAX_IDS at a time; a briefing's weather list can be more.
  const chunks: string[][] = []
  for (let i = 0; i < ask.length; i += RUNWAYS_MAX_IDS) chunks.push(ask.slice(i, i + RUNWAYS_MAX_IDS))
  const answers = await Promise.all(chunks.map((c) => lookup.runways(c)))
  const failed = answers.find((r) => !r.ok)
  if (failed && !failed.ok && !Object.keys(out).length && answers.every((r) => !r.ok)) throw new Error(failed.error)
  for (const res of answers) {
    if (!res.ok) continue
    for (const [id, runways] of Object.entries(res.data.data)) {
      out[id] = runways
      if (!res.data.loaded) continue
      try {
        window.localStorage.setItem(keyOf(id), JSON.stringify({ at: Date.now(), runways }))
      } catch {
        // Kept for this session only.
      }
    }
  }
  return out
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
  // What the device keeps answers in the render the airports change; the
  // ask above only fills what it does not (a new duty's runways and info
  // were blank for the frames before the read — Dec 2026).
  const idsKey = ids.join(",")
  const onDevice = useMemo(() => keptAll(idsKey), [idsKey])
  return data ?? onDevice
}

/** Each airport's runways with their lengths, as every page lists them (`airportRunways`). */
export function useRunwayLists(icaos: readonly string[]): Record<string, { id: string; lengthFt: number | null }[]> {
  const geometry = useRunways(icaos, true)
  const info = useAirportInfo(icaos, true)
  const key = icaos.map((i) => i.toUpperCase()).join(",")
  return useMemo(
    () => Object.fromEntries((key ? key.split(",") : []).map((id) => [id, airportRunways(geometry[id], info[id]?.runways)])),
    [key, geometry, info],
  )
}

function keptAll(idsKey: string): Record<string, RunwayGeo[] | null> {
  if (!idsKey) return NONE
  const out: Record<string, RunwayGeo[] | null> = {}
  for (const id of idsKey.split(",")) {
    const k = kept(id)
    if (k !== undefined) out[id] = k
  }
  return Object.keys(out).length ? out : NONE
}
