/**
 * A touch you can feel, where the hardware offers one.
 *
 * The app's controls are drawn as physical things — a capsule that blooms
 * under a press, a wheel with rows, a pill that carries a bead of glass — and
 * a physical control answers the finger. `navigator.vibrate` is the only
 * haptic the web has: Android has it, iOS does not, and where it is missing
 * this does nothing (the look and the behaviour are the same either way, so
 * it is not a platform branch).
 *
 * Three weights, so a tick means the same thing everywhere:
 *
 * | | ms | For |
 * |---|---|---|
 * | `tick` | 14 | moving between things — a tab, a wheel row, a menu choice |
 * | `tap` | 20 | committing a value — NOW, USE, a switch |
 * | `thud` | 30 | something left — a delete |
 *
 * Android drives `vibrate()` at the motor's default strength, and under about
 * 10ms a Pixel's motor barely starts: a 6ms tick sliding along the tab bar
 * was not felt at all (the owner, Dec 2026, after the Claude app's tick per
 * tab).
 *
 * Never on a scroll, a render or a timer: only inside the gesture that caused it
 * — and one result the pilot is WAITING on, phone in hand: a photo's times
 * landing in the form (`tap`, `usePhotoReader`; the re-audit, 22 Dec 2026).
 * Not a limit appearing, an alert or a sync: nothing buzzes on its own.
 */
const WEIGHT = { tick: 14, tap: 20, thud: 30 } as const

export type HapticWeight = keyof typeof WEIGHT

export function haptic(weight: HapticWeight = "tick"): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return
  try {
    navigator.vibrate(WEIGHT[weight])
  } catch {
    // A browser may refuse outside a gesture; nothing depends on it.
  }
}
