"use client"

import { useFlightDay } from "@/hooks/use-flight-day"
import { useState, useEffect, useRef, useCallback, useMemo, memo } from "react"
import { recentlyFlownKeys } from "@/lib/utils/recently-used"
import type React from "react"
import { useRouter } from "next/navigation"
import { useVirtualizer } from "@tanstack/react-virtual"
import { useCalibratedRowHeight, useRemeasureOnCalibration } from "@/hooks/use-calibrated-row"
import { Plane, Loader2, Star, Plus, Trash2, ChevronRight } from "lucide-react"
import { EmptyState } from "@/components/ui/empty-state"
import { useDebounce } from "@/hooks/use-debounce"
import {
  searchAircraftFromDB,
  type NormalizedAircraft,
  type AircraftRecord,
  getUserPreferences,
  toggleFavoriteAircraft,
  addCustomAircraftToDatabase,
  deleteAircraftFromDatabase,
  restoreAircraftInDatabase,
} from "@/lib/db"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"
import { useReferenceAircraft, useFlights } from "@/hooks/data"
import { getAircraftType } from "@/lib/db/stores/reference/aircraft-types.store"
import { normalizeRegistration } from "@/lib/utils/string"
import { lookup } from "@/lib/lookup/client"
import { lookupPatience } from "@/lib/lookup/patience"
import { syncService } from "@/lib/sync"
import { assignAircraftToFlight } from "@/lib/utils/assign-to-flight"
import { Button } from "@/components/ui/button"
import { PageContainer } from "@/components/page-container"
import { FAST_SCROLL_TOP_KEY, FastScroll, generateAlphabetItemsFromList } from "@/components/ui/fast-scroll"
import { PinnedSection } from "@/components/ui/pinned-section"
import { railLetter, useAlphabetRail } from "@/hooks/use-alphabet-rail"
import { observeRectAfterLayout, scrollAfterAttach, viewportRect } from "@/lib/utils/virtual-scroll"
import { NOTHING_TO_SELECT, showDetailPanel, useDetailPanel } from "@/hooks/use-detail-panel"
import { useCreating } from "@/hooks/use-creating"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { useOpenBeside } from "@/hooks/use-open-beside"
import { flownByAircraft } from "@/lib/utils/flight-history"
import { AircraftDetailPanel } from "@/components/aircraft-detail-panel"
import { AircraftNewForm } from "@/components/aircraft-new-form"
import { cn } from "@/lib/utils"
import { submitAircraftToServer } from "@/lib/submissions/submit"
import { SwipeableCard } from "@/components/swipeable-card"
import { usePageHiddenRef, usePageSearchParams } from "@/hooks/use-page-active"
import { useRegisterMainActionsWhileShown } from "@/hooks/use-page-actions"
import { HeaderSearch } from "@/components/ui/header-search"
import { useRegisterHeaderBackWhileShown } from "@/lib/layout/header-chrome"
import { HeaderIconButton } from "@/components/ui/header-controls"
import { PanelLoading, PanelMessage } from "@/components/ui/page-loading"
import { SELECTED_ROW } from "@/lib/utils/selected-row"

// Memoized swipeable aircraft card (matches crew card pattern)
interface AircraftCardProps {
  aircraft: NormalizedAircraft
  /** "Flown 8× · 23 Dec 26", where it has been. */
  flown?: string
  isSelected?: boolean
  isFavorite?: boolean
  onSelect: (aircraft: NormalizedAircraft) => void
  onToggleFavorite?: (e: React.MouseEvent, registration: string) => void
  /**
   * Given the aircraft, like `onSelect` — an inline `() => performDelete(a)`
   * per row hands every card a new prop on each render of this page and
   * defeats the `memo` below.
   */
  onDelete: (aircraft: NormalizedAircraft) => void
}

const SwipeableAircraftCard = memo(function SwipeableAircraftCard({
  aircraft,
  flown,
  isSelected = false,
  isFavorite = false,
  onSelect,
  onToggleFavorite,
  onDelete,
}: AircraftCardProps) {
  return (
    <SwipeableCard
      id={`aircraft-${aircraft.registration || aircraft.icao24}`}
      onClick={() => onSelect(aircraft)}
      actions={[
        {
          icon: <Trash2 className="h-5 w-5" />,
          ariaLabel: "Delete aircraft",
          onClick: () => onDelete(aircraft),
          variant: "destructive",
        },
      ]}
    >
      {/* The keyboard target is the registration's block, not the card: the
          card holds the favourite star, and a button inside a button is
          focused and announced twice (the crew card's rule). */}
      <div
        className={cn(
          "w-full text-left rounded-[var(--tile-corner,1rem)] bg-card py-2.5 pl-4 pr-6 transition-colors press-card",
          isSelected && SELECTED_ROW
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <div
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.currentTarget.click();
              }
            }}
            className="flex-1 min-w-0 rounded-sm active:bg-transparent outline-none focus-visible:outline-2 focus-visible:outline-ring"
          >
            {/* One line, whatever the description says — a wrapped row would
                make this card taller than the rest of the virtualised list. */}
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-semibold text-foreground flex-shrink-0">{aircraft.registration || aircraft.icao24}</span>
              {aircraft.typecode && (
                <span className="text-xs text-primary bg-primary/10 px-1.5 py-0.5 rounded flex-shrink-0">{aircraft.typecode}</span>
              )}
            </div>
            <div className={cn("text-sm truncate mt-0.5", isSelected ? "text-foreground/80" : "text-muted-foreground")}>
              {[flown, aircraft.operator].filter(Boolean).join(" · ") || "\u00A0"}
            </div>
          </div>
          {onToggleFavorite ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
              aria-pressed={isFavorite}
              className="h-7 w-7 hover:bg-primary/20 relative z-10 flex-shrink-0 after:absolute after:-inset-2 after:content-['']"
              onClick={(e: React.MouseEvent) => {
                e.preventDefault()
                e.stopPropagation()
                if (aircraft.registration) {
                  onToggleFavorite(e, aircraft.registration)
                }
              }}
            >
              <Star
                className={cn(
                  "h-4 w-4",
                  isFavorite
                    ? "fill-yellow-400 text-yellow-400"
                    : "text-muted-foreground/70"
                )}
              />
            </Button>
          ) : (
            <ChevronRight className="h-4 w-4 text-muted-foreground flex-shrink-0" />
          )}
        </div>
      </div>
    </SwipeableCard>
  )
})

/** Transient selection id for the mobile create overlay (never persisted). */
const RAIL_LETTER = (a: AircraftRecord) => railLetter(a.registration || a.icao24)
const NEW_SENTINEL = "__new__"

export default function AircraftPage() {
  const router = useRouter()
  const searchParams = usePageSearchParams()
  const selectMode = searchParams.get("select") === "true"
  const flightId = searchParams.get("flightId")
  const isDesktop = useIsDesktop()

  const scrollContainerRef = useRef<HTMLElement | null>(null)
  const scrollContainerCallbackRef = useCallback((el: HTMLElement | null) => {
    scrollContainerRef.current = el
  }, [])

  // Detail panel integration
  const {
    selectedId: selectedAircraftReg,
    setSelectedId: setSelectedAircraftReg,
    setDetailContent,
  } = useDetailPanel()

  const [searchQuery, setSearchQuery] = useState("")
  const [desktopSearchOpen, setDesktopSearchOpen] = useState(false)
  const debouncedSearchQuery = useDebounce(searchQuery, 150)
  const dayOf = useFlightDay()

  // SWR hook for reference aircraft (same pattern as useFlights in logbook)
  const { aircraft: allAircraft, isLoading, refresh: refreshAircraft } = useReferenceAircraft()
  const { flights } = useFlights()

  const [favoriteRegs, setFavoriteRegs] = useState<Set<string>>(new Set())


  // FR24 online search state
  const [fr24Results, setFr24Results] = useState<AircraftRecord[]>([])
  const [isFr24Loading, setIsFr24Loading] = useState(false)

  // Counter to re-trigger local search after adding aircraft
  const [searchVersion, setSearchVersion] = useState(0)

  // Load preferences (favorites only) on mount
  useEffect(() => {
    getUserPreferences()
      .then((prefs) => {
        const favs = prefs?.favoriteAircraft || []
        setFavoriteRegs(new Set(favs.map((r) => r.toUpperCase())))
      })
      .catch((error) => {
        console.error("[Aircraft] Failed to load preferences:", error)
        setFavoriteRegs(new Set())
      })
  }, [])

  // Derive recently used from actual flights (most recent first) — stable, no jump on click
  const recentlyUsed = useMemo(() => {
    if (flights.length === 0 || allAircraft.length === 0) return []
    const recentRegs = recentlyFlownKeys(flights, (f) => [f.aircraftReg?.toUpperCase()])
    // ONE pass to index, then O(1) per lookup. This was a `find` per recent
    // registration — up to ten scans of the whole aircraft table, each
    // uppercasing every row, in a memo that re-runs whenever `flights` changes.
    // First match wins, exactly as `find` did.
    const byReg = new Map<string, NormalizedAircraft>()
    for (const ac of allAircraft) {
      const key = ac.registration?.toUpperCase()
      if (key && !byReg.has(key)) byReg.set(key, ac)
    }
    const recent: NormalizedAircraft[] = []
    for (const reg of recentRegs) {
      const found = byReg.get(reg)
      if (found) recent.push(found)
    }
    return recent
  }, [flights, allAircraft])

  // Sort aircraft with registrations alphabetically
  const allSortedAircraft = useMemo(() => {
    if (allAircraft.length === 0) return []
    // `.filter()` already returns a new array, so the sort cannot reach the
    // hook's cached one — no defensive copy needed in front of it.
    return allAircraft
      .filter((a) => a.registration)
      .sort((a, b) => a.registration.localeCompare(b.registration))
  }, [allAircraft])

  // Filtered aircraft for search mode (async via IndexedDB search)
  const [searchResults, setSearchResults] = useState<NormalizedAircraft[]>([])
  useEffect(() => {
    if (!debouncedSearchQuery.trim()) {
      setSearchResults([])
      return
    }
    let cancelled = false
    searchAircraftFromDB(debouncedSearchQuery, 500)
      .then((results) => {
        if (!cancelled) {
          setSearchResults(
            [...results].sort((a, b) => {
              const regA = a.registration || a.icao24
              const regB = b.registration || b.icao24
              return regA.localeCompare(regB)
            })
          )
        }
      })
      .catch((error) => {
        console.error("[Aircraft] Search failed:", error)
        if (!cancelled) setSearchResults([])
      })
    return () => { cancelled = true }
  }, [debouncedSearchQuery, searchVersion])

  const filteredAircraft = debouncedSearchQuery.trim() ? searchResults : allSortedAircraft

  // FR24 online search: fires when local results are empty and query is non-empty
  useEffect(() => {
    if (!debouncedSearchQuery.trim() || filteredAircraft.length > 0) {
      setFr24Results([])
      setIsFr24Loading(false)
      return
    }

    let cancelled = false
    setIsFr24Loading(true)

    const searchFr24 = async () => {
      try {
        const answer = await lookup.aircraftCandidates(debouncedSearchQuery, lookupPatience())
        if (!cancelled) {
          setFr24Results(answer.ok ? answer.data : [])
        }
      } catch {
        if (!cancelled) setFr24Results([])
      } finally {
        if (!cancelled) setIsFr24Loading(false)
      }
    }

    searchFr24()
    return () => { cancelled = true }
  }, [debouncedSearchQuery, filteredAircraft.length])

  // Favorite aircraft from the sorted list
  const favoriteAircraft = useMemo(() => {
    if (favoriteRegs.size === 0) return []
    return allSortedAircraft.filter((a) => favoriteRegs.has(a.registration.toUpperCase()))
  }, [allSortedAircraft, favoriteRegs])

  /** "Flown 8× · 23 Dec 26" by registration: what a pilot asks of a tail, where the row said its wake category. */
  const flown = useMemo(() => flownByAircraft(flights, dayOf), [flights, dayOf])

  // Set of recently used registrations for fast lookup
  const recentRegistrations = useMemo(() => {
    return new Set(recentlyUsed.map((a) => a.registration.toUpperCase()))
  }, [recentlyUsed])

  // Recently used excluding favorites (shown in their own section)
  const recentNonFavorites = useMemo(() => {
    if (favoriteRegs.size === 0) return recentlyUsed
    return recentlyUsed.filter((a) => !favoriteRegs.has(a.registration.toUpperCase()))
  }, [recentlyUsed, favoriteRegs])

  // Browse list excludes favorites and recently used (they're shown in their own sections above)
  const browseAircraft = useMemo(() => {
    return allSortedAircraft.filter((a) => {
      const regUpper = a.registration.toUpperCase()
      return !favoriteRegs.has(regUpper) && !recentRegistrations.has(regUpper)
    })
  }, [allSortedAircraft, favoriteRegs, recentRegistrations])

  // The list to virtualize: search results or browse list (excluding recently used)
  const displayAircraft = debouncedSearchQuery.trim() ? filteredAircraft : browseAircraft

  // Generate FastScroll alphabet items from the full sorted list (including favorites/recently used)
  const fastScrollItems = useMemo(() => {
    if (allSortedAircraft.length === 0) return []
    // ★ only when something is actually pinned above the alphabet (see the
    // airports page) — otherwise it is a control that goes nowhere.
    const hasPinned = browseAircraft.length < allSortedAircraft.length
    return generateAlphabetItemsFromList(
      allSortedAircraft.map((a) => a.registration),
      { numberPosition: "start", withTop: hasPinned }
    )
  }, [allSortedAircraft, browseAircraft.length])


  // Measure scroll margin: height of non-virtualized content above the virtual list
  const aboveVirtualRef = useRef<HTMLDivElement>(null)
  const [scrollMargin, setScrollMargin] = useState(0)

  useEffect(() => {
    const el = aboveVirtualRef.current
    const scrollEl = scrollContainerRef.current
    if (!el || !scrollEl) {
      setScrollMargin(0)
      return
    }

    const updateMargin = () => {
      const scrollRect = scrollEl.getBoundingClientRect()
      const elRect = el.getBoundingClientRect()
      const margin = (elRect.bottom - scrollRect.top) + scrollEl.scrollTop
      setScrollMargin(margin)
    }

    updateMargin()
    const observer = new ResizeObserver(updateMargin)
    observer.observe(el)
    return () => observer.disconnect()
  }, [debouncedSearchQuery, allAircraft, recentlyUsed])

  // Every card is two truncated lines, so ONE measured row is exact for all
  // of them — per-row measuring corrects the scroll offset and kills a fling
  // (see useCalibratedRowHeight).
  const { rowHeight, heightChanged, measureRow, estimateSize } = useCalibratedRowHeight("aircraft", 60)

  // Virtual list
  // STABLE: the virtualizer rebuilds every row's measurement whenever
  // `getItemKey` changes identity, and an inline arrow is a new one each
  // render — a full pass over the whole list per scroll-driven render.
  const getAircraftKey = useCallback((i: number) => displayAircraft[i]?.registration || displayAircraft[i]?.icao24 || i, [displayAircraft])
  const rowVirtualizer = useVirtualizer({
    count: displayAircraft.length,
    getScrollElement: () => scrollContainerRef.current,
    // Sized from a ResizeObserver, not a synchronous read mid-commit (see
    // `observeRectAfterLayout`).
    observeElementRect: observeRectAfterLayout,
    scrollToFn: scrollAfterAttach,
    initialRect: viewportRect(),
    estimateSize,
    getItemKey: getAircraftKey,
    overscan: 10,
    scrollMargin,
  })

  useRemeasureOnCalibration(rowHeight, heightChanged, rowVirtualizer)

  const rail = useAlphabetRail({
    scrollRef: scrollContainerRef,
    virtualizer: rowVirtualizer,
    rows: displayAircraft,
    browse: browseAircraft,
    letterOf: RAIL_LETTER,
    scrollMargin,
    searching: !!debouncedSearchQuery.trim(),
  })

  const virtualItems = rowVirtualizer.getVirtualItems()

  // Find selected aircraft from SWR data for the detail panel
  const selectedAircraft = useMemo(() => {
    if (!selectedAircraftReg) return null
    const regUpper = selectedAircraftReg.toUpperCase()
    const regKey = normalizeRegistration(selectedAircraftReg)
    return allAircraft.find((a) =>
      a.registration.toUpperCase() === regUpper ||
      normalizeRegistration(a.registration) === regKey
    ) || null
  }, [selectedAircraftReg, allAircraft])

  // Only sync detail panel when this page is active — prevents hidden pages from
  // overwriting the active page's detail content when shared selectedId changes.
  // Read without rendering (`usePageHiddenRef`): as `usePageActive()` the
  // page rendered once more every time the pilot left it, only to stop
  // syncing a panel it no longer owned. Shown again, it re-syncs at once.
  const syncRef = useRef<() => void>(() => {})
  const hiddenRef = usePageHiddenRef((hidden) => {
    if (!hidden) syncRef.current()
  })
  useOpenBeside(selectMode ? null : (favoriteAircraft[0] ?? recentlyUsed[0])?.registration, hiddenRef)

  // While the create form is open (detail panel on desktop, ?selected overlay
  // on mobile), data-driven re-syncs must not clobber the in-progress entry —
  // but a user changing the selection (tapping a card, dismissing the mobile
  // overlay then picking something) ends create mode. We remember the
  // selection the create started under: same selection (or the sentinel) →
  // keep the form; anything else → resume normal syncing.
  const { creatingRef, creating, setCreating } = useCreating()
  /** Opens the new aircraft form: made further down, after what the panel needs. */
  const addRef = useRef<(reg: string) => void>(() => {})

  // Sync detail panel content — extracted so usePageActive can re-trigger it
  const syncDetailPanel = useCallback(() => {
    if (hiddenRef.current) return
    if (selectMode) return
    if (creatingRef.current) {
      const sel = selectedAircraftReg ?? null
      if (sel === NEW_SENTINEL || sel === creatingRef.current.sel) return
      setCreating(false)
    }

    if (isLoading) {
      setDetailContent(
        <PanelLoading />
      )
      return
    }

    // Reloaded while adding one: the form is gone, so its empty pane goes too.
    if (selectedAircraftReg === NEW_SENTINEL) {
      setSelectedAircraftReg(null)
      return
    }

    const named = !!selectedAircraftReg && selectedAircraftReg !== NEW_SENTINEL
    if (allSortedAircraft.length === 0 && !named) {
      // Blank: the list's own empty state already says there is nothing and
      // offers the way to add one. The panel said it again, in other words.
      setDetailContent(NOTHING_TO_SELECT)
      return
    }

    if (selectedAircraft) {
      setDetailContent(
        <AircraftDetailPanel
          aircraft={selectedAircraft}
          onUpdated={refreshAircraft}
          onBack={() => setSelectedAircraftReg(null)}
        />
      )
    } else if (selectedAircraftReg && selectedAircraftReg !== NEW_SENTINEL) {
      // A link to an aircraft not on this device says so, as a missing flight
      // or crew card does, instead of an empty pane.
      setDetailContent(
        <PanelMessage
          title={`${selectedAircraftReg.toUpperCase()} Not Found`}
          description="Not on this device."
        >
          <Button variant="secondary" onClick={() => addRef.current(selectedAircraftReg.toUpperCase())}>
            Add Aircraft
          </Button>
        </PanelMessage>
      )
    } else {
      setDetailContent(null)
    }
  }, [hiddenRef, selectMode, selectedAircraftReg, selectedAircraft, allSortedAircraft, isLoading, setDetailContent, setSelectedAircraftReg, refreshAircraft, creatingRef, setCreating])

  // Update detail content when selection, data, or active state changes
  useEffect(() => {
    syncRef.current = syncDetailPanel
    syncDetailPanel()
  }, [syncDetailPanel])





  const handleToggleFavorite = useCallback(async (e: React.MouseEvent, registration: string) => {
    e.preventDefault()
    e.stopPropagation()
    const isNowFavorite = await toggleFavoriteAircraft(registration)
    setFavoriteRegs((prev) => {
      const next = new Set(prev)
      const regUpper = registration.toUpperCase()
      if (isNowFavorite) {
        next.add(regUpper)
      } else {
        next.delete(regUpper)
      }
      return next
    })
  }, [])

  // Stable, so the memoized cards actually hold — see AircraftCardProps.onDelete.
  const performDelete = useCallback(async (aircraft: NormalizedAircraft) => {
    if (aircraft.registration) {
      const registration = aircraft.registration
      await deleteAircraftFromDatabase(registration)
      await refreshAircraft()
      showUndoToast(`${registration} deleted`, async () => {
        await restoreAircraftInDatabase(registration)
        await refreshAircraft()
      })
    }
  }, [refreshAircraft])

  const handleSelectAircraft = useCallback(
    async (aircraft: NormalizedAircraft) => {
      if (selectMode && flightId) {
        try {
          await assignAircraftToFlight(flightId, aircraft.registration, aircraft.typecode)
          syncService.notifyDataChange()
        } catch (error) {
          console.error("Failed to update flight with aircraft:", error)
          showToast("Couldn’t change the flight’s aircraft")
        }
        router.back()
      } else {
        setSelectedAircraftReg(aircraft.registration || aircraft.icao24)
      }
    },
    [selectMode, flightId, router, setSelectedAircraftReg],
  )

  const handleSelectFr24 = useCallback(
    async (record: AircraftRecord) => {
      // Enrich with ICAO type data from Dexie before storing
      let enrichedRecord = { ...record }
      if (record.typecode) {
        const typeInfo = await getAircraftType(record.typecode)
        if (typeInfo) {
          enrichedRecord = {
            ...enrichedRecord,
            shortDescription: typeInfo.description,
            wtc: typeInfo.wtc,
            wtg: typeInfo.wtg,
            manufacturerCode: typeInfo.manufacturer,
          }
        }
      }

      const submissionId = await addCustomAircraftToDatabase(enrichedRecord)

      // Fire-and-forget server submission for shared enrichment
      submitAircraftToServer({
        submissionId,
        registration: record.registration,
        typecode: record.typecode,
        icao24: record.icao24,
        operator: record.operator,
      })

      // Refresh SWR cache so the new aircraft appears in the list
      await refreshAircraft()

      const reg = record.registration?.toUpperCase() || record.icao24 || ""

      if (selectMode && flightId) {
        const normalized = allAircraft.find((a) => a.registration.toUpperCase() === reg) ||
          { registration: record.registration || "", icao24: record.icao24 || "", typecode: record.typecode || "", shortDescription: enrichedRecord.shortDescription || "", wtc: enrichedRecord.wtc || "", wtg: enrichedRecord.wtg || "", manufacturerCode: enrichedRecord.manufacturerCode || "", operator: record.operator || "" }
        handleSelectAircraft(normalized)
      } else {
        // Keep search bar filled, clear FR24 results, re-trigger local search
        setFr24Results([])
        setSearchVersion((v) => v + 1)
        setSelectedAircraftReg(reg)
      }
    },
    [selectMode, flightId, handleSelectAircraft, setSelectedAircraftReg, refreshAircraft, allAircraft],
  )

  const addAircraftUrl = selectMode
    ? `/aircraft/new?select=true${flightId ? `&flightId=${flightId}` : ""}${searchQuery ? `&reg=${encodeURIComponent(searchQuery)}` : ""}`
    : `/aircraft/new${searchQuery ? `?reg=${encodeURIComponent(searchQuery)}` : ""}`

  const openCreatePanel = useCallback((reg?: string) => {
    setCreating({ sel: selectedAircraftReg ?? null })
    setDetailContent(
      <AircraftNewForm
        prefilledReg={reg ?? searchQuery}
        isDetailPanel
        onSave={async (registration) => {
          setCreating(false)
          // Refresh SWR cache so the new aircraft appears in the list
          await refreshAircraft()
          setSelectedAircraftReg(registration)
        }}
        onKept={() => void refreshAircraft()}
        onCancel={() => {
          setCreating(false)
          if (selectedAircraft) {
            setDetailContent(
              <AircraftDetailPanel aircraft={selectedAircraft} onUpdated={refreshAircraft} onBack={() => setSelectedAircraftReg(null)} />
            )
          } else {
            setSelectedAircraftReg(null)
            setDetailContent(null)
          }
        }}
        onViewExisting={(registration) => {
          setCreating(false)
          setSelectedAircraftReg(registration)
        }}
      />
    )
  }, [searchQuery, selectedAircraftReg, selectedAircraft, setDetailContent, setSelectedAircraftReg, refreshAircraft, setCreating])

  const handleAddClick = useCallback((reg?: string) => {
    if (selectMode) {
      // Picker flow (choosing for a flight) keeps the full-page route.
      router.push(addAircraftUrl)
      return
    }
    // Both viewports create from state — instant, no route mount. Desktop
    // renders into the detail panel; mobile additionally selects the sentinel
    // so the ?selected overlay opens with the same form.
    openCreatePanel(reg)
    if (isDesktop) showDetailPanel()
    else setSelectedAircraftReg(NEW_SENTINEL)
  }, [isDesktop, selectMode, router, addAircraftUrl, openCreatePanel, setSelectedAircraftReg])
  useEffect(() => {
    addRef.current = handleAddClick
  }, [handleAddClick])

  // Prefetch the standalone create route so the mobile [+] navigation is as
  // snappy as opening a card (no RSC fetch on tap).
  useEffect(() => {
    router.prefetch(addAircraftUrl)
  }, [router, addAircraftUrl])

  // ?new=1 — set when the standalone /aircraft/new route detects a desktop
  // viewport (deep link, or a window resized mid-create) and redirects here so
  // the create form lives in the detail panel instead of the main panel.
  const wantsNew = searchParams.get("new") === "1"
  useEffect(() => {
    if (!wantsNew) return
    router.replace("/aircraft", { scroll: false })
    if (isDesktop) {
      showDetailPanel()
      openCreatePanel()
    }
  }, [wantsNew, isDesktop, router, openCreatePanel])

  const showFavorites = !debouncedSearchQuery && favoriteAircraft.length > 0
  const showRecentlyUsed = !debouncedSearchQuery && recentNonFavorites.length > 0
  // One letter to jump to is no rail: a fleet of 9V tails had "#" alone.
  const showFastScroll = fastScrollItems.filter((i) => i.key !== FAST_SCROLL_TOP_KEY).length > 1 && !debouncedSearchQuery.trim()

  // The header's actions — the search and +
  const picking = selectMode && !!flightId
  const aircraftActions = useMemo(() => (
    <>
      <HeaderSearch
        isOpen={desktopSearchOpen}
        onToggle={() => setDesktopSearchOpen(prev => !prev)}
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder="Search aircraft…"
      />
      <HeaderIconButton ariaLabel="Add aircraft" onClick={() => handleAddClick()}>
        <Plus className="h-5 w-5" />
      </HeaderIconButton>
    </>
  ), [handleAddClick, searchQuery, desktopSearchOpen])

  useRegisterMainActionsWhileShown(aircraftActions)
  // Picking for a flight: the way back to it is the header's leading button —
  // this page is also the tab, and without it nothing said the list was a
  // choice or how to leave it but the system back gesture.
  useRegisterHeaderBackWhileShown(picking ? { label: "Back to the flight", onBack: () => router.back() } : null)

  return (
    <PageContainer
      flat
      title={picking ? "Choose Aircraft" : "Aircraft"}
      rightContent={
        showFastScroll ? (
          <FastScroll
            items={fastScrollItems}
            activeKey={rail.activeKey}
            onSelect={rail.select}
            indicatorPosition="left"
          />
        ) : null
      }
      mainRef={scrollContainerCallbackRef}
    >
      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div>
          <div className="px-panel pt-3">
            {/* Non-virtualized content above the virtual list */}
            <div ref={aboveVirtualRef} className={!debouncedSearchQuery.trim() && (showFavorites || showRecentlyUsed) ? "pb-6" : undefined}>
              {!debouncedSearchQuery.trim() && (
                <div className="space-y-6">
                  {/* Favorites Section */}
                  {showFavorites && (
                    <PinnedSection kind="favorites">
                      {favoriteAircraft.map((aircraft) => (
                        <SwipeableAircraftCard
                          key={`fav-${aircraft.registration}`}
                          aircraft={aircraft}
                          flown={flown.get(normalizeRegistration(aircraft.registration || ""))}
                          onSelect={handleSelectAircraft}
                          onDelete={performDelete}
                          isFavorite
                          onToggleFavorite={handleToggleFavorite}
                          isSelected={!selectMode && !creating && selectedAircraftReg === (aircraft.registration || aircraft.icao24)}
                        />
                      ))}
                    </PinnedSection>
                  )}

                  {/* Recent Section (excluding favorites) */}
                  {showRecentlyUsed && (
                    <PinnedSection kind="recent">
                      {recentNonFavorites.map((aircraft) => (
                        <SwipeableAircraftCard
                          key={`recent-${aircraft.registration || aircraft.icao24}`}
                          aircraft={aircraft}
                          flown={flown.get(normalizeRegistration(aircraft.registration || ""))}
                          onSelect={handleSelectAircraft}
                          onDelete={performDelete}
                          isFavorite={favoriteRegs.has(aircraft.registration.toUpperCase())}
                          onToggleFavorite={handleToggleFavorite}
                          isSelected={!selectMode && !creating && selectedAircraftReg === (aircraft.registration || aircraft.icao24)}
                        />
                      ))}
                    </PinnedSection>
                  )}

                  {/* Nothing saved yet. Without this an empty fleet rendered
                      as a blank page on a phone — the "No aircraft found"
                      message only ever reached the desktop detail panel. */}
                  {allSortedAircraft.length === 0 && (
                    <EmptyState
                      icon={Plane}
                      title="No Aircraft Yet"
                      description="Added as you log and import."
                      action={
                        <Button variant="outline" size="sm" onClick={() => handleAddClick()}>
                          <Plus className="mr-1 h-4 w-4" /> Add Aircraft
                        </Button>
                      }
                    />
                  )}
                </div>
              )}

              {debouncedSearchQuery.trim() && (
                <div className="space-y-6">
                  {/* FR24 fallback — shown when no local results */}
                  {filteredAircraft.length === 0 && isFr24Loading && (
                    <div className="flex items-center gap-2 py-4 justify-center">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                      <span className="text-sm text-muted-foreground">Searching…</span>
                    </div>
                  )}

                  {filteredAircraft.length === 0 && !isFr24Loading && fr24Results.length > 0 && (
                    <div className="tile-stack">
                      {fr24Results.map((record, i) => (
                        <div
                          key={`${record.registration || record.icao24 || "fr24"}-${i}`}
                          onClick={() => handleSelectFr24(record)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e: React.KeyboardEvent) => {
                            if (e.key === "Enter" || e.key === " ") handleSelectFr24(record)
                          }}
                          className="w-full text-left rounded-[var(--tile-corner,1rem)] bg-card py-2.5 pl-4 pr-6 transition-colors press-card cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-foreground">{record.registration || record.icao24}</span>
                            {record.typecode && (
                              <span className="text-xs text-primary bg-primary/10 px-1.5 py-0.5 rounded">{record.typecode}</span>
                            )}
                          </div>
                          {record.operator && (
                            <div className="text-sm text-muted-foreground truncate mt-0.5">{record.operator}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Empty state — no local or online results */}
                  {filteredAircraft.length === 0 && !isFr24Loading && fr24Results.length === 0 && (
                    <EmptyState
                      icon={Plane}
                      title="No Aircraft Match"
                      description={`Nothing registered as “${debouncedSearchQuery.trim()}”`}
                      action={
                        <Button variant="outline" size="sm" onClick={() => handleAddClick()}>
                          <Plus className="mr-1 h-4 w-4" /> Add Aircraft
                        </Button>
                      }
                    />
                  )}
                </div>
              )}
            </div>

            {/* Virtualized aircraft list — each row carries its gap on TOP (pt-0.5); pulled up by it, the first card starts where every page's first card does. */}
            <div className="-mt-0.5">
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  width: "100%",
                  position: "relative",
                }}
              >
                {virtualItems.map((virtualRow) => {
                  const aircraft = displayAircraft[virtualRow.index]
                  if (!aircraft) return null
                  return (
                    <div
                      key={`${aircraft.registration || aircraft.icao24}-${virtualRow.index}`}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        transform: `translateY(${virtualRow.start - rowVirtualizer.options.scrollMargin}px)`,
                      }}
                      // What the fast-scroll rail finds the row by (`scrollToIndexSettled`)
                      // — an attribute only; nothing measures it.
                      data-index={virtualRow.index}
                      data-tile-row
                      data-first={virtualRow.index === 0 || undefined}
                      data-last={virtualRow.index === rowVirtualizer.options.count - 1 || undefined}
                      ref={measureRow}
                    >
                      <div className="pt-0.5">
                        <SwipeableAircraftCard
                          aircraft={aircraft}
                          flown={flown.get(normalizeRegistration(aircraft.registration || ""))}
                          onSelect={handleSelectAircraft}
                          onDelete={performDelete}
                          isFavorite={favoriteRegs.has(aircraft.registration.toUpperCase())}
                          onToggleFavorite={handleToggleFavorite}
                          isSelected={!selectMode && !creating && selectedAircraftReg === (aircraft.registration || aircraft.icao24)}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  )
}
