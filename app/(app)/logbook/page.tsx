"use client"

// What a card here opens, so that this page NAMES their files: the worker keeps
// a page with every file it names, and everywhere else they are fetched at idle
// (`lazy-panels.tsx`) and would be missing with no signal.
import "@/components/flight-detail"
import "@/components/roster/logbook-duty-panel"
import { useFlightDay } from "@/hooks/use-flight-day"
import { wall } from "@/lib/utils/home-clock"
import { findEntries, flightSearchFields, matchesTerms, prepareTerm, searchMinutes, squashFields, type SearchKnowledge } from "@/lib/utils/logbook-search"
import { crewCardResolver } from "@/lib/utils/crew-history"
import { countryName } from "@/lib/utils/country-name"
import { placeName } from "@/lib/airports/place-name"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { useAirportsByIcao } from "@/hooks/data/use-airports-by-icao"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useRouter } from "next/navigation"
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from "react"
import { FlightList, type FlightListRef, type TopRow } from "@/components/flight-list"
import { useDebounce } from "@/hooks/use-debounce"
import { type CalendarHandle } from "@/components/logbook-calendar"
import { CalendarPanel, PANEL_MOTION } from "@/components/calendar-panel"
import { type FlightLog } from "@/lib/db"
import { useCreateFlight } from "@/hooks/use-create-flight"
import { useWholeLogbook } from "@/hooks/use-whole-logbook"
import {
  useFlights,
  usePersonnel,
  useScheduleEntries,
  refreshAllData,
  useDBReady,
  CACHE_KEYS,
} from "@/hooks/data"
import { mutate } from "swr"
import { AlertTriangle, Calendar, Plane, Plus, SearchX } from "lucide-react"
import { EmptyState } from "@/components/ui/empty-state"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { HeaderSearch } from "@/components/ui/header-search"
import { pairStart, usePanelDualMonth, usePanelSideCalendar } from "@/lib/layout/panel-mode"
import { MONTH_PANE_MAX_PX, SIDE_CALENDAR_COLUMN } from "@/lib/layout/panel-widths"
import { MonthStack } from "@/components/month-stack"
import { parseYMDLocal as parseDateLocal } from "@/lib/utils/date"
import { ChoicePicker } from "@/components/ui/option-menu"
import { setDutiesView, useCalendarDuties, useCalendarToday, useListDuties } from "@/hooks/use-calendar-spans"
import { deleteScheduleEntry, discardUntouchedFlight, restoreScheduleEntry } from "@/lib/db"
import { forgetBlankFlight, rememberBlankFlight } from "@/lib/utils/blank-flight"
import { showUndoToast } from "@/lib/utils/undo-toast"
import { useCheckTimes } from "@/hooks/use-check-times"
import { homeDayOf } from "@/lib/utils/roster/stand-down"
import { standbyActivation } from "@/lib/utils/roster/standby-activation"
import { buildLogbookRows, dutyDayKey, dutyRowKey, dutySearchFields, isRosterDuty, newDutyKey, rowCoversDate } from "@/lib/utils/logbook-rows"
import type { ScheduleEntry } from "@/types/entities/roster.types"
import { insertFlightSorted } from "@/lib/utils/flight-sort"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { usePageHiddenRef, usePageSearchParams } from "@/hooks/use-page-active"
import { isShortcut } from "@/lib/utils/shortcuts"
import { whenIdle } from "@/lib/utils/idle"
import { flightToComplete } from "@/lib/utils/flight-to-complete"
import { askPhotoFor, takeSharedPhoto } from "@/lib/ocr/photo-intent"
import { prewarmAirportClocks } from "@/lib/db/stores/reference/airports.store"
import { useRegisterMainActionsWhileShown } from "@/hooks/use-page-actions"
import { HEADER_BUTTON, HeaderControl, HeaderIconButton, HeaderToggleButton } from "@/components/ui/header-controls"

/** What the header's + offers once the roster's duties are in the list. */
type AddKind = "" | "flight" | "duty"
const ADD_OPTIONS: { value: AddKind; label: string }[] = [
  { value: "flight", label: "Flight" },
  { value: "duty", label: "Duty" },
]

/** ONE clock for the floating panels and the list spacer they push. Both use
 *  this exact string, so the calendar's collapse and the list's reserved
 *  space are the same movement instead of two curves running side by side. */
/** Is `month` one of the two panes currently shown for `anchor`? */
function inSamePair(anchorMonth: number, anchorYear: number, month: number, year: number): boolean {
  const start = pairStart(anchorMonth)
  return year === anchorYear && (month === start || month === start + 1)
}

/** Gap between the CHROME and the first flight card, matching what crew /
 *  aircraft / airports get from their content wrapper. Not applied under an
 *  open panel — that panel's own edge is the separation there. */
const LIST_TOP_GAP = 16

const NO_CODES: string[] = []

export default function LogbookPage() {
  const router = useRouter()
  const searchParams = usePageSearchParams()
  const { isReady: dbReady, isLoading: dbLoading } = useDBReady()

  const { flights, isLoading: flightsLoading, error: flightsError, refresh: refreshFlights } = useFlights()
  const createFlight = useCreateFlight()

  // THE ROSTER IS THIS LIST WITH ITS DUTIES ON. One control, in the
  // calendar's header (`useDutiesView`): duties hidden, on the calendar, or on
  // the calendar AND as cards among the flights. The list's own share is the
  // last: the month with its roster while the list shows flights alone is the
  // common case, so it is the default.
  const showDuties = useListDuties()
  const calendarDuties = useCalendarDuties()
  /** Duties are being looked at somewhere — so + offers to add one. */
  const dutiesInView = showDuties || calendarDuties
  const { scheduleEntries, isLoading: entriesLoading, refresh: refreshEntries } = useScheduleEntries()
  const rosterDuties = useMemo(
    () => (showDuties ? scheduleEntries.filter(isRosterDuty) : []),
    [showDuties, scheduleEntries]
  )
  // `?duties=1` — a link that means the roster (the dashboard's duty line, an
  // old /roster bookmark) turns the duties on as it arrives, then drops the
  // parameter so a later reload keeps whatever the pilot chooses.
  const wantsDuties = searchParams.get("duties") === "1"
  // The list is not itself until its duties are in it: placed on the flights
  // alone, they arrived above the open flight and pushed it out of view.
  const dutiesPending = showDuties ? entriesLoading : wantsDuties
  useEffect(() => {
    if (!wantsDuties) return
    setDutiesView("all")
    const url = new URL(window.location.href)
    url.searchParams.delete("duties")
    window.history.replaceState(window.history.state, "", url.toString())
  }, [wantsDuties])

  /** When each called-out standby was called (para 6(6)) — one walk, not one per card. */
  const timesOn = useCheckTimes()
  const calledOut = useMemo(() => {
    const map = new Map<string, string>()
    for (const entry of rosterDuties) {
      if (entry.dutyType !== "standby") continue
      const activation = standbyActivation(entry, flights, timesOn)
      if (activation) map.set(entry.id, activation.at)
    }
    return map
  }, [rosterDuties, flights, timesOn])

  // Initialize calendar state from URL (preserves state when switching layouts)
  const [showCalendar, setShowCalendar] = useState(() => {
    if (typeof window !== "undefined") {
      return searchParams.get("calendar") === "true"
    }
    return false
  })

  // Sync calendar state to URL
  const toggleCalendar = useCallback((show: boolean) => {
    setShowCalendar(show)
    const url = new URL(window.location.href)
    if (show) {
      url.searchParams.set("calendar", "true")
    } else {
      url.searchParams.delete("calendar")
    }
    window.history.replaceState({}, "", url.toString())
  }, [])
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = wall(Date.now(), false)
    return { year: now.getUTCFullYear(), month: now.getUTCMonth() }
  })
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const debouncedSearchQuery = useDebounce(searchQuery, 150)
  /** The header search (`HeaderSearch`) is open — typing, or applied. */
  const [showSearch, setShowSearch] = useState(false)
  const showSearchRef = useRef(showSearch)
  useEffect(() => {
    showSearchRef.current = showSearch
  }, [showSearch])
  const [showMonthPicker, setShowMonthPicker] = useState(false)

  // Detail panel integration
  // The layout now renders FlightForm directly based on selectedId (Smart Switcher pattern).
  // This page only manages selection state - no more pushing ReactNodes via setDetailContent.
  const {
    selectedId: selectedFlightId,
    setSelectedId: setSelectedFlightId,
  } = useDetailPanel()

  // Refresh flight data when this keep-alive page becomes active again — at
  // idle, not in the tab switch (see whenIdle).
  const refreshFlightsWhenIdle = useCallback(() => whenIdle(refreshFlights), [refreshFlights])

  // The first flight opened would otherwise build its airports' offset
  // formatters inside the tap. Once per session, at idle, for the airports of
  // the most recent flights (the list is newest first).
  useEffect(() => {
    if (flights.length === 0) return
    whenIdle(() => {
      const recent = flights.slice(0, 20)
      void prewarmAirportClocks(recent.flatMap((f) => [f.departureIcao, f.arrivalIcao]))
    }, 4000)
  }, [flights])
  // Hidden or shown WITHOUT a render (`usePageHiddenRef`): everything that
  // changes with it here starts, stops or reads something — a refresh on
  // return, the reveal below, the keys, the header's buttons. Read as
  // `usePageActive`, leaving the logbook rendered it once more for nothing.
  const revealRef = useRef<() => void>(() => {})
  const hiddenRef = usePageHiddenRef((hidden) => {
    if (hidden) return
    refreshFlightsWhenIdle()
    revealRef.current()
  })
  const calendarRef = useRef<CalendarHandle>(null)
  const flightListRef = useRef<FlightListRef>(null)
  const calendarContainerRef = useRef<HTMLDivElement>(null)

  // Declared (and kept in step) ahead of the measuring effects below, which
  // read it from their ResizeObserver callback.
  // The calendar BESIDE the list, always open, once the main panel is wide
  // enough (the owner's pick, Dec 2026: "Calendar beside the list"); else
  // the panel over the list that the calendar button opens.
  const sideCalendar = usePanelSideCalendar()
  const calendarShown = showCalendar || sideCalendar
  /** Over the list (not beside it): what the list's top spacer makes room for. */
  const calendarOverList = showCalendar && !sideCalendar
  const showCalendarRef = useRef(calendarShown)
  const calendarOverListRef = useRef(calendarOverList)
  useEffect(() => {
    showCalendarRef.current = calendarShown
    calendarOverListRef.current = calendarOverList
  }, [calendarShown, calendarOverList])

  // Measure calendar's natural height + container width for dual-month detection
  const [calendarNaturalHeight, setCalendarNaturalHeight] = useState(0)
  /** Last measured calendar height, to spot a resize-while-open (see below). */
  const calendarHeightRef = useRef(0)
  const pendingAbsorbRef = useRef(0)
  /** False for the one commit that applies a resize-driven spacer change. */
  const [spacerAnimated, setSpacerAnimated] = useState(true)
  /**
   * The calendar's natural height, reported by `CalendarPanel` (which measures
   * its own content — the calendar stays MOUNTED and collapsed to 0, so what it
   * reads is never a frame of the transition).
   *
   * The absorb logic below is the load-bearing part and is unchanged: a
   * calendar that is already OPEN and merely changes SHAPE (one month → two,
   * when the panel widens) moves the spacer under a list that is not being
   * pushed. Anchoring is off on that scroller by design, so the delta is
   * absorbed here — otherwise switching the panel width slid the whole logbook
   * a couple of rows.
   *
   * The spacer also has to make that change INSTANTLY rather than over
   * PANEL_MOTION: the compensation is a single `scrollTop` write, so an eased
   * spacer would drift against it for 300ms.
   */
  const handleCalendarHeight = useCallback((h: number) => {
    if (h <= 0) return
    const prev = calendarHeightRef.current
    calendarHeightRef.current = h
    if (prev > 0 && prev !== h && calendarOverListRef.current) {
      pendingAbsorbRef.current += h - prev
      setSpacerAnimated(false)
    }
    setCalendarNaturalHeight(h)
  }, [])

  // Apply a queued resize compensation in the same paint as the spacer's new
  // height — a layout effect, so the reader never sees the intermediate frame.
  useLayoutEffect(() => {
    const delta = pendingAbsorbRef.current
    if (!delta) return
    pendingAbsorbRef.current = 0
    flightListRef.current?.absorbSpacerDelta(delta)
    const t = setTimeout(() => setSpacerAnimated(true), 0)
    return () => clearTimeout(t)
  }, [calendarNaturalHeight])

  // Read from the LAYOUT, which knows the moment it resizes the panel. Deriving
  // it from this page's own ResizeObserver put the switch a frame or two behind
  // the resize, and in those frames the calendar rendered the outgoing mode at
  // the incoming width — the flash on the collapse.
  // Beside the list the calendar is one month in its column.
  const dualMonth = usePanelDualMonth() && !sideCalendar
  const isSplitLayout = useIsDesktop()

  // The day a card shows, which the calendar over the list goes by.
  const dayOf = useFlightDay()
  const zulu = usePreferences().preferences.display.useZuluTime ?? true

  // Track the topmost visible flight for calendar sync + date highlighting
  const topFlightIdRef = useRef<string | null>(null)
  const [topFlightDate, setTopFlightDate] = useState<string | null>(null)
  const topFlightDateRef = useRef<string | null>(null)

  const syncSourceRef = useRef<"calendar" | "flights" | null>(null)
  const selectedMonthRef = useRef(selectedMonth)
  const dualMonthRef = useRef(false)

  // No `onDataChanged` subscription here: `SyncProvider` owns the one global
  // one, and this page is keep-alive — a second permanent subscriber just ran
  // the whole refresh twice per sync cycle.

  useEffect(() => {
    selectedMonthRef.current = selectedMonth
  }, [selectedMonth])

  // Entering dual mode snaps the anchor to its pair boundary. LEAVING it keeps
  // whichever pane the top flight is actually in — if that is the right-hand
  // month, the left one stows rather than the right.
  useEffect(() => {
    const wasDual = dualMonthRef.current
    dualMonthRef.current = dualMonth
    if (wasDual === dualMonth) return

    const current = selectedMonthRef.current
    const top = topFlightDateRef.current ? parseDateLocal(topFlightDateRef.current) : null

    if (dualMonth) {
      const next = { year: current.year, month: pairStart(current.month) }
      selectedMonthRef.current = next
      setSelectedMonth(next)
      return
    }

    // dual → single
    const keep =
      top && inSamePair(current.month, current.year, top.getMonth(), top.getFullYear())
        ? { year: top.getFullYear(), month: top.getMonth() }
        : current
    selectedMonthRef.current = keep
    setSelectedMonth(keep)
  }, [dualMonth])

  const handleCalendarMonthChange = useCallback(
    (year: number, month: number) => {
      setSelectedMonth({ year, month })
      selectedMonthRef.current = { year, month }

      if (syncSourceRef.current !== "calendar") {
        return
      }

      // The list is already in its order, newest first (`getAllFlights`), so
      // the month's newest flight is the first whose date carries the month.
      // It used to filter every flight through a Date and re-sort them on each
      // step of a swipe or a wheel spin — and by OUT alone, so it could pick a
      // different leg from the one the list shows first.
      const prefix = `${year}-${String(month + 1).padStart(2, "0")}-`
      flightListRef.current?.scrollToFirst((row) => row.date.startsWith(prefix))
    },
    [],
  )

  // Stable, so the calendar (memoised) is not redrawn by every render of the
  // page — a selection change, i.e. every flight opened, used to redraw it.
  const showMonthPickerRef = useRef(showMonthPicker)
  useLayoutEffect(() => {
    showMonthPickerRef.current = showMonthPicker
  }, [showMonthPicker])
  const handleCalendarHeaderPress = useCallback(() => {
    // While the wheels are up the month being chosen is the LEFT pane,
    // whatever its parity; closing them snaps a pair back to its
    // odd|even phase (as the dashboard does), or the next step moves
    // Feb–Mar to Apr–May and every pair after it is out of phase.
    if (showMonthPickerRef.current && dualMonthRef.current) {
      const current = selectedMonthRef.current
      const next = { year: current.year, month: pairStart(current.month) }
      if (next.month !== current.month) {
        selectedMonthRef.current = next
        setSelectedMonth(next)
      }
    }
    setShowMonthPicker((v) => !v)
  }, [])
  const handleCalendarMonthSelect = useCallback(
    (year: number, month: number) => {
      // Live: the wheels move the calendar and the list as they settle,
      // and the date selector closes the picker.
      setSelectedMonth({ year, month })
      selectedMonthRef.current = { year, month }
      syncSourceRef.current = "calendar"
      handleCalendarMonthChange(year, month)
    },
    [handleCalendarMonthChange],
  )

  const handleFlightScroll = useCallback(
    (topFlight: TopRow | null) => {
      if (!topFlight) return
      topFlightIdRef.current = topFlight.id
      topFlightDateRef.current = topFlight.date

      // The calendar is the ONLY consumer of `topFlightDate`, and it is
      // collapsed to height 0 rather than unmounted when stowed — so while it
      // is closed this setState re-rendered the page and a whole month grid
      // once per card scrolled past, for something nobody can see. The ref
      // above is kept current either way, and opening the calendar seeds the
      // state from it (see toggleCalendar).
      if (!showCalendarRef.current) return
      setTopFlightDate(topFlight.date)

      if (syncSourceRef.current !== "flights") return

      const flightDate = parseDateLocal(topFlight.date)
      const newYear = flightDate.getFullYear()
      const newMonth = flightDate.getMonth()

      const current = selectedMonthRef.current
      if (dualMonthRef.current) {
        // The pair holds while the top flight is in either pane, and jumps a
        // whole pair when it isn't — never one month at a time.
        if (inSamePair(current.month, current.year, newMonth, newYear)) return
        const target = { year: newYear, month: pairStart(newMonth) }
        selectedMonthRef.current = target
        setSelectedMonth(target)
        calendarRef.current?.scrollToMonth(target.year, target.month)
        return
      }

      if (newYear !== current.year || newMonth !== current.month) {
        selectedMonthRef.current = { year: newYear, month: newMonth }
        setSelectedMonth({ year: newYear, month: newMonth })
        calendarRef.current?.scrollToMonth(newYear, newMonth)
      }
    },
    [],
  )

  // Sync calendar to current top flight whenever calendar becomes visible
  const calendarSyncedRef = useRef(false)
  useEffect(() => {
    if (!calendarShown) {
      calendarSyncedRef.current = false
      return
    }
    if (calendarSyncedRef.current || flights.length === 0 || flightsLoading) return
    calendarSyncedRef.current = true

    // The row at the top may be a duty: its DATE is what the calendar needs.
    // Asked of the list as it stands: what it last reported can be missing
    // (a reload that restored its place reported nothing — the calendar opened
    // on the newest month, January, over a list showing 17 December).
    const topDate = flightListRef.current?.topRow()?.date ?? topFlightDateRef.current ?? (flights[0] && dayOf(flights[0]))
    const targetFlight = topDate ? { date: topDate } : null
    if (targetFlight) {
      const date = parseDateLocal(targetFlight.date)
      const year = date.getFullYear()
      const month = date.getMonth()
      setSelectedMonth({ year, month })
      selectedMonthRef.current = { year, month }
      // Catch the highlight up to wherever the list was scrolled to while the
      // calendar was stowed — `handleFlightScroll` only keeps the ref current
      // in that state, so this is where the state re-joins it.
      setTopFlightDate(targetFlight.date)
      calendarRef.current?.scrollToMonth(year, month)
      syncSourceRef.current = "flights"
    }
  }, [calendarShown, flights, flightsLoading, dayOf])

  const handleCalendarScrollStart = useCallback(() => {
    syncSourceRef.current = "calendar"
  }, [])

  const handleFlightScrollStart = useCallback(() => {
    syncSourceRef.current = "flights"
    setSelectedDate(null) // Clear calendar selection so highlight follows top flight
  }, [])

  const handleDateSelect = useCallback((date: string) => {
    setSelectedDate(date)
    syncSourceRef.current = "calendar"

    // Defer scroll to next frame so state updates settle first
    requestAnimationFrame(() => {
      const list = flightListRef.current
      if (!list) return
      // That day's first row — a flight or a duty — else the next day before it.
      if (!list.scrollToFirst((row) => rowCoversDate(row, date))) list.scrollToFirst((row) => row.date < date)
    })
  }, [])

  // The calendar's Today: the month that holds it, and the list at it.
  const calendarToday = useCalendarToday()
  const handleToday = useCallback(() => {
    const today = calendarToday()
    const now = parseDateLocal(today)
    // In dual mode the panes are a fixed odd|even pair: anchor on its start.
    const month = dualMonthRef.current ? pairStart(now.getMonth()) : now.getMonth()
    const next = { year: now.getFullYear(), month }
    setSelectedMonth(next)
    selectedMonthRef.current = next
    handleDateSelect(today)
  }, [handleDateSelect, calendarToday])

  // A flight opened from ELSEWHERE — a note's "Open flight", Next Leg, a link
  // with ?selected= — was lit in the list but left wherever the list was, so
  // on a tablet the panel showed one flight and the list another month. Bring
  // the row into view once, when the selection changes; a row the pilot just
  // tapped is already on screen, so that is a no-op. In a timeout, after the
  // commit has painted, so the visibility check reads a clean layout.
  const revealedRef = useRef<string | null>(null)
  useEffect(() => {
    let t = 0
    const reveal = () => {
      if (hiddenRef.current || dutiesPending || !selectedFlightId || revealedRef.current === selectedFlightId) return
      const id = selectedFlightId
      window.clearTimeout(t)
      t = window.setTimeout(() => {
        if (flightListRef.current?.revealFlight(id)) revealedRef.current = id
      }, 0)
    }
    revealRef.current = reveal
    reveal()
    return () => {
      revealRef.current = () => {}
      window.clearTimeout(t)
    }
  }, [hiddenRef, selectedFlightId, flights, dutiesPending])

  // Handle flight selection from list
  // Sets selectedId which the AppShell renders as:
  // - Desktop: FlightForm in right detail panel
  // - Mobile: FlightForm in full-screen overlay
  const handleEditFlight = useCallback((flight: FlightLog) => {
    setSelectedFlightId(flight.id)
  }, [setSelectedFlightId])

  // MUST stay stable. It is `FlightList`'s `onDeleted`, which its `performDelete`
  // and `handleToggleLock` close over — so a fresh identity here changed the
  // `onDelete` prop of every `SwipeableFlightCard` on every render of this page,
  // and this page re-renders on scroll (the top-flight date) and on every
  // keystroke in search. The cards are `memo`'d; unstable callbacks were the
  // one thing defeating it.
  const handleFlightDeleted = useCallback(async (flightId: string) => {
    // Clear the detail panel — the deleted flight's form must not remain open.
    // This also prevents FlightForm's auto-save from re-creating the deleted record in Dexie.
    // ONLY that flight's: it closed whatever was open, so binning one row — or
    // tapping Undo, or locking a flight — shut the form of the flight being edited.
    if (selectedFlightIdRef.current === flightId) setSelectedFlightId(null)
    // Flights already removed optimistically from SWR cache in FlightList.
    // Only revalidate stats so totals reflect the deletion.
    await mutate(CACHE_KEYS.stats, undefined, { revalidate: true })
  }, [setSelectedFlightId])

  /**
   * One SQUASHED haystack per flight (`flightSearchFields`), built once per
   * flights array rather than per keystroke — with a few thousand flights,
   * rebuilding it between one character and the next is exactly when the
   * main thread is needed for the caret. What a term matches is
   * `lib/utils/logbook-search.ts`: case, spacing and dashes do not matter,
   * a flight number's leading zeros do not, a route is one term, a date is
   * found in the forms a pilot writes one.
   */
  // What the flights do not hold, read once the search is open: the names of
  // the airports they touch ("Bali"), and each crew card as it is spelled.
  const airportCodes = useMemo(
    () => (showSearch ? [...new Set(flights.flatMap((f) => [f.departureIcao, f.arrivalIcao]))].filter(Boolean).sort() : NO_CODES),
    [showSearch, flights]
  )
  const airports = useAirportsByIcao(airportCodes)
  const { personnel } = usePersonnel()
  const searchKnowledge = useMemo<SearchKnowledge>(() => {
    if (!showSearch) return {}
    const cardOf = crewCardResolver(personnel)
    const nameOf = new Map(personnel.map((p) => [p.id, p.name]))
    return {
      todayUtc: new Date().toISOString().slice(0, 10),
      dayOf,
      placesOf: (icao) => {
        const a = airports.get(icao.toUpperCase())
        return a ? [a.name.replace(/\s+(International\s+)?Airport$/i, ""), a.city, placeName(a.icao, a.city), a.state, countryName(a.country)] : []
      },
      cardNameOf: (id, name) => nameOf.get(cardOf(id, name) ?? "") ?? null,
    }
  }, [showSearch, personnel, airports, dayOf])
  const searchIndex = useMemo(
    () => (showSearch ? flights.map((f) => flightSearchFields(f, searchKnowledge)) : null),
    [showSearch, flights, searchKnowledge]
  )

  // The text narrows the list as it is typed. One term of several words
  // matches when EVERY word is inside some field ("TR647 WSSS" — the old
  // stacked chips said the same), see `matchesTerms`.
  const preparedTerms = useMemo(() => {
    const pending = debouncedSearchQuery.trim()
    return pending ? [prepareTerm(pending)] : []
  }, [debouncedSearchQuery])

  const filteredFlights = useMemo(() => {
    if (preparedTerms.length === 0 || !searchIndex) return flights
    return findEntries(flights, searchIndex, preparedTerms)
  }, [flights, preparedTerms, searchIndex])

  // What they come to: "how much have I flown to Bali, with this captain, on
  // this aeroplane" is the question a search of a logbook is.
  const { timeFormat } = usePreferences().preferences.display
  const foundTime = useMemo(() => {
    if (preparedTerms.length === 0) return undefined
    const minutes = searchMinutes(filteredFlights)
    return minutes > 0 ? formatMinutesDisplay(minutes, timeFormat) : undefined
  }, [preparedTerms, filteredFlights, timeFormat])

  // `?q=` — every flight with a crew member, at an airport, on an aeroplane,
  // from their own pages (`AllFlightsLink`): the search, already answered.
  // Dropped from the URL as it is taken, so a reload is the logbook again.
  const askedFor = searchParams.get("q")
  const [taken, setTaken] = useState<string | null>(null)
  if (askedFor !== taken) {
    setTaken(askedFor)
    if (askedFor) {
      setSearchQuery(askedFor)
      setShowSearch(true)
    }
  }
  useEffect(() => {
    if (!askedFor) return
    const url = new URL(window.location.href)
    url.searchParams.delete("q")
    window.history.replaceState(window.history.state, "", url.toString())
  }, [askedFor])

  /** Open or close the header search. Closing clears it, because a hidden
   *  filter silently narrowing the logbook is the kind of thing you spend ten
   *  minutes not noticing. */
  const placeBeforeSearch = useRef<number | null>(null)
  const toggleSearch = useCallback(() => {
    if (!showSearchRef.current) placeBeforeSearch.current = flightListRef.current?.getScroll() ?? null
    setShowSearch((open) => {
      if (open) setSearchQuery("")
      return !open
    })
  }, [])

  const clearAllFilters = useCallback(() => {
    setSelectedDate(null)
    setSearchQuery("")
    setShowSearch(false)
  }, [])

  // The same terms narrow the duties: a code, a description, the kind ("standby").
  const filteredDuties = useMemo(() => {
    if (preparedTerms.length === 0) return rosterDuties
    return rosterDuties.filter((entry) => matchesTerms(squashFields(dutySearchFields(entry)), preparedTerms))
  }, [rosterDuties, preparedTerms])

  const hasActiveFilters = searchQuery.trim().length > 0
  const isLoading = dbLoading || !dbReady

  // The header's actions (header-controls.tsx).
  // Height h-14 matches the nav pill.
  // Month/year text is inside the first glass group (not a separate one) so month
  // changes only re-render the text node — the glass DOM stays untouched.
  const selectedDateRef = useRef(selectedDate)
  useEffect(() => {
    selectedDateRef.current = selectedDate
  }, [selectedDate])
  const selectedFlightIdRef = useRef(selectedFlightId)
  useEffect(() => {
    selectedFlightIdRef.current = selectedFlightId
  }, [selectedFlightId])
  // Re-entrancy guard: a second tap on [+] before the first create finishes
  // must not create a second blank flight.
  const creatingFlightRef = useRef(false)
  // The flight Add just wrote, until the pilot leaves it. Left exactly as Add
  // wrote it (a mis-tap, or opened and closed), it is taken back: a blank card
  // in the logbook, synced to every device, was what a stray Add left behind.
  const blankFlightRef = useRef<FlightLog | null>(null)
  useEffect(() => {
    const blank = blankFlightRef.current
    if (!blank || selectedFlightId === blank.id) return
    blankFlightRef.current = null
    // After the form's own flush on close: an edit typed in the last half
    // second is written by its unmount save, and must be seen before deciding.
    window.setTimeout(() => {
      if (selectedFlightIdRef.current === blank.id) {
        blankFlightRef.current = blank
        return
      }
      forgetBlankFlight(blank.id)
      void discardUntouchedFlight(blank).then((gone) => {
        if (!gone) return
        mutate(
          CACHE_KEYS.flights,
          (prev: FlightLog[] | undefined) => prev?.filter((f) => f.id !== blank.id),
          { revalidate: false }
        )
        void mutate(CACHE_KEYS.stats, undefined, { revalidate: true })
      })
    }, 1500)
  }, [selectedFlightId])
  // Beside the list (iPad, desktop) the logbook opens on the most recent flight
  // flown, not on an empty "Select a flight or a duty" panel that took most of
  // the width (the audit, 21 Dec 2026). Once per visit, never over a pick, and
  // not explicit, so a phone never gets an overlay it did not ask for.
  const autoOpenedRef = useRef(false)
  useEffect(() => {
    if (autoOpenedRef.current || !isSplitLayout || selectedFlightId || flights.length === 0 || hiddenRef.current) return
    autoOpenedRef.current = true
    const today = new Date().toISOString().slice(0, 10)
    const recent = flights.find((f) => f.date <= today) ?? flights[0]
    setSelectedFlightId(recent.id, { explicit: false })
  }, [isSplitLayout, selectedFlightId, flights, hiddenRef, setSelectedFlightId])
  const createOn = useCallback(async (date?: string): Promise<FlightLog | null> => {
    if (creatingFlightRef.current) return null
    creatingFlightRef.current = true
    try {
      const newFlight = await createFlight(date)
      // Placed by the shared comparator, not prepended: a new flight
      // belongs at its date and time straight away, or it sits at the
      // top of the logbook until the next refetch and then jumps.
      mutate(
        CACHE_KEYS.flights,
        (prev: FlightLog[] | undefined) =>
          insertFlightSorted(prev ?? [], newFlight),
        { revalidate: false }
      )
      blankFlightRef.current = newFlight
      rememberBlankFlight(newFlight)
      setSelectedFlightId(newFlight.id)
      return newFlight
    } finally {
      creatingFlightRef.current = false
    }
  }, [createFlight, setSelectedFlightId])

  // + takes the calendar's chosen day. An ask from OUTSIDE the page (a
  // shortcut, a shared photo) starts today: a day tapped in the calendar
  // yesterday is not what the pilot means by it, and it dated the flight.
  const handleAddFlight = useCallback(() => createOn(selectedDateRef.current || undefined), [createOn])

  // `?new=flight` — the installed app's "New Flight" shortcut (long-press the
  // icon, manifest `shortcuts`): Add, as the + does, so a blank left
  // untouched is taken back the same way. Once, when the logbook is ready,
  // and the parameter dropped so a reload does not add another.
  const wantsNewFlight = searchParams.get("new") === "flight"
  const newFlightAskedRef = useRef(false)
  useEffect(() => {
    if (!wantsNewFlight) newFlightAskedRef.current = false
    if (!wantsNewFlight || !dbReady || newFlightAskedRef.current) return
    newFlightAskedRef.current = true
    const url = new URL(window.location.href)
    url.searchParams.delete("new")
    window.history.replaceState(window.history.state, "", url.toString())
    void createOn()
  }, [wantsNewFlight, dbReady, createOn])

  // `?capture=1` — the installed app's "Capture Times" shortcut — and
  // `?capture=shared`, where a photo SHARED into the app lands (the service
  // worker keeps it, `takeSharedPhoto`). The photo is for the sector just
  // flown (`flightToComplete`), else a new flight as Add makes one; the
  // flight opens and its form takes the ask (`photo-intent.ts`): a shared
  // photo is read at once, the shortcut lights the form's photo row for the
  // tap that opens the camera. Once, when the logbook has its flights, with
  // the parameter dropped so a reload does not ask again (the re-audit, 22
  // Dec 2026: "photo as the primary action").
  const capture = searchParams.get("capture")
  const captureAskedRef = useRef(false)
  useEffect(() => {
    if (!capture) captureAskedRef.current = false
    if (!capture || isLoading || flightsLoading || captureAskedRef.current) return
    captureAskedRef.current = true
    const url = new URL(window.location.href)
    url.searchParams.delete("capture")
    window.history.replaceState(window.history.state, "", url.toString())
    void (async () => {
      const file = capture === "shared" ? await takeSharedPhoto() : null
      const target = flightToComplete(flights, Date.now()) ?? (await createOn())
      if (!target) return
      askPhotoFor(target.id, file)
      setSelectedFlightId(target.id)
    })()
  }, [capture, isLoading, flightsLoading, flights, createOn, setSelectedFlightId])

  // A new duty opens in the detail panel on the day in view (the calendar's
  // tapped day), else today; nothing is written until it is saved.
  const handleAddDuty = useCallback(() => {
    setSelectedFlightId(newDutyKey(selectedDateRef.current || homeDayOf(Date.now())))
  }, [setSelectedFlightId])

  const handleEditDuty = useCallback(
    (entry: ScheduleEntry) => setSelectedFlightId(dutyRowKey(entry.id)),
    [setSelectedFlightId]
  )

  // A card may be a run of whole days (a week of leave): it is binned whole,
  // and Undo brings the whole run back.
  const handleDeleteDuty = useCallback(
    async (entries: ScheduleEntry[]) => {
      if (entries.length === 0) return
      for (const entry of entries) await deleteScheduleEntry(entry.id)
      if (entries.some((e) => selectedFlightIdRef.current === dutyRowKey(e.id) || selectedFlightIdRef.current === dutyDayKey(e.id)))
        setSelectedFlightId(null)
      await refreshEntries()
      refreshAllData()
      const name = entries[0].dutyCode || "Duty"
      showUndoToast(entries.length > 1 ? `${name} × ${entries.length} deleted` : `${name} deleted`, async () => {
        for (const entry of entries) await restoreScheduleEntry(entry.id)
        await refreshEntries()
        refreshAllData()
      })
    },
    [refreshEntries, setSelectedFlightId]
  )

  const handleAdd = useCallback(
    (kind: AddKind) => {
      if (kind === "duty") handleAddDuty()
      else if (kind === "flight") void handleAddFlight()
    },
    [handleAddDuty, handleAddFlight]
  )

  // What a search found starts at its top, whatever the list was scrolled to;
  // cleared, the list goes back to where the pilot was reading — or to today,
  // when the search was a link's and there was no place to go back to.
  const searchedRef = useRef(false)
  useLayoutEffect(() => {
    const searching = preparedTerms.length > 0
    if (searching) flightListRef.current?.setScroll(0)
    else if (searchedRef.current) {
      if (placeBeforeSearch.current !== null) flightListRef.current?.setScroll(placeBeforeSearch.current)
      else handleToday()
      placeBeforeSearch.current = null
    }
    searchedRef.current = searching
  }, [preparedTerms, handleToday])

  const { whole } = useWholeLogbook()
  // Why the list is empty decides what it should offer. A search that matched
  // nothing used to read "No flights logged — add your first flight" to a
  // pilot with a thousand of them.
  const emptyState = useMemo(
    () =>
      flightsError && flights.length === 0 ? (
        // Not read is not empty: it said "No Flights Logged" over a full logbook.
        <EmptyState
          icon={AlertTriangle}
          title="Couldn't Read Your Flights"
          action={
            <Button size="sm" onClick={() => void refreshFlights()}>
              Retry
            </Button>
          }
        />
      ) : hasActiveFilters && flights.length > 0 ? (
        <EmptyState
          icon={SearchX}
          title="No Matching Flights"
          description="Try a place, a name, a date, “ILS 20R” or “unsigned”."
          action={
            <Button variant="outline" size="sm" onClick={clearAllFilters}>
              Clear Search
            </Button>
          }
        />
      ) : whole === false ? (
        <EmptyState icon={Plane} title="Not Downloaded Yet" />
      ) : (
        <EmptyState
          icon={Plane}
          title="No Flights Logged"
          description="Import your reports, or add one by hand."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" onClick={() => router.push("/import")}>
                Import
              </Button>
              <Button variant="outline" size="sm" onClick={handleAddFlight}>
                <Plus className="mr-1 h-4 w-4" /> Add Flight
              </Button>
            </div>
          }
        />
      ),
    [flightsError, refreshFlights, hasActiveFilters, flights.length, whole, clearAllFilters, handleAddFlight, router]
  )

  // The logbook from a keyboard (`isShortcut` says when a key is one): `/`
  // opens search, `N` starts a flight, and with a flight open the arrows move
  // to the one above or below — reading down a month without going back to
  // the list for each. Only while this page is the one on screen: it is
  // keep-alive, and a hidden logbook must not answer another page's keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (hiddenRef.current || !isShortcut(e)) return
      if (e.key === "/") {
        if (!showSearch) toggleSearch()
      } else if (e.key === "n" || e.key === "N") {
        handleAddFlight()
      } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && selectedFlightId && isSplitLayout) {
        // Only from the LIST's side. With focus in the open flight, the
        // arrows are that panel's own (they scroll it, they turn a wheel).
        const el = e.target as Element | null
        if (el !== document.body && !el?.closest?.('[data-slot="card"]')) return
        // Through the list as it stands — flights and duties alike.
        const rows = buildLogbookRows(filteredFlights, filteredDuties, zulu)
        const at = rows.findIndex((r) => r.key === selectedFlightId)
        const next = rows[at + (e.key === "ArrowDown" ? 1 : -1)]
        if (at === -1 || !next) return
        setSelectedFlightId(next.key)
      } else {
        return
      }
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [hiddenRef, showSearch, toggleSearch, handleAddFlight, selectedFlightId, filteredFlights, filteredDuties, zulu, setSelectedFlightId, isSplitLayout])

  const logbookActions = useMemo(() => (
    <>
      {/* SEARCH — the left-most action; it takes the bar while typed in. */}
      <HeaderSearch
        isOpen={showSearch}
        onToggle={toggleSearch}
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder="Search flights…"
      />

      {/* Beside the list the calendar is always open: nothing to toggle. */}
      {!sideCalendar && (
        <HeaderToggleButton
          ariaLabel="Toggle calendar"
          active={showCalendar}
          onClick={() => {
            toggleCalendar(!showCalendar)
            setSelectedDate(null)
            if (showCalendar) setShowMonthPicker(false)
          }}
        >
          <Calendar className="h-5 w-5" />
        </HeaderToggleButton>
      )}

      {/* VIEW, then CREATE — one capsule per role (see the header rule in
          header-controls.tsx). Import is a page of its own now (Import &
          Export, the nav), not a button here (the owner, Nov 2026). */}

      {/* CREATE. The logbook alone adds a flight in one tap; with the roster's
          duties shown (in the list or on the calendar) it asks which — a
          flight or a duty, from one place. */}
      {dutiesInView ? (
        <HeaderControl>
          <ChoicePicker<AddKind>
            label="Add"
            value=""
            options={ADD_OPTIONS}
            onValueChange={handleAdd}
            morph
            className={cn(HEADER_BUTTON, "flex w-11 items-center justify-center")}
          >
            <Plus className="h-5 w-5" />
          </ChoicePicker>
        </HeaderControl>
      ) : (
        <HeaderIconButton
          ariaLabel="Add flight"
          onClick={handleAddFlight}
        >
          <Plus className="h-5 w-5" />
        </HeaderIconButton>
      )}
    </>
  ), [showCalendar, sideCalendar, toggleCalendar, handleAddFlight, showSearch, toggleSearch, searchQuery, dutiesInView, handleAdd])

  // Register actions for the desktop floating bar
  useRegisterMainActionsWhileShown(logbookActions)

  return (
    <div className="h-full relative flex flex-col">
      {/* FLOATING PANEL — the calendar. Absolute so the
          flight list scrolls behind it (the header band is solid; the list passes under its corners),
          with the list reserving the stack's height in its top spacer. Both
          the calendar's collapse and the list's spacer run on PANEL_MOTION,
          the same duration and curve, so they are one movement rather than a
          panel opening and a list catching up after it. */}
      {/* BESIDE the list (a wide main panel): a column down the left from
          under the bar, the calendar at its top, scrolled on its own if a
          short screen needs it; the list takes the rest. */}
      <div
        ref={calendarContainerRef}
        className={cn("z-40 absolute left-0", sideCalendar ? "bottom-0" : "right-0")}
        style={{ top: "var(--chrome-top)", width: sideCalendar ? SIDE_CALENDAR_COLUMN : undefined, contain: "layout style paint" }}
      >
        {/* Beside the list: the months stacked down the column, scrolled and
            snapped a month at a time (`MonthStack`, the owner, Dec 2026). */}
        {sideCalendar ? (
          <MonthStack
            ref={calendarRef}
            flights={flights}
            selectedMonth={selectedMonth}
            onMonthChange={handleCalendarMonthChange}
            onDateSelect={handleDateSelect}
            selectedDate={selectedDate || topFlightDate}
            onScrollStart={handleCalendarScrollStart}
            onToday={handleToday}
            paneMaxWidth={MONTH_PANE_MAX_PX}
          />
        ) : (
        // CALENDAR — the shared panel, so this and the dashboard cannot drift
        // into looking like two different calendars again.
        <CalendarPanel
          ref={calendarRef}
          open={calendarShown}
          onNaturalHeight={handleCalendarHeight}
          flights={flights}
          selectedMonth={selectedMonth}
          onMonthChange={handleCalendarMonthChange}
          onDateSelect={handleDateSelect}
          onToday={handleToday}
          dutiesInList
          selectedDate={selectedDate || topFlightDate}
          onScrollStart={handleCalendarScrollStart}
          dualMonth={dualMonth}
          splitLayout={isSplitLayout}
          monthYearView={showMonthPicker}
          onHeaderPress={handleCalendarHeaderPress}
          onMonthSelect={handleCalendarMonthSelect}
        />
        )}
      </div>

      {/* FLIGHT LIST */}
      <main
        className="flex-1 overflow-hidden overscroll-contain relative"
        style={sideCalendar ? { marginLeft: SIDE_CALENDAR_COLUMN } : undefined}
      >
        <FlightList
          ref={flightListRef}
          onScrollHome={handleToday}
          flights={filteredFlights}
          duties={filteredDuties}
          calledOut={calledOut}
          onEditDuty={handleEditDuty}
          onDeleteDuty={handleDeleteDuty}
          isLoading={flightsLoading || isLoading || dutiesPending}
          onEdit={handleEditFlight}
          onDeleted={handleFlightDeleted}
          onTopFlightChange={handleFlightScroll}
          onScrollStart={handleFlightScrollStart}
          // `LIST_TOP_GAP` separates the first card from the CHROME, which is
          // where crew / aircraft / airports get theirs — the logbook was alone
          // in butting its first card straight against the header.
          //
          // It is dropped while a panel is open: the calendar and the search
          // block carry their own bottom edge, so the gap would read as slack
          // hanging off the panel rather than as breathing room under the
          // chrome. Only one of the two is ever the thing above the list.
          topGapPx={calendarOverList ? 0 : LIST_TOP_GAP}
          topSpacerHeight={`calc(var(--chrome-top) + ${(calendarOverList ? 0 : LIST_TOP_GAP) + (calendarOverList ? calendarNaturalHeight : 0)}px)`}
          topSpacerTransition={spacerAnimated ? PANEL_MOTION : "none"}
          selectedFlightId={selectedFlightId}
          // What a search found, over the list and held under the header as it
          // scrolls. It was the count inside the search field, which on a
          // phone left no room for the text searched for.
          headerContent={
            preparedTerms.length > 0 && filteredFlights.length > 0 ? (
              <p
                role="status"
                className="sticky z-10 bg-background px-panel pb-2 pt-1 text-xs tabular-nums text-muted-foreground"
                style={{ top: `calc(var(--chrome-top) + ${calendarOverList ? calendarNaturalHeight : 0}px)` }}
              >
                <span className="px-1">
                  {filteredFlights.length} {filteredFlights.length === 1 ? "flight" : "flights"}
                  {foundTime && ` · ${foundTime}`}
                </span>
              </p>
            ) : undefined
          }
          emptyState={emptyState}
        />
      </main>
    </div>
  )
}
