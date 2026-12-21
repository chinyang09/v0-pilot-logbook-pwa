import { describe, it, expect, vi, afterEach } from "vitest"
import {
  UNDO_TOAST_MS,
  dismissUndoToast,
  holdUndoToast,
  releaseUndoToast,
  showUndoToast,
  useUndoToast,
} from "../undo-toast"

// The hook is a thin useSyncExternalStore wrapper; read the store through the
// same snapshot it uses by rendering nothing — the getter is what matters.
vi.mock("react", () => ({ useSyncExternalStore: (_s: unknown, get: () => unknown) => get() }))

afterEach(() => {
  dismissUndoToast()
  // Balance any hold a test left (a release below zero is a no-op).
  for (let i = 0; i < 5; i++) releaseUndoToast()
  vi.useRealTimers()
})

describe("undo toast", () => {
  it("shows, then clears itself after the window", () => {
    vi.useFakeTimers()
    showUndoToast("TR600 deleted", () => {})
    expect(useUndoToast()?.message).toBe("TR600 deleted")
    vi.advanceTimersByTime(UNDO_TOAST_MS - 1)
    expect(useUndoToast()).not.toBeNull()
    vi.advanceTimersByTime(1)
    expect(useUndoToast()).toBeNull()
  })

  it("a second delete replaces the first and restarts the window", () => {
    vi.useFakeTimers()
    const first = vi.fn()
    showUndoToast("A deleted", first)
    const firstKey = useUndoToast()!.key
    vi.advanceTimersByTime(UNDO_TOAST_MS - 100)
    showUndoToast("B deleted", () => {})
    expect(useUndoToast()!.message).toBe("B deleted")
    expect(useUndoToast()!.key).not.toBe(firstKey)
    vi.advanceTimersByTime(UNDO_TOAST_MS - 1)
    expect(useUndoToast()?.message).toBe("B deleted")
    expect(first).not.toHaveBeenCalled()
  })
})

// A finger on the toast, or the app in the background, holds its timer
// (design audit, Dec 2026) — a Material snackbar waits the same way.
describe("undo toast held", () => {
  it("waits while held, and gives at least 1.5s once let go", () => {
    vi.useFakeTimers()
    showUndoToast("TR600 deleted", () => {})
    vi.advanceTimersByTime(4800)
    holdUndoToast()
    vi.advanceTimersByTime(60_000)
    expect(useUndoToast()).not.toBeNull()
    releaseUndoToast()
    vi.advanceTimersByTime(1499)
    expect(useUndoToast()).not.toBeNull()
    vi.advanceTimersByTime(1)
    expect(useUndoToast()).toBeNull()
  })

  it("keeps what was left when more than 1.5s remained", () => {
    vi.useFakeTimers()
    showUndoToast("TR600 deleted", () => {})
    vi.advanceTimersByTime(1000)
    holdUndoToast()
    vi.advanceTimersByTime(10_000)
    releaseUndoToast()
    vi.advanceTimersByTime(UNDO_TOAST_MS - 1000 - 1)
    expect(useUndoToast()).not.toBeNull()
    vi.advanceTimersByTime(1)
    expect(useUndoToast()).toBeNull()
  })

  it("counts its holds: a finger lifted with the app still hidden keeps it", () => {
    vi.useFakeTimers()
    showUndoToast("TR600 deleted", () => {})
    holdUndoToast() // the finger
    holdUndoToast() // the app hidden
    releaseUndoToast() // the finger lifts
    vi.advanceTimersByTime(60_000)
    expect(useUndoToast()).not.toBeNull()
    releaseUndoToast() // the app is back
    vi.advanceTimersByTime(UNDO_TOAST_MS)
    expect(useUndoToast()).toBeNull()
  })

  it("a toast shown under a resting hold waits for the release", () => {
    vi.useFakeTimers()
    holdUndoToast()
    showUndoToast("TR601 deleted", () => {})
    vi.advanceTimersByTime(60_000)
    expect(useUndoToast()?.message).toBe("TR601 deleted")
    releaseUndoToast()
    vi.advanceTimersByTime(UNDO_TOAST_MS)
    expect(useUndoToast()).toBeNull()
  })
})
