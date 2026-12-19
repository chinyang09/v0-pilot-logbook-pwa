import { describe, expect, it, vi } from "vitest"
import { indexSetSignature, runIndexSteps, type IndexStep, type MarkerStore } from "../index-runner"

const quiet = { error: vi.fn() }

function memoryMarkers(initial: string | null = null): MarkerStore & { signature: string | null; writes: number } {
  const store = {
    signature: initial,
    writes: 0,
    read: async () => (store.signature === null ? null : { signature: store.signature }),
    write: async (signature: string) => {
      store.writes += 1
      store.signature = signature
    },
  }
  return store
}

/** Steps that record how many of them were running at once. */
function trackedSteps(labels: string[], fail: string[] = []) {
  const ran: string[] = []
  let running = 0
  let mostAtOnce = 0
  const steps: IndexStep[] = labels.map((label) => ({
    label,
    run: async () => {
      running += 1
      mostAtOnce = Math.max(mostAtOnce, running)
      await new Promise((r) => setTimeout(r, 1))
      running -= 1
      ran.push(label)
      if (fail.includes(label)) throw new Error(`${label} broke`)
    },
  }))
  return { steps, ran, mostAtOnce: () => mostAtOnce }
}

describe("indexSetSignature", () => {
  it("changes when a step is added, removed or renamed, or the revision moves", () => {
    const base = indexSetSignature(1, [{ label: "a" }, { label: "b" }])
    expect(indexSetSignature(1, [{ label: "a" }, { label: "b" }])).toBe(base)
    expect(indexSetSignature(1, [{ label: "a" }])).not.toBe(base)
    expect(indexSetSignature(1, [{ label: "a" }, { label: "b" }, { label: "c" }])).not.toBe(base)
    expect(indexSetSignature(1, [{ label: "a" }, { label: "b2" }])).not.toBe(base)
    expect(indexSetSignature(2, [{ label: "a" }, { label: "b" }])).not.toBe(base)
  })
})

describe("runIndexSteps", () => {
  it("runs nothing when the marker already names this index set", async () => {
    const { steps, ran } = trackedSteps(["a", "b"])
    const markers = memoryMarkers("1:a|b")
    expect(await runIndexSteps(steps, "1:a|b", markers, quiet)).toEqual({ status: "current" })
    expect(ran).toEqual([])
    expect(markers.writes).toBe(0)
  })

  it("runs every step one at a time when the set changed, then records it", async () => {
    const { steps, ran, mostAtOnce } = trackedSteps(["a", "b", "c", "d"])
    const markers = memoryMarkers("1:a|b")
    expect(await runIndexSteps(steps, "1:a|b|c|d", markers, quiet)).toEqual({ status: "applied", steps: 4 })
    expect(ran).toEqual(["a", "b", "c", "d"])
    expect(mostAtOnce()).toBe(1)
    expect(markers.signature).toBe("1:a|b|c|d")
  })

  it("runs on a database that has never had a marker", async () => {
    const { steps, ran } = trackedSteps(["a"])
    const markers = memoryMarkers(null)
    expect((await runIndexSteps(steps, "1:a", markers, quiet)).status).toBe("applied")
    expect(ran).toEqual(["a"])
    expect(markers.signature).toBe("1:a")
  })

  it("keeps going past a failed step but leaves the marker so a later start retries", async () => {
    const { steps, ran } = trackedSteps(["a", "b", "c"], ["b"])
    const markers = memoryMarkers("0:old")
    expect(await runIndexSteps(steps, "1:a|b|c", markers, quiet)).toEqual({ status: "partial", failed: ["b"] })
    expect(ran).toEqual(["a", "b", "c"])
    expect(markers.signature).toBe("0:old")
  })

  it("starts nothing when the marker cannot be read", async () => {
    const { steps, ran } = trackedSteps(["a"])
    const markers: MarkerStore = {
      read: async () => {
        throw new Error("connection closed")
      },
      write: async () => undefined,
    }
    expect(await runIndexSteps(steps, "1:a", markers, quiet)).toEqual({ status: "unchecked" })
    expect(ran).toEqual([])
  })

  it("still reports the steps applied when only the marker write fails", async () => {
    const { steps } = trackedSteps(["a"])
    const markers: MarkerStore = {
      read: async () => null,
      write: async () => {
        throw new Error("ECONNRESET")
      },
    }
    expect(await runIndexSteps(steps, "1:a", markers, quiet)).toEqual({ status: "applied", steps: 1 })
  })
})
