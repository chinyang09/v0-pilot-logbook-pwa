import { describe, expect, it } from "vitest"
import { parseTranslate } from "../layout-rect"

describe("parseTranslate", () => {
  it("reads none as no move", () => {
    expect(parseTranslate("none", 400, 800)).toEqual({ x: 0, y: 0 })
    expect(parseTranslate("", 400, 800)).toEqual({ x: 0, y: 0 })
  })
  it("reads px, one value or two", () => {
    expect(parseTranslate("-41px", 400, 800)).toEqual({ x: -41, y: 0 })
    expect(parseTranslate("12px 4.5px", 400, 800)).toEqual({ x: 12, y: 4.5 })
  })
  it("resolves percentages against the element's own box", () => {
    expect(parseTranslate("-10%", 410, 800)).toEqual({ x: -41, y: 0 })
    expect(parseTranslate("0px 25%", 410, 800)).toEqual({ x: 0, y: 200 })
  })
})
