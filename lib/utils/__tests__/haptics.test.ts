import { beforeEach, describe, expect, it, vi } from "vitest"

/** What the phone is asked for, on stand-ins for the page and its motor. */
const calls: (number | number[])[] = []
let clock = 0
let allowed = true
const on = new Map<string, (e: unknown) => void>()
const control = (disabled = false) => {
  class El {
    closest() {
      return this
    }
    matches() {
      return disabled
    }
  }
  return El
}

async function load(stored: string | null = null) {
  vi.resetModules()
  calls.length = 0
  on.clear()
  allowed = true
  clock = 0
  const store = new Map(stored ? [["ooo:haptics", stored]] : [])
  vi.stubGlobal("window", {})
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
  vi.stubGlobal("navigator", { maxTouchPoints: 5, vibrate: (p: number | number[]) => (allowed ? (calls.push(p), true) : false) })
  vi.stubGlobal("performance", { now: () => clock })
  vi.stubGlobal("document", { addEventListener: (t: string, f: (e: unknown) => void) => on.set(t, f), removeEventListener: () => {} })
  return import("../haptics")
}
const press = (target: object, { mouse = false, during = () => {} } = {}) => {
  clock += 1000
  on.get("pointerdown")!({})
  during()
  clock += 60
  on.get("click")!({ target, detail: 1, pointerType: mouse ? "mouse" : "touch" })
}

describe("haptics", () => {
  beforeEach(() => vi.unstubAllGlobals())

  it("is felt on every control pressed, once, and not on what is no control", async () => {
    const h = await load()
    h.answerPresses()
    const El = control()
    vi.stubGlobal("Element", El)
    press(new El())
    expect(calls).toEqual([30])
    press(new El(), { during: () => h.haptic("tap") })
    expect(calls).toEqual([30, 45])
    press(new El(), { mouse: true })
    press({})
    expect(calls).toHaveLength(2)
  })

  it("answers on the lift where the press came before the page was allowed to", async () => {
    const h = await load()
    h.answerPresses()
    const El = control()
    vi.stubGlobal("Element", El)
    allowed = false
    press(new El(), { during: () => (h.haptic("tick"), (allowed = true)) })
    expect(calls).toEqual([30])
  })

  it("follows the pilot's level, and never vibrates once off — but the test does", async () => {
    const h = await load("strong")
    h.haptic("tick")
    h.setHapticLevel("off")
    h.haptic("thud")
    expect(calls).toEqual([50])
    h.testHaptic()
    expect(calls[1]).toEqual([400, 300, 45])
    expect((await load("nonsense")).hapticLevel()).toBe("medium")
  })
})
