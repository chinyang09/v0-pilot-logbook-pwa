"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { Delete, Grid3x3, Rows3 } from "lucide-react"
import { WheelPicker, WheelPickerWrapper } from "@ncdai/react-wheel-picker"
import "@ncdai/react-wheel-picker/style.css"
import { WheelSheet } from "@/components/ui/wheel-sheet"
import { WHEEL_FILL, wheelClassNames } from "@/components/ui/wheel-styles"
import { useBackDismiss } from "@/hooks/use-back-dismiss"
import { useLeaveThen } from "@/hooks/use-exit-presence"
import { SegmentedTabs } from "@/components/ui/segmented-tabs"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/utils/haptics"
import { typeDigit, typedTime, untypeDigit } from "@/lib/utils/time-entry"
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
  /** Where the wheels start on a time not entered yet (`startOf`, UTC). */
  startAt?: string
  /**
   * The time after this one, still blank: "Next: Off" saves this one and stays
   * up for it. The parent moves the picker on by changing `step` with the
   * value, label and offset that go with it.
   */
  next?: { label: string; onNext: (value: string) => void }
  /** Which time is being set; a change seeds the wheels again, the sheet staying up. */
  step?: string
}

/**
 * The digits or the wheels, as the pilot last left it on this device. Four
 * digits read off a page of times are quicker typed than wound (Dec 2026).
 */
const KEYS_KEY = "ooo:time-entry"
const readKeys = () => {
  try {
    return localStorage.getItem(KEYS_KEY) === "keys"
  } catch {
    return false
  }
}
const KEYPAD = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "back"] as const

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
  startAt = "",
  next,
  step = "",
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
  const seed = () => {
    const from = initialTime || startAt
    return parseClock(local && from ? utcToLocal(from, timezoneOffset) : from)
  }
  const [initial] = useState(seed)
  const [hours, setHours] = useState(initial.hours)
  const [minutes, setMinutes] = useState(initial.minutes)

  const [keys, setKeys] = useState(readKeys)
  /** What has been typed, or null: the time as it stands. */
  const [digits, setDigits] = useState<string | null>(null)
  // A time not entered yet is dashes on the keypad, not the wheels' start:
  // Save there would write a guess.
  const [unset, setUnset] = useState(!initialTime)
  const [seeded, setSeeded] = useState(step)
  if (seeded !== step) {
    const at = seed()
    setSeeded(step)
    setHours(at.hours)
    setMinutes(at.minutes)
    setDigits(null)
    setUnset(!initialTime)
  }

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

  const canSave = digits !== null ? digits.length === 4 : !(keys && unset)

  const value = local ? localToUTC(shown, timezoneOffset) : shown
  const handleConfirm = useCallback(() => {
    if (!canSave) return
    onSelect?.(value)
    dismiss()
  }, [canSave, value, onSelect, dismiss])
  const goOn = () => {
    if (!canSave) return
    if (!next) return handleConfirm()
    haptic("tap")
    next.onNext(value)
  }

  const typed = (d: string | "back") => {
    const was = digits ?? ""
    const now = d === "back" ? untypeDigit(digits ?? (unset ? "" : shown.replace(":", ""))) : typeDigit(was, d)
    if (now === null) return
    haptic("tick")
    setDigits(now)
    const time = typedTime(now)
    if (!time) return
    const at = parseClock(time)
    setHours(at.hours)
    setMinutes(at.minutes)
    setUnset(false)
  }

  const showKeys = (on: boolean) => {
    setKeys(on)
    setDigits(null)
    try {
      localStorage.setItem(KEYS_KEY, on ? "keys" : "wheels")
    } catch {
      /* the choice is only a convenience */
    }
  }

  // A real keyboard types a time whichever of the two is up; the choice kept
  // on the device is left alone.
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  useEffect(() => {
    onKeyRef.current = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const back = e.key === "Backspace"
      if (/^\d$/.test(e.key) || (back && keys)) {
        e.preventDefault()
        e.stopPropagation()
        if (!keys) setKeys(true)
        typed(back ? "back" : e.key)
      } else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        e.stopPropagation()
        goOn()
      }
    }
  })
  useEffect(() => {
    if (!isOpen || leaving) return
    const on = (e: KeyboardEvent) => onKeyRef.current(e)
    window.addEventListener("keydown", on, true)
    return () => window.removeEventListener("keydown", on, true)
  }, [isOpen, leaving])

  const handleSetNow = useCallback(() => {
    const utcNow = getCurrentTimeUTC()
    const now = parseClock(local ? utcToLocal(utcNow, timezoneOffset) : utcNow)
    setHours(now.hours)
    setMinutes(now.minutes)
    setDigits(null)
    setUnset(false)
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
      setDigits(null)
      setFrame(next)
      onFrameChange?.(next)
    },
    [frame, shown, timezoneOffset, onFrameChange],
  )

  const keysButton = (
    <button
      type="button"
      onClick={() => showKeys(!keys)}
      aria-label={keys ? "Use the wheels" : "Type the time"}
      className="flex size-11 shrink-0 items-center justify-center rounded-full text-primary control-surface"
    >
      {keys ? <Rows3 className="size-5" /> : <Grid3x3 className="size-5" />}
    </button>
  )
  // "0456" typed so far, or the time as it stands; a dash for each still to come.
  const slots = (digits ?? (unset ? "" : shown.replace(":", ""))).padEnd(4, "–")

  return (
    <WheelSheet
      open={isOpen && !leaving}
      label={label || "Select time"}
      dismiss={dismiss}
      onSave={handleConfirm}
      canSave={canSave}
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
            className="h-11 rounded-full px-4 text-sm font-semibold text-primary control-surface"
          >
            Now
          </button>
          {keysButton}
        </div>
      )}
      {(duration || zone) && <div className="flex justify-end px-4 pt-3">{keysButton}</div>}
      {switchable && (
        <p className="px-4 pt-2 text-center text-xs text-muted-foreground tabular-nums">
          = {canSave ? otherClock.value : "--:--"} {local ? "UTC" : `Local ${zoneLabel}`}
        </p>
      )}

      {keys && (
        <div data-wheels className="px-4 pb-1 pt-3">
          <p
            aria-live="polite"
            aria-label={canSave ? shown : "No time yet"}
            className="flex items-baseline justify-center gap-0.5 pb-3 text-4xl font-semibold tabular-nums"
          >
            {[...slots].map((c, i) => (
              <span key={i} className={cn("w-[0.7em] text-center", i === 2 && "ml-3", c === "–" && "text-muted-foreground")}>
                {c}
              </span>
            ))}
            {!duration && <span className="ml-2 text-xs font-semibold text-primary">{local ? "LT" : (zone ?? "UTC")}</span>}
          </p>
          <div className="mx-auto grid max-w-xs grid-cols-3 gap-2">
            {KEYPAD.map((k) =>
              k === "" ? (
                <span key="gap" />
              ) : (
                <button
                  key={k}
                  type="button"
                  onClick={() => typed(k)}
                  disabled={k === "back" ? slots === "––––" : digits !== null && typeDigit(digits, k) === null}
                  aria-label={k === "back" ? "Delete" : k}
                  className="flex h-12 items-center justify-center rounded-full text-xl font-medium tabular-nums text-foreground transition-opacity control-surface disabled:opacity-40"
                >
                  {k === "back" ? <Delete className="size-5" /> : k}
                </button>
              ),
            )}
          </div>
        </div>
      )}

      {/* Wheel Picker — the hours and the minutes side by side at the colon,
          the band behind spanning just the two of them, so the time reads as
          one number (an iOS time picker's shape). At a phone's width the two
          halves had sat ~210px apart with the colon alone between them
          (design audit, Dec 2026). */}
      {!keys && (
      <div data-wheels className="relative px-8 py-4">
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
                onValueChange={(val) => { setHours(val as number); setUnset(false) }}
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
                onValueChange={(val) => { setMinutes(val as number); setUnset(false) }}
                infinite
                optionItemHeight={ITEM_HEIGHT}
                visibleCount={VISIBLE_COUNT}
                classNames={wheelClassNames("end")}
              />
            </div>
          </WheelPickerWrapper>
        </div>
      </div>
      )}

      {/* Under the thumb: the next blank time, the sheet staying up — or, on
          the keypad, Save, whose own place is the far corner. */}
      {(next || keys) && (
        <div className="px-4 pb-4 pt-3">
          <button
            type="button"
            disabled={!canSave}
            onClick={goOn}
            className="h-11 w-full rounded-full text-sm font-semibold control-surface control-surface-primary disabled:opacity-40"
          >
            {next ? `Next: ${next.label}` : "Save"}
          </button>
        </div>
      )}
    </WheelSheet>
  )
}
