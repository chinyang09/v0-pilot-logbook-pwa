import { describe, expect, it } from "vitest"
import { MAX_STRETCH, elasticStretch, impactStretch } from "../elastic"

describe("the pull at the end of a page", () => {
  it("grows with the finger, ever slower, and never past its most", () => {
    const at = [0, 40, 80, 160, 400, 2000].map((d) => elasticStretch(d, 850))
    expect(at[0]).toBe(0)
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThan(at[i - 1])
    expect(at[1]).toBeGreaterThan(at[2] - at[1])
    expect(at[5]).toBeLessThanOrEqual(MAX_STRETCH)
  })
  it("is nothing the wrong way, or on a page with no height yet", () => {
    expect(elasticStretch(-30, 850)).toBe(0)
    expect(elasticStretch(30, 0)).toBe(0)
  })
  it("answers a throw by its speed, and a page that drifts to its end not at all", () => {
    expect(impactStretch(0.15)).toBe(0)
    expect(impactStretch(4)).toBeGreaterThan(impactStretch(1.5))
    expect(impactStretch(50)).toBeLessThanOrEqual(MAX_STRETCH)
  })
})
