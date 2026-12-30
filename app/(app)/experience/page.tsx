"use client"

import { useCallback, useEffect, useMemo, useRef } from "react"
import { useRouter } from "next/navigation"
import { mutate } from "swr"
import { Share } from "lucide-react"

import { PageContainer } from "@/components/page-container"
import { FlightDetail } from "@/components/flight-detail"
import { BeforePanel, TypePanel, UnsignedPanel, YearPanel } from "@/components/experience/experience-panels"
import { ExperienceSummary, UNSIGNED_KEY, beforeKey } from "@/components/experience/experience-summary"
import { HeaderIconButton } from "@/components/ui/header-controls"
import { PageLoading, PanelMessage } from "@/components/ui/page-loading"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/components/providers/auth-provider"
import { usePreferences } from "@/components/providers/preferences-provider"
import { CACHE_KEYS } from "@/hooks/data"
import { useExperience } from "@/hooks/data/use-experience"
import { useDashboardPeriod } from "@/hooks/use-dashboard-period"
import { showDetailPanel, useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { useOpenBeside } from "@/hooks/use-open-beside"
import { useRegisterMainActions } from "@/hooks/use-page-actions"
import { setNextPageTransition } from "@/lib/layout/page-transition"
import { syncService } from "@/lib/sync"
import { overlapOf, type BroughtForward } from "@/lib/utils/experience"
import { experienceText } from "@/lib/utils/share-experience"
import { shareText } from "@/lib/utils/share-flight"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"

/** The phone's "a new one is open" selection — never stored (see use-detail-panel). */
const NEW_SENTINEL = "__new__"

/**
 * EXPERIENCE — the career total, as the forms that ask for it want it
 * (`lib/utils/experience.ts`). Main / detail: a type, the unsigned PIC under
 * supervision or an entry of earlier hours opens beside it.
 */
export default function ExperiencePage() {
  const { isLoading: authLoading, isAuthenticated } = useAuth()
  const { experience, flights, before, today, typeOf, saveBefore, isLoading } = useExperience()
  const { selectedId, setSelectedId, setDetailContent } = useDetailPanel()
  const isDesktop = useIsDesktop()
  const { preferences } = usePreferences()
  const router = useRouter()
  const { setPeriod } = useDashboardPeriod()
  const openSummary = useCallback(
    (span: string) => {
      setPeriod({ kind: "calendar", span })
      setNextPageTransition("push")
      router.push("/summary")
    },
    [router, setPeriod],
  )

  useOpenBeside(!isLoading && experience.types[0] ? `type:${experience.types[0].type}` : null)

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

  const syncDetailPanel = useCallback(() => {
    if (creatingRef.current) {
      if (selectedId === NEW_SENTINEL || selectedId === creatingRef.current.sel) return
      creatingRef.current = false
    }
    if (!selectedId) return setDetailContent(null)
    if (isLoading) return
    if (selectedId === UNSIGNED_KEY) return setDetailContent(<UnsignedPanel experience={experience} onOpenFlight={setSelectedId} />)
    if (selectedId.startsWith("type:")) {
      const type = experience.types.find((t) => t.type === selectedId.slice(5))
      return setDetailContent(type ? <TypePanel key={type.type} type={type} /> : <PanelMessage title="Nothing on this type" description="No hours are logged on it any more." />)
    }
    if (selectedId.startsWith("year:")) {
      const year = experience.years.find((y) => y.span === selectedId.slice(5))
      return setDetailContent(year ? <YearPanel key={year.span} year={year} onOpen={openSummary} /> : <PanelMessage title="Nothing that year" description="No flights are logged in it any more." />)
    }
    if (selectedId.startsWith("before:")) {
      const entry = before.find((b) => b.id === selectedId.slice(7))
      return setDetailContent(
        entry ? (
          <BeforePanel key={entry.id} entry={entry} overlap={overlap} onSave={saveEntry} onCancelNew={() => setSelectedId(null)} onDelete={deleteEntry} />
        ) : (
          <PanelMessage title="Not found" description="These hours were deleted, or have not synced to this device yet." />
        ),
      )
    }
    // A sector from the unsigned list.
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
  }, [selectedId, isLoading, experience, before, overlap, saveEntry, deleteEntry, openSummary, isDesktop, setDetailContent, setSelectedId])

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
  const actions = useMemo(
    () => (
      <HeaderIconButton ariaLabel="Share your experience as text" onClick={() => void share()}>
        <Share className="h-5 w-5" />
      </HeaderIconButton>
    ),
    [share],
  )
  useRegisterMainActions(actions, !isLoading)

  if (authLoading) return <PageLoading />
  if (!isAuthenticated) return null

  return (
    <PageContainer flat title="Experience">
      <div className="mx-auto max-w-[1600px] px-panel pt-4">
        {isLoading ? (
          <div className="flex flex-col gap-6">
            <Skeleton className="h-44 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
          </div>
        ) : (
          <ExperienceSummary experience={experience} before={before} today={today} selectedId={isDesktop ? selectedId : null} onSelect={setSelectedId} onAddBefore={addBefore} />
        )}
      </div>
    </PageContainer>
  )
}
