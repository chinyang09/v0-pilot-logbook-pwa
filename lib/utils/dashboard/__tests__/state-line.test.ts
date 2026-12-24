import { describe, expect, it } from "vitest"
import { stateLine } from "../state-line"

describe("the duty tile's state line", () => {
  it("never cuts the state on a half-width tile: the load is kept, then the day where it fits", () => {
    expect(stateLine("Duty Complete", "25 Dec", ["WOCL"], 1.5)).toEqual({ state: "Complete", aside: "WOCL" })
    expect(stateLine("Off Duty", "25 Dec", ["WOCL"], 1.5)).toEqual({ state: "Off Duty", aside: "WOCL" })
    expect(stateLine("Off Duty", "25 Dec", [], 1.5)).toEqual({ state: "Off Duty", aside: "25 Dec" })
    expect(stateLine("Off Duty", undefined, ["Early", "WOCL"], 1.5).aside).toBe("Early")
  })
  it("says the state in full where nothing is beside it, and everything on a wide tile", () => {
    expect(stateLine("Duty Complete", undefined, [], 1.5)).toEqual({ state: "Duty Complete", aside: "" })
    expect(stateLine("Duty Complete", "25 Dec", ["Early", "WOCL"], 3)).toEqual({ state: "Duty Complete", aside: "25 Dec · Early · WOCL" })
  })
})
