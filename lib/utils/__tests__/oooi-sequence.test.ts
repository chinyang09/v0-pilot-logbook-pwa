import { describe, expect, it } from "vitest"
import { checkOooi } from "../oooi-sequence"

describe("how the four times sit against each other", () => {
  it("says nothing about an ordinary day leg", () => {
    const c = checkOooi({ outTime: "08:00", offTime: "08:15", onTime: "10:00", inTime: "10:08" })
    expect(c.nextDay).toEqual({})
    expect(c.outOfOrder).toBeNull()
    expect(c.blockMinutes).toBe(128)
    expect(c.longBlock).toBe(false)
  })

  it("marks the times of a leg over midnight as the next day, and nothing else", () => {
    const c = checkOooi({ outTime: "23:00", offTime: "23:20", onTime: "01:00", inTime: "01:10" })
    expect(c.nextDay).toEqual({ onTime: true, inTime: true })
    expect(c.outOfOrder).toBeNull()
    expect(c.blockMinutes).toBe(130)
  })

  it("turns the day at home base's midnight in home base's column", () => {
    // Out 2235Z, in 0241Z: the next UTC day, one morning at home.
    expect(checkOooi({ outTime: "22:35", inTime: "02:41" })).toMatchObject({ nextDay: { inTime: true }, nextDayHome: {} })
    // Out 2130 at home, in 0110: one UTC day.
    expect(checkOooi({ outTime: "13:30", inTime: "17:10" })).toMatchObject({ nextDay: {}, nextDayHome: { inTime: true } })
  })

  it("counts IN at midnight after a late OUT as the next day", () => {
    expect(checkOooi({ outTime: "23:00", inTime: "00:00" }).nextDay).toEqual({ inTime: true })
  })

  it("explains the 23-hour block of In 00:00 under Out 01:00 (Muse's case)", () => {
    const c = checkOooi({ outTime: "01:00", inTime: "00:00" })
    expect(c.nextDay).toEqual({ inTime: true })
    expect(c.blockMinutes).toBe(23 * 60)
    expect(c.longBlock).toBe(true)
  })

  it("names the first time out of order and the one it should follow", () => {
    const c = checkOooi({ outTime: "08:00", offTime: "10:00", onTime: "09:00", inTime: "11:00" })
    expect(c.outOfOrder).toEqual({ field: "onTime", after: "offTime", message: "Before Off · check" })
    // IN still follows OFF, the latest time in order before it.
    expect(c.blockMinutes).toBe(180)
    expect(c.longBlock).toBe(false)
  })

  it("reads from the first time entered when OUT is not in yet", () => {
    const c = checkOooi({ offTime: "23:50", onTime: "00:40" })
    expect(c.nextDay).toEqual({ onTime: true })
    expect(c.blockMinutes).toBeNull()
  })

  it("ignores blanks and anything that is not a clock time", () => {
    expect(checkOooi({ outTime: "", offTime: "--:--", onTime: undefined, inTime: null })).toEqual({
      nextDay: {},
      nextDayHome: {},
      outOfOrder: null,
      blockMinutes: null,
      longBlock: false,
    })
  })
})
