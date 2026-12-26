import { describe, expect, it } from "vitest"
import { DEFAULT_WARM_UP_CEO_REMARK, DEFAULT_WARM_UP_REMARK, warmUpAnswer, warmUpRuleOf } from "@/lib/briefing/warm-up"
import { DEFAULT_DUTY_TIME_DEFAULTS } from "@/types/db/stores.types"

const rule = (p = {}) => warmUpRuleOf({ ...DEFAULT_DUTY_TIME_DEFAULTS, ...p })

describe("engine warm-up, off the manual's After Start page", () => {
  it("over two hours off: the remark; under, nothing", () => {
    expect(warmUpAnswer("A21N", 580, rule())).toEqual({ verdict: "long", why: "over 2:00", remark: DEFAULT_WARM_UP_REMARK, ceoRemark: "" })
    expect(warmUpAnswer("A21N", 60, rule())).toEqual({ verdict: "short", why: "under 2:00", remark: "", ceoRemark: "" })
    expect(DEFAULT_WARM_UP_REMARK).toMatch(/at least 5 min/)
  })
  it("the ceo's two minutes, however long they were off, known or not", () => {
    expect(DEFAULT_WARM_UP_CEO_REMARK).toMatch(/at least 2 min/)
    for (const off of [30, 580, null]) expect(warmUpAnswer("A320", off, rule()).ceoRemark).toBe(DEFAULT_WARM_UP_CEO_REMARK)
    expect(warmUpAnswer("A20N", 580, rule()).ceoRemark).toBe("")
  })
  it("the page puts no type on the five minutes; the pilot may keep it to the neo", () => {
    expect(warmUpAnswer("A320", 580, rule()).verdict).toBe("long")
    expect(warmUpAnswer("A320", 580, rule({ warmUpFor: "neo" }))).toEqual({ verdict: null, why: "", remark: "", ceoRemark: DEFAULT_WARM_UP_CEO_REMARK })
    expect(warmUpAnswer("A20N", 580, rule({ warmUpFor: "neo" })).verdict).toBe("long")
    // Another type's manual is another manual.
    expect(warmUpAnswer("B788", 580, rule())).toEqual({ verdict: null, why: "", remark: "", ceoRemark: "" })
  })
  it("the pilot's own words and time; cleared, the manual's again", () => {
    expect(warmUpAnswer("A21N", 100, rule({ warmUpAfterMin: 60, warmUpRemark: "3 min" }))).toMatchObject({ why: "over 1:00", remark: "3 min" })
    expect(rule({ warmUpRemark: "  " }).remark).toBe(DEFAULT_WARM_UP_REMARK)
  })
  it("does not settle a time within a quarter hour of the line", () => {
    for (const off of [105, 120, 135]) expect(warmUpAnswer("A21N", off, rule())).toMatchObject({ verdict: "close", why: "close to 2:00", remark: DEFAULT_WARM_UP_REMARK })
    expect(warmUpAnswer("A21N", 104, rule()).verdict).toBe("short")
    expect(warmUpAnswer("A21N", 136, rule()).verdict).toBe("long")
  })
})
