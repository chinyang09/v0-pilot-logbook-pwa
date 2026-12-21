import { describe, expect, it } from "vitest"
import { canStampNow, nextOooi, nowStampPatch, oooiFieldsFor, undoStampPatch, utcHHMM } from "../oooi-now"

const at = Date.UTC(2026, 11, 21, 4, 35, 50)
const leg = {
  date: "2026-12-21",
  outTime: "",
  offTime: "",
  onTime: "",
  inTime: "",
  deletedAt: null,
  isLocked: false,
  signature: undefined,
  entryType: "flight" as const,
  isSimulator: false,
}

describe("OOOI now", () => {
  it("writes the UTC minute", () => {
    expect(utcHHMM(at)).toBe("04:35")
    expect(nowStampPatch(leg, "outTime", at)).toEqual({ outTime: "04:35" })
  })

  it("never writes over a time already there", () => {
    expect(nowStampPatch({ ...leg, outTime: "04:30" }, "outTime", at)).toBeNull()
  })

  it("takes nothing on a locked, signed, binned or simulator entry", () => {
    expect(canStampNow({ ...leg, isLocked: true })).toBe(false)
    expect(canStampNow({ ...leg, signature: {} as never })).toBe(false)
    expect(canStampNow({ ...leg, deletedAt: 1 })).toBe(false)
    expect(canStampNow({ ...leg, entryType: "simulator" })).toBe(false)
    expect(nowStampPatch({ ...leg, isLocked: true }, "outTime", at)).toBeNull()
  })

  it("offers the first blank time next, in order", () => {
    expect(nextOooi(leg)).toBe("outTime")
    expect(nextOooi({ ...leg, outTime: "04:30", offTime: "04:45" })).toBe("onTime")
    expect(nextOooi({ ...leg, outTime: "1", offTime: "2", onTime: "3", inTime: "4" })).toBeNull()
  })

  it("gives a positioning sector OUT and IN only", () => {
    const pos = { ...leg, entryType: "positioning" as const }
    expect(oooiFieldsFor(pos)).toEqual(["outTime", "inTime"])
    expect(nowStampPatch(pos, "offTime", at)).toBeNull()
  })

  it("puts the time and the date back on undo", () => {
    expect(undoStampPatch(leg, "outTime")).toEqual({ outTime: "", date: "2026-12-21" })
  })
})
