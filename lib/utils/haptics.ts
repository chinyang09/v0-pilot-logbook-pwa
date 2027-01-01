/**
 * A touch you can feel, where the hardware offers one.
 *
 * `navigator.vibrate` is the only haptic the web has: Android has it, iOS does
 * not (and an iPad has no motor), and where it is missing this does nothing —
 * the look and the behaviour are the same either way.
 *
 * Three weights, so a tick means the same thing everywhere: `tick` moving
 * between things (a tab, a wheel row, any press), `tap` committing a value
 * (NOW, a switch), `thud` something left (a delete).
 *
 * HOW LONG is the pilot's (Settings › Display Options › Vibration), per
 * device, because it depends on the motor. Read off the sources, 31 Dec 2026,
 * after two reports of nothing felt (6 ms, then 14):
 *
 * - Chrome asks Android for ONE pulse at the default strength, tagged as
 *   MEDIA — never a touch effect — so only its length is ours to choose. A
 *   Pixel's motor needs 6–8 ms to get going, turns about once every 6 ms, and
 *   plays anything under 50 ms with its SHORT effect. 30 was felt, and "a tad
 *   too much"; then "the shortest vibration for the tick and strength be the
 *   least" (1 Jan 2027). A pulse this short never reaches full swing, so the
 *   shortest IS the weakest: Light, the default, is one turn past the start.
 *   Much under it is nothing at all (6 was not felt).
 * - Nothing at all is played while the ringer is on SILENT (Chrome's own
 *   rule: a native app's touch still ticks), in BATTERY SAVER, or with Media
 *   vibration off in the phone's settings. None of them is told to the page:
 *   the call still answers true. So the setting has a test, and says so.
 *
 * Never on a scroll, a render or a timer: only inside the gesture that caused it
 * — and one result the pilot is WAITING on, phone in hand: a photo's times
 * landing in the form (`usePhotoReader`). Nothing buzzes on its own.
 */
import { useSyncExternalStore } from "react"

export type HapticWeight = "tick" | "tap" | "thud"
export type HapticLevel = "off" | "light" | "medium" | "strong"

const LENGTH: Record<Exclude<HapticLevel, "off">, Record<HapticWeight, number>> = {
  light: { tick: 12, tap: 16, thud: 24 },
  medium: { tick: 16, tap: 22, thud: 32 },
  strong: { tick: 24, tap: 34, thud: 50 },
}
const KEY = "ooo:haptics"
const DEFAULT: Exclude<HapticLevel, "off"> = "light"

let level: HapticLevel | null = null
const listeners = new Set<() => void>()

export function hapticLevel(): HapticLevel {
  if (level) return level
  if (typeof window === "undefined") return DEFAULT
  let stored: string | null = null
  try {
    stored = localStorage.getItem(KEY)
  } catch {
    // No storage: the default.
  }
  return (level = stored === "off" || (stored && stored in LENGTH) ? (stored as HapticLevel) : DEFAULT)
}

export function setHapticLevel(next: HapticLevel): void {
  level = next
  try {
    localStorage.setItem(KEY, next)
  } catch {
    // Kept for this session.
  }
  listeners.forEach((l) => l())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
export const useHapticLevel = (): HapticLevel => useSyncExternalStore(subscribe, hapticLevel, () => DEFAULT)

/** A desktop browser has the call and no motor. */
export const canVibrate = (): boolean => typeof navigator !== "undefined" && typeof navigator.vibrate === "function" && navigator.maxTouchPoints > 0

/** When this gesture was last answered, so one press is felt once. */
let answeredAt = -1

function play(pattern: number | number[]): boolean {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return false
  try {
    // False before the page's first completed tap: the lift then answers it.
    if (!navigator.vibrate(pattern)) return false
    answeredAt = performance.now()
    return true
  } catch {
    return false
  }
}

export function haptic(weight: HapticWeight = "tick"): void {
  const l = hapticLevel()
  if (l === "off") return
  play(LENGTH[l][weight])
}

/** A buzz nobody could miss, then the chosen one: whether the PHONE lets the app vibrate at all. */
export function testHaptic(): void {
  const l = hapticLevel()
  play([400, 300, LENGTH[l === "off" ? DEFAULT : l].tick])
}

const PRESSABLE = "button, a[href], [role='button'], [role='tab'], [role='switch'], [role^='menuitem'], [role='option']"

/**
 * EVERY control answers a press, not only the ones that were thought of: a
 * tick on the click, unless what it did has been felt already. A finger only.
 */
export function answerPresses(): () => void {
  let pressedAt = 0
  const onDown = () => {
    pressedAt = performance.now()
  }
  const onClick = (e: MouseEvent) => {
    if (e.detail === 0 || ("pointerType" in e && (e as PointerEvent).pointerType === "mouse")) return
    if (answeredAt >= pressedAt) return
    const control = e.target instanceof Element ? e.target.closest(PRESSABLE) : null
    if (control && !control.matches(":disabled, [aria-disabled='true']")) haptic("tick")
  }
  document.addEventListener("pointerdown", onDown, { capture: true, passive: true })
  document.addEventListener("click", onClick)
  return () => {
    document.removeEventListener("pointerdown", onDown, { capture: true })
    document.removeEventListener("click", onClick)
  }
}
