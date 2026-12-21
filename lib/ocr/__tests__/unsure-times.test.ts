import { describe, expect, it } from "vitest"
import { timesRead, unsureTimes } from "../oooi-extractor"

describe("the times a photo read was unsure of", () => {
  it("is sure of a plausible read", () => {
    const d = { outTime: "01:00", offTime: "01:12", onTime: "02:50", inTime: "02:58", blockTime: "01:58", confidence: 1 }
    expect(unsureTimes(d)).toEqual([])
    expect(timesRead(d)).toBe(4)
  })

  it("flags both ends of a pair out of order", () => {
    expect(unsureTimes({ outTime: "01:00", offTime: "03:00", onTime: "02:50", inTime: "03:05", confidence: 0.3 })).toEqual(["offTime", "onTime"])
  })

  it("flags a taxi-out no aeroplane takes", () => {
    expect(unsureTimes({ outTime: "01:00", offTime: "04:00", confidence: 0.4 })).toEqual(["outTime", "offTime"])
  })

  it("flags OUT and IN when the screen's own block disagrees", () => {
    expect(unsureTimes({ outTime: "01:00", inTime: "02:00", blockTime: "01:30", confidence: 0.5 })).toEqual(["outTime", "inTime"])
  })

  it("counts nothing read as nothing", () => {
    expect(timesRead({ confidence: 0 })).toBe(0)
    expect(unsureTimes({ confidence: 0 })).toEqual([])
  })
})
