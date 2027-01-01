"use client"

import { Component, useCallback, useMemo, useState, useEffect, useRef, type ReactNode, type ErrorInfo } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { PageContainer } from "@/components/page-container"
import { useRegisterMainActions } from "@/hooks/use-page-actions"
import { HeaderIconButton } from "@/components/ui/header-controls"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import {
  TrendingUp,
  AlertTriangle,
  Calculator,
} from "lucide-react"
import { useFDPData } from "@/hooks/data/use-fdp-data"
import { DEFAULT_FTL_LIMITS } from "@/types/entities/roster.types"
import { DutyTimeline, type TimelineScenario } from "@/components/roster/duty-timeline"
import { buildDutyTimeline, dutiesAsRun, withRunningDuties, type DutyBlock } from "@/lib/utils/roster/duty-timeline"
import { useLiveLandings } from "@/hooks/use-live-landings"
import { useTick } from "@/components/dashboard/flight/instruments"
import { useDeckFlights } from "@/hooks/data/use-flights"
import { useCurrencies } from "@/hooks/data/use-currencies"
import { DiscretionPanel } from "@/components/discretion-panel"
import { parseExtendKey, parseShortenKey } from "@/lib/utils/divert-key"
import { LegalityCheckPanel, type LegalityDraft } from "@/components/roster/legality-check-panel"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { useDesktopDetailClose, useMainPanelFullWidth } from "@/lib/layout/panel-mode"
import { forecastExceedances } from "@/lib/utils/roster/fdp-calculator"
import type { LegalityResult } from "@/lib/utils/roster/legality-check"
import { cn } from "@/lib/utils"

/** Error boundary around the chart — prevents Recharts crashes from taking down the page */
class ChartErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props)
    this.state = { hasError: false, errorMessage: "" }
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMessage: error?.message ?? String(error) }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[FDP-chart] ✖ boundary caught", {
      message: error?.message,
      stack: error?.stack,
      componentStack: info?.componentStack,
    })
  }
  render() {
    if (this.state.hasError) {
      return (
        <Card className="py-0 gap-0">
          <CardContent className="py-6 text-center">
            <AlertTriangle className="h-6 w-6 text-muted-foreground/40 mb-2 mx-auto" />
            <p className="text-xs font-medium text-foreground mb-1">Chart failed to render</p>
            {this.state.errorMessage && (
              <p className="text-[11px] text-muted-foreground mb-2 max-w-[280px] mx-auto break-words">
                {this.state.errorMessage}
              </p>
            )}
            <button
              onClick={() => this.setState({ hasError: false, errorMessage: "" })}
              className="press-fade text-[11px] text-primary hover:underline"
            >
              Tap to retry
            </button>
          </CardContent>
        </Card>
      )
    }
    return this.props.children
  }
}

export default function FDPPage() {
  const router = useRouter()
  const {
    allDutyPeriods,
    heldDates,
    forecast,
    isLoading,
  } = useFDPData()
  // The duty timeline draws each duty's sectors, so it needs the rows they name.
  const { flights } = useDeckFlights()
  const { currencies } = useCurrencies()
  const flightsById = useMemo(() => new Map(flights.map((f) => [f.id, f])), [flights])
  const baseBlocks = useMemo(
    () => buildDutyTimeline(allDutyPeriods, flightsById),
    [allDutyPeriods, flightsById],
  )
  // A duty still being flown past its planned end runs on to now, as on the
  // Flight Deck (`withRunningDuties`) — re-read by the minute.
  const nowMinute = Math.floor(useTick(true) / 60_000)
  const landings = useLiveLandings()
  const dutyBlocks = useMemo(() => withRunningDuties(baseBlocks, nowMinute * 60_000, landings) as DutyBlock[], [baseBlocks, nowMinute, landings])
  // What the Legality Check asks about follows the duty being flown as it is going, not as rostered.
  const asRun = useMemo(() => dutiesAsRun(allDutyPeriods, dutyBlocks), [allDutyPeriods, dutyBlocks])

  const { selectedId, setDetailContent, setSelectedId } = useDetailPanel()
  const [scenarioResult, setScenarioResult] = useState<LegalityResult | null>(null)
  // Opened on the check from the Flight Deck's standby card ("Called Out"): Back goes there.
  const arrived = useSearchParams().get("selected")
  const [quickCheckOpen, setQuickCheckOpen] = useState(arrived === "legal-check")
  /** The commander's discretion being recorded: `extend:<flight>` / `shorten:<flight>` (`divert-key.ts`). */
  const [recording, setRecording] = useState<string | null>(() => (parseExtendKey(arrived) || parseShortenKey(arrived) ? arrived : null))
  const panelOpen = quickCheckOpen || recording !== null
  const record = useCallback((selection: string) => {
    setQuickCheckOpen(false)
    setRecording(selection)
  }, [])
  // The Legality Check's what-if on the duty timeline: the roster as the
  // scenario leaves it, rest recomputed, and the duties it took out.
  const timelineScenario = useMemo<TimelineScenario | null>(() => {
    if (!scenarioResult) return null
    return {
      blocks: withRunningDuties(scenarioResult.blocks, nowMinute * 60_000, landings) as DutyBlock[],
      removed: scenarioResult.removed,
      problems: scenarioResult.problems.filter((p) => p.severity === "violation").length,
    }
  }, [scenarioResult, nowMinute, landings])
  // The findings under the chart are the what-if's while it is on it.
  const shownForecast = useMemo(() => (scenarioResult ? forecastExceedances(scenarioResult.roster, DEFAULT_FTL_LIMITS) : forecast), [scenarioResult, forecast])
  /** What the check held, for coming back to it from the chart (on a phone it covers the chart). */
  const draftRef = useRef<LegalityDraft | null>(null)
  const keepDraft = useCallback((draft: LegalityDraft) => {
    draftRef.current = draft
  }, [])

  /** Added to the roster: the what-if is the roster now, so the check and its marks go. */
  const checkOpenRef = useRef(false)
  useEffect(() => {
    checkOpenRef.current = quickCheckOpen
  }, [quickCheckOpen])
  // The panel leaving a phone's screen is drawn once more as it slides away,
  // from the draft it held: its answer is no longer asked for.
  const takeResult = useCallback((result: LegalityResult | null) => {
    if (result === null || checkOpenRef.current) setScenarioResult(result)
  }, [])
  const closeCheck = useCallback(() => {
    checkOpenRef.current = false
    draftRef.current = null
    setScenarioResult(null)
    setQuickCheckOpen(false)
  }, [])

  // Stable refs for detail panel setters — these change identity on every URL
  // update (setSelectedId is a useCallback with searchParams in deps, so
  // router.replace → searchParams → new setSelectedId ref). Including them
  // in effect deps causes an infinite setState loop ("Maximum update depth
  // exceeded") because the effect calls setSelectedId → URL changes →
  // setSelectedId new ref → effect reruns.
  const setDetailContentRef = useRef(setDetailContent)
  const setSelectedIdRef = useRef(setSelectedId)
  useEffect(() => { setDetailContentRef.current = setDetailContent })
  useEffect(() => { setSelectedIdRef.current = setSelectedId })

  // Sync quickCheckOpen → detail panel. Uses refs to avoid infinite loop
  // from unstable setSelectedId/setDetailContent dependencies.
  //
  // CRITICAL: `allDutyPeriods` is a new array reference every time `useFDPData`'s
  // memo recomputes (e.g. when airport timezones resolve, when SWR revalidates
  // flights or schedule). That happens on every data refresh. If we blindly called
  // setSelectedId(null)/setDetailContent(null) in the else branch on every such
  // re-run, each call would fire router.replace() → searchParams notification →
  // DetailPanelProvider layout effect → re-render → effect re-runs → … and
  // compound into React error #185 ("Maximum update depth exceeded"), which the
  // ChartErrorBoundary surfaces as "Chart failed to render".
  //
  // Fix: only run the open/close side effects when quickCheckOpen *transitions*,
  // and only refresh the panel content (when it is open) when its props change.
  const prevOpenRef = useRef<string | null>(null)
  useEffect(() => {
    const showing = recording ?? (quickCheckOpen && !isLoading ? "legal-check" : null)
    const was = prevOpenRef.current
    prevOpenRef.current = showing

    if (recording) {
      if (was === showing) return
      const extend = parseExtendKey(recording)
      const target = extend ?? parseShortenKey(recording)
      if (target) setDetailContentRef.current(<DiscretionPanel key={recording} flightId={target.flightId} kind={extend ? "fdp" : "rest"} onDone={() => setRecording(null)} />)
      setSelectedIdRef.current(recording)
    } else if (showing) {
      // Refresh panel content whenever relevant props change (the duty periods)
      setDetailContentRef.current(
        <LegalityCheckPanel
          dutyPeriods={asRun}
          held={heldDates}
          flightsById={flightsById}
          currencies={currencies}
          initial={draftRef.current}
          onDraft={keepDraft}
          onResult={takeResult}
          onAdded={closeCheck}
        />
      )
      // Only claim the detail-panel selection slot on the open transition.
      // Calling setSelectedId("legal-check") on every dep change would keep
      // firing router.replace even when nothing actually changed.
      if (was !== showing) {
        setSelectedIdRef.current("legal-check")
      }
    } else if (was) {
      // Only tear down on the close transition — not on every allDutyPeriods
      // re-reference (which would cause the setState storm described above).
      setDetailContentRef.current(null)
      setSelectedIdRef.current(null)
    }
  }, [quickCheckOpen, isLoading, recording, asRun, heldDates, flightsById, currencies, keepDraft, closeCheck, takeResult])

  // Sync quickCheckOpen when selectedId is cleared externally (e.g., mobile back button).
  // Only fires on non-null → null transitions to avoid interfering with initial panel open
  // (where selectedId is still null while setSelectedId("legal-check") is queued).
  // The what-if it checked STAYS on both charts until it is cleared there: on a
  // phone the check covers the charts, so going back to them is how it is read.
  const prevSelectedIdRef = useRef(selectedId)
  useEffect(() => {
    if (prevSelectedIdRef.current !== null && selectedId === null && panelOpen) {
      setQuickCheckOpen(false)
      setRecording(null)
    }
    prevSelectedIdRef.current = selectedId
  }, [selectedId, panelOpen])

  // The chart IS the page, so on a tablet it takes the main AND detail
  // panels' width — there is nothing behind it to open beside it. A tapped
  // day used to open in the detail panel, which on a phone covered the chart
  // on every tap of a gesture meant to scrub it, to say what the tooltip and
  // the chart's own series already say. The Legality Check is the one thing
  // that needs the panel — with the form a duty's discretion is recorded in —
  // and opening either gives the panel back.
  useMainPanelFullWidth(!panelOpen)
  // The Legality Check's own Close in the detail header, beside the chart.
  // (The discretion form carries its own Cancel.)
  useDesktopDetailClose(quickCheckOpen ? () => setQuickCheckOpen(false) : null)

  // Header actions: the Legality Check, a TOOL — one capsule (see the header
  // rule in header-controls.tsx). There is no Refresh: it re-read the
  // schedule table, which every write and every sync already does.
  const fdpActions = useMemo(
    () => (
      <HeaderIconButton
        ariaLabel="Legality Check"
        onClick={() => {
          setRecording(null)
          setQuickCheckOpen((prev) => !prev)
        }}
      >
        <Calculator className={cn("h-5 w-5", quickCheckOpen && "text-primary")} />
      </HeaderIconButton>
    ),
    [quickCheckOpen]
  )

  useRegisterMainActions(fdpActions, true)

  return (
    <PageContainer flat title="FDP">
      <div className="px-panel pt-4 space-y-6">
        {/* The rolling limits and the duties that make them, on one time
            axis, read at one pointer. */}
        {dutyBlocks.length > 0 ? (
          <ChartErrorBoundary>
            <DutyTimeline
              limits={DEFAULT_FTL_LIMITS}
              blocks={dutyBlocks}
              forecast={shownForecast}
              scenario={timelineScenario}
              onClearScenario={() => setScenarioResult(null)}
              currencies={currencies}
              held={heldDates}
              onRecord={record}
            />
          </ChartErrorBoundary>
        ) : !isLoading ? (
          <EmptyState
            icon={TrendingUp}
            title="No Duty Periods Yet"
            description="Import your roster, or log a flight."
            action={
              <Button size="sm" onClick={() => router.push("/import")}>
                Import
              </Button>
            }
          />
        ) : null}
      </div>
    </PageContainer>
  )
}
