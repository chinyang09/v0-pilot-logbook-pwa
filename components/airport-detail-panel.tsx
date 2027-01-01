"use client"

import { useState, useEffect, useMemo, useCallback } from "react"
import { PanelMessage } from "@/components/ui/page-loading"
import { Star } from "lucide-react"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { countryName } from "@/lib/utils/country-name"
import { Button } from "@/components/ui/button"
import { FormSection } from "@/components/ui/form-section"
import { ReadOnlyRow } from "@/components/ui/settings-row"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { usePreferences } from "@/components/providers/preferences-provider"
import type { DisplayPreferences } from "@/types/db/stores.types"
import { formatCoordinates } from "@/lib/utils/coordinates"
import { formatInstant, tzOffsetName } from "@/lib/utils/tz-format"
import { formatRunwayLength } from "@/lib/utils/runway-length"
import { briefStations } from "@/lib/weather/brief"
import { DelayFigures, hasDelays } from "@/components/airport-delays"
import { useAirportDelays } from "@/hooks/use-airport-delays"
import { useRunwayLists } from "@/hooks/use-runways"
import { useRunwaysShut } from "@/hooks/data/use-briefings"
import { useAirportWeather } from "@/hooks/use-airport-weather"
import { AirportHistory } from "@/components/flight-history-rows"
import { AirportNotesSection } from "@/components/briefing/own-notes"
import { StationWeather, weatherStatus } from "@/components/dashboard/flight/weather"
import { useTick } from "@/components/dashboard/flight/instruments"
import { RecheckButton } from "@/components/ui/recheck-button"
import { getAirportByIcao, toggleAirportFavorite, type Airport } from "@/lib/db"
import { useAirportCode } from "@/hooks/use-airport-code"

interface AirportDetailPanelProps {
  icao: string
  /** Called when back button is pressed (mobile overlay dismiss) */
  onBack?: () => void
  /** Lets the parent list keep its own favorite state in sync after a toggle. */
  onToggleFavorite?: (icao: string) => void
  /** Opens the form for one this device does not have, its code in it. */
  onAdd?: (icao: string) => void
}

/** "01:10 PM (UTC+8)" — the clock there now. */
function clockAt(tz: string, display: DisplayPreferences, now: number): string {
  const offset = tzOffsetName(tz, "shortOffset", new Date(now)).replace("GMT", "UTC")
  return `${formatInstant(now, { ...display, useZuluTime: false }, tz)}${offset ? ` (${offset})` : ""}`
}

/** An ICAO location indicator: only these file reports, and the sources know no other. */
const REPORTS = /^[A-Z]{4}$/

/**
 * Its METAR and TAF now, as the Flight Deck's airport card and the briefing
 * show them — asked as the page opens, and kept on the device.
 */
function WeatherSection({ icao, now }: { icao: string; now: number }) {
  const { display } = usePreferences().preferences
  const clock = useCallback((ms: number) => formatInstant(ms, display), [display])
  const ids = useMemo(() => [icao], [icao])
  const wx = useAirportWeather(ids, true)
  const delays = useAirportDelays(ids, true)[icao.toUpperCase()]
  const brief = useMemo(() => briefStations(ids, [], wx.weather)[0], [ids, wx.weather])
  const status = weatherStatus(
    { ...wx, briefs: [], asked: true, checkedAt: wx.weather?.checkedAt ?? null, sourceAt: null, stale: wx.weather?.stale ?? false },
    clock,
  )
  const has = !!(brief?.metar || brief?.taf)
  // Asked, answered, and the source has nothing: not every aerodrome reports.
  if (wx.weather && !has && !hasDelays(delays)) return null
  return (
    <FormSection title="Now">
      <div className="px-4 pb-3 pt-1.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12px] text-muted-foreground" suppressHydrationWarning>
            {status}
          </p>
          <RecheckButton onClick={wx.refresh} spinning={wx.refreshing} label="Check the weather again" />
        </div>
        {has && <StationWeather b={brief} clock={clock} now={now} />}
      </div>
      {hasDelays(delays) && (
        <div className="flex items-center justify-between gap-3 px-4 pb-3 text-sm tabular-nums">
          <span className="text-foreground">Running Late</span>
          <span className="flex flex-wrap justify-end gap-x-3">
            <DelayFigures delays={delays} />
          </span>
        </div>
      )}
    </FormSection>
  )
}

/** Its runways, longest first, as the briefing and the airport card list them. */
function RunwaySection({ icao, now }: { icao: string; now: number }) {
  const unit = usePreferences().preferences.display.runwayLength
  const ids = useMemo(() => [icao], [icao])
  const runways = useRunwayLists(ids)[icao] ?? []
  const { shut, words } = useRunwaysShut(icao, now)
  if (runways.length === 0) return null
  return (
    <FormSection title="Runways">
      {runways.map((r) => {
        const s = shut.get(r.id)
        return <ReadOnlyRow key={r.id} label={r.id} value={[s ? words(s).replace(/^c/, "C") : "", formatRunwayLength(r.lengthFt ?? 0, unit)].filter(Boolean).join(" · ")} />
      })}
    </FormSection>
  )
}

/**
 * One airport: the time there, its weather and runways, when the pilot was
 * last there and what they noted about it, then where it is. It held a name,
 * a zone and coordinates — everything a pilot asks of an airport was on the
 * Flight Deck and only while a duty went there (the audit, 25 Dec 2026).
 */
export function AirportDetailPanel({ icao, onBack, onToggleFavorite, onAdd }: AirportDetailPanelProps) {
  const [airport, setAirport] = useState<Airport | null>(null)
  const { short } = useAirportCode()
  const [isLoading, setIsLoading] = useState(true)

  // Direct IndexedDB lookup by primary key (O(1), always fresh)
  useEffect(() => {
    let mounted = true
    // Only show loading on first mount, not on subsequent icao changes
    if (!airport) setIsLoading(true)
    getAirportByIcao(icao).then((found) => {
      if (mounted) {
        setAirport(found ?? null)
        setIsLoading(false)
      }
    })
    return () => { mounted = false }
    // Re-fetch only when icao changes. `airport` is read solely to gate the
    // first-mount spinner; adding it would retrigger the fetch on every result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [icao])

  // The airport's clock now, written as every clock in the app is — the 12 or
  // 24 hours the pilot chose, and their punctuation.
  const { display } = usePreferences().preferences
  const now = useTick(true)
  const timeInfo = useMemo(() => (airport?.tz ? clockAt(airport.tz, display, now) : null), [airport, display, now])

  const handleToggleFavorite = async () => {
    if (!airport) return
    const next = !airport.isFavorite
    setAirport((a) => (a ? { ...a, isFavorite: next } : a)) // optimistic
    try {
      await toggleAirportFavorite(airport.icao)
      onToggleFavorite?.(airport.icao)
    } catch {
      setAirport((a) => (a ? { ...a, isFavorite: !next } : a)) // revert on failure
    }
  }

  // Silent wait: return null to keep previous panel content visible (no flash)
  if (isLoading && !airport) {
    return null
  }

  if (!airport) {
    return (
      <PanelMessage
        title={`${short(icao.toUpperCase())} Not Found`}
        description="Not on this device."
      >
        {onAdd && (
          <Button variant="secondary" onClick={() => onAdd(icao.toUpperCase())}>
            Add Airport
          </Button>
        )}
      </PanelMessage>
    )
  }

  // The state only where it says something the city does not ("Ho Chi Minh City, Ho-Chi-Minh-City").
  const squash = (s?: string) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
  const location = [airport.city, squash(airport.state) !== squash(airport.city) && airport.state, countryName(airport.country) || airport.country].filter((x, i, all) => x && all.indexOf(x) === i).join(", ")
  return (
    <ReadingPanel title={[...new Set([short(airport.icao, airport.iata), airport.icao, airport.iata])].filter(Boolean).join(" / ")}>
      <FormSection>
        <ReadOnlyRow label="Name" value={airport.name} />
        <ReadOnlyRow label="Location" value={location} />
        <ReadOnlyRow label="Local Time" value={timeInfo ?? ""} />
      </FormSection>
      {REPORTS.test(airport.icao) && <WeatherSection key={`wx-${airport.icao}`} icao={airport.icao} now={now} />}
      {REPORTS.test(airport.icao) && <RunwaySection icao={airport.icao} now={now} />}
      <AirportHistory icao={airport.icao} />
      <AirportNotesSection icao={airport.icao} />
      <FormSection title="Position">
        <ReadOnlyRow
          label="Coordinates"
          value={formatCoordinates(airport.latitude, airport.longitude, display.coordinateFormat)}
        />
        <ReadOnlyRow label="Elevation" value={`${airport.elevation} ft`} />
      </FormSection>
      <ActionStack>
        <ActionRow
          label={airport.isFavorite ? "Remove from Favorites" : "Add to Favorites"}
          icon={<Star className={airport.isFavorite ? "fill-current" : undefined} />}
          onClick={handleToggleFavorite}
        />
      </ActionStack>
    </ReadingPanel>
  )
}
