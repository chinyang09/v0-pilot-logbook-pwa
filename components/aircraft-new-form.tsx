"use client"

import { AircraftTypeSuggestions } from "@/components/aircraft-type-suggestions"
import { AirlineFleetSection } from "@/components/airline-fleet-section"
import { SegmentedTabs, type SegmentedTab } from "@/components/ui/segmented-tabs"
import { SuggestionList } from "@/components/ui/suggestion-list"
import { normalizeRegistration } from "@/lib/utils/string"
import { lookup } from "@/lib/lookup/client"
import { lookupPatience } from "@/lib/lookup/patience"
import { CODE_INPUT_PROPS } from "@/lib/utils/input-props"
import { useState, useEffect, useCallback, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PageContainer } from "@/components/page-container"
import { useCommitActions } from "@/hooks/use-commit-actions"
import { SettingsRow, ReadOnlyRow } from "@/components/ui/settings-row"
import { FormSection } from "@/components/ui/form-section"
import { Loader2, AlertCircle } from "lucide-react"
import { useRouter } from "next/navigation"
import {
  addCustomAircraftToDatabase,
  getAircraftByRegistrationFromDB,
} from "@/lib/db"
import { syncService } from "@/lib/sync"
import { assignAircraftToFlight } from "@/lib/utils/assign-to-flight"
import { submitAircraftToServer } from "@/lib/submissions/submit"
import { getAircraftType } from "@/lib/db/stores/reference/aircraft-types.store"
import type { AircraftType } from "@/types/entities/aircraft-type.types"
import type { AircraftRecord } from "@/types/entities/aircraft.types"
import { useAircraftTypeSearch } from "@/hooks/use-aircraft-type-search"
import { useRegisterMainActions } from "@/hooks/use-page-actions"
import { DetailFormPanel } from "@/components/ui/detail-form-panel"
import { showToast } from "@/lib/utils/undo-toast"

/** An aircraft the online lookup answered with. */
interface OnlineAircraft {
  registration: string
  typecode: string
  icao24: string
  operator: string
}

export interface AircraftNewFormProps {
  prefilledReg?: string
  selectMode?: boolean
  flightId?: string | null
  isDetailPanel?: boolean
  onSave?: (registration: string) => void
  /** Saved from the toast, once the form had gone: for the list, nothing is opened. */
  onKept?: () => void
  onCancel?: () => void
  onViewExisting?: (registration: string) => void
}

type AddMode = "registration" | "fleet"
const ADD_MODES: SegmentedTab<AddMode>[] = [
  { value: "registration", label: "By Registration" },
  { value: "fleet", label: "By Fleet" },
]

export function AircraftNewForm({
  prefilledReg = "",
  selectMode = false,
  flightId,
  isDetailPanel = false,
  onSave,
  onKept,
  onCancel,
  onViewExisting,
}: AircraftNewFormProps) {
  const router = useRouter()

  const [isSaving, setIsSaving] = useState(false)
  const [problem, setProblem] = useState("")
  // By registration (the default) or a whole type of an airline's fleet at
  // once. Not while picking one aircraft for a flight.
  const [mode, setMode] = useState<AddMode>("registration")
  const [registration, setRegistration] = useState(prefilledReg.toUpperCase())
  const [typecode, setTypecode] = useState("")
  const {
    setTypeSearchQuery,
    typeSearchResults, selectedType, setSelectedType,
    showTypeSearch, setShowTypeSearch,
    handleSelectType: baseHandleSelectType, resetTypeSearch,
  } = useAircraftTypeSearch()

  // Type info looked up from Dexie for FR24 results
  const [fr24TypeInfo, setFr24TypeInfo] = useState<AircraftType | null>(null)

  // Online lookup state
  const [fr24Data, setFr24Data] = useState<OnlineAircraft | null>(null)
  // Every aircraft a PARTIAL registration could be — the pilot chooses; only
  // an exact registration fills the form by itself.
  const [candidates, setCandidates] = useState<OnlineAircraft[]>([])
  // A candidate the pilot picked: the search that follows the registration
  // change answers with it rather than asking again.
  const pickedRef = useRef<OnlineAircraft | null>(null)
  const [isFr24Loading, setIsFr24Loading] = useState(false)
  const [fr24Searched, setFr24Searched] = useState(false)
  // Nothing answered: that is not "not found", and it says so.
  const [unanswered, setUnanswered] = useState(false)
  // Whether FR24 returned a result (drives whether type code field is shown)
  const [fr24Found, setFr24Found] = useState(false)

  // Duplicate detection state
  const [existingAircraft, setExistingAircraft] = useState<{
    registration: string
    typecode: string
  } | null>(null)
  const [isDuplicateChecking, setIsDuplicateChecking] = useState(false)

  // Auto-search FR24 + check duplicates when registration changes (debounced)
  useEffect(() => {
    const reg = registration.trim()
    if (reg.length < 3) {
      setFr24Data(null)
      setCandidates([])
      setFr24Searched(false)
      setFr24Found(false)
      setExistingAircraft(null)
      return
    }

    // Reset state when registration changes
    setFr24Data(null)
    setCandidates([])
    setFr24Searched(false)
    setFr24Found(false)
    setExistingAircraft(null)
    setTypecode("")
    resetTypeSearch()

    // An answer for a registration since typed over must not land.
    let stale = false
    const timer = setTimeout(async () => {
      // 1. Check for duplicates in local DB
      setIsDuplicateChecking(true)
      try {
        const existing = await getAircraftByRegistrationFromDB(reg)
        if (stale) return
        if (existing) {
          setExistingAircraft({
            registration: existing.registration,
            typecode: existing.typecode || "",
          })
          setIsDuplicateChecking(false)
          // Skip FR24 search if already in DB
          setFr24Searched(true)
          setIsFr24Loading(false)
          return
        }
      } catch {
        // Ignore duplicate check errors
      } finally {
        setIsDuplicateChecking(false)
      }

      const fill = (match: OnlineAircraft) => {
        setFr24Data(match)
        setFr24Found(true)
        if (match.typecode) setTypecode(match.typecode)
      }

      // 2. A candidate the pilot just chose is the answer for its registration.
      const picked = pickedRef.current
      pickedRef.current = null
      if (picked && normalizeRegistration(picked.registration) === normalizeRegistration(reg)) {
        fill(picked)
        setFr24Searched(true)
        return
      }

      // 3. Online: an exact registration fills the form; anything else is a
      // list of what it could be, for the pilot to choose from.
      setIsFr24Loading(true)
      try {
        // The door may ask the search and then the flight history.
        const answer = await lookup.aircraftCandidates(reg, lookupPatience())
        if (stale) return
        setUnanswered(!answer.ok && answer.status !== 404)
        const results = answer.ok ? answer.data : []
        const exact = results.find((r) => r.exact)
        if (exact) fill(exact)
        else setCandidates(results)
      } catch {
        setFr24Data(null)
        setFr24Found(false)
      } finally {
        if (!stale) {
          setIsFr24Loading(false)
          setFr24Searched(true)
        }
      }
    }, 500)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [registration, resetTypeSearch])

  // Look up ICAO type info when FR24 returns a typecode
  useEffect(() => {
    if (!fr24Data?.typecode) {
      setFr24TypeInfo(null)
      return
    }
    getAircraftType(fr24Data.typecode).then((info) => setFr24TypeInfo(info))
  }, [fr24Data?.typecode])

  const handlePickCandidate = useCallback(
    (key: string) => {
      const picked = candidates.find((c) => c.registration === key)
      if (!picked) return
      pickedRef.current = picked
      setRegistration(picked.registration.toUpperCase())
    },
    [candidates]
  )

  const handleSelectType = useCallback((type: AircraftType) => {
    baseHandleSelectType(type)
    setTypecode(type.designator)
  }, [baseHandleSelectType])

  /** The aeroplane alone: nothing opened, no flight given it. */
  const write = async (): Promise<{ registration: string; typecode: string }> => {
    const reg = registration.trim().toUpperCase()
    // Use FR24 data to populate if available, otherwise manual entry
    const finalReg = fr24Data?.registration || reg
    const typecodeUpper = typecode.trim().toUpperCase()
    // Re-lookup at save time rather than relying on the fr24TypeInfo effect
    // having resolved — closes the race where the user clicks Save before
    // the async lookup populates state, which would persist empty enrichment.
    const typeInfo =
      selectedType ||
      fr24TypeInfo ||
      (typecodeUpper ? await getAircraftType(typecodeUpper) : null)
    const record: AircraftRecord = {
      registration: finalReg,
      icao24: fr24Data?.icao24 || "",
      typecode: typecodeUpper,
      operator: fr24Data?.operator || "",
      shortDescription: typeInfo?.description || "",
      wtc: typeInfo?.wtc || "",
      wtg: typeInfo?.wtg || "",
      manufacturerCode: typeInfo?.manufacturer || "",
      source: fr24Data ? "fr24" : "custom",
    }

    const submissionId = await addCustomAircraftToDatabase(record)

    // Fire-and-forget server submission for enrichment
    submitAircraftToServer({
      submissionId,
      registration: finalReg,
      typecode: record.typecode,
      icao24: record.icao24,
      operator: record.operator,
    })
    return { registration: finalReg, typecode: record.typecode }
  }

  const handleSave = async () => {
    if (!canSave) return
    setIsSaving(true)
    setProblem("")
    try {
      const { registration: finalReg, typecode: finalType } = await write()
      if (selectMode && flightId) {
        await assignAircraftToFlight(flightId, finalReg, finalType)
        syncService.notifyDataChange()
      }

      if (onSave) {
        onSave(finalReg)
      } else {
        router.back()
      }
    } catch (error) {
      console.error("Failed to save aircraft:", error)
      if (isDetailPanel) setProblem("Couldn’t save it. Try again")
      else showToast("Couldn’t save the aircraft")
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
    if (existingAircraft && onViewExisting) {
      onViewExisting(existingAircraft.registration)
    }
  }

  const isDuplicate = !!existingAircraft
  // Not while it is being looked up: saved then, it had no type.
  const looking = registration.trim().length >= 3 && !fr24Searched
  const canSave = mode === "registration" && registration.trim().length > 0 && !looking && !isDuplicate && !isSaving
  // Show type code field only when FR24 search failed or returned no results
  const showManualTypeField = fr24Searched && !fr24Found && !existingAircraft

  // Cancel | Save in the header bar — the detail bar on desktop, the main bar on the standalone (mobile) route.
  const actions = useCommitActions({ onCancel: handleCancel, onSave: handleSave, canSave, saving: isSaving })

  // In the detail panel the commits come from DetailFormPanel, like every
  // other new record's; the standalone route still puts them in the bar.
  useRegisterMainActions(actions, !isDetailPanel)

  const formContent = (
    <>
      {!selectMode && (
        <div className="mb-4 flex justify-center">
          <SegmentedTabs tabs={ADD_MODES} value={mode} onChange={setMode} />
        </div>
      )}
      {mode === "fleet" && !selectMode ? (
        <AirlineFleetSection />
      ) : (
      <>
      <FormSection title="Details" className="mb-6">
          <SettingsRow
            label="Registration"
            value={registration}
            onChange={setRegistration}
            placeholder="9V-TNK"
            required
            uppercase
          />

          {/* Duplicate detection banner */}
          {isDuplicateChecking && registration.trim().length >= 3 && (
            <div className="flex items-center gap-2 px-4 py-2.5 row-divider text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              Checking database…
            </div>
          )}
          {existingAircraft && (
            <div className="px-4 py-2.5 row-divider">
              <div className="flex items-center justify-between">
                <div className="text-xs">
                  <span className="text-status-warning font-medium flex items-center gap-1">
                    <AlertCircle className="h-3 w-3" />
                    Already exists:
                  </span>
                  <span className="text-foreground font-semibold ml-1">{existingAircraft.registration}</span>
                  {existingAircraft.typecode && (
                    <span className="text-muted-foreground"> ({existingAircraft.typecode})</span>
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
          {!existingAircraft && isFr24Loading && registration.trim().length >= 3 && (
            <div className="flex items-center gap-2 px-4 py-2.5 row-divider text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              Searching…
            </div>
          )}

          {/* FR24 match found — show summary (auto-populated, no "Use" button needed) */}
          {!existingAircraft && !isFr24Loading && fr24Found && fr24Data && (
            <div className="px-4 py-2.5 row-divider">
              <div className="text-xs">
                <span className="text-primary font-medium">Found: </span>
                <span className="text-foreground font-semibold">{fr24Data.registration}</span>
                {fr24Data.typecode && (
                  <span className="text-muted-foreground"> ({fr24Data.typecode})</span>
                )}
                {fr24Data.operator && (
                  <span className="text-muted-foreground"> — {fr24Data.operator}</span>
                )}
              </div>
            </div>
          )}

          {/* A partial registration — every aircraft it could be, to choose from */}
          {!existingAircraft && !isFr24Loading && !fr24Found && candidates.length > 0 && (
            <div className="px-4 py-2.5 row-divider">
              <div className="text-xs text-muted-foreground">
                {candidates.length === 1 ? "1 aircraft matches" : `${candidates.length} aircraft match`}
              </div>
              <SuggestionList
                label="Matching Aircraft"
                items={candidates.map((c) => ({
                  key: c.registration,
                  title: c.registration,
                  badge: c.typecode || undefined,
                  subtitle: c.operator || undefined,
                }))}
                onSelect={handlePickCandidate}
              />
            </div>
          )}

          {/* No results — editable type code field below */}
          {!existingAircraft && !isFr24Loading && !fr24Found && fr24Searched && candidates.length === 0 && registration.trim().length >= 3 && (
            <div className="px-4 py-2.5 row-divider text-xs text-muted-foreground">
              {unanswered ? "Couldn't be looked up" : "Not found online"}
            </div>
          )}

          {/* Type Code field — editable when FR24 failed, read-only when FR24 found */}
          {fr24Found && fr24Data && (
            <ReadOnlyRow label="Type Code" value={fr24Data.typecode || "-"} />
          )}
          {fr24Found && fr24Data && (
            <ReadOnlyRow label="ICAO24" value={fr24Data.icao24 || "-"} />
          )}
          {fr24Found && fr24Data && (
            <ReadOnlyRow label="Operator" value={fr24Data.operator || "-"} />
          )}
          {fr24Found && fr24TypeInfo && (
            <>
              <ReadOnlyRow label="Manufacturer" value={fr24TypeInfo.manufacturer} />
              <ReadOnlyRow
                label="Category"
                value={`${fr24TypeInfo.category} · ${fr24TypeInfo.engineCount} × ${fr24TypeInfo.engineType}`}
              />
              <ReadOnlyRow label="WTC" value={fr24TypeInfo.wtc} />
              <ReadOnlyRow label="WTG" value={fr24TypeInfo.wtg} />
            </>
          )}

          {showManualTypeField && (
            <>
              <div className="px-4 py-4 row-divider">
                <div className="flex items-center justify-between">
                  <span className="text-foreground">Type Code</span>
                  <div className="flex items-center gap-2">
                    <Input
                      value={typecode}
                      {...CODE_INPUT_PROPS}
                      aria-label="Type code"
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase()
                        setTypecode(val)
                        setTypeSearchQuery(val)
                        setShowTypeSearch(true)
                        if (!val) setSelectedType(null)
                      }}
                      onFocus={() => {
                        if (typecode) {
                          setTypeSearchQuery(typecode)
                          setShowTypeSearch(true)
                        }
                      }}
                      placeholder="e.g. A359"
                      className="text-right border-0 bg-transparent dark:bg-transparent shadow-none rounded-none md:text-base h-auto p-0 w-auto max-w-[150px] text-muted-foreground placeholder:normal-case placeholder:text-muted-foreground/50 focus-visible:ring-0 uppercase"
                    />
                  </div>
                </div>

                {showTypeSearch && (
                  <AircraftTypeSuggestions results={typeSearchResults} onSelect={handleSelectType} />
                )}
              </div>

              {/* Auto-populated type info */}
              {selectedType && (
                <>
                  <ReadOnlyRow
                    label="Manufacturer"
                    value={selectedType.manufacturer}
                  />
                  <ReadOnlyRow
                    label="Category"
                    value={`${selectedType.category} · ${selectedType.engineCount} × ${selectedType.engineType}`}
                  />
                  <ReadOnlyRow label="WTC" value={selectedType.wtc} />
                  <ReadOnlyRow label="WTG" value={selectedType.wtg} />
                </>
              )}
            </>
          )}
      </FormSection>


      </>
      )}
    </>
  )

  if (isDetailPanel) {
    const typed = registration.trim().toUpperCase()
    // The same pane every new record opens in — title, scroller, Cancel /
    // Save in the detail header. It had no title of its own, so "New Duty"
    // and "New Currency" named themselves and this did not.
    return (
      <DetailFormPanel
        title="New Aircraft"
        dirty
        canSave={canSave}
        saving={isSaving}
        error={problem}
        // A registration searched for and carried in is not typing yet.
        unsaved={mode === "registration" && typed && typed !== prefilledReg.trim().toUpperCase() && !isDuplicate ? typed : null}
        onKeep={() => write().then(onKept)}
        onSave={handleSave}
        onCancel={handleCancel}
      >
        {formContent}
      </DetailFormPanel>
    )
  }

  return (
    <PageContainer flat title="New Aircraft">
      <div className="px-panel pt-4">{formContent}</div>
    </PageContainer>
  )
}
