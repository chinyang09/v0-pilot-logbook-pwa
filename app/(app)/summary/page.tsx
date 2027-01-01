"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { mutate } from "swr"

import { PageContainer } from "@/components/page-container"
import { FlightDetail } from "@/components/flight-detail"
import { BeforePanel, TypePanel, UnsignedPanel, YearPanel } from "@/components/experience/experience-panels"
import { ExperienceSummary, UNSIGNED_KEY, beforeKey } from "@/components/experience/experience-summary"
import { SummaryActions } from "@/components/dashboard/dashboard-actions"
import { DashboardCalendarPanel, DashboardCalendarSpacer } from "@/components/dashboard/dashboard-calendar-panel"
import { PageLoading, PanelMessage } from "@/components/ui/page-loading"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/components/providers/auth-provider"
import { usePreferences } from "@/components/providers/preferences-provider"
import { CACHE_KEYS } from "@/hooks/data"
import { useExperience } from "@/hooks/data/use-experience"
import { takeAskedPeriod, useDashboardPeriod } from "@/hooks/use-dashboard-period"
import { NOTHING_TO_SELECT, showDetailPanel, useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { useOpenBeside } from "@/hooks/use-open-beside"
import { useRegisterMainActions } from "@/hooks/use-page-actions"
import { syncService } from "@/lib/sync"
import { isOperatedFlight } from "@/lib/utils/entry-type"
import { isLoggedFlight } from "@/lib/utils/flight-calculations"
import { overlapOf, type BroughtForward } from "@/lib/utils/experience"
import { experienceText } from "@/lib/utils/share-experience"
import { shareText } from "@/lib/utils/share-flight"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"

/** The phone's "a new one is open" selection — never stored (see use-detail-panel). */
const NEW_SENTINEL = "__new__"

/**
 * The SUMMARY — what was flown and how it adds up: over a period, and in all
 * with the hours from before this logbook (`lib/utils/experience.ts`). ONE
 * page since 31 Dec 2026; Experience was the same sections with a total.
 *
 * MAIN / DETAIL: a flight, a type, a year, the sectors not signed or an entry
 * of earlier hours opens beside it.
 *
 * The calendar PUSHES the page down rather than floating over it: the spacer
 * is the calendar's own measured height, and `overflow-anchor: none` keeps
 * scroll anchoring from cancelling the push.
 */
export default function SummaryPage() {
  const { isLoading: authLoading, isAuthenticated } = useAuth()
  const { period, resolved, setPeriod } = useDashboardPeriod()
  // All time is the total itself: beside it stand the last twelve months.
  const all = period.kind === "preset" && period.preset === "all"
  const { experience, flights, before, today, typeOf, saveBefore, isLoading } = useExperience(all ? undefined : resolved.fromIso, all ? undefined : resolved.toIso)
  const { selectedId, setSelectedId, setDetailContent } = useDetailPanel()
  const isDesktop = useIsDesktop()
  const { preferences } = usePreferences()
  const [calendarHeight, setCalendarHeight] = useState(0)
  const pageRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const asked = takeAskedPeriod()
    if (asked) setPeriod(asked)
  }, [setPeriod])

  /** A year or a month of the list becomes the period, seen from its top. */
  const openSpan = useCallback(
    (span: string) => {
      setPeriod({ kind: "calendar", span })
      if (!isDesktop) setSelectedId(null)
      pageRef.current?.querySelector("[data-elastic]")?.scrollTo({ top: 0 })
    },
    [setPeriod, isDesktop, setSelectedId],
  )

  // The latest flown, the top of the period's list.
  useOpenBeside(useMemo(() => flights.find((f) => isOperatedFlight(f) && isLoggedFlight(f))?.id, [flights]))

  // While a NEW entry's form is open, data-driven re-syncs must not replace it
  // — but choosing another row ends it (the currencies page's rule).
  const creatingRef = useRef<false | { sel: string | null }>(false)

  const overlap = useCallback((e: Pick<BroughtForward, "type" | "until">) => overlapOf(e, flights, typeOf), [flights, typeOf])

  const saveEntry = useCallback(
    async (entry: BroughtForward) => {
      await saveBefore((list) => (list.some((b) => b.id === entry.id) ? list.map((b) => (b.id === entry.id ? entry : b)) : [...list, entry]))
      creatingRef.current = false
      setSelectedId(beforeKey(entry.id))
    },
    [saveBefore, setSelectedId],
  )

  const deleteEntry = useCallback(
    (entry: BroughtForward) => {
      setSelectedId(null)
      void saveBefore((list) => list.filter((b) => b.id !== entry.id)).then(() =>
        showUndoToast(`${entry.type || "Earlier"} hours deleted`, () => saveBefore((list) => (list.some((b) => b.id === entry.id) ? list : [...list, entry]))),
      )
    },
    [saveBefore, setSelectedId],
  )

  // Nothing logged, and nothing to choose.
  const nothing = flights.length === 0 && before.length === 0
  const syncDetailPanel = useCallback(() => {
    if (creatingRef.current) {
      if (selectedId === NEW_SENTINEL || selectedId === creatingRef.current.sel) return
      creatingRef.current = false
    }
    if (!selectedId) return setDetailContent(nothing ? NOTHING_TO_SELECT : null)
    if (isLoading) return
    if (selectedId === UNSIGNED_KEY) return setDetailContent(<UnsignedPanel experience={experience} onOpenFlight={setSelectedId} />)
    if (selectedId.startsWith("type:")) {
      const type = experience.types.find((t) => t.type === selectedId.slice(5))
      return setDetailContent(type ? <TypePanel key={type.type} type={type} period={resolved.columnLabel || "Last 12 Months"} /> : <PanelMessage title="Nothing on This Type" description="No hours are logged on it any more." />)
    }
    if (selectedId.startsWith("year:")) {
      const year = experience.years.find((y) => y.span === selectedId.slice(5))
      return setDetailContent(year ? <YearPanel key={year.span} year={year} onOpen={openSpan} /> : <PanelMessage title="Nothing That Year" description="No flights are logged in it any more." />)
    }
    if (selectedId.startsWith("before:")) {
      const entry = before.find((b) => b.id === selectedId.slice(7))
      return setDetailContent(
        entry ? (
          <BeforePanel key={entry.id} entry={entry} overlap={overlap} onSave={saveEntry} onCancelNew={() => setSelectedId(null)} onDelete={deleteEntry} />
        ) : (
          <PanelMessage title="Not Found" description="These hours were deleted, or have not synced to this device yet." />
        ),
      )
    }
    // A flight: one of the period's, or a sector from the unsigned list.
    setDetailContent(
      <div className="h-full overflow-hidden bg-background">
        <FlightDetail
          key={selectedId}
          selection={selectedId}
          isDesktop={isDesktop}
          onSelect={setSelectedId}
          onFlightAdded={() => {
            mutate(CACHE_KEYS.flights)
            if (navigator.onLine) syncService.fullSync()
          }}
          onClose={() => setSelectedId(null)}
        />
      </div>,
    )
  }, [selectedId, isLoading, nothing, experience, before, overlap, saveEntry, deleteEntry, openSpan, resolved.columnLabel, isDesktop, setDetailContent, setSelectedId])

  useEffect(() => {
    syncDetailPanel()
  }, [syncDetailPanel])

  const addBefore = useCallback(() => {
    creatingRef.current = { sel: selectedId }
    setDetailContent(
      <BeforePanel
        key="new"
        entry={null}
        overlap={overlap}
        onSave={saveEntry}
        onCancelNew={() => {
          creatingRef.current = false
          if (isDesktop) syncDetailPanel()
          else setSelectedId(null)
        }}
        onDelete={() => {}}
      />,
    )
    // A phone has no panel beside the list: the sentinel opens the overlay.
    if (isDesktop) showDetailPanel()
    else setSelectedId(NEW_SENTINEL)
  }, [selectedId, overlap, saveEntry, isDesktop, syncDetailPanel, setDetailContent, setSelectedId])

  const { authority } = preferences.logging
  const { timeFormat } = preferences.display
  const share = useCallback(async () => {
    const done = await shareText(experienceText(experience, today, authority, timeFormat))
    if (done === "copied") showToast("Experience copied")
    if (done === "failed") showToast("Couldn't share your experience")
  }, [experience, today, authority, timeFormat])
  const actions = useMemo(() => <SummaryActions />, [])
  useRegisterMainActions(actions, true)

  if (authLoading) return <PageLoading />
  if (!isAuthenticated) return null

  return (
    <div ref={pageRef} className="relative h-full">
      <PageContainer flat title="Summary" className="[overflow-anchor:none]">
        <DashboardCalendarSpacer height={calendarHeight}>
          <div className="mx-auto max-w-[1600px] px-panel pt-3">
            {isLoading ? (
              <div className="flex flex-col gap-6">
                <Skeleton className="h-44 rounded-xl" />
                <Skeleton className="h-48 rounded-xl" />
                <Skeleton className="h-48 rounded-xl" />
              </div>
            ) : (
              <ExperienceSummary
                experience={experience}
                flights={flights}
                before={before}
                selectedId={isDesktop ? selectedId : null}
                onSelect={setSelectedId}
                onAddBefore={addBefore}
                onShare={() => void share()}
              />
            )}
          </div>
        </DashboardCalendarSpacer>
      </PageContainer>
      <DashboardCalendarPanel onNaturalHeight={setCalendarHeight} />
    </div>
  )
}
