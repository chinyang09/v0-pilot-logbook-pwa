"use client";

import { showToast } from "@/lib/utils/undo-toast";
import { placeLine } from "@/lib/airports/place-name";
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, memo } from "react";
import { recentlyFlownKeys } from "@/lib/utils/recently-used";
import type React from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCalibratedRowHeight, useRemeasureOnCalibration } from "@/hooks/use-calibrated-row";
import { PageContainer } from "@/components/page-container";
import { useAirportDatabase, useAirportSeedProgress, useFlights } from "@/hooks/data";
import {
  searchAirports,
  hasExactAirportCodeMatch,
  toggleAirportFavorite,
  getAirportByIcao,
  addCustomAirport,
  toAirportListRow,
  type AirportListRow,
} from "@/lib/db";
import { syncService } from "@/lib/sync";
import { assignAirportToFlight } from "@/lib/utils/assign-to-flight";
import { submitAirportToServer } from "@/lib/submissions/submit";
import { Star, Plus, MapPin, Loader2 } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FastScroll, generateAlphabetItemsFromList } from "@/components/ui/fast-scroll";
import { PinnedSection } from "@/components/ui/pinned-section";
import { railLetter, useAlphabetRail } from "@/hooks/use-alphabet-rail";
import { observeRectAfterLayout, scrollAfterAttach, viewportRect } from "@/lib/utils/virtual-scroll";
import { NOTHING_TO_SELECT, showDetailPanel, useDetailPanel } from "@/hooks/use-detail-panel";
import { useCreating } from "@/hooks/use-creating";
import { useIsDesktop } from "@/hooks/use-is-desktop";
import { useOpenBeside } from "@/hooks/use-open-beside";
import { AirportDetailPanel } from "@/components/airport-detail-panel";
import { AirportNewForm } from "@/components/airport-new-form";
import { useDebounce } from "@/hooks/use-debounce";
import { usePageHiddenRef, usePageSearchParams } from "@/hooks/use-page-active";
import { useRegisterMainActionsWhileShown } from "@/hooks/use-page-actions";
import { HeaderSearch } from "@/components/ui/header-search";
import { useRegisterHeaderBackWhileShown } from "@/lib/layout/header-chrome";
import { HeaderIconButton } from "@/components/ui/header-controls";
import { PanelLoading } from "@/components/ui/page-loading";
import { lookupAirportOnline } from "@/lib/airports/online-lookup";
import { lookupPatience } from "@/lib/lookup/patience";
import { useAirportCode } from "@/hooks/use-airport-code";
import { usePreferences } from "@/components/providers/preferences-provider";
import { SELECTED_ROW } from "@/lib/utils/selected-row";

// Memoized airport card to prevent unnecessary re-renders during virtualization
interface AirportCardProps {
  airport: AirportListRow;
  isSelected?: boolean;
  /** Its code as the pilot reads airports. */
  code: string;
  /**
   * While choosing one end of a flight, the airport already at its OTHER end
   * ("Departure" while the arrival is chosen) — dimmed and named, still
   * tappable: a circuit or a return to the field is a real flight, a slip of
   * the thumb onto the same code is the common mistake (Muse audit, Dec 2026).
   */
  otherEnd?: string;
  onSelect: (icao: string) => void;
  onToggleFavorite: (e: React.MouseEvent, icao: string) => void;
}

const AirportCard = memo(function AirportCard({
  airport,
  isSelected = false,
  code,
  otherEnd,
  onSelect,
  onToggleFavorite,
}: AirportCardProps) {
  return (
    <div
      id={`airport-${airport.icao}`}
      onClick={() => onSelect(airport.icao)}
      className={cn(
        // Additive like the aircraft/crew cards: the recent gradient paints
        // OVER bg-card. The old ternary dropped bg-card for recent rows, so
        // the gradient sat on the darker page background and recent airports
        // rendered a different shade from recent aircraft/crew.
        "w-full text-left rounded-[var(--tile-corner,1rem)] bg-card py-2.5 pl-4 pr-6 transition-colors press-card cursor-pointer",
        isSelected && SELECTED_ROW,
        otherEnd && "opacity-55"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        {/* The keyboard target, clear of the star (the crew card's rule):
            Enter on the star used to open the airport as well. */}
        <div
          role="button"
          tabIndex={0}
          onKeyDown={(e: React.KeyboardEvent<HTMLDivElement>) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.currentTarget.click();
            }
          }}
          className="flex-1 min-w-0 rounded-sm active:bg-transparent outline-none focus-visible:outline-2 focus-visible:outline-ring"
        >
          <div className="flex items-center gap-2">
            <span className="font-semibold text-foreground">{code}</span>
            <span className="text-sm text-foreground truncate">{airport.name}</span>
          </div>
          <div className={cn("text-sm truncate mt-0.5", isSelected ? "text-foreground/80" : "text-muted-foreground")}>
            {otherEnd ? `${otherEnd} · ` : ""}
            {placeLine(airport.icao, airport.city, airport.country)}
          </div>
        </div>

        <Button
          variant="ghost"
          size="icon"
          aria-label={airport.isFavorite ? "Remove from favorites" : "Add to favorites"}
          aria-pressed={!!airport.isFavorite}
          className="h-7 w-7 hover:bg-primary/20 relative z-10 flex-shrink-0 after:absolute after:-inset-2 after:content-['']"
          onClick={(e: React.MouseEvent) => onToggleFavorite(e, airport.icao)}
        >
          <Star
            className={cn(
              "h-4 w-4",
              airport.isFavorite
                ? "fill-yellow-400 text-yellow-400"
                : "text-muted-foreground/70"
            )}
          />
        </Button>
      </div>
    </div>
  );
});

/** The same list row with its favourite flipped — absent, never `false`, when off. */
function toggledFavorite(a: AirportListRow): AirportListRow {
  const { isFavorite, ...rest } = a;
  return isFavorite ? rest : { ...rest, isFavorite: true };
}

/** The code the list is ordered by, which is the one its cards lead with. */
const byIcao = (a: AirportListRow) => a.icao;
const byIata = (a: AirportListRow) => a.iata || a.icao;
const ICAO_LETTER = (a: AirportListRow) => (a.isFavorite ? null : railLetter(byIcao(a)));
const IATA_LETTER = (a: AirportListRow) => (a.isFavorite ? null : railLetter(byIata(a)));
/** Transient selection id for the mobile create overlay (never persisted). */
const NEW_SENTINEL = "__new__";

export default function AirportsPage() {
  const router = useRouter();
  const searchParams = usePageSearchParams();
  const fieldType = searchParams.get("field");
  const flightId = searchParams.get("flightId");
  const isDesktop = useIsDesktop();

  const scrollContainerRef = useRef<HTMLElement | null>(null);
  const scrollContainerCallbackRef = useCallback((el: HTMLElement | null) => {
    scrollContainerRef.current = el;
  }, []);

  const { airports, isLoading, mutate: mutateAirports } = useAirportDatabase();
  // A new install writes ~29k airports before the first one can be listed
  // (~20s on a fresh device); the page stood empty for all of it.
  const waitingForTable = isLoading && airports.length === 0;
  const { flights } = useFlights();
  const codes = useAirportCode();
  const leadIata = usePreferences().preferences.display.airportIdentifier === "iata";
  const orderBy = leadIata ? byIata : byIcao;

  // Search state (replacing useSearchableList)
  const [searchQuery, setSearchQuery] = useState("");
  const [desktopSearchOpen, setDesktopSearchOpen] = useState(false);
  const debouncedSearchQuery = useDebounce(searchQuery, 150);

  // FR24 online search state
  interface Fr24AirportResult {
    icao: string;
    iata: string;
    name: string;
    city: string;
    country: string;
    countryCode: string;
    latitude: number;
    longitude: number;
    elevation: number;
    timezone: string;
  }
  const [fr24Result, setFr24Result] = useState<Fr24AirportResult | null>(null);
  const [isFr24Loading, setIsFr24Loading] = useState(false);

  const pickKey = fieldType && flightId ? `${fieldType}:${flightId}` : null;
  const resetPickSearch = useCallback(() => {
    if (!pickKey) return;
    setSearchQuery("");
    setDesktopSearchOpen(false);
    setFr24Result(null);
  }, [pickKey]);
  useLayoutEffect(() => {
    resetPickSearchRef.current = resetPickSearch;
  });
  // A new pick starts clean (state adjusted in render, React's own pattern
  // for "reset when a prop changes").
  const [searchPick, setSearchPick] = useState(pickKey);
  if (searchPick !== pickKey) {
    setSearchPick(pickKey);
    if (pickKey) {
      setSearchQuery("");
      setDesktopSearchOpen(false);
      setFr24Result(null);
    }
  }

  // The airport at the flight's other end while one end is chosen.
  const otherEndIcao = useMemo(() => {
    if (!fieldType || !flightId) return null;
    const f = flights.find((x) => x.id === flightId);
    if (!f) return null;
    return (fieldType === "arrivalIcao" ? f.departureIcao : f.arrivalIcao) || null;
  }, [fieldType, flightId, flights]);
  const otherEndLabel = fieldType === "arrivalIcao" ? "Departure" : "Arrival";

  // Detail panel integration
  const {
    selectedId: selectedAirportIcao,
    setSelectedId: setSelectedAirportIcao,
    setDetailContent,
  } = useDetailPanel();

  // Only sync detail panel when this page is active — prevents hidden pages from
  // overwriting the active page's detail content when shared selectedId changes.
  // Read without rendering (`usePageHiddenRef`): as `usePageActive()` the
  // page rendered once more every time the pilot left it, only to stop
  // syncing a panel it no longer owned. Shown again, it re-syncs at once.
  const syncRef = useRef<() => void>(() => {});
  // A pick's search is that pick's: the page is kept alive, so "WSSS" typed
  // for the departure was still in the field when the arrival was chosen
  // (Muse audit, Dec 2026) — one tap from logging the same airport twice.
  // Cleared when a pick is left (made or backed out of) and when another
  // starts; browsing the Airports tab keeps its search as before.
  const resetPickSearchRef = useRef<() => void>(() => {});
  const hiddenRef = usePageHiddenRef((hidden) => {
    if (!hidden) syncRef.current();
    else resetPickSearchRef.current();
  });
  // Only while it is on screen: the page is kept alive, and a seed it started
  // runs on while the pilot is elsewhere — each chunk re-rendered the hidden
  // page (~290 components, ~116 times over a new install's seed).
  const seedProgress = useAirportSeedProgress(waitingForTable);

  // Sort all airports: favorites first, then alphabetical by the code shown,
  // the strips with a number for a code ("00AK") after Z: the list opened on them
  const allSortedAirports = useMemo(() => {
    return [...airports].sort((a, b) => {
      if (a.isFavorite && !b.isFavorite) return -1;
      if (!a.isFavorite && b.isFavorite) return 1;
      const x = orderBy(a);
      const y = orderBy(b);
      const numbered = +(x < "A") - +(y < "A");
      if (numbered) return numbered;
      return x < y ? -1 : x > y ? 1 : 0;
    });
  }, [airports, orderBy]);

  // Validate that selectedAirportIcao maps to a real airport in our store.
  // This prevents stale cross-route selectedId values (e.g. an aircraft registration
  // left over from the /aircraft page) from being passed to AirportDetailPanel.
  const selectedAirport = useMemo(
    () => allSortedAirports.find(a => a.icao === selectedAirportIcao) || null,
    [selectedAirportIcao, allSortedAirports]
  );

  // Filtered airports for search mode — preserves score order from searchAirports
  const filteredAirports = useMemo(() => {
    if (!debouncedSearchQuery.trim()) return allSortedAirports;
    return searchAirports(airports, debouncedSearchQuery, airports.length);
  }, [airports, allSortedAirports, debouncedSearchQuery]);

  // Whether there's an exact ICAO/IATA code match in local DB (drives FR24 trigger)
  const hasExactMatch = useMemo(() => {
    if (!debouncedSearchQuery.trim()) return false;
    return hasExactAirportCodeMatch(airports, debouncedSearchQuery);
  }, [airports, debouncedSearchQuery]);

  // FR24 online search: fires when no exact ICAO/IATA match in local DB and query is >= 4 chars
  // This ensures fuzzy name matches (e.g. "WARR" matching "Warren" city) don't prevent FR24 lookup
  useEffect(() => {
    const query = debouncedSearchQuery.trim().toUpperCase();
    if (!query || query.length < 4 || hasExactMatch) {
      setFr24Result(null);
      setIsFr24Loading(false);
      return;
    }

    let cancelled = false;
    setIsFr24Loading(true);

    const searchFr24 = async () => {
      try {
        // The shared pool first, then FR24 — see lib/airports/online-lookup.ts.
        const data = await lookupAirportOnline(query, lookupPatience());
        if (!cancelled) {
          setFr24Result(data?.result ?? null);
        }
      } catch {
        if (!cancelled) setFr24Result(null);
      } finally {
        if (!cancelled) setIsFr24Loading(false);
      }
    };

    searchFr24();
    return () => { cancelled = true; };
  }, [debouncedSearchQuery, hasExactMatch]);

  // Derive recently used airports from flights (most recent first)
  const recentAirports = useMemo(() => {
    if (flights.length === 0 || airports.length === 0) return [];
    const recentIcaoList = recentlyFlownKeys(flights, (f) => [f.departureIcao?.toUpperCase(), f.arrivalIcao?.toUpperCase()]);
    // ONE pass over the list for the handful of codes wanted. It was a
    // code → airport index (`getAirportByICAO`), a 29k-entry map kept for the
    // life of the list (~0.5MB) to answer about ten lookups; before that,
    // `airports.find(…)` per code. Stored codes are uppercase already.
    const wanted = new Map(recentIcaoList.map((icao, i) => [icao, i]));
    const found: AirportListRow[] = new Array(recentIcaoList.length);
    for (const a of airports) {
      const i = wanted.get(a.icao);
      if (i !== undefined && found[i] === undefined) found[i] = a;
    }
    return found.filter((a): a is AirportListRow => !!a && !a.isFavorite);
  }, [flights, airports]);

  /**
   * The pinned favourites, derived once.
   *
   * The JSX asked `airports.some(a => a.isFavorite)` for the section guard and
   * then `airports.filter(…)` for the rows — two full passes over the ~10k
   * reference table on every render of this page, to produce a list that is
   * usually a handful of entries.
   */
  const favoriteAirports = useMemo(
    () => airports.filter((a) => a.isFavorite),
    [airports]
  );

  useOpenBeside(fieldType ? null : (favoriteAirports[0] ?? recentAirports[0])?.icao, hiddenRef);

  // Set of recent ICAO codes for fast lookup
  const recentIcaos = useMemo(() => {
    return new Set(recentAirports.map((a) => a.icao));
  }, [recentAirports]);

  // Browse list excludes both favorites and recently used (shown in their own sections above)
  const browseAirports = useMemo(() => {
    return allSortedAirports.filter((a) => !a.isFavorite && !recentIcaos.has(a.icao));
  }, [allSortedAirports, recentIcaos]);

  // The list to virtualize: when searching show all results, otherwise the browse list
  const displayAirports = debouncedSearchQuery.trim() ? filteredAirports : browseAirports;

  // Generate FastScroll alphabet items from the browse list
  const fastScrollItems = useMemo(() => {
    // ★ only when something is actually pinned above the alphabet. A rail
    // entry that scrolls to a section that isn't there is worse than no entry
    // — it reads as the control not working.
    const hasPinned = browseAirports.length < allSortedAirports.length;
    return generateAlphabetItemsFromList(browseAirports.map(orderBy), {
      numberPosition: "end",
      withTop: hasPinned,
    });
  }, [browseAirports, allSortedAirports.length, orderBy]);


  // Measure scroll margin: height of non-virtualized content above the virtual list
  const aboveVirtualRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  useEffect(() => {
    const el = aboveVirtualRef.current;
    const scrollEl = scrollContainerRef.current;
    if (!el || !scrollEl) {
      setScrollMargin(0);
      return;
    }

    const updateMargin = () => {
      // Measure the distance from scroll container top to the virtual list start
      const scrollRect = scrollEl.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const margin = (elRect.bottom - scrollRect.top) + scrollEl.scrollTop;
      setScrollMargin(margin);
    };

    // No synchronous first call: this runs in the commit that mounted the
    // page, so a rect read here is a forced layout of it (~94ms at 4× on the
    // first Airports visit). The observer's first callback lands after the
    // browser's own layout with the same answer.
    const observer = new ResizeObserver(updateMargin);
    observer.observe(el);
    return () => observer.disconnect();
  }, [debouncedSearchQuery, airports, recentAirports]);

  // Every card is two truncated lines, so ONE measured row is exact for all
  // of them — per-row measuring corrects the scroll offset and kills a fling
  // (see useCalibratedRowHeight).
  const { rowHeight, heightChanged, measureRow, estimateSize } = useCalibratedRowHeight("airports", 60);

  // Virtual list
  // STABLE: the virtualizer rebuilds every row's measurement whenever
  // `getItemKey` changes identity, and an inline arrow is a new one each
  // render — a full pass over the whole list per scroll-driven render.
  const getAirportKey = useCallback((i: number) => displayAirports[i]?.icao ?? i, [displayAirports]);
  const rowVirtualizer = useVirtualizer({
    count: displayAirports.length,
    getScrollElement: () => scrollContainerRef.current,
    // Sized from a ResizeObserver, not a synchronous read mid-commit (see
    // `observeRectAfterLayout`).
    observeElementRect: observeRectAfterLayout,
    scrollToFn: scrollAfterAttach,
    initialRect: viewportRect(),
    estimateSize,
    getItemKey: getAirportKey,
    overscan: 10,
    scrollMargin,
  });

  useRemeasureOnCalibration(rowHeight, heightChanged, rowVirtualizer);

  const rail = useAlphabetRail({
    scrollRef: scrollContainerRef,
    virtualizer: rowVirtualizer,
    rows: displayAirports,
    browse: browseAirports,
    letterOf: leadIata ? IATA_LETTER : ICAO_LETTER,
    scrollMargin,
    searching: !!debouncedSearchQuery.trim(),
  });

  const virtualItems = rowVirtualizer.getVirtualItems();

  // Sync detail panel content — re-runs whenever selection, data, or active state changes
  // While the create form is open (detail panel on desktop, ?selected overlay
  // on mobile), data-driven re-syncs must not clobber the in-progress entry —
  // but a user changing the selection ends create mode (see aircraft page).
  const { creatingRef, creating, setCreating } = useCreating();
  /** Opens the new airport form: made further down, after what the panel needs. */
  const addRef = useRef<(code: string) => void>(() => {});

  const syncDetailPanel = useCallback(() => {
    if (hiddenRef.current) return;
    if (fieldType) return;
    if (creatingRef.current) {
      const sel = selectedAirportIcao ?? null;
      if (sel === NEW_SENTINEL || sel === creatingRef.current.sel) return;
      setCreating(false);
    }

    if (isLoading) {
      setDetailContent(
        <PanelLoading />
      );
      return;
    }

    // Reloaded while adding one: the form is gone, so its empty pane goes too.
    if (selectedAirportIcao === NEW_SENTINEL) {
      setSelectedAirportIcao(null);
      return;
    }

    if (allSortedAirports.length === 0) {
      // Blank, as on the aircraft and crew pages: the list itself says what is
      // happening (the table is still being set up), and "No airports found"
      // beside it contradicted that.
      setDetailContent(NOTHING_TO_SELECT);
      return;
    }

    // A link to an airport not in the list still opens the panel, which looks
    // it up and SAYS it is not there — as a missing flight or crew card does.
    const openIcao =
      selectedAirport?.icao ?? (selectedAirportIcao && selectedAirportIcao !== NEW_SENTINEL ? selectedAirportIcao : null);
    if (openIcao) {
      setDetailContent(
        <AirportDetailPanel
          icao={openIcao}
          onBack={() => setSelectedAirportIcao(null)}
          onAdd={(code) => addRef.current(code)}
          onToggleFavorite={(ic) =>
            mutateAirports((prev) =>
              prev.map((a) => (a.icao === ic ? toggledFavorite(a) : a))
            )
          }
        />
      );
    } else {
      setDetailContent(null);
    }
  }, [hiddenRef, fieldType, selectedAirportIcao, selectedAirport, allSortedAirports, isLoading, setDetailContent, setSelectedAirportIcao, mutateAirports, creatingRef, setCreating]);

  // Update detail content when selection, data, or active state changes
  useEffect(() => {
    syncRef.current = syncDetailPanel;
    syncDetailPanel();
  }, [syncDetailPanel]);




  const handleAirportSelect = useCallback(async (icao: string) => {
    if (fieldType && flightId) {
      try {
        await assignAirportToFlight(flightId, fieldType as "departureIcao" | "arrivalIcao", icao);
        syncService.notifyDataChange();
      } catch (error) {
        console.error("Failed to update flight with airport:", error);
        showToast("Couldn’t change the flight’s airport");
      }
      router.back();
    } else {
      setSelectedAirportIcao(icao);
    }
  }, [fieldType, flightId, router, setSelectedAirportIcao]);

  const handleToggleFavorite = useCallback(async (e: React.MouseEvent, icao: string) => {
    e.preventDefault();
    e.stopPropagation();
    await toggleAirportFavorite(icao);
    // Optimistically update local state so UI reflects the change immediately
    mutateAirports((prev) =>
      prev.map((a) => (a.icao === icao ? toggledFavorite(a) : a))
    );
  }, [mutateAirports]);

  const handleSelectFr24Airport = useCallback(
    async (result: Fr24AirportResult) => {
      // Save to local DB
      const newAirport = await addCustomAirport({
        icao: result.icao,
        iata: result.iata,
        name: result.name,
        city: result.city,
        state: "",
        country: result.country,
        latitude: result.latitude,
        longitude: result.longitude,
        elevation: result.elevation,
        tz: result.timezone || "UTC",
        isCustom: true,
      });

      // Fire-and-forget server submission
      if (newAirport.submissionId) {
        submitAirportToServer({
          submissionId: newAirport.submissionId,
          icao: result.icao,
          name: result.name,
          iata: result.iata,
          city: result.city,
          country: result.country,
          timezone: result.timezone,
          latitude: result.latitude,
          longitude: result.longitude,
          elevation: result.elevation,
        });
      }

      // Optimistically add to local state (sync, like aircraft page does)
      mutateAirports((prev) => [...prev, toAirportListRow(newAirport)]);
      setFr24Result(null);

      if (fieldType && flightId) {
        try {
          await assignAirportToFlight(flightId, fieldType as "departureIcao" | "arrivalIcao", result.icao, result.iata);
          syncService.notifyDataChange();
        } catch (error) {
          console.error("Failed to update flight with airport:", error);
        showToast("Couldn’t change the flight’s airport");
        }
        router.back();
      } else {
        setSelectedAirportIcao(result.icao);
      }
    },
    [fieldType, flightId, router, mutateAirports, setSelectedAirportIcao],
  );

  const addAirportUrl = fieldType && flightId
    ? `/airports/new?field=${fieldType}&flightId=${flightId}${searchQuery ? `&code=${encodeURIComponent(searchQuery)}` : ""}`
    : `/airports/new${searchQuery ? `?code=${encodeURIComponent(searchQuery)}` : ""}`;

  const listNew = useCallback(async (icao: string) => {
    const airport = await getAirportByIcao(icao);
    if (airport) mutateAirports((prev) => [...prev, toAirportListRow(airport)]);
  }, [mutateAirports]);

  const openCreatePanel = useCallback((code?: string) => {
    setCreating({ sel: selectedAirportIcao ?? null });
    setDetailContent(
      <AirportNewForm
        prefilledCode={code ?? searchQuery}
        isDetailPanel
        onSave={async (icao) => {
          setCreating(false);
          await listNew(icao);
          setSelectedAirportIcao(icao);
        }}
        onKept={listNew}
        onCancel={() => {
          setCreating(false);
          if (selectedAirportIcao) {
            setDetailContent(
              <AirportDetailPanel
                icao={selectedAirportIcao}
                onBack={() => setSelectedAirportIcao(null)}
                onToggleFavorite={(ic) =>
                  mutateAirports((prev) =>
                    prev.map((a) => (a.icao === ic ? toggledFavorite(a) : a))
                  )
                }
              />
            );
          } else {
            setSelectedAirportIcao(null);
            setDetailContent(null);
          }
        }}
        onViewExisting={(icao) => {
          setCreating(false);
          setSelectedAirportIcao(icao);
        }}
      />
    );
  }, [searchQuery, selectedAirportIcao, mutateAirports, listNew, setDetailContent, setSelectedAirportIcao, setCreating]);

  const handleAddClick = useCallback((code?: string) => {
    if (fieldType) {
      // Picker flow (choosing for a flight) keeps the full-page route.
      router.push(addAirportUrl);
      return;
    }
    // Create from state on both viewports — instant, no route mount.
    openCreatePanel(code);
    if (isDesktop) showDetailPanel();
    else setSelectedAirportIcao(NEW_SENTINEL);
  }, [isDesktop, fieldType, router, addAirportUrl, openCreatePanel, setSelectedAirportIcao]);
  useEffect(() => {
    addRef.current = handleAddClick;
  }, [handleAddClick]);

  // Prefetch the standalone create route so the mobile [+] navigation is as
  // snappy as opening a card (no RSC fetch on tap).
  useEffect(() => {
    router.prefetch(addAirportUrl);
  }, [router, addAirportUrl]);

  // ?new=1 — set when the standalone /airports/new route detects a desktop
  // viewport and redirects here so the create form lives in the detail panel.
  const wantsNew = searchParams.get("new") === "1";
  useEffect(() => {
    if (!wantsNew) return;
    router.replace("/airports", { scroll: false });
    if (isDesktop) {
      showDetailPanel();
      openCreatePanel();
    }
  }, [wantsNew, isDesktop, router, openCreatePanel]);

  const showFastScroll = fastScrollItems.length > 1 && !debouncedSearchQuery.trim();

  // The header's actions — the search and +
  const picking = !!(fieldType && flightId);
  const airportActions = useMemo(() => (
    <>
      <HeaderSearch
        isOpen={desktopSearchOpen}
        onToggle={() => setDesktopSearchOpen(prev => !prev)}
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder="Search airports…"
      />
      <HeaderIconButton ariaLabel="Add airport" onClick={() => handleAddClick()}>
        <Plus className="h-5 w-5" />
      </HeaderIconButton>
    </>
  ), [handleAddClick, searchQuery, desktopSearchOpen]);

  useRegisterMainActionsWhileShown(airportActions);
  // Picking for a flight: the way back to it is the header's leading button —
  // this page is also the tab, and without it nothing said the list was a
  // choice or how to leave it but the system back gesture.
  useRegisterHeaderBackWhileShown(picking ? { label: "Back to the flight", onBack: () => router.back() } : null);

  return (
    <PageContainer
      flat
      title={picking ? (fieldType === "arrivalIcao" ? "Choose Arrival" : "Choose Departure") : "Airports"}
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
      <div>
        <div className="px-panel pt-4">
          {/* Non-virtualized content above the virtual list */}
          <div ref={aboveVirtualRef} className={!debouncedSearchQuery.trim() && (favoriteAirports.length > 0 || recentAirports.length > 0) ? "pb-6" : undefined}>
            {!debouncedSearchQuery.trim() && (
              <div className="space-y-6">
                {/* Favorites Section */}
                {favoriteAirports.length > 0 && (
                  <PinnedSection kind="favorites">
                    {favoriteAirports
                      .map((a) => (
                        <AirportCard
                          key={a.icao}
                          airport={a}
                          isSelected={!fieldType && !creating && selectedAirportIcao === a.icao}
                          code={codes.code(a.icao, a.iata)}
                          otherEnd={otherEndIcao === a.icao ? otherEndLabel : undefined}
                          onSelect={handleAirportSelect}
                          onToggleFavorite={handleToggleFavorite}
                        />
                      ))}
                  </PinnedSection>
                )}

                {/* Recent Section (excluding favorites, which are shown above) */}
                {recentAirports.length > 0 && (
                  <PinnedSection kind="recent">
                    {recentAirports.map((a) => (
                        <AirportCard
                          key={a.icao}
                          airport={a}
                          isSelected={!fieldType && !creating && selectedAirportIcao === a.icao}
                          code={codes.code(a.icao, a.iata)}
                          otherEnd={otherEndIcao === a.icao ? otherEndLabel : undefined}
                          onSelect={handleAirportSelect}
                          onToggleFavorite={handleToggleFavorite}
                        />
                      ))}
                  </PinnedSection>
                )}

                {waitingForTable && (
                  <div className="flex flex-col items-center gap-3 py-16 text-center" role="status">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">
                      Setting up the airport database
                      {seedProgress != null ? ` · ${Math.round(seedProgress * 100)}%` : "…"}
                    </p>
                  </div>
                )}

                {!isLoading && airports.length === 0 && (
                  <div className="flex flex-col items-center gap-3 py-16 text-center">
                    <MapPin className="h-8 w-8 text-muted-foreground/50" />
                    <p className="text-sm text-muted-foreground max-w-xs">
                      The airport database couldn&apos;t be loaded. It will be set up the next time the app is online.
                    </p>
                    <Button variant="outline" size="sm" onClick={() => handleAddClick()}>
                      <Plus className="h-4 w-4 mr-1" />
                      Add Airport
                    </Button>
                  </div>
                )}
              </div>
            )}

            {debouncedSearchQuery.trim() && (
              <div className="space-y-6">
                {/* FR24 result — shown at top when no exact ICAO/IATA match in local DB */}
                {/* A table still loading (or, on a new install, still filling)
                    has not said "no such airport" — it offered to ADD one the
                    app was about to list. */}
                {!hasExactMatch && (isFr24Loading || waitingForTable) && (
                  <div className="flex items-center gap-2 py-4 justify-center">
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">Searching…</span>
                  </div>
                )}

                {!hasExactMatch && !isFr24Loading && fr24Result && (
                  <div className="tile-stack">
                    <div
                      onClick={() => handleSelectFr24Airport(fr24Result)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e: React.KeyboardEvent) => {
                        if (e.key === "Enter" || e.key === " ") handleSelectFr24Airport(fr24Result);
                      }}
                      className="w-full text-left rounded-[var(--tile-corner,1rem)] bg-card py-2.5 pl-4 pr-6 transition-colors press-card cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground">{codes.code(fr24Result.icao, fr24Result.iata)}</span>
                        <span className="text-sm text-foreground truncate">{fr24Result.name}</span>
                      </div>
                      {fr24Result.city && (
                        <div className="text-sm text-muted-foreground truncate mt-0.5">
                          {placeLine(fr24Result.icao, fr24Result.city, fr24Result.country)}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Empty state — no local or online results */}
                {filteredAirports.length === 0 && !waitingForTable && !isFr24Loading && !fr24Result && (
                  <EmptyState
                    icon={MapPin}
                    title="No Airport Match"
                    description={`Nothing found for “${debouncedSearchQuery.trim()}”`}
                    action={
                      <Button variant="outline" size="sm" onClick={() => handleAddClick()}>
                        <Plus className="mr-1 h-4 w-4" /> Add Airport
                      </Button>
                    }
                  />
                )}
              </div>
            )}
          </div>

          {/* Virtualized airport list — each row carries its gap on TOP (pt-0.5); pulled up by it, the first card starts where every page's first card does. */}
          <div className="-mt-0.5">
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: "100%",
                position: "relative",
              }}
            >
              {virtualItems.map((virtualRow) => {
                const airport = displayAirports[virtualRow.index];
                if (!airport) return null;
                return (
                  <div
                    key={airport.icao}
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
                      <AirportCard
                        airport={airport}
                        isSelected={!fieldType && !creating && selectedAirportIcao === airport.icao}
                        code={codes.code(airport.icao, airport.iata)}
                        otherEnd={otherEndIcao === airport.icao ? otherEndLabel : undefined}
                        onSelect={handleAirportSelect}
                        onToggleFavorite={handleToggleFavorite}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </PageContainer>
  );
}
