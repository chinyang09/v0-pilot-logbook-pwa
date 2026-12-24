"use client"

import { useState, useEffect, useCallback } from "react"
import { WheelPicker, WheelPickerWrapper } from "@ncdai/react-wheel-picker"
import "@ncdai/react-wheel-picker/style.css"
import { WheelSheet } from "@/components/ui/wheel-sheet"
import { WHEEL_FILL, wheelClassNames } from "@/components/ui/wheel-styles"
import { useBackDismiss } from "@/hooks/use-back-dismiss"
import { useLeaveThen } from "@/hooks/use-exit-presence"
import { SegmentedTabs } from "@/components/ui/segmented-tabs"
import { cn } from "@/lib/utils"
import { formatTimezoneOffset, getCurrentTimeUTC, isValidHHMM, localToUTC, utcToLocal } from "@/lib/utils/time"

interface TimePickerProps {
  isOpen?: boolean
  /** HH:MM, in UTC — whichever frame the wheels show. */
  initialTime?: string
  /** Always UTC: a local edit is converted back before it is handed over. */
  onSelect?: (value: string) => void
  onClose: () => void
  label?: string
  timezoneOffset?: number // In hours for local time display
  /** A length of time rather than a point in time: no NOW, no local clock. */
  duration?: boolean
  /**
   * Which clock the wheels show. "local" edits the time at `timezoneOffset`
   * — the row's local column — and the other clock is shown beneath NOW, so
   * each one is checked against the other while it is being set.
   */
  frame?: "utc" | "local"
  /**
   * The one clock being set, by name ("SGT") — for a form that chooses its
   * clock itself. The value is taken and returned as it stands, and there is
   * no Now: it asks about a duty to come.
   */
  zone?: string
  /** The pilot switched clocks inside the picker (the UTC | Local tabs). */
  onFrameChange?: (frame: "utc" | "local") => void
}

function parseClock(hhmm: string): { hours: number; minutes: number } {
  if (!isValidHHMM(hhmm)) return { hours: 0, minutes: 0 }
  const [h, m] = hhmm.split(":").map(Number)
  return { hours: h, minutes: m }
}

const pad = (n: number) => n.toString().padStart(2, "0")

// Generate options for hours (0-23) and minutes (0-59)
const hourOptions = Array.from({ length: 24 }, (_, i) => ({
  value: i,
  label: i.toString().padStart(2, "0"),
}))

const minuteOptions = Array.from({ length: 60 }, (_, i) => ({
  value: i,
  label: i.toString().padStart(2, "0"),
}))

// Constants for wheel sizing
const ITEM_HEIGHT = 44
const VISIBLE_COUNT = 20

export function TimePicker({
  isOpen = true,
  initialTime = "",
  onSelect,
  onClose,
  label,
  timezoneOffset = 0,
  duration = false,
  frame: initialFrame = "utc",
  onFrameChange,
  zone,
}: TimePickerProps) {
  // The clock the wheels show is switchable INSIDE the picker: on an empty
  // row NOW stands where the local column would be, so this is how an empty
  // row is started from local time — and the switch says, in the largest
  // type on the sheet, which clock is being set (a tap on UTC meant for
  // Local used to be noticed only once the wheels had been turned).
  const [frame, setFrame] = useState<"utc" | "local">(initialFrame)
  const local = frame === "local" && !duration
  // Seeded once per open — the sheet mounts each time it opens (and the form
  // keys it on the field and frame), so a sync landing underneath an open
  // picker cannot move the wheels out from under the finger.
  const [initial] = useState(() => parseClock(local ? utcToLocal(initialTime, timezoneOffset) : initialTime))
  const [hours, setHours] = useState(initial.hours)
  const [minutes, setMinutes] = useState(initial.minutes)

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

  const shown = `${pad(hours)}:${pad(minutes)}`

  const handleConfirm = useCallback(() => {
    onSelect?.(local ? localToUTC(shown, timezoneOffset) : shown)
    dismiss()
  }, [local, shown, timezoneOffset, onSelect, dismiss])

  const handleSetNow = useCallback(() => {
    const utcNow = getCurrentTimeUTC()
    const now = parseClock(local ? utcToLocal(utcNow, timezoneOffset) : utcNow)
    setHours(now.hours)
    setMinutes(now.minutes)
  }, [local, timezoneOffset])

  // The OTHER clock, read live off the wheels, so a local edit shows the UTC
  // it will store and a UTC edit the local time it means.
  const otherClock = local
    ? { label: "UTC", value: localToUTC(shown, timezoneOffset) }
    : { label: "Local", value: utcToLocal(shown, timezoneOffset) }
  const zoneLabel = formatTimezoneOffset(timezoneOffset)
  // With no offset the two clocks are one, and a switch between them would
  // be a choice that changes nothing.
  const switchable = !duration && timezoneOffset !== 0

  const switchFrame = useCallback(
    (next: "utc" | "local") => {
      if (next === frame) return
      // The wheels keep the INSTANT: 14:30 UTC becomes 22:30 at UTC+8.
      const utc = frame === "local" ? localToUTC(shown, timezoneOffset) : shown
      const moved = parseClock(next === "local" ? utcToLocal(utc, timezoneOffset) : utc)
      setHours(moved.hours)
      setMinutes(moved.minutes)
      setFrame(next)
      onFrameChange?.(next)
    },
    [frame, shown, timezoneOffset, onFrameChange],
  )

  return (
    <WheelSheet
      open={isOpen && !leaving}
      label={label || "Select time"}
      dismiss={dismiss}
      onSave={handleConfirm}
      middle={
        <>
          {label && <span className="text-sm font-semibold text-foreground">{label}</span>}
          {!duration && !switchable && (
            <span className="text-xs text-muted-foreground">{zone ?? "UTC"}</span>
          )}
        </>
      }
    >
      {!duration && !zone && (
        <div className={cn("flex items-center gap-3 px-4 pt-3", switchable ? "justify-between" : "justify-center")}>
          {switchable ? (
            <SegmentedTabs
              className="flex-1"
              tabs={[
                { value: "utc", label: "UTC" },
                { value: "local", label: `Local ${zoneLabel}` },
              ]}
              value={frame}
              onChange={switchFrame}
            />
          ) : null}
          <button
            type="button"
            onClick={handleSetNow}
            className="h-9 rounded-full px-4 text-sm font-semibold text-primary control-surface"
          >
            Now
          </button>
        </div>
      )}
      {switchable && (
        <p className="px-4 pt-2 text-center text-xs text-muted-foreground tabular-nums">
          = {otherClock.value} {local ? "UTC" : `Local ${zoneLabel}`}
        </p>
      )}

      {/* Wheel Picker — the hours and the minutes side by side at the colon,
          the band behind spanning just the two of them, so the time reads as
          one number (an iOS time picker's shape). At a phone's width the two
          halves had sat ~210px apart with the colon alone between them
          (design audit, Dec 2026). */}
      <div className="relative px-8 py-4">
        {/* The clock being set, ON the selected row, where the eye is while
            the wheels turn. */}
        {!duration && (
          <span className="pointer-events-none absolute right-10 top-1/2 z-10 -translate-y-1/2 text-[11px] font-semibold uppercase tracking-wide text-primary">
            {local ? "LT" : (zone ?? "UTC")}
          </span>
        )}
        <div className="relative mx-auto w-full max-w-[11rem]">
          {/* Highlight bar */}
          <div
            className={`pointer-events-none absolute inset-x-0 top-1/2 z-0 -translate-y-1/2 rounded-lg ${WHEEL_FILL}`}
            style={{ height: ITEM_HEIGHT }}
          />

          {/* Colon separator */}
          <div
            className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
            style={{ height: ITEM_HEIGHT }}
          >
            <span className="text-xl font-semibold text-foreground">:</span>
          </div>

          <WheelPickerWrapper>
            <div className="flex-1">
              <WheelPicker
                options={hourOptions}
                value={hours}
                onValueChange={(val) => setHours(val as number)}
                infinite
                optionItemHeight={ITEM_HEIGHT}
                visibleCount={VISIBLE_COUNT}
                classNames={wheelClassNames("start")}
              />
            </div>

            {/* Spacer for colon */}
            <div className="w-6 flex-none" />

            <div className="flex-1">
              <WheelPicker
                options={minuteOptions}
                value={minutes}
                onValueChange={(val) => setMinutes(val as number)}
                infinite
                optionItemHeight={ITEM_HEIGHT}
                visibleCount={VISIBLE_COUNT}
                classNames={wheelClassNames("end")}
              />
            </div>
          </WheelPickerWrapper>
        </div>
      </div>
    </WheelSheet>
  )
}
