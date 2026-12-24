import { describe, expect, it } from "vitest"
import { warmUpAnswer, warmUpRuleOf } from "@/lib/briefing/warm-up"
import { DEFAULT_DUTY_TIME_DEFAULTS } from "@/types/db/stores.types"

const rule = (p = {}) => warmUpRuleOf({ ...DEFAULT_DUTY_TIME_DEFAULTS, ...p })

describe("engine warm-up", () => {
  it("draws the line at two hours and never makes the minutes up", () => {
    expect(rule()).toEqual({ afterMin: 120, longMin: null, shortMin: null })
    expect(warmUpAnswer(580, rule())).toEqual({ verdict: "long", text: "Cater time for warm-up (off over 2:00)" })
    expect(warmUpAnswer(55, rule())).toEqual({ verdict: "short", text: "Shorter idle (off under 2:00)" })
  })
  it("says the pilot's own minutes either side", () => {
    const r = rule({ warmUpLongMin: 5, warmUpShortMin: 3 })
    expect(warmUpAnswer(580, r)?.text).toBe("Idle 5 min (off over 2:00)")
    expect(warmUpAnswer(55, r)?.text).toBe("Idle 3 min (off under 2:00)")
    expect(warmUpAnswer(55, rule({ warmUpShortMin: 0 }))?.text).toBe("No idle needed (off under 2:00)")
  })
  it("does not settle a time that is within a quarter hour of the line", () => {
    for (const off of [105, 120, 135]) expect(warmUpAnswer(off, rule({ warmUpLongMin: 5 }))).toEqual({ verdict: "close", text: "Allow 5 min idle (close to 2:00)" })
    expect(warmUpAnswer(120, rule())?.text).toBe("Cater time for warm-up (close to 2:00)")
    expect(warmUpAnswer(104, rule())?.verdict).toBe("short")
    expect(warmUpAnswer(136, rule())?.verdict).toBe("long")
  })
  it("says nothing when the time is not known", () => expect(warmUpAnswer(null, rule())).toBeNull())
})
