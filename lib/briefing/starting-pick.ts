/**
 * The brief a flight is prepared from, when it was PICKED (another flight's, or
 * "none"): per device, by the flight's briefing id. Unpicked, the page takes the
 * last one on the route (`latestOnRoute`). "none" = start from nothing.
 */

const PREFIX = "ooo:brief-from:"
const listeners = new Set<() => void>()

export const onStartingPick = (cb: () => void) => {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

export function startingPick(flightId: string): string | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage.getItem(PREFIX + flightId)
  } catch {
    return null
  }
}

export function keepStartingPick(flightId: string, next: string | null): void {
  try {
    if (next === null) window.localStorage.removeItem(PREFIX + flightId)
    else window.localStorage.setItem(PREFIX + flightId, next)
  } catch {
    // Private mode: the pick lasts as long as the page does not re-read it.
  }
  listeners.forEach((l) => l())
}
