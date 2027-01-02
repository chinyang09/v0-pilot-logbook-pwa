"use client"

/**
 * Discrepancies — where the pilot's record and the company's report disagree.
 *
 * The page leads with COMPARISONS: PF/PM and the day/night takeoff-landing
 * split, rendered as flight cards with both values side by side, because those
 * are the pilot's own account of the sector and a licence submission is
 * checked against them. Either side can be taken at any time, so this is also
 * where an import decision gets undone — independently of whether the change
 * was accepted or rejected when the report was imported.
 *
 * A comparison the user settles in the company's favour stops being a standing
 * difference: their value is gone from the flight and the only thing left is
 * whether they want it back. Those move to ACCEPTED, where each card shows the
 * time left on its 90-day undo window (`lib/utils/retention.ts`). When the
 * window closes the row is purged — which is the moment the original value
 * really is unrecoverable, so the countdown is shown rather than implied.
 * Comparisons the user keeps in their own favour never expire; there is
 * nothing to expire, and the standing difference is the licence record.
 *
 * Everything else the importer records (duplicates, stale reports, missing
 * sectors) is a one-off note rather than a standing comparison, so it sits
 * below in a compact list.
 *
 * MAIN / DETAIL, like every other page: the lists live in the main panel and
 * what is behind a row opens in the detail panel. A comparison opens its
 * FLIGHT — the whole record, to decide which side is right — and a note opens
 * its values and its resolution (`DiscrepancyDetailPanel`). The resolution
 * used to be a sheet over the whole content region, covering the list.
 */

import { useFlightDay } from "@/hooks/use-flight-day"
import { useMemo, useCallback, useEffect } from "react"
import { mutate } from "swr"
import { useSessionState } from "@/hooks/use-session-state"
import { PageContainer } from "@/components/page-container"
import { useRegisterMainActions } from "@/hooks/use-page-actions"
import { useParentBack } from "@/hooks/use-parent-back"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Skeleton } from "@/components/ui/skeleton"
import { SegmentedTabs } from "@/components/ui/segmented-tabs"
import { AlertCircle, Check, CheckCircle2, ChevronRight } from "lucide-react"
import { SwipeableCard } from "@/components/swipeable-card"
import { settleCheck } from "@/lib/utils/settle-check"
import { AnimatePresence, motion } from "framer-motion"
import { LIST_ITEM_TRANSITION } from "@/lib/motion"
import { CACHE_KEYS, useDBReady, useDiscrepancies, useFlightChecks, useFlights } from "@/hooks/data"
import { useAirportCode } from "@/hooks/use-airport-code"
import { checkText } from "@/components/flight-checks"
import { LostValueCard } from "@/components/lost-value-card"
import { useLostValues } from "@/hooks/data/use-lost-values"
import { AmendmentCard } from "@/components/signing/amendment-card"
import { refreshSignRequests, useAmended, useSentBack } from "@/hooks/data/use-sign-requests"
import { settleFlight } from "@/lib/signing/client"
import { formatDay } from "@/lib/utils/date"
import { cn } from "@/lib/utils"
import { DiscrepancyDetailPanel, DiscrepancyRow } from "@/components/roster"
import { FlightFormPanel } from "@/components/lazy-panels"
import { FormSection } from "@/components/ui/form-section"
import { PanelLoading } from "@/components/ui/page-loading"
import { NOTHING_TO_SELECT, useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { useOpenBeside } from "@/hooks/use-open-beside"
import { syncService } from "@/lib/sync"
import {
  FlightMismatchCard,
  groupMismatches,
} from "@/components/roster/flight-mismatch-card"
import { usePreferences } from "@/components/providers/preferences-provider"
import {
  getLoggingProfile,
  updateFlight,
  setDiscrepancyHolding,
  purgeExpiredAcceptedDiscrepancies,
} from "@/lib/db"
import type { Discrepancy } from "@/types/entities/roster.types"
import { COMPARISON_TYPES } from "@/lib/utils/roster/discrepancy-kinds"
import { showToast } from "@/lib/utils/undo-toast"
import { recalculateStoredFlight } from "@/lib/utils/recalculate-stored-flight"
import { nonPicPfRoleOf, reconcilePilotRole } from "@/lib/utils/roster/pilot-role"
import type { FlightLog } from "@/types/entities/flight.types"
import { SELECTED_ROW } from "@/lib/utils/selected-row"

/**
 * Three tabs, not four. The page holds two kinds of thing, each with an open
 * and a settled state:
 *
 *   a tracked field difference → Comparisons (standing) / Accepted (conceded)
 *   a one-off import note      → To Check, with the handled ones below the
 *                                open, under what looks like a slip in a
 *                                flight's own details (`flight-check.ts`)
 *
 * Giving the notes' settled state its own tab called "Resolved" put two
 * synonyms in the tab bar next to each other and made the split look arbitrary.
 * What wants the pilot comes FIRST. It was the third tab and called "Notes",
 * which is also the page of the pilot's own route notes.
 */
const TABS = ["notes", "comparisons", "accepted"] as const
type FilterType = (typeof TABS)[number]

/** Discrepancy types that are a standing pilot-vs-company comparison. */
const MISMATCH_TYPES = COMPARISON_TYPES

/** Fields stored as numbers, so a taken value goes back as one. */
const NUMERIC_FIELDS = new Set([
  "dayTakeoffs",
  "nightTakeoffs",
  "dayLandings",
  "nightLandings",
])

const EMPTY_STATES: Record<FilterType, { title: string; description: string }> = {
  comparisons: {
    title: "Nothing to Compare",
    description:
      "Every report agrees.",
  },
  accepted: {
    title: "Nothing Accepted",
    description:
      "",
  },
  notes: {
    title: "Nothing to Check",
    description:
      "",
  },
}

function coerce(field: string, value: string): string | number | boolean {
  if (NUMERIC_FIELDS.has(field)) return Number(value) || 0
  if (field === "pilotFlying") return value === "true"
  return value
}

export default function DiscrepanciesPage() {
  const router = useRouter()
  const { discrepancies, isLoading: notesLoading, refresh } = useDiscrepancies()
  const { flights, isLoading: flightsLoading } = useFlights()
  const { isReady } = useDBReady()
  // Counted once both are read: the tabs said 0 and 0, then 2 and 15.
  const isLoading = !isReady || notesLoading || flightsLoading
  const { preferences } = usePreferences()
  const checks = useFlightChecks()
  const sentBack = useSentBack()
  const amended = useAmended()
  const lost = useLostValues()
  const codes = useAirportCode()
  const dayOf = useFlightDay()
  // `null` until the pilot picks a tab — the page then opens on the first one
  // that HAS something (below).
  const [storedFilter, setFilterType] = useSessionState<FilterType | null>(
    "discrepancies:filter",
    null
  )
  const { selectedId, setSelectedId, setDetailContent } = useDetailPanel()
  const isDesktop = useIsDesktop()

  const flightsById = useMemo(() => {
    const map = new Map<string, FlightLog>()
    for (const f of flights) map.set(f.id, f)
    return map
  }, [flights])

  // A comparison the user has settled the company's way is no longer a
  // difference to weigh, only a change to keep undoable — so the two lists are
  // split on which side the row holds rather than on `resolved`.
  const mismatches = useMemo(
    () =>
      discrepancies.filter(
        (d) => MISMATCH_TYPES.has(d.type) && !d.resolved && d.holding !== "schedule"
      ),
    [discrepancies]
  )
  const accepted = useMemo(
    () =>
      discrepancies.filter(
        (d) => MISMATCH_TYPES.has(d.type) && !d.resolved && d.holding === "schedule"
      ),
    [discrepancies]
  )
  // Notes are the one-off events (duplicates, stale reports, missing sectors),
  // and `resolved` is just their settled state — so they live in ONE tab with
  // the handled ones listed under the open ones, not in a second tab called
  // "Resolved". Two tabs whose names both mean "dealt with" (Accepted /
  // Resolved) read as duplicates of each other; they were actually the settled
  // halves of two different things.
  //
  // Both lists are scoped to non-mismatch types: a resolved comparison would
  // otherwise fall through to here and render as a prose card, which is the
  // presentation the comparison cards exist to replace.
  const notes = useMemo(
    () =>
      discrepancies
        .filter((d) => !MISMATCH_TYPES.has(d.type) && !d.resolved && d.type !== "detail_check")
        .sort((a, b) => b.createdAt - a.createdAt),
    [discrepancies]
  )
  const handledNotes = useMemo(
    () =>
      discrepancies
        .filter((d) => !MISMATCH_TYPES.has(d.type) && d.resolved)
        .sort((a, b) => (b.resolvedAt ?? b.createdAt) - (a.resolvedAt ?? a.createdAt)),
    [discrepancies]
  )

  // The tab the pilot chose; until they choose, the first one with something
  // OPEN in it. It always opened on Comparisons, so a pilot whose only items
  // were import notes arrived at "Nothing to Compare" — a green tick over a
  // page that had things waiting one tab along.
  //
  // A session open across the deploy that dropped the "Resolved" tab still has
  // it in sessionStorage; anything that is not a tab is treated as no choice.
  const filterType: FilterType =
    storedFilter && TABS.includes(storedFilter)
      ? storedFilter
      : isLoading || checks.length > 0 || notes.length > 0 || sentBack.length > 0 || amended.length > 0 || lost.length > 0
        ? "notes"
        : "comparisons"

  // A green tick over "Your entries match every imported report" is only true
  // of a logbook a report has been read into.
  const compared = useMemo(() => flights.some((f) => f.scheduleReportAt || f.logbookReportAt), [flights])

  const groups = useMemo(
    () => groupMismatches(mismatches, flightsById),
    [mismatches, flightsById]
  )
  const acceptedGroups = useMemo(
    () => groupMismatches(accepted, flightsById),
    [accepted, flightsById]
  )

  /**
   * Sweep out accepted changes whose window has closed. Done here rather than
   * on a timer because this is the only page that can act on them — a row the
   * user can no longer see or revert has nothing left to offer.
   */
  useEffect(() => {
    let cancelled = false
    purgeExpiredAcceptedDiscrepancies()
      .then((purged) => {
        if (purged > 0 && !cancelled) refresh()
      })
      .catch((error) => {
        console.error("[Discrepancies] Retention sweep failed:", error)
      })
    return () => {
      cancelled = true
    }
  }, [refresh])

  /**
   * Take one side of a comparison: write the value onto the flight and record
   * which side it now holds. Nothing is deleted — the other value stays on the
   * row, so the decision can be flipped back for as long as the row lives.
   * Taking the company's side moves the card to Accepted and starts its clock;
   * taking yours back moves it to Comparisons and stops it.
   */
  const handleHoldingChange = useCallback(
    async (row: Discrepancy, holding: "logbook" | "schedule") => {
      const value =
        holding === "schedule" ? row.scheduleValue : row.logbookValue
      if (!row.flightLogId || !row.field || value === undefined) return
      // A SIGNED or LOCKED flight is a closed record: the flight form will not
      // change it without an unlock, and neither will a tap here (it did —
      // PF/PM and landings rewritten under a signature).
      const flight = flightsById.get(row.flightLogId)
      if (flight && (flight.signature || flight.isLocked)) {
        showToast(`${flight.flightNumber || "This flight"} is ${flight.signature ? "signed" : "locked"} — unlock it to change`)
        return
      }
      try {
        const taken = coerce(row.field, value)
        const patch = { [row.field]: taken } as Partial<FlightLog>
        // PF and the role are a PAIR, as the form's switch and every import keep
        // them: taking "Pilot Monitoring" alone left the leg logged PICUS, with
        // its hours and landings still a flying pilot's.
        if (row.field === "pilotFlying" && flight) {
          const role = reconcilePilotRole({
            currentRole: flight.pilotRole,
            pilotFlying: taken === true,
            nonPicPfRole: nonPicPfRoleOf(await getLoggingProfile().catch(() => null), undefined, flight.date),
          })
          if (role !== flight.pilotRole) patch.pilotRole = role
        }
        await updateFlight(row.flightLogId, patch)
        if (row.field === "pilotFlying" || row.field === "pilotRole") await recalculateStoredFlight(row.flightLogId)
        await setDiscrepancyHolding(row.id, holding)
      } catch (error) {
        console.error("[Discrepancies] Taking a side failed:", error)
        showToast("Couldn't change it — try again")
      }
      await refresh()
    },
    [refresh, flightsById]
  )

  const openNote = useCallback((d: Discrepancy) => setSelectedId(d.id), [setSelectedId])
  const openFlight = useCallback((f: FlightLog) => setSelectedId(f.id), [setSelectedId])
  const closeDetail = useCallback(() => setSelectedId(null), [setSelectedId])

  /**
   * What the detail panel shows: the selected note, or the selected flight.
   * One selection serves both — a note's id and a flight's id never collide
   * (a comparison's own id is `mismatch:<flight>:<field>`, and comparisons
   * select their FLIGHT).
   */
  const selectedNote = useMemo(
    () =>
      selectedId
        ? discrepancies.find((d) => d.id === selectedId && !MISMATCH_TYPES.has(d.type)) ?? null
        : null,
    [discrepancies, selectedId]
  )
  const selectedFlightId =
    selectedId && !selectedNote && flightsById.has(selectedId) ? selectedId : null

  // Beside the list, the first thing that wants the pilot (the tab in front).
  useOpenBeside(
    isLoading
      ? null
      : filterType === "notes"
        ? (amended[0]?.flight.id ?? sentBack[0]?.flight.id ?? checks.find((c) => flightsById.has(c.flightId))?.flightId ?? notes[0]?.id)
        : (filterType === "accepted" ? acceptedGroups : groups)[0]?.flight.id,
  )

  const showing =
    filterType === "comparisons"
      ? groups.length
      : filterType === "accepted"
        ? acceptedGroups.length
        : checks.length + notes.length + sentBack.length + amended.length + lost.length + handledNotes.length

  useEffect(() => {
    if (selectedNote) {
      setDetailContent(
        <DiscrepancyDetailPanel
          key={selectedNote.id}
          discrepancy={selectedNote}
          flight={selectedNote.flightLogId ? flightsById.get(selectedNote.flightLogId) : undefined}
          onChanged={refresh}
          onClose={closeDetail}
        />
      )
    } else if (selectedFlightId) {
      setDetailContent(
        <div className="h-full overflow-hidden bg-background">
          <FlightFormPanel
            key={selectedFlightId}
            flightId={selectedFlightId}
            isDesktop={isDesktop}
            onFlightAdded={() => {
              mutate(CACHE_KEYS.flights)
              if (navigator.onLine) syncService.fullSync()
            }}
            onClose={closeDetail}
          />
        </div>
      )
    } else if (selectedId && isLoading && discrepancies.length === 0) {
      setDetailContent(<PanelLoading />)
    } else {
      setDetailContent(showing || isLoading ? null : NOTHING_TO_SELECT)
    }
  }, [
    showing,
    selectedNote,
    selectedFlightId,
    flightsById,
    selectedId,
    isLoading,
    discrepancies.length,
    isDesktop,
    refresh,
    closeDetail,
    setDetailContent,
  ])

  // Nothing in the header: the lists follow every write and every sync, so a
  // Refresh had nothing to do. An empty registration still claims the slot,
  // so the previous page's buttons do not linger.
  useRegisterMainActions(null, true)
  useParentBack("/discrepancies")


  const cardGroups = filterType === "accepted" ? acceptedGroups : groups

  return (
    <PageContainer flat title="Discrepancies">
      <div className="px-panel pt-3 space-y-6">
        {/* Three views of one page — a segmented choice, like the Quick
            Check's and the import dialogs'. It was a strip of ~28px chips
            used nowhere else, under the 36px a thumb needs. */}
        <SegmentedTabs<FilterType>
          value={filterType}
          onChange={setFilterType}
          tabs={[
            { value: "notes", label: "To Check", count: isLoading ? undefined : notes.length + checks.length + sentBack.length + amended.length + lost.length },
            {
              value: "comparisons",
              label: "Comparisons",
              count: isLoading ? undefined : groups.length,
            },
            {
              value: "accepted",
              label: "Accepted",
              count: isLoading ? undefined : acceptedGroups.length,
            },
          ]}
        />

        {isLoading && showing === 0 && (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-32 w-full rounded-xl" />
            ))}
          </div>
        )}

        {(filterType === "comparisons" || filterType === "accepted") &&
          cardGroups.length > 0 && (
          <>
            {/* The one thing a tap here cannot take back. */}
            {filterType === "accepted" && <p className="px-1 text-xs text-muted-foreground">Yours can be put back for 90 days</p>}
            <div className="space-y-3">
              <AnimatePresence initial={false} mode="popLayout">
                {cardGroups.map((group) => (
                  <motion.div
                    key={group.flight.id}
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={LIST_ITEM_TRANSITION}
                  >
                    <FlightMismatchCard
                      group={group}
                      displayPrefs={preferences.display}
                      // Lit only where the panel beside the list shows it.
                      selected={isDesktop && group.flight.id === selectedFlightId}
                      onOpen={openFlight}
                      onHoldingChange={handleHoldingChange}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </>
        )}

        {filterType === "notes" && (
          <>
            {amended.length > 0 && (
              <FormSection title={`Signed with Changes · ${amended.length}`}>
                {amended.map((a) => (
                  <AmendmentCard key={a.flight.id} a={a} onOpen={() => openFlight(a.flight)} selected={isDesktop && a.flight.id === selectedFlightId} />
                ))}
              </FormSection>
            )}
            {sentBack.length > 0 && (
              <FormSection title={`Not Signed · ${sentBack.length}`}>
                {sentBack.map((s) => (
                  <SwipeableCard
                    key={s.flight.id}
                    id={`sent-back-${s.flight.id}`}
                    variant="row"
                    separated
                    actions={[
                      {
                        label: "Done",
                        ariaLabel: "Dealt with",
                        icon: <Check className="h-5 w-5" />,
                        onClick: () => void settleFlight(s.requestId, s.flight.id).then(refreshSignRequests).catch(() => showToast("Couldn't save that. Try again.")),
                      },
                    ]}
                  >
                    <button
                      type="button"
                      onClick={() => openFlight(s.flight)}
                      aria-current={(isDesktop && s.flight.id === selectedFlightId) || undefined}
                      className={cn("flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors", isDesktop && s.flight.id === selectedFlightId && SELECTED_ROW)}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium leading-snug text-foreground">
                          {[s.flight.flightNumber, `${codes.short(s.flight.departureIcao, s.flight.departureIata)}–${codes.short(s.flight.arrivalIcao, s.flight.arrivalIata)}`].filter(Boolean).join(" · ")}
                        </span>
                        <span className="block text-xs text-status-warning [overflow-wrap:anywhere]">
                          {s.by}: {s.text ? `“${s.text}”` : "not right, no reason given"}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatDay(dayOf(s.flight), { weekday: false })}</span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />
                    </button>
                  </SwipeableCard>
                ))}
              </FormSection>
            )}
            {lost.length > 0 && (
              <FormSection title={`Changed on Two Devices · ${lost.length}`}>
                {lost.map((v) => {
                  const f = v.collection === "flights" ? flightsById.get(v.recordId) : undefined
                  return <LostValueCard key={v.ids[0]} v={v} onOpen={f && (() => openFlight(f))} selected={isDesktop && !!f && f.id === selectedFlightId} />
                })}
              </FormSection>
            )}
            {checks.length > 0 && (
              <FormSection title={`Flight Details · ${checks.length}`}>
                {checks.map((c) => {
                  const f = flightsById.get(c.flightId)
                  if (!f) return null
                  return (
                    <SwipeableCard
                      key={c.id}
                      id={`check-${c.id}`}
                      variant="row"
                      separated
                      actions={[{ label: "Right", ariaLabel: "It's right as logged", icon: <Check className="h-5 w-5" />, onClick: () => void settleCheck(f, c, checkText(c, codes)) }]}
                    >
                      <button
                        type="button"
                        onClick={() => openFlight(f)}
                        aria-current={(isDesktop && f.id === selectedFlightId) || undefined}
                        className={cn("flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors", isDesktop && f.id === selectedFlightId && SELECTED_ROW)}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-medium leading-snug text-foreground">
                            {[f.flightNumber, `${codes.short(f.departureIcao, f.departureIata)}–${codes.short(f.arrivalIcao, f.arrivalIata)}`].filter(Boolean).join(" · ")}
                          </span>
                          <span className="block text-xs text-status-warning">{checkText(c, codes)}</span>
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatDay(dayOf(f), { weekday: false })}</span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />
                      </button>
                    </SwipeableCard>
                  )
                })}
              </FormSection>
            )}
            {notes.length > 0 && (
              <FormSection title={`From Imports · ${notes.length}`}>
                {notes.map((d) => (
                  <DiscrepancyRow
                    key={d.id}
                    discrepancy={d}
                    selected={isDesktop && d.id === selectedId}
                    onOpen={openNote}
                  />
                ))}
              </FormSection>
            )}
            {/* Handled notes stay in the same tab, below the open ones — they
                are the same list in its settled state, not a separate concern. */}
            {handledNotes.length > 0 && (
              <FormSection title={`Handled · ${handledNotes.length}`}>
                {handledNotes.map((d) => (
                  <DiscrepancyRow
                    key={d.id}
                    discrepancy={d}
                    selected={isDesktop && d.id === selectedId}
                    onOpen={openNote}
                  />
                ))}
              </FormSection>
            )}
          </>
        )}

        {showing === 0 && !isLoading && (
          <EmptyState
            icon={filterType === "notes" || (filterType === "comparisons" && compared) ? CheckCircle2 : AlertCircle}
            iconClassName={
              filterType === "notes" || (filterType === "comparisons" && compared) ? "text-status-valid/60" : undefined
            }
            title={EMPTY_STATES[filterType].title}
            description={
              filterType === "comparisons" && !compared
                ? "Import a report first."
                : EMPTY_STATES[filterType].description
            }
            action={
              filterType === "comparisons" && !compared ? (
                <Button size="sm" onClick={() => router.push("/import")}>
                  Import
                </Button>
              ) : undefined
            }
          />
        )}
      </div>
    </PageContainer>
  )
}
