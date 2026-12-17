"use client"

/**
 * The aircraft database's own record for each of a few registrations — the
 * registration as it spells it and its type — so a screen names an aeroplane
 * the way the Aircraft page does (the owner, Nov 2026: "uniform naming
 * convention for aircraft and airport"), whatever spelling the logbook row or
 * a live source used. A primary-key lookup of those few, never the table.
 */

import * as React from "react"
import useSWR from "swr"
import { useDBReady } from "@/hooks/data/use-db"
import { batchGetAircraftByRegistrations } from "@/lib/db/stores/reference/aircraft.store"
import { normalizeRegistration } from "@/lib/utils/string"

export interface AircraftName {
  registration: string
  typecode: string
}

const NONE: ReadonlyMap<string, AircraftName> = new Map()

/** Each registration as last read this session (`null` — not held), for the render a duty is chosen in. */
const seen = new Map<string, AircraftName | null>()

/** By `normalizeRegistration`; a registration the database does not hold is absent. */
export function useAircraftRecords(registrations: readonly string[]): ReadonlyMap<string, AircraftName> {
  const { isReady } = useDBReady()
  const regs = React.useMemo(
    () => [...new Set(registrations.map((r) => r.trim().toUpperCase()).filter(Boolean))].sort(),
    [registrations],
  )
  // An array, not the Map: SWR's compare sees no keys on a Map and would call
  // every re-read "unchanged".
  const { data } = useSWR(
    isReady && regs.length ? `idb:aircraft-records:${regs.join(",")}` : null,
    async () => {
      const found = await batchGetAircraftByRegistrations(regs)
      const out = [...found.values()].map((a) => ({ registration: a.registration, typecode: a.typecode }))
      const held = new Set(out.map((a) => normalizeRegistration(a.registration)))
      for (const r of regs) if (!held.has(normalizeRegistration(r))) seen.set(normalizeRegistration(r), null)
      for (const a of out) seen.set(normalizeRegistration(a.registration), a)
      return out
    },
    { revalidateOnFocus: false },
  )
  const regsKey = regs.join(",")
  return React.useMemo(() => {
    if (data) return new Map(data.map((a) => [normalizeRegistration(a.registration), a]))
    // Not read for this set yet: what was read before (Dec 2026 — the leg's
    // aeroplane read "9VNCA" for a frame, then "9V-NCA A20N").
    const m = new Map<string, AircraftName>()
    for (const r of regsKey ? regsKey.split(",") : []) {
      const a = seen.get(normalizeRegistration(r))
      if (a) m.set(normalizeRegistration(r), a)
    }
    return m.size ? m : NONE
  }, [data, regsKey])
}
