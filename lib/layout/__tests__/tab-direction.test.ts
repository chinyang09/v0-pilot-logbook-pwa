import { describe, expect, it } from "vitest"
import { tabDirectionIn } from "@/lib/layout/page-transition"

describe("tabDirectionIn — which way a tab switch goes along the bar", () => {
  const bar = ["/", "/logbook", "/summary", "/fdp"]
  it("is 1 to a tab on the right and -1 to one on the left", () => {
    expect(tabDirectionIn(bar, "/", "/fdp")).toBe(1)
    expect(tabDirectionIn(bar, "/summary", "/logbook")).toBe(-1)
  })
  it("is 0 when either end is not a tab, or they are the same", () => {
    expect(tabDirectionIn(bar, "/settings", "/fdp")).toBe(0)
    expect(tabDirectionIn(bar, "/fdp", "/crew")).toBe(0)
    expect(tabDirectionIn(bar, "/fdp", "/fdp")).toBe(0)
    expect(tabDirectionIn([], "/", "/fdp")).toBe(0)
  })
})
