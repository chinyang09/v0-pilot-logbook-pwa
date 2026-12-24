import { describe, expect, it } from "vitest"
import { airportNotesText, routeNotesText } from "@/lib/briefing/share-notes"

describe("notes passed on", () => {
  it("a route's, in the order they are flown, words and line breaks kept", () => {
    expect(
      routeNotesText("WSSS-VVTS", {
        procedures: { star: { plan: "", sector: "ANBOV\n07L: 5E   \n25R: 5A" }, sid: { plan: "", sector: "VMR\n02: 6A\n20: 9B" }, app: { plan: "", sector: "  " } },
        frequencies: [{ fir: "WSJC", wp: "ROBMO", freq: "123.7" }, { fir: "WMFC", wp: "PIBAP", freq: "" }, { fir: "", wp: "", freq: "120.7" }],
      }),
    ).toBe("WSSS–VVTS\n\nSID\nVMR\n02: 6A\n20: 9B\n\nSTAR\nANBOV\n07L: 5E\n25R: 5A\n\nFrequencies\nROBMO WSJC 123.7\n120.7")
  })
  it("an airport's, and nothing where there is nothing", () => {
    expect(airportNotesText("WADD", { company: "", community: "\n- E-LS\n" })).toBe("WADD\n\nCommunity\n- E-LS")
    expect(airportNotesText("WADD", null)).toBe("")
    expect(routeNotesText("WSSS-WADD", { procedures: null, frequencies: [] })).toBe("")
  })
})
