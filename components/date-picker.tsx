"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import { WheelPicker, WheelPickerWrapper } from "@ncdai/react-wheel-picker"
import "@ncdai/react-wheel-picker/style.css"
import { WheelSheet } from "@/components/ui/wheel-sheet"
import { WHEEL_FILL, wheelClassNames } from "@/components/ui/wheel-styles"
import { useBackDismiss } from "@/hooks/use-back-dismiss"
import { useLeaveThen } from "@/hooks/use-exit-presence"
import { wall } from "@/lib/utils/home-clock"
import { formatDay } from "@/lib/utils/date"

interface DatePickerProps {
  isOpen?: boolean
  initialDate?: string // YYYY-MM-DD format
  onSelect?: (value: string) => void
  onClose: () => void
  label?: string
  /** Years offered before the current one (an old flight's own year is always offered). */
  pastYears?: number
  /** Years offered after the current one — an expiry date needs more than a flight. */
  futureYears?: number
  /** The date is kept in UTC (a flight's): Today is UTC's. At 6 in the morning in Singapore the two are a day apart. */
  utc?: boolean
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate()
}

/** Where the wheels start: the stored date, else today; what of it cannot be read is today's. */
function partsOf(ymd: string, utc: boolean): [year: number, month: number, day: number] {
  const today = todayParts(utc)
  const read = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(ymd)
  if (!read) return today
  const [y, m, d] = [Number(read[1]), Number(read[2]) - 1, Number(read[3])]
  return [y, m >= 0 && m <= 11 ? m : today[1], d >= 1 ? d : today[2]]
}

/** The wheels as a stored date — a day past the month's end (31 Feb, mid-spin) held to its last. */
function toYMD(year: number, month: number, day: number): string {
  const d = Math.min(day, getDaysInMonth(year, month))
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`
}

/** Today at home base — or in UTC, for a date that is kept in UTC (a flight's). */
function todayParts(utc: boolean): [number, number, number] {
  const now = wall(Date.now(), utc)
  return [now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()]
}

// Generate month options
const monthOptions = MONTHS.map((m, i) => ({
  value: i,
  label: m,
  textValue: MONTHS_FULL[i],
}))

// Constants for wheel sizing
const ITEM_HEIGHT = 44
const VISIBLE_COUNT = 20

export function DatePicker({
  isOpen = true,
  initialDate = "",
  onSelect,
  onClose,
  label,
  pastYears = 70,
  futureYears = 4,
  utc = false,
}: DatePickerProps) {
  const [[year, month, picked], setParts] = useState(() => partsOf(initialDate, utc))
  const setYear = (y: number) => setParts(([, m, d]) => [y, m, d])
  const setMonth = (m: number) => setParts(([y, , d]) => [y, m, d])
  const setDay = (d: number) => setParts(([y, m]) => [y, m, d])
  // Another date to start from while it stays mounted: taken as it arrives.
  const [seeded, setSeeded] = useState(initialDate)
  if (seeded !== initialDate) {
    setSeeded(initialDate)
    setParts(partsOf(initialDate, utc))
  }

  // The wheel spans the window around THIS year AND the year being edited. A
  // fixed five-back/four-ahead window had no row for a migrated 2011 flight's
  // year (the wheel could not show the date it was opened on) or for a
  // passport expiring in 2034. Back, it reaches a whole career (70 years):
  // a pilot back-filling a paper logbook enters flights from decades ago, and
  // five years left them no way to type one in at all.
  const currentYear = todayParts(utc)[0]
  const initialYear = Number.parseInt(initialDate.slice(0, 4), 10)
  const years = useMemo(() => {
    const from = Math.min(currentYear, Number.isNaN(initialYear) ? currentYear : initialYear) - pastYears
    const to = Math.max(currentYear, Number.isNaN(initialYear) ? currentYear : initialYear) + futureYears
    return Array.from({ length: to - from + 1 }, (_, i) => from + i)
  }, [currentYear, initialYear, pastYears, futureYears])

  const yearOptions = useMemo(
    () => years.map((y) => ({ value: y, label: y.toString() })),
    [years]
  )

  // Generate day options based on current month/year
  const daysInMonth = getDaysInMonth(year, month)
  // The 31st spun into a shorter month is its last day there.
  const day = Math.min(picked, daysInMonth)
  const dayOptions = useMemo(
    () =>
      Array.from({ length: daysInMonth }, (_, i) => ({
        value: i + 1,
        label: (i + 1).toString().padStart(2, "0"),
      })),
    [daysInMonth]
  )

  // Lock body scroll when open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden"
      return () => {
        document.body.style.overflow = ""
      }
    }
  }, [isOpen])

  // Every way out goes through the history marker, so Android's back gesture
  // closes the sheet instead of navigating the page out from under it.
  // The sheet slides out before the parent unmounts the picker.
  const [leaving, leave] = useLeaveThen(onClose)
  const dismiss = useBackDismiss(isOpen, leave)

  const handleConfirm = useCallback(() => {
    onSelect?.(toYMD(year, month, day))
    dismiss()
  }, [day, month, year, onSelect, dismiss])

  const handleSetToday = useCallback(() => {
    const [y, m, d] = todayParts(utc)
    setYear(y)
    setMonth(m)
    setDay(d)
  }, [utc])

  return (
    <WheelSheet
      open={isOpen && !leaving}
      label={label || "Select date"}
      dismiss={dismiss}
      onSave={handleConfirm}
      middle={label && <span className="text-sm font-semibold text-foreground">{label}</span>}
    >
      {/* The time picker's own row: what the wheels say, whole — with the
          WEEKDAY, which the wheels cannot show and a pilot plans by — and the
          jump to today as the same capsule as its "Now". */}
      <div className="flex items-center justify-between gap-3 px-4 pt-3">
        <span className="text-sm tabular-nums text-muted-foreground" aria-live="polite">
          {formatDay(toYMD(year, month, day))}
        </span>
        <button
          type="button"
          onClick={handleSetToday}
          className="h-9 rounded-full px-4 text-sm font-semibold text-primary control-surface"
        >
          Today
        </button>
      </div>

      {/* Wheel Picker */}
      <div data-wheels className="relative px-4 py-4">
        {/* Highlight bar */}
        <div
          className={`pointer-events-none absolute left-4 right-4 top-1/2 z-0 -translate-y-1/2 rounded-lg ${WHEEL_FILL}`}
          style={{ height: ITEM_HEIGHT }}
        />

        <WheelPickerWrapper>
          {/* Day */}
          <div className="flex-1">
            <WheelPicker
              options={dayOptions}
              value={day}
              onValueChange={(val) => setDay(val as number)}
              infinite
              optionItemHeight={ITEM_HEIGHT}
              visibleCount={VISIBLE_COUNT}
              classNames={wheelClassNames("start")}
            />
          </div>

          {/* Month */}
          <div className="flex-1">
            <WheelPicker
              options={monthOptions}
              value={month}
              onValueChange={(val) => setMonth(val as number)}
              infinite
              optionItemHeight={ITEM_HEIGHT}
              visibleCount={VISIBLE_COUNT}
              classNames={wheelClassNames("middle", false)}
            />
          </div>

          {/* Year */}
          <div className="flex-1">
            <WheelPicker
              options={yearOptions}
              value={year}
              onValueChange={(val) => setYear(val as number)}
              optionItemHeight={ITEM_HEIGHT}
              visibleCount={VISIBLE_COUNT}
              classNames={wheelClassNames("end")}
            />
          </div>
        </WheelPickerWrapper>
      </div>
    </WheelSheet>
  )
}
