import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { everyWhileVisible } from "../visible-interval"

// A document and a window just big enough: the suite runs in Node.
let state: DocumentVisibilityState = "visible"
const fakeDocument = Object.assign(new EventTarget(), {})
Object.defineProperty(fakeDocument, "visibilityState", { get: () => state })
;(globalThis as unknown as { document: unknown }).document = fakeDocument
;(globalThis as unknown as { window: unknown }).window = globalThis
const setVisibility = (v: DocumentVisibilityState) => {
  state = v
  document.dispatchEvent(new Event("visibilitychange"))
}

describe("everyWhileVisible", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    state = "visible"
  })
  afterEach(() => vi.useRealTimers())

  it("runs on its interval while visible", () => {
    const fn = vi.fn()
    const stop = everyWhileVisible(fn, 1000)
    vi.advanceTimersByTime(3500)
    expect(fn).toHaveBeenCalledTimes(3)
    stop()
  })

  it("does not fire at all while hidden, and starts again on return", () => {
    const fn = vi.fn()
    const stop = everyWhileVisible(fn, 1000)
    setVisibility("hidden")
    vi.advanceTimersByTime(10_000)
    expect(fn).not.toHaveBeenCalled()
    setVisibility("visible")
    vi.advanceTimersByTime(1000)
    expect(fn).toHaveBeenCalledTimes(1)
    stop()
  })

  it("stops for good", () => {
    const fn = vi.fn()
    const stop = everyWhileVisible(fn, 1000)
    stop()
    setVisibility("hidden")
    setVisibility("visible")
    vi.advanceTimersByTime(5000)
    expect(fn).not.toHaveBeenCalled()
  })

  it("starting hidden waits for the page to be shown", () => {
    state = "hidden"
    const fn = vi.fn()
    const stop = everyWhileVisible(fn, 1000)
    vi.advanceTimersByTime(5000)
    expect(fn).not.toHaveBeenCalled()
    setVisibility("visible")
    vi.advanceTimersByTime(1000)
    expect(fn).toHaveBeenCalledTimes(1)
    stop()
  })
})
