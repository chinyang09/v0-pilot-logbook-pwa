import { describe, expect, it } from "vitest"
import { skyOf } from "@/components/dashboard/flight/weather"
import { hazardsOf, metarConditions } from "../brief"

const read = (sky: string, wx = "9999") => {
  const c = metarConditions(`WSSS 020300Z 36008KT ${wx} ${sky} 29/24 Q1010`)!
  const s = skyOf(c, hazardsOf(c).find((h) => !/KT$/.test(h)))
  return s && { text: s.text, under: s.under, warn: s.warn }
}

describe("skyOf: a TCU or CB is never lost behind a lower layer", () => {
  it("names the layer, and what lies under it", () => {
    expect(read("SCT018 FEW020TCU BKN300")).toEqual({ text: "FEW020TCU", under: "SCT018", warn: true })
    expect(read("FEW016CB SCT017 BKN300")).toEqual({ text: "FEW016CB", under: undefined, warn: true })
  })
  it("leaves the rest as it was", () => {
    expect(read("SCT018 BKN300")).toMatchObject({ text: "SCT018", warn: false })
  })
})
