"use client"

import { useMemo } from "react"
import useSWR from "swr"
import { useHiddenPause, useRevalidateOnReturn } from "@/hooks/use-page-active"
import { AIRPORT_INFO_MAX_IDS } from "@/lib/weather/airport-info"
import { lookup } from "@/lib/lookup/client"
import type { AirportInfo } from "@/lib/weather/airport-info"

/**
 * Airports' runways (true headings) and frequencies, for the destination card.
 *
 * Asked ONLY while a card that draws them is open (`enabled`) — reference data
 * that changes on the scale of years — and kept on the device for 30 days
 * per airport, so the second look is free and works offline. A failed lookup
 * is never kept: the card draws the wind without a runway instead.
 */
const KEPT_MS = 30 * 24 * 3600_000
const keyOf = (icao: string) => `ooo:airport-info:${icao}`

function kept(icao: string): AirportInfo | null | undefined {
  try {
    const raw = window.localStorage.getItem(keyOf(icao))
    if (!raw) return undefined
    const { at, info } = JSON.parse(raw) as { at: number; info: AirportInfo | null }
    return Date.now() - at < KEPT_MS ? info : undefined
  } catch {
    return undefined
  }
}

async function fetchInfo(ids: string[]): Promise<Record<string, AirportInfo | null>> {
  const out: Record<string, AirportInfo | null> = {}
  const ask: string[] = []
  for (const id of ids) {
    const k = kept(id)
    if (k === undefined) ask.push(id)
    else out[id] = k
  }
  if (ask.length === 0) return out
  // The route takes AIRPORT_INFO_MAX_IDS at a time (a briefing's airports
  // with its en-route list can be more).
  const chunks: string[][] = []
  for (let i = 0; i < ask.length; i += AIRPORT_INFO_MAX_IDS) chunks.push(ask.slice(i, i + AIRPORT_INFO_MAX_IDS))
  const answers = await Promise.all(chunks.map((c) => lookup.airportInfo(c)))
  const failed = answers.find((r) => !r.ok)
  if (failed && !failed.ok && answers.every((r) => !r.ok)) {
    if (Object.keys(out).length) return out
    throw new Error(failed.error)
  }
  for (const res of answers) {
    if (!res.ok) continue
    for (const [id, info] of Object.entries(res.data)) {
      out[id] = info
      try {
        window.localStorage.setItem(keyOf(id), JSON.stringify({ at: Date.now(), info }))
      } catch {
        // Kept for this session only.
      }
    }
  }
  return out
}

const NONE: Record<string, AirportInfo | null> = {}

export function useAirportInfo(icaos: readonly string[], enabled: boolean): Record<string, AirportInfo | null> {
  const ids = [...new Set(icaos.map((i) => i.toUpperCase()))].sort()
  // Paused, not switched off, behind another tab (`useHiddenPause`).
  const pause = useHiddenPause()
  const { data, mutate } = useSWR(enabled && ids.length ? `lookup:airport-info:${ids.join(",")}` : null, () => fetchInfo(ids), {
    revalidateOnFocus: false,
    // A failed ask is asked again (a cold function or a slow source), and so
    // is an answer that left an airport out — until every one is in. Neither
    // was: a new duty's destination drew no runways until the page remounted.
    errorRetryCount: 4,
    errorRetryInterval: 5_000,
    refreshInterval: (latest) => (latest && ids.every((id) => id in latest) ? 0 : 20_000),
    // Short: a kept answer costs no request (`fetchInfo` reads the device
    // first), and an hour's dedupe swallowed the refresh above.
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

function keptAll(idsKey: string): Record<string, AirportInfo | null> {
  if (!idsKey) return NONE
  const out: Record<string, AirportInfo | null> = {}
  for (const id of idsKey.split(",")) {
    const k = kept(id)
    if (k !== undefined) out[id] = k
  }
  return Object.keys(out).length ? out : NONE
}
