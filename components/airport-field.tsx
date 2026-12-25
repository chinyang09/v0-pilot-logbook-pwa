"use client"

/**
 * An airport chosen by its code or its name: what it could be is listed as it
 * is typed, off the device's own table, read only once the pilot types.
 */

import { useMemo, useState } from "react"
import { SettingsRow } from "@/components/ui/settings-row"
import { SuggestionList } from "@/components/ui/suggestion-list"
import { useAirportByIcao, useAirportDatabase } from "@/hooks/data"
import { placeName } from "@/lib/airports/place-name"
import { getAirportByIata, getAirportByIcao, searchAirports } from "@/lib/db"
import { useAirportCode } from "@/hooks/use-airport-code"

/** The airports a code or a name could be, off the device's own list. */
export function AirportMatches({ query, onPick }: { query: string; onPick: (icao: string) => void }) {
  const { airports, isLoading } = useAirportDatabase()
  const { short } = useAirportCode()
  const matches = useMemo(() => searchAirports(airports, query, 6), [airports, query])
  if (isLoading && airports.length === 0) return <p className="px-4 pb-3 text-sm text-muted-foreground">Searching…</p>
  if (matches.length === 0) return <p className="px-4 pb-3 text-sm text-muted-foreground">No airport matches</p>
  return (
    <div className="px-3 pb-3">
      <SuggestionList
        label="Matching airports"
        items={matches.map((a) => ({ key: a.icao, title: short(a.icao, a.iata), meta: a.iata ? [short(a.icao, a.iata) === a.icao ? a.iata : a.icao] : undefined, subtitle: [a.name, a.city].filter(Boolean).join(" · ") }))}
        onSelect={onPick}
      />
    </div>
  )
}

/**
 * A form row holding an airport. A whole code is taken as it is left (SGN and
 * VVTS are both Ho Chi Minh City); anything less is picked from the list.
 */
export function AirportField({ label, icao, onChange }: { label: string; icao: string; onChange: (icao: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  const airport = useAirportByIcao(icao)
  const { short } = useAirportCode()
  const pick = (code: string) => {
    onChange(code)
    setTyped(null)
  }
  const settle = async (text: string) => {
    const code = text.trim().toUpperCase()
    const found = code.length === 4 ? await getAirportByIcao(code) : code.length === 3 ? await getAirportByIata(code) : undefined
    if (found) pick(found.icao)
  }
  return (
    <>
      <SettingsRow
        label={label}
        description={typed === null && icao ? airport ? placeName(airport.icao, airport.city, airport.name) : undefined : undefined}
        value={typed ?? short(icao, airport?.iata)}
        onChange={(text) => {
          setTyped(text)
          if (icao) onChange("")
          if (text.trim().length === 4) void settle(text)
        }}
        onBlur={() => typed && void settle(typed)}
        uppercase
        placeholder="Code or name"
      />
      {typed !== null && typed.trim().length >= 2 && <AirportMatches query={typed} onPick={pick} />}
    </>
  )
}
