"use client"

import { useState, useEffect, useMemo } from "react"
import { PanelMessage } from "@/components/ui/page-loading"
import { Star } from "lucide-react"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { ReadOnlyRow } from "@/components/ui/settings-row"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { usePreferences } from "@/components/providers/preferences-provider"
import type { DisplayPreferences } from "@/types/db/stores.types"
import { formatCoordinates } from "@/lib/utils/coordinates"
import { formatInstant, tzOffsetName } from "@/lib/utils/tz-format"
import { getAirportByIcao, toggleAirportFavorite, type Airport } from "@/lib/db"

interface AirportDetailPanelProps {
  icao: string
  /** Called when back button is pressed (mobile overlay dismiss) */
  onBack?: () => void
  /** Lets the parent list keep its own favorite state in sync after a toggle. */
  onToggleFavorite?: (icao: string) => void
}

/** "01:10 PM (UTC+8)" — the clock there now. */
function clockAt(tz: string, display: DisplayPreferences): string {
  const now = Date.now()
  const offset = tzOffsetName(tz, "shortOffset", new Date(now)).replace("GMT", "UTC")
  return `${formatInstant(now, { ...display, useZuluTime: false }, tz)}${offset ? ` (${offset})` : ""}`
}

export function AirportDetailPanel({ icao, onBack, onToggleFavorite }: AirportDetailPanelProps) {
  const [airport, setAirport] = useState<Airport | null>(null)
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
  const timeInfo = useMemo(() => (airport?.tz ? clockAt(airport.tz, display) : null), [airport, display])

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
        title={`${icao.toUpperCase()} Not Found`}
        description="Not on this device. Add it with +."
      />
    )
  }

  const location = [airport.city, airport.state].filter(Boolean).join(", ")
  return (
    <ReadingPanel title={airport.iata ? `${airport.icao} / ${airport.iata}` : airport.icao}>
      <FormSection>
        <ReadOnlyRow label="Name" value={airport.name} />
        <ReadOnlyRow label="Location" value={[location, airport.country].filter(Boolean).join(" — ")} />
      </FormSection>
      <FormSection title="Time">
        <ReadOnlyRow label="Local Time" value={timeInfo ?? ""} />
        <ReadOnlyRow label="Timezone" value={airport.tz} />
      </FormSection>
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
