import { describe, expect, it } from "vitest"
import { CHANGE_SHOWN_MS, SEEN_KEEP_MAX, SEEN_KEEP_MS, gateKey, gateWas, noteGate, pruneGates } from "../gate-changes"

const k = gateKey("f1", "dep")
const T = 1_800_000_000_000

describe("gate changes", () => {
  it("remembers a first gate without calling it a change", () => {
    const s = noteGate({}, k, "B12", T)
    expect(s[k]).toEqual({ gate: "B12", at: T })
    expect(gateWas(s, k, "B12", T)).toBeNull()
  })

  it("keeps the gate a new one replaced, while the change is fresh", () => {
    const s = noteGate(noteGate({}, k, "B12", T), k, "B14", T + 60_000)
    expect(gateWas(s, k, "B14", T + 60_000)).toBe("B12")
    expect(gateWas(s, k, "B14", T + 60_000 + CHANGE_SHOWN_MS + 1)).toBeNull()
  })

  it("returns the same record when nothing changed, and ignores a blank", () => {
    const s = noteGate({}, k, "B12", T)
    expect(noteGate(s, k, "B12", T + 60_000)).toBe(s)
    expect(noteGate(s, k, "", T + 60_000)).toBe(s)
  })

  it("shows the change only for the gate still showing", () => {
    const s = noteGate(noteGate({}, k, "B12", T), k, "B14", T + 1)
    expect(gateWas(s, k, "C1", T + 2)).toBeNull()
  })

  it("a change back again names the gate it replaced", () => {
    let s = noteGate({}, k, "B12", T)
    s = noteGate(s, k, "B14", T + 1)
    s = noteGate(s, k, "B12", T + 2)
    expect(gateWas(s, k, "B12", T + 3)).toBe("B14")
  })

  it("keeps a flown leg's gates for months, then forgets them", () => {
    const s = noteGate({}, k, "B12", T)
    expect(pruneGates(s, T + 1000)).toBe(s)
    expect(pruneGates(s, T + 30 * 86_400_000)).toBe(s)
    expect(pruneGates(s, T + SEEN_KEEP_MS + 1)).toEqual({})
  })

  it("keeps only the newest ends past its bound", () => {
    let s = {}
    for (let i = 0; i < SEEN_KEEP_MAX + 5; i++) s = noteGate(s, gateKey(`f${i}`, "dep"), "B1", T + i)
    const kept = pruneGates(s, T + SEEN_KEEP_MAX + 5)
    expect(Object.keys(kept)).toHaveLength(SEEN_KEEP_MAX)
    expect(gateKey("f0", "dep") in kept).toBe(false)
    expect(gateKey(`f${SEEN_KEEP_MAX + 4}`, "dep") in kept).toBe(true)
  })
})
