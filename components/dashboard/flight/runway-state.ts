"use client"

import * as React from "react"
import { useRunwaysShut } from "@/hooks/data/use-briefings"
import { useRunwayInUse } from "@/hooks/use-runway-in-use"
import { shutEnd } from "@/lib/briefing/runways-shut"
import { hasCoordinates } from "@/lib/utils/flight-calculations"
import { metarConditions } from "@/lib/weather/brief"
import { runwayShown, type RunwayUse } from "@/lib/weather/runway-in-use"
import { runwayEndsFromGeo, type RunwayEnd, type FavouredRunway } from "@/lib/weather/runway-wind"
import type { RunwayGeo } from "@/lib/runways/parse"
import type { RunwaysInUse } from "@/lib/runways/in-use"
import type { FlightBrief } from "./model"

export interface AirportRunwayState {
  /** Its runways (`useRunways`); undefined while asked, null when it has none. */
  geometry: RunwayGeo[] | null | undefined
  /** Every runway end on its true heading. */
  ends: RunwayEnd[]
  inUse: RunwaysInUse | null | undefined
  landing: RunwayUse | null
  departing: RunwayUse | null
  /** The wind's runway — only when the traffic has said nothing. */
  favoured: FavouredRunway | null
}

const endsOf = (geometry: RunwayGeo[] | null | undefined): RunwayEnd[] => runwayEndsFromGeo(geometry ?? [])

/** An airport's runway ends as the tile and card draw them — for the tile's edge, which must agree with them. */
export const runwayEndsAt = (brief: FlightBrief, icao: string) => endsOf(brief.runways[icao])

/** The runways the OFPs plan there, a landing's before a departure's. */
export function plannedRunwaysAt(brief: FlightBrief, icao: string): string[] {
  const at = (end: "arr" | "dep") =>
    (brief.duty?.legs ?? []).flatMap((leg, i) => {
      const plan = brief.plannedRoutes?.[i]
      return plan && (end === "arr" ? leg.arrivalIcao : leg.departureIcao) === icao ? [end === "arr" ? plan.arrRunway : plan.depRunway] : []
    })
  return [...at("arr"), ...at("dep")].filter(Boolean)
}

/**
 * One airport's runways and which are in use, for the tile and the card
 * alike: the same SWR key, so both read one look at the traffic. `reading`:
 * whether this is the airport on show (only it reads the traffic).
 */
export function useAirportRunways(brief: FlightBrief, icao: string, metarRaw: string | null | undefined, reading: boolean): AirportRunwayState {
  const geometry = brief.runways[icao]
  const ends = React.useMemo(() => endsOf(geometry), [geometry])
  const a = brief.airports.get(icao)
  // The traffic is read only while the Flight Deck is on screen: the lookup
  // PAUSES behind another tab (`useRunwayInUse`), which renders nothing — as
  // a flag here (or a field of the brief) the page hiding redrew the tiles.
  const inUse = useRunwayInUse(a && hasCoordinates(a) ? a : null, geometry, ends, reading)
  const c = metarRaw ? metarConditions(metarRaw) : null
  const { shut } = useRunwaysShut(icao, brief.now)
  const open = React.useMemo(() => ends.filter((e) => !shutEnd(shut, e.ident)), [ends, shut])
  const shown = runwayShown(ends, c?.windDir ?? null, c?.windKt, inUse, plannedRunwaysAt(brief, icao), open)
  return { geometry, ends, inUse, ...shown }
}

/** The runway a diagram without thresholds draws: the one in use, else the wind's. */
export function fallbackRunway(rwy: AirportRunwayState): { ident: string; headingDeg: number } | null {
  const ident = rwy.landing?.ident ?? rwy.departing?.ident ?? rwy.favoured?.end.ident
  if (!ident) return null
  const end = rwy.ends.find((e) => e.ident === ident) ?? rwy.ends.find((e) => e.ident.slice(0, 2) === ident.slice(0, 2))
  return end ? { ident, headingDeg: end.headingDeg } : null
}
