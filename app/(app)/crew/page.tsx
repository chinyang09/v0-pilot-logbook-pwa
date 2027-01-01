"use client";

import { useFlightDay } from "@/hooks/use-flight-day";
import type React from "react";
import { recentlyFlownKeys } from "@/lib/utils/recently-used";
import { useState, useMemo, useRef, useEffect, useCallback, memo } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCalibratedRowHeight, useRemeasureOnCalibration } from "@/hooks/use-calibrated-row";
import { PageContainer } from "@/components/page-container";
import { useDebounce } from "@/hooks/use-debounce";
import { Button } from "@/components/ui/button";
import { usePersonnel, useFlights, useCrewHistory } from "@/hooks/data";
import { plural } from "@/lib/utils/string"
import { formatDay } from "@/lib/utils/date";
import { deletePersonnel, restorePersonnel, updatePersonnel, type Personnel } from "@/lib/db";
import { showToast, showUndoToast } from "@/lib/utils/undo-toast";
import { syncService } from "@/lib/sync";
import { assignCrew } from "@/lib/utils/assign-to-flight";
import {
  Loader2,
  User,
  Plus,
  Trash2,
  ChevronRight,
  Star,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { mutate } from "swr";
import { CACHE_KEYS } from "@/hooks/data";
import { SwipeableCard } from "@/components/swipeable-card";
import { FastScroll, generateAlphabetItemsFromList } from "@/components/ui/fast-scroll";
import { PinnedSection } from "@/components/ui/pinned-section";
import { railLetter, useAlphabetRail } from "@/hooks/use-alphabet-rail";
import { observeRectAfterLayout, scrollAfterAttach, viewportRect } from "@/lib/utils/virtual-scroll";
import { NOTHING_TO_SELECT, showDetailPanel, useDetailPanel } from "@/hooks/use-detail-panel";
import { useCreating } from "@/hooks/use-creating";
import { useIsDesktop } from "@/hooks/use-is-desktop";
import { useOpenBeside } from "@/hooks/use-open-beside";
import { CrewDetailPanel } from "@/components/crew-detail-panel";
import { usePageHiddenRef, usePageSearchParams } from "@/hooks/use-page-active";
import { useRegisterMainActionsWhileShown } from "@/hooks/use-page-actions";
import { HeaderSearch } from "@/components/ui/header-search";
import { useRegisterHeaderBackWhileShown } from "@/lib/layout/header-chrome";
import { HeaderIconButton } from "@/components/ui/header-controls";
import { PanelLoading } from "@/components/ui/page-loading";

// Memoized crew card to prevent unnecessary re-renders during virtualization
/** What a crew row renders from — the stored record. */
type CrewCardItem = Personnel;

const SwipeableCrewCard = memo(function SwipeableCrewCard({
  crew,
  onSelect,
  onDelete,
  isSelectMode,
  isSelected = false,
  isFavorite = false,
  onToggleFavorite,
  lastFlown,
}: {
  crew: CrewCardItem;
  /** The date ("YYYY-MM-DD") last flown together — a string, so the memo holds. */
  lastFlown?: string;
  /**
   * Given the crew member, so the page can pass ONE stable handler for every
   * card. An inline `() => handleCrewSelect(crew)` per row gives each card new
   * props on every render of this page and defeats the `memo` above outright —
   * the same rule the flight list documents.
   */
  onSelect: (crew: CrewCardItem) => void;
  onDelete: (crew: CrewCardItem) => void;
  isSelectMode: boolean;
  isSelected?: boolean;
  isFavorite?: boolean;
  onToggleFavorite?: (crewId: string) => void;
}) {
  const displayName = crew.name || "Self";
  const secondaryParts: string[] = [];
  // When we last flew together leads: it is what a pilot looks a name up for.
  if (lastFlown) secondaryParts.push(`Flew ${formatDay(lastFlown, { weekday: false })}`);
  if (crew.organization) secondaryParts.push(crew.organization);
  if (crew.crewId) secondaryParts.push(crew.crewId);
  if (crew.roles && crew.roles.length > 0) secondaryParts.push(crew.roles.join(", "));

  return (
    <SwipeableCard
      id={`crew-${crew.id}`}
      onClick={() => onSelect(crew)}
      actions={[
        {
          icon: <Trash2 className="h-5 w-5" />,
          ariaLabel: "Delete crew member",
          onClick: () => onDelete(crew),
          variant: "destructive",
        },
      ]}
    >
      {/* A div, not a <button>: the favourite star inside is a button, and a
          button inside a button is invalid HTML (React reports it as a
          hydration error). Still a keyboard target — Enter/Space click it,
          which bubbles to the SwipeableCard's onClick like a tap. */}
      <div
        className={cn(
          "w-full text-left rounded-[var(--tile-corner,1rem)] bg-card py-2.5 pl-4 pr-6 transition-colors press-card",
          isSelected && "on-selected bg-[color-mix(in_oklab,var(--card),var(--primary)_20%)] hover:bg-[color-mix(in_oklab,var(--card),var(--primary)_20%)]"
        )}
      >
        <div className="flex items-center justify-between gap-2">
          {/* The keyboard target is the NAME block, not the whole card: the
              card holds the favourite button, and a button inside a button
              is focused and announced twice (axe nested-interactive). */}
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
            <div className="flex items-center gap-2">
              <span className="font-semibold text-foreground truncate">
                {displayName}
              </span>
              {crew.isMe && (
                <span className="text-xs text-primary bg-primary/10 px-1.5 py-0.5 rounded flex-shrink-0">
                  Me
                </span>
              )}
            </div>
            {/* Always present (a no-break space when empty): every card in the
                virtualised list must be one height. */}
            <div className={cn("text-sm truncate mt-0.5", isSelected ? "text-foreground/80" : "text-muted-foreground")}>
              {secondaryParts.join(" · ") || "\u00A0"}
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
                e.preventDefault();
                e.stopPropagation();
                onToggleFavorite(crew.id);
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
  );
});

// --- Main CrewPage Component ---
/** Transient selection id for the mobile create overlay (never persisted). */
const RAIL_LETTER = (p: Personnel) => railLetter(p.name);
const NEW_SENTINEL = "__new__";

export default function CrewPage() {
  const router = useRouter();
  const searchParams = usePageSearchParams();
  const fieldType = searchParams.get("field");
  const returnUrl = searchParams.get("return") || "/logbook";
  const flightId = searchParams.get("flightId");
  const scrollContainerRef = useRef<HTMLElement | null>(null);
  const scrollContainerCallbackRef = useCallback((el: HTMLElement | null) => {
    scrollContainerRef.current = el;
  }, []);

  const { personnel, isLoading } = usePersonnel();
  const { flights } = useFlights();
  const crewHistory = useCrewHistory();
  const dayOf = useFlightDay();
  const lastFlownOf = (id: string) => {
    const last = crewHistory.get(id)?.last;
    return last ? dayOf(last) : undefined;
  };
  const [searchQuery, setSearchQuery] = useState("");
  const [desktopSearchOpen, setDesktopSearchOpen] = useState(false);
  const debouncedSearchQuery = useDebounce(searchQuery, 150);

  // Detail panel integration
  const {
    selectedId: selectedCrewId,
    setSelectedId: setSelectedCrewId,
    setDetailContent,
  } = useDetailPanel();
  const isDesktop = useIsDesktop();

  // FastScroll state

  // Only sync detail panel when this page is active — prevents hidden pages from
  // overwriting the active page's detail content when shared selectedId changes.
  // Read without rendering (`usePageHiddenRef`): as `usePageActive()` the
  // page rendered once more every time the pilot left it, only to stop
  // syncing a panel it no longer owned. Shown again, it re-syncs at once.
  const syncRef = useRef<() => void>(() => {});
  const hiddenRef = usePageHiddenRef((hidden) => {
    if (!hidden) syncRef.current();
  });

  const sortedPersonnel = useMemo(() => {
    return [...personnel].sort((a, b) => {
      if (a.isMe && !b.isMe) return -1;
      if (!a.isMe && b.isMe) return 1;
      if (a.favorite && !b.favorite) return -1;
      if (!a.favorite && b.favorite) return 1;
      return (a.name || "").localeCompare(b.name || "");
    });
  }, [personnel]);

  // Validate that selectedCrewId maps to a real crew member in our store.
  // This prevents stale cross-route selectedId values from being passed to CrewDetailPanel.
  const selectedCrew = useMemo(
    () => sortedPersonnel.find(p => p.id === selectedCrewId) || null,
    [selectedCrewId, sortedPersonnel]
  );

  // Derive recently used crew from flights (most recent first)
  const recentlyUsedCrew = useMemo(() => {
    if (flights.length === 0 || personnel.length === 0) return [];
    const recentIds = recentlyFlownKeys(flights, (f) => [f.picId, f.sicId]);
    const recent: (typeof personnel)[0][] = [];
    for (const id of recentIds) {
      const found = personnel.find((p) => p.id === id);
      if (found && !found.isMe && !found.favorite) recent.push(found);
    }
    return recent;
  }, [flights, personnel]);

  // Set of recent crew IDs for fast lookup
  const recentCrewIds = useMemo(() => {
    return new Set(recentlyUsedCrew.map((p) => p.id));
  }, [recentlyUsedCrew]);

  // Filtered personnel for search mode
  const filteredPersonnel = useMemo(() => {
    const query = debouncedSearchQuery.toLowerCase().trim();
    if (!query) return sortedPersonnel;
    return sortedPersonnel.filter(
      (p) =>
        p.name?.toLowerCase().includes(query) ||
        p.crewId?.toLowerCase().includes(query) ||
        p.organization?.toLowerCase().includes(query) ||
        p.roles?.some((r) => r.toLowerCase().includes(query))
    );
  }, [sortedPersonnel, debouncedSearchQuery]);

  // Browse list excludes self, favorites, and recently used (shown in their own sections)
  const browsePersonnel = useMemo(() => {
    return sortedPersonnel.filter((p) => !p.isMe && !p.favorite && !recentCrewIds.has(p.id));
  }, [sortedPersonnel, recentCrewIds]);

  // The list to virtualize
  const displayPersonnel = debouncedSearchQuery.trim() ? filteredPersonnel : browsePersonnel;

  /**
   * The two pinned groups above the alphabet, derived once.
   *
   * The JSX built each of these by scanning `sortedPersonnel` TWICE — once for
   * the `length > 0` guard and again for the `.map` — so rendering this page
   * walked the full crew list four times, on every render, for two short
   * lists.
   */
  const selfCrew = useMemo(() => sortedPersonnel.filter((p) => p.isMe), [sortedPersonnel]);
  const favoriteCrew = useMemo(
    () => sortedPersonnel.filter((p) => p.favorite && !p.isMe),
    [sortedPersonnel]
  );

  useOpenBeside(fieldType ? null : (favoriteCrew[0] ?? recentlyUsedCrew[0])?.id, hiddenRef);

  // Generate FastScroll items from crew names (all personnel for full alphabet coverage)
  const fastScrollItems = useMemo(() => {
    const allCrew = sortedPersonnel.filter((p) => !p.isMe && !p.favorite);
    // ★ only when something is actually pinned above the alphabet (see the
    // airports page) — otherwise it is a control that goes nowhere.
    const hasPinned = allCrew.length < sortedPersonnel.length;
    return generateAlphabetItemsFromList(allCrew.map((p) => p.name || ""), {
      numberPosition: "end",
      withTop: hasPinned,
    });
  }, [sortedPersonnel]);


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
  }, [debouncedSearchQuery, personnel, recentlyUsedCrew]);

  // Every card is two truncated lines, so ONE measured row is exact for all
  // of them — per-row measuring corrects the scroll offset and kills a fling
  // (see useCalibratedRowHeight).
  const { rowHeight, heightChanged, measureRow, estimateSize } = useCalibratedRowHeight("crew", 60);

  // Virtual list
  // STABLE: the virtualizer rebuilds every row's measurement whenever
  // `getItemKey` changes identity, and an inline arrow is a new one each
  // render — a full pass over the whole list per scroll-driven render.
  const getCrewKey = useCallback((i: number) => displayPersonnel[i]?.id ?? i, [displayPersonnel]);
  const rowVirtualizer = useVirtualizer({
    count: displayPersonnel.length,
    getScrollElement: () => scrollContainerRef.current,
    // Sized from a ResizeObserver, not a synchronous read mid-commit (see
    // `observeRectAfterLayout`).
    observeElementRect: observeRectAfterLayout,
    scrollToFn: scrollAfterAttach,
    initialRect: viewportRect(),
    estimateSize,
    getItemKey: getCrewKey,
    overscan: 10,
    scrollMargin,
  });

  useRemeasureOnCalibration(rowHeight, heightChanged, rowVirtualizer);

  const rail = useAlphabetRail({
    scrollRef: scrollContainerRef,
    virtualizer: rowVirtualizer,
    rows: displayPersonnel,
    browse: browsePersonnel,
    letterOf: RAIL_LETTER,
    scrollMargin,
    searching: !!debouncedSearchQuery.trim(),
  });

  const virtualItems = rowVirtualizer.getVirtualItems();

  // Sync detail panel content — re-runs whenever selection, data, or active state changes
  // While the create form is open (detail panel on desktop, ?selected overlay
  // on mobile), data-driven re-syncs must not clobber the in-progress entry —
  // but a user changing the selection ends create mode (see aircraft page).
  const { creatingRef, creating, setCreating } = useCreating();

  const syncDetailPanel = useCallback(() => {
    if (hiddenRef.current) return;
    if (fieldType) return;
    if (creatingRef.current) {
      const sel = selectedCrewId ?? null;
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
    if (selectedCrewId === NEW_SENTINEL) {
      setSelectedCrewId(null);
      return;
    }

    if (sortedPersonnel.length === 0) {
      // Blank: the list's own empty state already says there is nothing and
      // offers the way to add one. The panel said it again, in other words.
      setDetailContent(NOTHING_TO_SELECT);
      return;
    }

    // A selection with no card behind it (a link to a card deleted or not
    // synced here) opens the panel too, which then SAYS so — as a missing
    // flight does — rather than leaving an empty pane, or on a phone an
    // overlay with nothing in it.
    const openId = selectedCrew?.id ?? (selectedCrewId && selectedCrewId !== NEW_SENTINEL ? selectedCrewId : null);
    if (openId) {
      setDetailContent(
        <CrewDetailPanel
          crewId={openId}
          onUpdated={() => mutate(CACHE_KEYS.personnel)}
          onBack={() => setSelectedCrewId(null)}
        />
      );
    } else {
      setDetailContent(null);
    }
  }, [hiddenRef, fieldType, selectedCrewId, selectedCrew, sortedPersonnel, isLoading, setDetailContent, setSelectedCrewId, creatingRef, setCreating]);

  // Update detail content when selection, data, or active state changes
  useEffect(() => {
    syncRef.current = syncDetailPanel;
    syncDetailPanel();
  }, [syncDetailPanel]);



  const handleCrewSelect = useCallback(async (crew: (typeof personnel)[0]) => {
    if (fieldType && flightId) {
      try {
        await assignCrew(flightId, fieldType, crew);
        syncService.notifyDataChange();
      } catch (error) {
        console.error("Failed to update flight with crew:", error);
        showToast("Couldn’t change the flight’s crew");
      }
      router.back();
    } else {
      setSelectedCrewId(crew.id);
    }
  }, [fieldType, flightId, router, setSelectedCrewId]);

  const openCreatePanel = useCallback(() => {
    setCreating({ sel: selectedCrewId ?? null });
    setDetailContent(
      <CrewDetailPanel
        // Its own form: without a key it took over the open card's, and a new
        // crew member started as a copy of whoever was on screen.
        key="new"
        crewId="new"
        isNew
        search={searchQuery}
        onUpdated={async (saved) => {
          setCreating(false);
          await mutate(CACHE_KEYS.personnel);
          if (saved) setSelectedCrewId(saved.id);
        }}
        onCancelNew={() => {
          setCreating(false);
          if (selectedCrew) {
            setDetailContent(
              <CrewDetailPanel
                crewId={selectedCrew.id}
                onUpdated={() => mutate(CACHE_KEYS.personnel)}
                onBack={() => setSelectedCrewId(null)}
              />
            );
          } else {
            setSelectedCrewId(null);
            setDetailContent(null);
          }
        }}
      />
    );
  }, [selectedCrewId, selectedCrew, searchQuery, setDetailContent, setSelectedCrewId, setCreating]);

  const handleAddCrew = useCallback(() => {
    if (fieldType) {
      // Picker flow (choosing crew for a flight) keeps the full-page route.
      const params = new URLSearchParams();
      params.set("field", fieldType);
      params.set("return", returnUrl);
      if (flightId) params.set("flightId", flightId);
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      router.push(`/crew/new?${params.toString()}`);
      return;
    }
    // Create from state on both viewports — instant, no route mount. Desktop
    // renders into the detail panel; mobile selects the sentinel so the
    // ?selected overlay opens with the same form.
    openCreatePanel();
    if (isDesktop) showDetailPanel();
    else setSelectedCrewId(NEW_SENTINEL);
  }, [isDesktop, fieldType, returnUrl, flightId, searchQuery, router, openCreatePanel, setSelectedCrewId]);

  // Prefetch the standalone create route so the mobile [+] navigation is as
  // snappy as opening a card (no RSC fetch on tap).
  useEffect(() => {
    router.prefetch("/crew/new");
  }, [router]);

  // ?new=1 — `/crew/new` outside the crew picker hands over here, so the
  // create form opens in the detail panel (the overlay on a phone) like any
  // other crew card, rather than as a page of its own.
  const wantsNew = searchParams.get("new") === "1";
  useEffect(() => {
    if (!wantsNew) return;
    // Through history, not the router: the overlay's own `?selected=` write
    // lands on top of this URL, and a router navigation still in flight would
    // leave `?new=1` under it.
    window.history.replaceState(window.history.state, "", "/crew");
    openCreatePanel();
    if (isDesktop) showDetailPanel();
    else setSelectedCrewId(NEW_SENTINEL);
  }, [wantsNew, isDesktop, openCreatePanel, setSelectedCrewId]);

  const handleToggleFavorite = useCallback(async (crewId: string) => {
    const crew = personnel.find((p) => p.id === crewId);
    if (!crew) return;
    await updatePersonnel(crewId, { favorite: !crew.favorite });
    await mutate(CACHE_KEYS.personnel);
  }, [personnel]);

  // Stable, so the memoized cards actually hold — see SwipeableCrewCard.onDelete.
  const performDelete = useCallback(async (crew: CrewCardItem) => {
    await deletePersonnel(crew.id);
    await mutate(CACHE_KEYS.personnel);
    showUndoToast(`${crew.name || "Crew member"} deleted`, async () => {
      await restorePersonnel(crew.id);
      await mutate(CACHE_KEYS.personnel);
    });
  }, []);

  // Picking for a flight's seat, the page says which: "Choose PIC",
  // "Choose Relief Pilot". This title was computed and never shown.
  const pageTitle = fieldType
    ? `Choose ${
        fieldType === "pic" || fieldType === "picId"
          ? "PIC"
          : fieldType === "sic" || fieldType === "sicId"
          ? "SIC"
          : fieldType.startsWith("additionalCrew:")
          ? fieldType.split(":")[1] || "Crew"
          : "Crew"
      }`
    : "Crew";

  const showFastScroll = !debouncedSearchQuery && fastScrollItems.length > 1 && displayPersonnel.length > 0;

  // The header's actions — the search and +
  const crewActions = useMemo(() => (
    <>
      <HeaderSearch
        isOpen={desktopSearchOpen}
        onToggle={() => setDesktopSearchOpen(prev => !prev)}
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder="Search crew…"
      />
      <HeaderIconButton ariaLabel="Add crew member" onClick={handleAddCrew}>
        <Plus className="h-5 w-5" />
      </HeaderIconButton>
    </>
  ), [handleAddCrew, searchQuery, desktopSearchOpen]);

  useRegisterMainActionsWhileShown(crewActions);
  // Picking for a flight: the way back to it is the header's leading button —
  // this page is also the tab, and without it nothing said the list was a
  // choice or how to leave it but the system back gesture.
  useRegisterHeaderBackWhileShown(fieldType ? { label: "Back to the flight", onBack: () => router.back() } : null);

  return (
    <PageContainer
      flat
      title={pageTitle}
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
          <div ref={aboveVirtualRef} className={!debouncedSearchQuery.trim() && (selfCrew.length > 0 || favoriteCrew.length > 0 || recentlyUsedCrew.length > 0) && displayPersonnel.length > 0 ? "pb-6" : undefined}>
            {!debouncedSearchQuery.trim() && (
              <div className="space-y-6">
                {/* Self Section */}
                {selfCrew.length > 0 && (
                  <div className="tile-stack">
                    {selfCrew
                      .map((crew) => (
                        <SwipeableCrewCard
                          key={crew.id}
                          crew={crew}
                          lastFlown={lastFlownOf(crew.id)}
                          onSelect={handleCrewSelect}
                          onDelete={performDelete}
                          isSelectMode={!!fieldType}
                          isSelected={!fieldType && !creating && selectedCrewId === crew.id}
                          isFavorite={!!crew.favorite}
                          onToggleFavorite={handleToggleFavorite}
                        />
                      ))}
                  </div>
                )}

                {/* Favorites Section */}
                {favoriteCrew.length > 0 && (
                  <PinnedSection kind="favorites">
                    {favoriteCrew
                      .map((crew) => (
                        <SwipeableCrewCard
                          key={crew.id}
                          crew={crew}
                          lastFlown={lastFlownOf(crew.id)}
                          onSelect={handleCrewSelect}
                          onDelete={performDelete}
                          isSelectMode={!!fieldType}
                          isSelected={!fieldType && !creating && selectedCrewId === crew.id}
                          isFavorite
                          onToggleFavorite={handleToggleFavorite}
                        />
                      ))}
                  </PinnedSection>
                )}

                {/* Recent Section (excluding self and favorites) */}
                {recentlyUsedCrew.length > 0 && (
                  <PinnedSection kind="recent">
                    {recentlyUsedCrew.map((crew) => (
                      <SwipeableCrewCard
                        key={`recent-${crew.id}`}
                        crew={crew}
                        lastFlown={lastFlownOf(crew.id)}
                        onSelect={handleCrewSelect}
                        onDelete={performDelete}
                        isSelectMode={!!fieldType}
                        isSelected={!fieldType && !creating && selectedCrewId === crew.id}
                        isFavorite={!!crew.favorite}
                        onToggleFavorite={handleToggleFavorite}
                      />
                    ))}
                  </PinnedSection>
                )}
              </div>
            )}

            {debouncedSearchQuery.trim() && (
              <div className="space-y-6">
                <h2 className="px-4 pb-2 text-[13px] font-medium text-muted-foreground">
                  {plural(filteredPersonnel.length, "result")}
                </h2>
              </div>
            )}
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : displayPersonnel.length === 0 ? (
            // "No results found." read as a failed search to a pilot who had
            // never searched — an empty crew list and a search that matched
            // nobody are different situations and say different things.
            debouncedSearchQuery.trim() ? (
              <EmptyState
                icon={User}
                title="No Crew Match"
                description={`Nobody called “${debouncedSearchQuery.trim()}”`}
                action={
                  <Button onClick={handleAddCrew} variant="outline" size="sm">
                    <Plus className="mr-1 h-4 w-4" /> Add Crew Member
                  </Button>
                }
              />
            ) : personnel.length > 0 ? null : (
              // Everyone already stands above, under Recent or Favorites: not "No Crew Yet".
              <EmptyState
                icon={User}
                title="No Crew Yet"
                description="Added as you log and import."
                action={
                  <Button onClick={handleAddCrew} variant="outline" size="sm">
                    <Plus className="mr-1 h-4 w-4" /> Add Crew Member
                  </Button>
                }
              />
            )
          ) : (
            /* Virtualized crew list — each row carries its gap on TOP (pt-0.5); pulled up by it, the first card starts where every page's first card does. */
            <div className="-mt-0.5">
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  width: "100%",
                  position: "relative",
                }}
              >
                {virtualItems.map((virtualRow) => {
                  const crew = displayPersonnel[virtualRow.index];
                  if (!crew) return null;
                  return (
                    <div
                      key={crew.id}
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
                        <SwipeableCrewCard
                          crew={crew}
                          lastFlown={lastFlownOf(crew.id)}
                          onSelect={handleCrewSelect}
                          onDelete={performDelete}
                          isSelectMode={!!fieldType}
                          isSelected={!fieldType && !creating && selectedCrewId === crew.id}
                          isFavorite={!!crew.favorite}
                          onToggleFavorite={handleToggleFavorite}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
