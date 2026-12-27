import { describe, expect, it } from "vitest"
import { FULL_PULL_LIMIT, FULL_PUSH_BYTES, SyncPace } from "../pace"

describe("how much is sent at a time", () => {
  it("sends a quarter of what was not answered, so two briefings get through a slow link", () => {
    const pace = new SyncPace()
    pace.failed(335_000)
    expect(pace.pushBytes).toBe(83_750)
    pace.failed(83_000)
    expect(pace.pushBytes).toBe(20_750)
    for (let i = 0; i < 9; i++) pace.failed(1_000)
    expect(pace.pushBytes).toBe(8_000)
    expect(pace.pullLimit).toBe(8)
  })

  it("keeps the size a slow answer came at, and grows again after quick ones", () => {
    const pace = new SyncPace()
    pace.failed(335_000)
    // 64 kbps: 51KB in seven seconds is no sign that 335KB would do now.
    pace.answered(7_000, 51_000)
    expect(pace.pushBytes).toBeLessThan(90_000)
    pace.answered(13_000, 83_000)
    expect(pace.pushBytes).toBeLessThan(90_000)
    for (let i = 0; i < 4; i++) pace.answered(300, 60_000)
    expect([pace.pushBytes, pace.pullLimit]).toEqual([FULL_PUSH_BYTES, FULL_PULL_LIMIT])
  })

  it("asks for less, and sends as much, where nothing was being sent", () => {
    const pace = new SyncPace()
    pace.failed(0)
    expect([pace.pushBytes, pace.pullLimit]).toEqual([FULL_PUSH_BYTES, 125])
  })
})
