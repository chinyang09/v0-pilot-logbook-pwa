"use client"

import { useFlatGround } from "@/lib/layout/flat-ground"
import { useState, useEffect, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PageContainer } from "@/components/page-container"
import { useCommitActions } from "@/hooks/use-commit-actions"
import { SettingsRow, ReadOnlyRow } from "@/components/ui/settings-row"
import { Loader2, AlertCircle } from "lucide-react"
import { useRouter } from "next/navigation"
import { addCustomAirport, getAirportByIcao } from "@/lib/db"
import { zoneAt } from "@/lib/db/stores/reference/airports.store"
import { syncService } from "@/lib/sync"
import { assignAirportToFlight } from "@/lib/utils/assign-to-flight"
import { submitAirportToServer } from "@/lib/submissions/submit"
import { useRegisterDetailActions, useRegisterMainActions } from "@/hooks/use-page-actions"
import { findAirportOnline } from "@/lib/airports/online-lookup"
import { lookupPatience } from "@/lib/lookup/patience"
import { FormSection } from "@/components/ui/form-section"
import { SuggestionList } from "@/components/ui/suggestion-list"
import { lookup, withTimeout } from "@/lib/lookup/client"
import type { AirportCandidate } from "@/lib/lookup/types"
import { ScrollIndicator } from "@/components/ui/scroll-indicator"
import { useCollapsingTitle } from "@/hooks/use-collapsing-title"
import { DETAIL_TITLE_KEY } from "@/lib/layout/header-title"

/** The airports a code being typed could be. Never throws; empty on any failure. */
async function fetchAirportCandidates(code: string, signal = lookupPatience()): Promise<AirportCandidate[]> {
  const answer = await lookup.airportCandidates(code, signal)
  return answer.ok ? answer.data : []
}

export interface AirportNewFormProps {
  prefilledCode?: string
  fieldType?: string | null
  flightId?: string | null
  isDetailPanel?: boolean
  onSave?: (icao: string) => void
  onCancel?: () => void
  onViewExisting?: (icao: string) => void
}

export function AirportNewForm({
  prefilledCode = "",
  fieldType,
  flightId,
  isDetailPanel = false,
  onSave,
  onCancel,
  onViewExisting,
}: AirportNewFormProps) {
  const router = useRouter()

  const [isSaving, setIsSaving] = useState(false)
  const [icao, setIcao] = useState(
    prefilledCode.length === 4 ? prefilledCode.toUpperCase() : ""
  )
  const [iata, setIata] = useState(
    prefilledCode.length === 3 ? prefilledCode.toUpperCase() : ""
  )
  const [name, setName] = useState("")
  const [city, setCity] = useState("")
  const [country, setCountry] = useState("")
  const [latitude, setLatitude] = useState("")
  const [longitude, setLongitude] = useState("")
  const [elevation, setElevation] = useState("")
  const [timezone, setTimezone] = useState("")
  const [tzLoading, setTzLoading] = useState(false)
  const tzAbortRef = useRef<AbortController | null>(null)

  // FR24 airport search state
  const [fr24Data, setFr24Data] = useState<{
    icao: string
    iata: string
    name: string
    city: string
    country: string
    countryCode: string
    latitude: number
    longitude: number
    elevation: number
    timezone: string
  } | null>(null)
  const [isFr24Loading, setIsFr24Loading] = useState(false)
  const [fr24Searched, setFr24Searched] = useState(false)
  const [fr24Found, setFr24Found] = useState(false)
  // Nothing answered: that is not "not found", and it says so.
  const [unanswered, setUnanswered] = useState(false)
  // Every airport a code being typed could be — the pilot chooses; only the
  // whole code is looked up and filled in by itself.
  const [candidates, setCandidates] = useState<AirportCandidate[]>([])

  // Duplicate detection state
  const [existingAirport, setExistingAirport] = useState<{
    icao: string
    name: string
  } | null>(null)
  const [isDuplicateChecking, setIsDuplicateChecking] = useState(false)

  const hasValidCode = icao.trim().length > 0 || iata.trim().length > 0

  // Auto-search FR24 + check duplicates when ICAO changes (debounced)
  useEffect(() => {
    const code = icao.trim().toUpperCase()
    if (code.length < 3) {
      setFr24Data(null)
      setCandidates([])
      setFr24Searched(false)
      setFr24Found(false)
      setExistingAirport(null)
      return
    }

    // Reset state when ICAO changes
    setFr24Data(null)
    setCandidates([])
    setFr24Searched(false)
    setFr24Found(false)
    setExistingAirport(null)

    // An answer for a code since typed over must not land.
    let stale = false
    const timer = setTimeout(async () => {
      // 1. Check for duplicates in local DB
      setIsDuplicateChecking(true)
      try {
        const existing = await getAirportByIcao(code)
        if (existing) {
          setExistingAirport({
            icao: existing.icao,
            name: existing.name || "",
          })
          setIsDuplicateChecking(false)
          setFr24Searched(true)
          setIsFr24Loading(false)
          return
        }
      } catch {
        // Ignore duplicate check errors
      } finally {
        setIsDuplicateChecking(false)
      }

      // 2. Not on this device. A whole ICAO code is looked up (the shared pool,
      // then FR24) and fills the form; anything shorter — or a code the lookup
      // cannot answer — lists the airports it could be.
      if (code.length >= 4) {
        setIsFr24Loading(true)
        try {
          const wait = lookupPatience()
          const { found: data, asked } = await findAirportOnline(code, wait)
          const others = data || !asked ? [] : (await fetchAirportCandidates(code, wait)).filter((c) => c.icao !== code)
          if (stale) return
          setUnanswered(!asked)
          setCandidates(others)
          if (data) {
            setFr24Data(data.result)
            setFr24Found(true)
            // Auto-populate all fields from the lookup
            if (data.result.iata) setIata(data.result.iata)
            if (data.result.name) setName(data.result.name)
            if (data.result.city) setCity(data.result.city)
            if (data.result.country) setCountry(data.result.country)
            if (data.result.latitude) setLatitude(String(data.result.latitude))
            if (data.result.longitude) setLongitude(String(data.result.longitude))
            if (data.result.elevation) setElevation(String(data.result.elevation))
            if (data.result.timezone) setTimezone(data.result.timezone)
          } else {
            setFr24Data(null)
            setFr24Found(false)
          }
        } catch {
          setFr24Data(null)
          setFr24Found(false)
        } finally {
          if (!stale) {
            setIsFr24Loading(false)
            setFr24Searched(true)
          }
        }
      } else {
        setIsFr24Loading(true)
        const found = await fetchAirportCandidates(code)
        if (stale) return
        setCandidates(found)
        setIsFr24Loading(false)
        setFr24Searched(true)
      }
    }, 500)

    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [icao])

  // Auto-derive timezone from lat/lng via geo-tz API (only when FR24 didn't provide timezone)
  useEffect(() => {
    // Skip if FR24 already provided timezone
    if (fr24Found && fr24Data?.timezone) return

    const lat = parseFloat(latitude)
    const lng = parseFloat(longitude)
    if (isNaN(lat) || isNaN(lng)) return

    // Abort previous request
    tzAbortRef.current?.abort()
    const controller = new AbortController()
    tzAbortRef.current = controller

    setTzLoading(true)
    const timer = setTimeout(async () => {
      // The nearest airport's at once; the server's answer over it, if one comes.
      const near = await zoneAt({ lat, lon: lng })
      if (controller.signal.aborted) return
      if (near) setTimezone(near)
      try {
        const res = await fetch(
          `/api/timezone?lat=${lat}&lng=${lng}`,
          { signal: withTimeout(controller.signal, 10_000) }
        )
        if (!res.ok) throw new Error("Timezone lookup failed")
        const data = await res.json()
        if (data.tz) {
          setTimezone(data.tz)
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          console.warn("[NewAirport] Timezone lookup failed:", err)
        }
      } finally {
        if (!controller.signal.aborted) setTzLoading(false)
      }
    }, 500)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [latitude, longitude, fr24Found, fr24Data?.timezone])

  const handleSave = async () => {
    if (!hasValidCode || existingAirport) return

    setIsSaving(true)
    try {
      const icaoCode = icao.trim().toUpperCase() || iata.trim().toUpperCase()
      const lat = parseFloat(latitude) || 0
      const lng = parseFloat(longitude) || 0
      const elev = parseFloat(elevation) || 0

      const newAirport = await addCustomAirport({
        icao: icaoCode,
        iata: iata.trim().toUpperCase(),
        name: name.trim(),
        city: city.trim(),
        state: "",
        country: country.trim(),
        latitude: lat,
        longitude: lng,
        elevation: elev,
        tz: timezone.trim() || "UTC",
        isCustom: true,
      })

      // Fire-and-forget server submission for enrichment
      if (newAirport.submissionId) {
        submitAirportToServer({
          submissionId: newAirport.submissionId,
          icao: icaoCode,
          name: name.trim(),
          iata: iata.trim().toUpperCase(),
          city: city.trim(),
          country: country.trim(),
          timezone: timezone.trim(),
          latitude: lat,
          longitude: lng,
          elevation: elev,
        })
      }

      if (fieldType && flightId) {
        await assignAirportToFlight(flightId, fieldType as "departureIcao" | "arrivalIcao", icaoCode, iata.trim().toUpperCase())
        syncService.notifyDataChange()
      }

      if (onSave) {
        onSave(icaoCode)
      } else {
        router.back()
      }
    } catch (error) {
      console.error("Failed to save airport:", error)
    } finally {
      setIsSaving(false)
    }
  }

  const handleCancel = () => {
    if (onCancel) {
      onCancel()
    } else {
      router.back()
    }
  }

  const handleViewExisting = () => {
    if (existingAirport && onViewExisting) {
      onViewExisting(existingAirport.icao)
    }
  }

  const isDuplicate = !!existingAirport
  const canSave = hasValidCode && !isDuplicate && !isSaving
  // Show manual fields only when FR24 didn't provide data
  const showManualFields = fr24Searched && !fr24Found && !existingAirport

  // Cancel | Save in the header bar — the detail bar on desktop, the main bar on the standalone (mobile) route.
  const actions = useCommitActions({ onCancel: handleCancel, onSave: handleSave, canSave, saving: isSaving })

  useRegisterDetailActions(actions, isDetailPanel)
  useRegisterMainActions(actions, !isDetailPanel)

  const formContent = (
    <div className="container mx-auto px-panel pt-4">
      {/* Main Info Card */}
      <FormSection title="Details" className="mb-6">
        <div>
          <SettingsRow
            label="ICAO Code"
            value={icao}
            onChange={setIcao}
            placeholder="WSSL"
            uppercase
            required
          />

          {/* Duplicate detection banner */}
          {isDuplicateChecking && icao.trim().length >= 3 && (
            <div className="flex items-center gap-2 px-4 py-2.5 row-divider text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              Checking database…
            </div>
          )}
          {existingAirport && (
            <div className="px-4 py-2.5 row-divider">
              <div className="flex items-center justify-between">
                <div className="text-xs">
                  <span className="text-status-warning font-medium flex items-center gap-1">
                    <AlertCircle className="h-3 w-3" />
                    Already exists:
                  </span>
                  <span className="text-foreground font-semibold ml-1">{existingAirport.icao}</span>
                  {existingAirport.name && (
                    <span className="text-muted-foreground"> — {existingAirport.name}</span>
                  )}
                </div>
                {onViewExisting && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleViewExisting}
                    className="text-primary px-3 text-xs font-semibold"
                  >
                    View
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* FR24 auto-search status */}
          {!existingAirport && isFr24Loading && icao.trim().length >= 3 && (
            <div className="flex items-center gap-2 px-4 py-2.5 row-divider text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              Searching…
            </div>
          )}

          {/* FR24 match found — show summary */}
          {!existingAirport && !isFr24Loading && fr24Found && fr24Data && (
            <div className="px-4 py-2.5 row-divider">
              <div className="text-xs">
                <span className="text-primary font-medium">Found: </span>
                <span className="text-foreground font-semibold">{fr24Data.name}</span>
                {fr24Data.city && (
                  <span className="text-muted-foreground"> — {fr24Data.city}, {fr24Data.country}</span>
                )}
              </div>
            </div>
          )}

          {/* A partial code — every airport it could be, to choose from */}
          {!existingAirport && !isFr24Loading && !fr24Found && candidates.length > 0 && (
            <div className="px-4 py-2.5 row-divider">
              <div className="text-xs text-muted-foreground">
                {candidates.length === 1 ? "1 airport matches" : `${candidates.length} airports match`}
              </div>
              <SuggestionList
                label="Matching Airports"
                items={candidates.map((c) => ({
                  key: c.icao,
                  title: c.icao,
                  badge: c.iata || undefined,
                  subtitle: c.name || undefined,
                }))}
                // The chosen code is looked up in full, like a typed one — and
                // one already on this device says so.
                onSelect={(picked) => setIcao(picked)}
              />
            </div>
          )}

          {/* No results — editable fields below */}
          {!existingAirport && !isFr24Loading && !fr24Found && fr24Searched && candidates.length === 0 && icao.trim().length >= 4 && (
            <div className="px-4 py-2.5 row-divider text-xs text-muted-foreground">
              {unanswered ? "Couldn't be looked up" : "Not found online"}
            </div>
          )}

          {/* FR24 found — show read-only fields */}
          {fr24Found && fr24Data && (
            <>
              <ReadOnlyRow label="IATA Code" value={fr24Data.iata || "-"} />
              <ReadOnlyRow label="Name" value={fr24Data.name || "-"} />
              <ReadOnlyRow label="City" value={fr24Data.city || "-"} />
              <ReadOnlyRow label="Country" value={fr24Data.country || "-"} />
            </>
          )}

          {/* Manual fields — only visible when FR24 failed/offline */}
          {showManualFields && (
            <>
              <SettingsRow
                label="IATA Code"
                value={iata}
                onChange={setIata}
                placeholder="XSP"
                uppercase
              />
              <SettingsRow
                label="Name"
                value={name}
                onChange={setName}
                placeholder="Airport name"
              />
              <SettingsRow
                label="City"
                value={city}
                onChange={setCity}
                placeholder="City"
              />
              <SettingsRow
                label="Country"
                value={country}
                onChange={setCountry}
                placeholder="Singapore"
              />
            </>
          )}
        </div>
      </FormSection>

      {/* Location Card — read-only when FR24 found, editable when FR24 failed */}
      {fr24Found && fr24Data && (
        <FormSection title="Position" className="mb-6">
          <div>
            <ReadOnlyRow label="Latitude" value={fr24Data.latitude ? String(fr24Data.latitude) : "-"} />
            <ReadOnlyRow label="Longitude" value={fr24Data.longitude ? String(fr24Data.longitude) : "-"} />
            <ReadOnlyRow label="Elevation (ft)" value={fr24Data.elevation ? String(fr24Data.elevation) : "-"} />
            <ReadOnlyRow label="Timezone" value={fr24Data.timezone || "-"} />
          </div>
        </FormSection>
      )}

      {showManualFields && (
        <FormSection title="Position" className="mb-6">
          <div>
            <SettingsRow
              label="Latitude"
              value={latitude}
              onChange={setLatitude}
              placeholder="1.3644"
              inputMode="decimal"
            />
            <SettingsRow
              label="Longitude"
              value={longitude}
              onChange={setLongitude}
              placeholder="103.9915"
              inputMode="decimal"
            />
            <SettingsRow
              label="Elevation (ft)"
              value={elevation}
              onChange={setElevation}
              placeholder="40"
              inputMode="numeric"
            />
            <div className="flex items-center justify-between px-4 py-4 row-divider">
              <span className="text-foreground">Timezone</span>
              <div className="flex items-center gap-2">
                {tzLoading && (
                  <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
                )}
                <Input
                  value={timezone}
                  readOnly
                  tabIndex={-1}
                  placeholder={
                    latitude && longitude
                      ? "Calculating…"
                      : "Enter coordinates above"
                  }
                  className="text-right border-0 bg-transparent h-auto p-0 w-auto max-w-[200px] text-muted-foreground placeholder:text-muted-foreground/50 focus-visible:ring-0 cursor-default"
                />
              </div>
            </div>
          </div>
        </FormSection>
      )}

    </div>
  )

  if (isDetailPanel) {
    // Detail panel mode: actions live in the header's detail actions,
    // registered above via useRegisterDetailActions. Content scrolls behind
    // the global header (matches AirportDetailPanel layout).
    return <NewAirportPanel>{formContent}</NewAirportPanel>
  }

  return (
    <PageContainer flat title="New Airport">
      {formContent}
    </PageContainer>
  )
}

/**
 * The add-airport form in the DETAIL panel, named like every other new record
 * ("New Aircraft", "New Duty", "New Currency" — `DetailFormPanel`'s title, the
 * one that follows the reader up into the header). It was a bare scroller with
 * no title, so the panel did not say what it was for. Its actions are its own
 * (registered by the form), which is why it is not a `DetailFormPanel`.
 */
function NewAirportPanel({ children }: { children: React.ReactNode }) {
  useFlatGround("detail")
  const { titleRef, spacerRef, onScroll } = useCollapsingTitle(DETAIL_TITLE_KEY, "New Airport")
  return (
    <div className="relative flex h-full flex-col">
      <div data-elastic className="page-flat chrome-ground flex-1 overflow-y-auto overflow-x-hidden overscroll-contain scrollbar-hide" onScroll={onScroll}>
        <ScrollIndicator />
        <div data-title-room className="flex min-h-full flex-col">
          <div ref={spacerRef} className="h-chrome-top" />
          <div className="px-panel pb-3 pt-[3px]">
            <h2 ref={titleRef} data-large-title className="truncate px-1 text-xl font-semibold leading-[1.2]">
              New Airport
            </h2>
          </div>
          <div className="page-sheet">
            {children}
            <div className="h-chrome-bottom" />
          </div>
        </div>
      </div>
    </div>
  )
}
